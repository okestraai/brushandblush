import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

/**
 * AES-256-GCM for one short secret in a DB column (TOTP secrets). Ported from DocuIntelli's
 * business/api secret-box: `v1:<iv>:<tag>:<ciphertext>` base64 parts. The `v1:` prefix is load-bearing;
 * a future format must be `v2:`.
 */
const VERSION = 'v1';
const keyFrom = (passphrase: string): Buffer => createHash('sha256').update(passphrase).digest();

export function seal(plain: string, passphrase: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFrom(passphrase), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [VERSION, iv.toString('base64'), cipher.getAuthTag().toString('base64'), enc.toString('base64')].join(':');
}

export function open(sealed: string, passphrase: string): string {
  const [version, iv, tag, enc] = sealed.split(':');
  if (version !== VERSION || !iv || !tag || !enc) throw new Error('secret-box: unrecognised format');
  const decipher = createDecipheriv('aes-256-gcm', keyFrom(passphrase), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(enc, 'base64')), decipher.final()]).toString('utf8');
}

export const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');
export const randomToken = (bytes = 32): string => randomBytes(bytes).toString('base64url');
