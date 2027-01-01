const enc = new TextEncoder();

function toHex(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function b64uEncode(data: Uint8Array | string): string {
  const bytes = typeof data === 'string' ? enc.encode(data) : data;
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function b64uDecode(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export async function sha256(input: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', enc.encode(input));
  return toHex(hash);
}

export async function computeOrderHash(params: {
  prevHash: string;
  receiptNumber: number;
  orderType: string;
  totalCents: number;
  createdAt: string;
  cashierId: number;
}): Promise<string> {
  return sha256(
    `${params.prevHash}|${params.receiptNumber}|${params.orderType}|${params.totalCents}|${params.createdAt}|${params.cashierId}`,
  );
}

export async function computeShiftHash(params: {
  prevHash: string;
  shiftId: number;
  businessDate: string;
  shiftNumber: number;
  expectedCashCents: number;
  countedCashCents: number;
  closedAt: string;
  closedBy: number;
}): Promise<string> {
  return sha256(
    `${params.prevHash}|${params.shiftId}|${params.businessDate}|${params.shiftNumber}|${params.expectedCashCents}|${params.countedCashCents}|${params.closedAt}|${params.closedBy}`,
  );
}

export async function hashSecret(secret: string): Promise<string> {
  const saltBytes = crypto.getRandomValues(new Uint8Array(16));
  const salt = toHex(saltBytes);
  const digest = await sha256(`${salt}:${secret}`);
  return `w1:${salt}:${digest}`;
}

export async function verifySecret(secret: string, stored: string | null | undefined): Promise<boolean> {
  if (!stored) return false;
  const parts = stored.split(':');
  if (parts.length === 3 && parts[0] === 'w1') {
    const [, salt, expected] = parts;
    const actual = await sha256(`${salt}:${secret}`);
    return actual === expected;
  }
  return false;
}

export interface JwtPayload {
  sub: number;
  username: string;
  fullName: string;
  role: 'owner' | 'manager' | 'cashier';
  exp: number;
}

export async function signJwt(
  payload: Omit<JwtPayload, 'exp'>,
  secret: string,
  ttlSeconds = 60 * 60 * 16,
): Promise<string> {
  const header = b64uEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const fullPayload: JwtPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const body = b64uEncode(JSON.stringify(fullPayload));
  const data = `${header}.${body}`;
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(data));
  return `${data}.${b64uEncode(new Uint8Array(sig))}`;
}

export async function verifyJwt(token: string, secret: string): Promise<JwtPayload | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const data = `${header}.${body}`;
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  const ok = await crypto.subtle.verify('HMAC', key, b64uDecode(sig), enc.encode(data));
  if (!ok) return null;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(b64uDecode(body))) as JwtPayload;
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}
