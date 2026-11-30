import { existsSync, readFileSync } from 'node:fs';
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const s3Endpoint = process.env.S3_ENDPOINT ?? 'http://localhost:9000';
const s3Region = process.env.S3_REGION ?? 'ap-southeast-3';
const s3Bucket = process.env.S3_BUCKET ?? 'intiva-assets';
const s3AccessKey = process.env.S3_ACCESS_KEY ?? 'intiva_minio';
const s3SecretKey = process.env.S3_SECRET_KEY ?? 'intiva_minio_secret';

let bucketVerified = false;

export const s3Client = new S3Client({
  endpoint: s3Endpoint,
  region: s3Region,
  forcePathStyle: true,
  credentials: {
    accessKeyId: s3AccessKey,
    secretAccessKey: s3SecretKey,
  },
});

export async function ensureBucketExists(): Promise<void> {
  if (bucketVerified) return;
  try {
    await s3Client.send(new HeadBucketCommand({ Bucket: s3Bucket }));
    bucketVerified = true;
  } catch {
    await s3Client.send(new CreateBucketCommand({ Bucket: s3Bucket }));
    bucketVerified = true;
  }
}

export async function uploadSvgToMinio(params: {
  floorCode: string;
  filename: string;
  content: Buffer | Uint8Array | string;
  deterministicKey?: string;
}): Promise<{ storageKey: string; svgSourceUrl: string }> {
  await ensureBucketExists();

  let storageKey: string;
  if (params.deterministicKey) {
    storageKey = params.deterministicKey.replace(/^\/+/, '');
  } else {
    const safeFloor = params.floorCode.toLowerCase().replace(/[^a-z0-9_-]/g, '-');
    const safeFilename =
      params.filename
        .toLowerCase()
        .replace(/[^a-z0-9._-]/g, '-')
        .replace(/^-+/, '') || 'floorplan.svg';

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    storageKey = `floorplans/${safeFloor}/${timestamp}-${safeFilename}`;
  }

  const body = typeof params.content === 'string' ? Buffer.from(params.content, 'utf8') : params.content;

  await s3Client.send(
    new PutObjectCommand({
      Bucket: s3Bucket,
      Key: storageKey,
      Body: body,
      ContentType: 'image/svg+xml; charset=utf-8',
    }),
  );

  return {
    storageKey,
    svgSourceUrl: `s3://${s3Bucket}/${storageKey}`,
  };
}

export function parseS3Url(url: string): { bucket: string; key: string } | null {
  const match = /^s3:\/\/([^/]+)\/(.+)$/.exec(url.trim());
  if (!match || !match[1] || !match[2]) return null;
  return { bucket: match[1], key: match[2] };
}

export async function getSvgFromStorage(svgSourceUrl: string | null): Promise<string | null> {
  if (!svgSourceUrl || !svgSourceUrl.trim()) return null;

  const s3Ref = parseS3Url(svgSourceUrl);
  if (s3Ref) {
    try {
      const res = await s3Client.send(
        new GetObjectCommand({
          Bucket: s3Ref.bucket,
          Key: s3Ref.key,
        }),
      );
      if (!res.Body) return null;
      return await res.Body.transformToString('utf8');
    } catch {
      return null;
    }
  }

  if (svgSourceUrl.startsWith('file://')) {
    const localPath = svgSourceUrl.replace(/^file:\/\//, '');
    if (existsSync(localPath)) {
      return readFileSync(localPath, 'utf8');
    }
  } else if (existsSync(svgSourceUrl)) {
    return readFileSync(svgSourceUrl, 'utf8');
  }

  return null;
}

/**
 * Generates a short-lived MinIO/S3 presigned PUT URL for direct document upload.
 */
export async function createPresignedDocumentUploadUrl(params: {
  applicationId: string;
  documentType: string;
  originalFilename: string;
  mimeType: string;
  expiresInSeconds?: number;
}): Promise<{ uploadUrl: string; storageKey: string; expiresInSeconds: number }> {
  await ensureBucketExists();

  const safeDocType =
    params.documentType
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '-')
      .replace(/^-+|-+$/g, '') || 'document';

  const safeFilename =
    params.originalFilename
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, '-')
      .replace(/^-+/, '') || 'upload.bin';

  const timestamp = Date.now();
  const rand = Math.random().toString(36).slice(2, 8);
  const storageKey = `onboarding/${params.applicationId}/${timestamp}-${rand}-${safeDocType}-${safeFilename}`;
  const expiresInSeconds = params.expiresInSeconds ?? 300; // 5 minutes

  const command = new PutObjectCommand({
    Bucket: s3Bucket,
    Key: storageKey,
    ContentType: params.mimeType,
  });

  const uploadUrl = await getSignedUrl(s3Client, command, {
    expiresIn: expiresInSeconds,
  });

  return { uploadUrl, storageKey, expiresInSeconds };
}

/**
 * Generates a short-lived MinIO/S3 presigned GET URL for authorized document download.
 */
export async function createPresignedDocumentDownloadUrl(params: {
  storageKey: string;
  originalFilename?: string;
  expiresInSeconds?: number;
}): Promise<{ downloadUrl: string; expiresInSeconds: number }> {
  await ensureBucketExists();

  const expiresInSeconds = params.expiresInSeconds ?? 180; // 3 minutes
  const safeName = (params.originalFilename ?? 'document')
    .replace(/["\r\n]/g, '')
    .trim();

  const command = new GetObjectCommand({
    Bucket: s3Bucket,
    Key: params.storageKey,
    ...(safeName
      ? { ResponseContentDisposition: `inline; filename="${safeName}"` }
      : {}),
  });

  const downloadUrl = await getSignedUrl(s3Client, command, {
    expiresIn: expiresInSeconds,
  });

  return { downloadUrl, expiresInSeconds };
}

/**
 * Uploads an arbitrary buffer directly to MinIO (used for seeding sample onboarding documents).
 */
export async function uploadObjectToMinio(params: {
  storageKey: string;
  content: Buffer | Uint8Array | string;
  contentType: string;
}): Promise<void> {
  await ensureBucketExists();
  const body =
    typeof params.content === 'string' ? Buffer.from(params.content, 'utf8') : params.content;
  await s3Client.send(
    new PutObjectCommand({
      Bucket: s3Bucket,
      Key: params.storageKey,
      Body: body,
      ContentType: params.contentType,
    }),
  );
}

/**
 * Removes an object from MinIO/S3 by storage key.
 */
export async function deleteObjectFromMinio(storageKey: string): Promise<void> {
  await ensureBucketExists();
  await s3Client.send(
    new DeleteObjectCommand({
      Bucket: s3Bucket,
      Key: storageKey,
    }),
  );
}
