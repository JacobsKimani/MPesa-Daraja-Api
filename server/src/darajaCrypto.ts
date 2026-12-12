import crypto from 'node:crypto';

let cachedMasterKey: Buffer | null = null;

function getMasterKey(): Buffer {
  if (cachedMasterKey) return cachedMasterKey;

  const explicit = process.env['DARAJA_SETTINGS_KEY']?.trim() || process.env['AUTH_SESSION_SECRET']?.trim();
  if (explicit) {
    cachedMasterKey = crypto.createHash('sha256').update(`daraja-settings:${explicit}`).digest();
    return cachedMasterKey;
  }

  const dbUrl = process.env['DATABASE_URL']?.trim() || process.env['DIRECT_DATABASE_URL']?.trim();
  if (dbUrl) {
    cachedMasterKey = crypto.createHmac('sha256', dbUrl).update('daraja-settings-key-v1').digest();
    return cachedMasterKey;
  }

  throw new Error(
    'Encryption key missing: set DARAJA_SETTINGS_KEY, AUTH_SESSION_SECRET, or DATABASE_URL in server/.env.',
  );
}

export function encryptDarajaSecret(plaintext: string): string {
  const clean = plaintext.trim();
  if (!clean) return '';
  const key = getMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(clean, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptDarajaSecret(ciphertext: string | null | undefined): string {
  if (!ciphertext) return '';
  if (!ciphertext.startsWith('v1:')) return '';
  const parts = ciphertext.split(':');
  if (parts.length !== 4) return '';
  try {
    const iv = Buffer.from(parts[1]!, 'base64');
    const tag = Buffer.from(parts[2]!, 'base64');
    const data = Buffer.from(parts[3]!, 'base64');
    const key = getMasterKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

export function maskSecretValue(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  return '*'.repeat(Math.min(Math.max(trimmed.length, 6), 24));
}
