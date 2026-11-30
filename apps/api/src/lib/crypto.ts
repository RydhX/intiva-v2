import 'dotenv/config';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

export interface EncryptedEnvelope {
  alg: 'aes-256-gcm';
  iv: string;
  tag: string;
  ciphertext: string;
}

const AES_ALGORITHM = 'aes-256-gcm';
const IV_LENGTH_BYTES = 12;
const KEY_LENGTH_BYTES = 32;

let cachedKeyHexOrRaw: string | null = null;
let cachedKeyBuffer: Buffer | null = null;

function parseKeyMaterial(raw: string): Buffer {
  const trimmed = raw.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }
  const b64 = Buffer.from(trimmed, 'base64');
  if (b64.length === KEY_LENGTH_BYTES) {
    return b64;
  }
  throw new Error(
    'TENANT_DATA_ENCRYPTION_KEY must be a 64-character hex string (32 bytes) or 32-byte base64 key',
  );
}

/**
 * Validates and resolves the 32-byte AES-256-GCM encryption key from `TENANT_DATA_ENCRYPTION_KEY`.
 * Fails fast on missing or invalid key material.
 */
export function getTenantDataEncryptionKey(): Buffer {
  const raw = process.env.TENANT_DATA_ENCRYPTION_KEY;
  if (!raw || raw.trim().length === 0) {
    throw new Error(
      'Missing required environment variable TENANT_DATA_ENCRYPTION_KEY (32-byte hex or base64 key for AES-256-GCM)',
    );
  }
  if (cachedKeyHexOrRaw === raw && cachedKeyBuffer) {
    return cachedKeyBuffer;
  }
  const key = parseKeyMaterial(raw);
  if (key.length !== KEY_LENGTH_BYTES) {
    throw new Error(
      `TENANT_DATA_ENCRYPTION_KEY resolved to ${key.length} bytes; expected exactly ${KEY_LENGTH_BYTES} bytes`,
    );
  }
  cachedKeyHexOrRaw = raw;
  cachedKeyBuffer = key;
  return key;
}

export function validateEncryptionConfig(): void {
  getTenantDataEncryptionKey();
}

export function isEncryptedEnvelope(value: unknown): value is EncryptedEnvelope {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return (
    record.alg === AES_ALGORITHM &&
    typeof record.iv === 'string' &&
    typeof record.tag === 'string' &&
    typeof record.ciphertext === 'string'
  );
}

/**
 * Encrypts a JSON-serializable stage payload using AES-256-GCM with a unique 96-bit IV.
 */
export function encryptStagePayload(
  payload: Record<string, unknown>,
  ivOverride?: Buffer,
): EncryptedEnvelope {
  const key = getTenantDataEncryptionKey();
  const iv = ivOverride ?? randomBytes(IV_LENGTH_BYTES);
  if (iv.length !== IV_LENGTH_BYTES) {
    throw new Error(`AES-256-GCM IV must be ${IV_LENGTH_BYTES} bytes`);
  }

  const cipher = createCipheriv(AES_ALGORITHM, key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    alg: AES_ALGORITHM,
    iv: iv.toString('base64'),
    tag: authTag.toString('base64'),
    ciphertext: ciphertext.toString('base64'),
  };
}

/**
 * Decrypts an AES-256-GCM encrypted stage payload envelope back into a JSON object.
 */
export function decryptStagePayload(envelope: EncryptedEnvelope): Record<string, unknown> {
  const key = getTenantDataEncryptionKey();
  const iv = Buffer.from(envelope.iv, 'base64');
  const authTag = Buffer.from(envelope.tag, 'base64');
  const ciphertext = Buffer.from(envelope.ciphertext, 'base64');

  const decipher = createDecipheriv(AES_ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);

  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  const parsed: unknown = JSON.parse(plaintext);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {};
  }
  return parsed as Record<string, unknown>;
}

/**
 * Decrypts all stage entries (`stage1`..`stage5`) stored in `tenant_applications.encrypted_stage_data`.
 */
export function decryptAllStageData(
  encryptedStageData: Record<string, unknown> | null | undefined,
): Record<string, Record<string, unknown>> {
  const result: Record<string, Record<string, unknown>> = {};
  if (!encryptedStageData || typeof encryptedStageData !== 'object') {
    return result;
  }

  for (const [stageKey, value] of Object.entries(encryptedStageData)) {
    if (isEncryptedEnvelope(value)) {
      result[stageKey] = decryptStagePayload(value);
    }
  }
  return result;
}
