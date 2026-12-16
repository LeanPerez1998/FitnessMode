import {
  createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, scrypt, timingSafeEqual,
  type ScryptOptions,
} from 'node:crypto';

const scryptAsync = (password: string, salt: Buffer, length: number, options: ScryptOptions) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, length, options, (err, key) => (err ? reject(err) : resolve(key))));

const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptAsync(password.normalize('NFKC'), salt, 32, SCRYPT);
  return `scrypt$${SCRYPT.N}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

/** Con hash null igual hace el trabajo, para que el tiempo no delate si la cuenta existe. */
export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  const [, n, salt, key] = (stored ?? `scrypt$${SCRYPT.N}$AAAAAAAAAAAAAAAAAAAAAA$`).split('$');
  const expected = Buffer.from(key ?? '', 'base64url');
  const actual = await scryptAsync(password.normalize('NFKC'), Buffer.from(salt!, 'base64url'), 32, { ...SCRYPT, N: Number(n) });
  return stored !== null && expected.length === actual.length && timingSafeEqual(expected, actual);
}

export const newToken = () => randomBytes(32).toString('base64url');
export const hashToken = (token: string) => createHash('sha256').update(token).digest('base64url');

export const deriveKey = (secret: string, use: string) =>
  Buffer.from(hkdfSync('sha256', secret, '', `fitnesszone:${use}`, 32));

export function encrypt(key: Buffer, plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), data]).toString('base64url');
}

export function decrypt(key: Buffer, value: string): string {
  const raw = Buffer.from(value, 'base64url');
  const d = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12), { authTagLength: 16 });
  d.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
}

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function newTotpSecret(): string {
  return [...randomBytes(32)].map((b) => BASE32[b % 32]).join('');
}

export const totpStep = (now = Date.now()) => Math.floor(now / 30_000);

/** RFC 6238: SHA-1, 6 dígitos, 30 segundos. */
export function totpCode(secret: string, step: number): string {
  const bits = [...secret].map((c) => BASE32.indexOf(c).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', key).update(counter).digest();
  const offset = mac[mac.length - 1]! & 15;
  return ((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).toString().padStart(6, '0');
}

/** Devuelve el paso que coincide (con 30 s de tolerancia) o null. */
export function matchTotp(secret: string, code: string, now = Date.now()): number | null {
  const step = totpStep(now);
  return [step, step - 1, step + 1].find((s) => timingSafeEqual(Buffer.from(totpCode(secret, s)), Buffer.from(code))) ?? null;
}
