import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

let cachedJwtSecret: string | null = null;

export function getJwtSecret(dbDir?: string): string {
  if (process.env.KAISS_JWT_SECRET) return process.env.KAISS_JWT_SECRET;
  if (cachedJwtSecret) return cachedJwtSecret;

  const secretPath = path.join(dbDir || process.cwd(), '.kaiss-jwt-secret');
  try {
    if (fs.existsSync(secretPath)) {
      cachedJwtSecret = fs.readFileSync(secretPath, 'utf8').trim();
      if (cachedJwtSecret) return cachedJwtSecret;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretPath, generated, { mode: 0o600 });
    cachedJwtSecret = generated;
    return generated;
  } catch {
    cachedJwtSecret = 'kaiss-dev-fallback-secret-change-in-prod';
    return cachedJwtSecret;
  }
}

export function sha256(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

export function computeOrderHash(params: {
  prevHash: string;
  receiptNumber: number;
  orderType: string;
  totalCents: number;
  createdAt: string;
  cashierId: number;
}): string {
  const payload = `${params.prevHash}|${params.receiptNumber}|${params.orderType}|${params.totalCents}|${params.createdAt}|${params.cashierId}`;
  return sha256(payload);
}

export function computeShiftHash(params: {
  prevHash: string;
  shiftId: number;
  businessDate: string;
  shiftNumber: number;
  expectedCashCents: number;
  countedCashCents: number;
  closedAt: string;
  closedBy: number;
}): string {
  const payload = `${params.prevHash}|${params.shiftId}|${params.businessDate}|${params.shiftNumber}|${params.expectedCashCents}|${params.countedCashCents}|${params.closedAt}|${params.closedBy}`;
  return sha256(payload);
}

export function hashSecret(secret: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(secret, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifySecret(secret: string, stored: string | null | undefined): boolean {
  if (!stored || !stored.includes(':')) return false;
  const [salt, keyHex] = stored.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(secret, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export interface JwtPayload {
  sub: number;
  username: string;
  fullName: string;
  role: 'owner' | 'manager' | 'cashier';
  exp: number;
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  return Buffer.from(padded, 'base64');
}

export function signJwt(payload: Omit<JwtPayload, 'exp'>, ttlSeconds = 60 * 60 * 16): string {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const fullPayload: JwtPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const body = base64UrlEncode(JSON.stringify(fullPayload));
  const data = `${header}.${body}`;
  const sig = base64UrlEncode(
    crypto.createHmac('sha256', getJwtSecret()).update(data).digest(),
  );
  return `${data}.${sig}`;
}

export function verifyJwt(token: string): JwtPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const data = `${header}.${body}`;
  const expectedSig = base64UrlEncode(
    crypto.createHmac('sha256', getJwtSecret()).update(data).digest(),
  );
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(base64UrlDecode(body).toString('utf8')) as JwtPayload;
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
