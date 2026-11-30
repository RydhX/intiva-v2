import {
  CreateBucketCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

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
  content: Buffer | Uint8Array;
}): Promise<{ storageKey: string; svgSourceUrl: string }> {
  await ensureBucketExists();

  const safeFloor = params.floorCode.toLowerCase().replace(/[^a-z0-9_-]/g, '-');
  const safeFilename = params.filename
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '-')
    .replace(/^-+/, '') || 'floorplan.svg';

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const storageKey = `floorplans/${safeFloor}/${timestamp}-${safeFilename}`;

  await s3Client.send(
    new PutObjectCommand({
      Bucket: s3Bucket,
      Key: storageKey,
      Body: params.content,
      ContentType: 'image/svg+xml',
    }),
  );

  return {
    storageKey,
    svgSourceUrl: `s3://${s3Bucket}/${storageKey}`,
  };
}
