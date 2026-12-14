// Вход в админку: один пароль (переменная окружения ADMIN_PASSWORD на Netlify).
// Сессия — подписанная cookie (HttpOnly, Secure, SameSite=Strict) на 30 дней.
// Смена пароля автоматически завершает все старые сессии.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { getSecret } from './store.mjs';

export const COOKIE = 'scarlett_admin';
const MAX_AGE = 30 * 86400;
const MIN_LENGTH = 10;

const sha = (s) => createHash('sha256').update(String(s)).digest();
const b64u = (buf) => Buffer.from(buf).toString('base64url');
const password = () => process.env.ADMIN_PASSWORD || '';

export const passwordConfigured = () => password().length >= MIN_LENGTH;

export function passwordMatches(input) {
  if (!passwordConfigured() || typeof input !== 'string' || !input) return false;
  return timingSafeEqual(sha(input), sha(password()));
}

const fingerprint = (secret) => b64u(createHmac('sha256', secret).update('pw:' + password()).digest()).slice(0, 22);
const sign = (secret, payload) => b64u(createHmac('sha256', secret).update(payload).digest());

export async function issueSession() {
  const secret = await getSecret();
  const payload = b64u(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + MAX_AGE, pw: fingerprint(secret) }));
  return `${payload}.${sign(secret, payload)}`;
}

export async function verifySession(token) {
  if (!passwordConfigured() || typeof token !== 'string' || token.split('.').length !== 2) return false;
  const [payload, sig] = token.split('.');
  const secret = await getSecret();
  const a = Buffer.from(sig);
  const b = Buffer.from(sign(secret, payload));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return data.exp > Math.floor(Date.now() / 1000) && data.pw === fingerprint(secret);
  } catch {
    return false;
  }
}

export function readCookie(req) {
  const header = req.headers.get('cookie') || '';
  const m = header.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  return m ? m[1] : null;
}

const base = 'Path=/api/admin; HttpOnly; Secure; SameSite=Strict';
export const sessionCookie = (token) => `${COOKIE}=${token}; ${base}; Max-Age=${MAX_AGE}`;
export const clearCookie = () => `${COOKIE}=; ${base}; Max-Age=0`;
