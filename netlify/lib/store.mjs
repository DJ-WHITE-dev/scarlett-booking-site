// Хранилище: Netlify Blobs (сайт-уровень, регион ЕС — Франкфурт).
// Записи хранятся по дням: ключ days/YYYY-MM-DD → { bookings: [...] }.
// Изменения дня — условной записью по ETag: два клиента не займут одно время.
import { getStore } from '@netlify/blobs';
import { createHash, randomBytes } from 'node:crypto';
import { normalizeSettings } from './schedule.mjs';
import { HttpError } from './http.mjs';
import { addDays } from './time.mjs';

let factory = () => {
  const region = process.env.BLOBS_REGION || 'eu-central-1';
  return getStore({
    name: 'scarlett',
    consistency: 'strong',
    ...(region === 'default' ? {} : { region }),
  });
};
let instance = null;
const store = () => (instance ||= factory());

/** Для тестов: подменить хранилище. */
export function setStoreFactory(fn) {
  factory = fn;
  instance = null;
  secretCache = null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dayKey = (iso) => `days/${iso}`;

// ---------- настройки ----------
export async function readSettings() {
  return normalizeSettings(await store().get('settings', { type: 'json' }));
}
export async function writeSettings(settings) {
  await store().setJSON('settings', settings);
  return settings;
}

// ---------- записи ----------
const bookingsOf = (data) => (Array.isArray(data && data.bookings) ? data.bookings : []);

export async function readDay(iso) {
  const key = dayKey(iso);
  const r = await store().getWithMetadata(key, { type: 'json' });
  if (!r) return { bookings: [], etag: null, exists: false };
  if (r.etag) return { bookings: bookingsOf(r.data), etag: r.etag, exists: true };
  // Локальный эмулятор Blobs отдаёт ETag только в списке ключей. Берём сначала ETag,
  // потом данные: если запись успела измениться, условная запись не пройдёт и повторится.
  const { blobs } = await store().list({ prefix: key });
  const hit = blobs.find((b) => b.key === key);
  if (!hit) return { bookings: [], etag: null, exists: false };
  const data = await store().get(key, { type: 'json' });
  return { bookings: bookingsOf(data), etag: hit.etag, exists: data !== null };
}

/** Записи по списку дат: { 'YYYY-MM-DD': [...] } */
export async function readDates(dates) {
  const pairs = await Promise.all(dates.map(async (d) => [d, (await readDay(d)).bookings]));
  return Object.fromEntries(pairs);
}

/** Записи за период (только дни, где что-то есть). */
export async function readRange(from, to) {
  const { blobs } = await store().list({ prefix: 'days/' });
  const dates = blobs.map((b) => b.key.slice(5)).filter((d) => d >= from && d <= to);
  return readDates(dates);
}

/**
 * Атомарно меняет записи дня. fn(bookings) возвращает { bookings, value }
 * (или бросает HttpError). При одновременной записи — повтор с актуальными данными.
 */
export async function mutateDay(iso, fn, attempts = 8) {
  for (let i = 0; i < attempts; i += 1) {
    const { bookings, etag, exists } = await readDay(iso);
    const result = await fn(bookings.map((b) => ({ ...b })));
    const opts = exists ? { onlyIfMatch: etag } : { onlyIfNew: true };
    const write = await store().setJSON(dayKey(iso), { bookings: result.bookings }, opts);
    if (write.modified) return result.value;
    await sleep(20 + Math.random() * 80 * (i + 1));
  }
  throw new HttpError(503, 'busy');
}

// ---------- секрет для сессий (создаётся сам при первом входе) ----------
let secretCache = null;
export async function getSecret() {
  if (secretCache) return secretCache;
  let value = await store().get('auth/secret', { type: 'text' });
  if (!value) {
    const fresh = randomBytes(32).toString('hex');
    const w = await store().set('auth/secret', fresh, { onlyIfNew: true });
    value = w.modified ? fresh : await store().get('auth/secret', { type: 'text' });
  }
  secretCache = value;
  return value;
}

// ---------- ограничение частоты (вход, заявки) ----------
const rlKey = (bucket, ip) => `rl/${bucket}/${createHash('sha256').update(ip).digest('hex').slice(0, 24)}`;

/** Бросает 429, если лимит исчерпан; иначе засчитывает попытку. */
export async function rateLimit(bucket, ip, limit, windowSec) {
  const key = rlKey(bucket, ip);
  const now = Date.now();
  const cur = await store().get(key, { type: 'json' });
  const fresh = !cur || cur.reset < now;
  const entry = fresh ? { count: 0, reset: now + windowSec * 1000 } : cur;
  if (entry.count >= limit) {
    throw new HttpError(429, 'too_many_requests', { retryAfter: Math.ceil((entry.reset - now) / 1000) });
  }
  entry.count += 1;
  await store().setJSON(key, entry);
}
export async function checkLimit(bucket, ip, limit) {
  const cur = await store().get(rlKey(bucket, ip), { type: 'json' });
  if (cur && cur.reset > Date.now() && cur.count >= limit) {
    throw new HttpError(429, 'too_many_requests', { retryAfter: Math.ceil((cur.reset - Date.now()) / 1000) });
  }
}
export async function resetLimit(bucket, ip) {
  await store().delete(rlKey(bucket, ip));
}

// ---------- уборка: старые записи и счётчики ----------
export async function cleanup(today) {
  const settings = await readSettings();
  const cutoff = addDays(today, -Math.round(settings.retentionMonths * 30.44));
  let removed = 0;
  const { blobs } = await store().list({ prefix: 'days/' });
  for (const b of blobs) {
    if (b.key.slice(5) < cutoff) {
      await store().delete(b.key);
      removed += 1;
    }
  }
  const rl = await store().list({ prefix: 'rl/' });
  for (const b of rl.blobs) {
    const v = await store().get(b.key, { type: 'json' });
    if (!v || v.reset < Date.now()) await store().delete(b.key);
  }
  return { removedDays: removed, cutoff };
}
