// Тесты API записи и админки:   node --test tests/
// Работают с настоящим клиентом @netlify/blobs и его локальным сервером.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BlobsServer } from '@netlify/blobs/server';
import { setEnvironmentContext } from '@netlify/blobs';

// «Сейчас» в тестах: понедельник 23.11.2026, 10:00 по Таллину (UTC+2)
process.env.SCARLETT_FAKE_NOW = '2026-11-23T08:00:00Z';
process.env.ADMIN_PASSWORD = 'correct-horse-battery';

// --- заглушка Telegram ---
const tgMessages = [];
const tg = createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  res.setHeader('content-type', 'application/json');
  if (req.url.includes('/getUpdates')) {
    res.end(JSON.stringify({ ok: true, result: [{ update_id: 1, message: { chat: { id: 777, type: 'private', first_name: 'Анна' }, text: '/start' } }] }));
  } else {
    tgMessages.push(JSON.parse(body));
    res.end(JSON.stringify({ ok: true }));
  }
});
await new Promise((r) => tg.listen(0, r));
process.env.TELEGRAM_API_BASE = `http://127.0.0.1:${tg.address().port}`;
process.env.TELEGRAM_BOT_TOKEN = 'test:token';

// --- локальный Netlify Blobs ---
const dir = await mkdtemp(join(process.env.SCARLETT_TEST_TMP || tmpdir(), 'scarlett-blobs-'));
const blobs = new BlobsServer({ directory: dir, token: 'local-token' });
const { port } = await blobs.start();
setEnvironmentContext({
  edgeURL: `http://127.0.0.1:${port}`,
  uncachedEdgeURL: `http://127.0.0.1:${port}`,
  siteID: 'test-site',
  token: 'local-token',
});

const { default: handler } = await import('../netlify/functions/api.mjs');
const store = await import('../netlify/lib/store.mjs');

after(async () => {
  await blobs.stop();
  tg.close();
  await rm(dir, { recursive: true, force: true });
});

let cookie = null;
async function call(method, path, { body, auth = true, csrf = true, ip = '10.0.0.1' } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (csrf && method !== 'GET' && path.startsWith('/api/admin')) headers['x-admin'] = '1';
  if (auth && cookie) headers.cookie = cookie;
  const req = new Request(`https://scarlett.test${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const res = await handler(req, { ip });
  const text = await res.text();
  return { status: res.status, data: text ? JSON.parse(text) : null, setCookie: res.headers.get('set-cookie') };
}
const slotsOf = (data, date) => (data.days.find((d) => d.date === date) || { slots: [] }).slots;

const WEEKLY = {
  1: { from: '09:00', to: '19:00' },
  2: { from: '09:00', to: '19:00' },
  3: { from: '09:00', to: '19:00' },
  4: { from: '09:00', to: '19:00' },
  5: { from: '09:00', to: '19:00' },
  6: null,
  0: null,
};

test('до настройки онлайн-запись выключена', async () => {
  const r = await call('GET', '/api/availability?service=man-gel');
  assert.equal(r.status, 200);
  assert.equal(r.data.configured, false);
  const b = await call('POST', '/api/book', { body: { serviceId: 'man-gel', date: '2026-11-24', time: '10:00', name: 'Анна', phone: '+372 5555 1111' } });
  assert.equal(b.status, 503);
});

test('вход: защита и пароль', async () => {
  assert.equal((await call('GET', '/api/admin/me')).data.authenticated, false);
  assert.equal((await call('POST', '/api/admin/login', { body: { password: 'correct-horse-battery' }, csrf: false })).status, 403);
  assert.equal((await call('POST', '/api/admin/login', { body: { password: 'wrong' } })).status, 401);
  const ok = await call('POST', '/api/admin/login', { body: { password: 'correct-horse-battery' } });
  assert.equal(ok.status, 200);
  assert.match(ok.setCookie, /HttpOnly/);
  assert.match(ok.setCookie, /SameSite=Strict/);
  assert.match(ok.setCookie, /Path=\/api\/admin/);
  cookie = ok.setCookie.split(';')[0];
  assert.equal((await call('GET', '/api/admin/me')).data.authenticated, true);
  assert.equal((await call('GET', '/api/admin/me', { auth: false })).data.authenticated, false);
  assert.equal((await call('GET', '/api/admin/settings', { auth: false })).status, 401);
});

test('настройки сохраняются и включают запись', async () => {
  const g = await call('GET', '/api/admin/settings');
  assert.equal(g.status, 200);
  assert.equal(g.data.settings.configured, false);
  assert.equal(g.data.services.length, 19);
  // Длительность по словам мастера: классический маникюр и эстетический педикюр — 1 ч, наращивание — 3 ч, остальное — 2 ч
  const d0 = g.data.settings.durations;
  assert.equal(d0['man-classic'], 60);
  assert.equal(d0['ped-aesthetic'], 60);
  assert.equal(d0['man-extension'], 180);
  const twoHours = Object.keys(d0).filter((id) => !['man-classic', 'ped-aesthetic', 'man-extension'].includes(id));
  assert.equal(twoHours.length, 16);
  assert.ok(twoHours.every((id) => d0[id] === 120), JSON.stringify(d0));
  const durations ={ ...g.data.settings.durations, 'man-gel': 90, 'man-classic': 60, 'ped-aesthetic': 60 };
  const p = await call('PUT', '/api/admin/settings', {
    body: { ...g.data.settings, weekly: WEEKLY, durations, step: 30, buffer: 0, leadHours: 0, horizonDays: 14, lunch: { from: '13:00', to: '14:00' } },
  });
  assert.equal(p.status, 200);
  assert.equal(p.data.settings.configured, true);
  assert.equal(p.data.settings.durations['man-gel'], 90);
});

test('свободное время: часы, обед, выходные, «не раньше чем сейчас»', async () => {
  const r = await call('GET', '/api/availability?service=man-gel');
  assert.equal(r.data.configured, true);
  assert.equal(r.data.today, '2026-11-23');
  assert.equal(r.data.days.length, 15);
  const today = slotsOf(r.data, '2026-11-23');
  assert.equal(today[0], '10:00', 'сегодня — не раньше текущего времени');
  const tue = slotsOf(r.data, '2026-11-24');
  assert.equal(tue[0], '09:00');
  assert.ok(tue.includes('11:30') && !tue.includes('12:00') && !tue.includes('13:00'), 'обед 13–14 исключён для 90-минутной услуги');
  assert.equal(tue[tue.length - 1], '17:30', 'последний старт — чтобы закончить к 19:00');
  assert.deepEqual(slotsOf(r.data, '2026-11-28'), [], 'суббота — выходной');
  assert.equal((await call('GET', '/api/availability?service=nope')).status, 400);
});

let firstBooking;
test('заявка: проверка полей, запись, занятое время', async () => {
  const bad = await call('POST', '/api/book', { body: { serviceId: 'man-gel', date: '2026-11-24', time: '10:00', name: 'А', phone: '12' } });
  assert.equal(bad.status, 400);
  assert.deepEqual(bad.data.fields, ['name', 'phone']);

  const ok = await call('POST', '/api/book', { body: { serviceId: 'man-gel', date: '2026-11-24', time: '10:00', name: 'Анна', phone: '+372 5555 1111', comment: 'снять старое покрытие', lang: 'ru' } });
  assert.equal(ok.status, 201);
  assert.deepEqual(ok.data.booking, { date: '2026-11-24', start: '10:00', serviceId: 'man-gel' });

  const same = await call('POST', '/api/book', { body: { serviceId: 'man-classic', date: '2026-11-24', time: '10:00', name: 'Ира', phone: '+372 5555 2222' } });
  assert.equal(same.status, 409);
  assert.equal(same.data.error, 'slot_taken');
  const inside = await call('POST', '/api/book', { body: { serviceId: 'man-classic', date: '2026-11-24', time: '11:00', name: 'Ира', phone: '+372 5555 2222' } });
  assert.equal(inside.status, 409, 'время внутри чужой записи (10:00–11:30) занято');

  const r = await call('GET', '/api/availability?service=man-classic');
  const tue = slotsOf(r.data, '2026-11-24');
  assert.ok(!tue.includes('10:00') && !tue.includes('11:00') && tue.includes('11:30') && tue.includes('09:00'));

  const list = await call('GET', '/api/admin/bookings?from=2026-11-23&to=2026-12-07');
  firstBooking = list.data.days['2026-11-24'][0];
  assert.equal(firstBooking.status, 'new');
  assert.equal(firstBooking.end, '11:30');
  assert.equal(firstBooking.service, 'Маникюр + гель-лак');
  assert.equal(firstBooking.price, '24 €');
  assert.equal(firstBooking.comment, 'снять старое покрытие');
});

test('ловушка для ботов: ответ «ок», но заявка не сохраняется', async () => {
  const r = await call('POST', '/api/book', { body: { hp: 'spam', serviceId: 'man-gel', date: '2026-11-25', time: '10:00', name: 'Bot', phone: '+372 5555 9999' } });
  assert.equal(r.status, 201);
  const list = await call('GET', '/api/admin/bookings?from=2026-11-25&to=2026-11-25');
  assert.deepEqual(list.data.days, {});
});

test('Telegram: подключение чата и уведомление о новой заявке', async () => {
  const c = await call('POST', '/api/admin/telegram/connect');
  assert.equal(c.status, 200);
  assert.equal(c.data.chat.name, 'Анна');
  tgMessages.length = 0;
  const b = await call('POST', '/api/book', { body: { serviceId: 'ped-aesthetic', date: '2026-11-26', time: '15:00', name: 'Mari', phone: '+372 5000 0000', lang: 'et' } });
  assert.equal(b.status, 201);
  assert.equal(tgMessages.length, 1);
  assert.equal(tgMessages[0].chat_id, '777');
  assert.match(tgMessages[0].text, /Новая заявка/);
  assert.match(tgMessages[0].text, /Эстетический педикюр — 25 €/);
  assert.match(tgMessages[0].text, /15:00–16:00/);
  assert.match(tgMessages[0].text, /https:\/\/scarlett\.test\/admin\//);
});

test('админка: подтвердить, перенести, отменить, удалить', async () => {
  const base = `/api/admin/bookings/2026-11-24/${firstBooking.id}`;
  const conf = await call('PATCH', base, { body: { status: 'confirmed' } });
  assert.equal(conf.status, 200);
  assert.equal(conf.data.booking.status, 'confirmed');

  const moved = await call('PATCH', base, { body: { date: '2026-11-25', start: '14:00' } });
  assert.equal(moved.status, 200);
  assert.equal(moved.data.booking.end, '15:30');
  const range = await call('GET', '/api/admin/bookings?from=2026-11-24&to=2026-11-25');
  assert.equal(range.data.days['2026-11-24'].length, 0);
  assert.equal(range.data.days['2026-11-25'][0].id, firstBooking.id);

  const avail = await call('GET', '/api/availability?service=man-classic');
  assert.ok(slotsOf(avail.data, '2026-11-24').includes('10:00'), 'старое время освободилось');
  assert.ok(!slotsOf(avail.data, '2026-11-25').includes('14:00'), 'новое время занято');

  const nb = `/api/admin/bookings/2026-11-25/${firstBooking.id}`;
  const cancel = await call('PATCH', nb, { body: { status: 'cancelled' } });
  assert.equal(cancel.data.booking.status, 'cancelled');
  const avail2 = await call('GET', '/api/availability?service=man-classic');
  assert.ok(slotsOf(avail2.data, '2026-11-25').includes('14:00'), 'отменённая запись не занимает время');

  assert.equal((await call('DELETE', nb)).status, 200);
  assert.equal((await call('DELETE', nb)).status, 404);
});

test('админка: запись вручную, «занято», пересечения', async () => {
  const blk = await call('POST', '/api/admin/bookings', { body: { kind: 'block', date: '2026-11-27', start: '09:00', duration: 180, title: 'Личное' } });
  assert.equal(blk.status, 201);
  const avail = await call('GET', '/api/availability?service=man-classic');
  const fri = slotsOf(avail.data, '2026-11-27');
  assert.ok(!fri.includes('09:00') && !fri.includes('11:30') && fri.includes('12:00'));

  const clash = await call('POST', '/api/admin/bookings', { body: { kind: 'booking', serviceId: 'man-classic', date: '2026-11-27', start: '10:00', name: 'Телефонная клиентка' } });
  assert.equal(clash.status, 409);
  assert.equal(clash.data.error, 'overlap');
  assert.equal(clash.data.with[0].name, 'Личное');
  const forced = await call('POST', '/api/admin/bookings', { body: { kind: 'booking', serviceId: 'man-classic', date: '2026-11-27', start: '10:00', name: 'Телефонная клиентка', force: true } });
  assert.equal(forced.status, 201);
  assert.equal(forced.data.booking.status, 'confirmed');
  assert.equal(forced.data.booking.source, 'admin');

  const noName = await call('POST', '/api/admin/bookings', { body: { kind: 'booking', serviceId: 'man-classic', date: '2026-11-27', start: '16:00' } });
  assert.equal(noName.status, 400);

  const slots = await call('GET', '/api/admin/slots?date=2026-11-27&service=man-classic');
  assert.equal(slots.status, 200);
  assert.ok(slots.data.slots.includes('12:00') && !slots.data.slots.includes('10:00'));
});

test('особый день и перерыв между клиентами', async () => {
  const g = await call('GET', '/api/admin/settings');
  await call('PUT', '/api/admin/settings', { body: { ...g.data.settings, buffer: 30, special: { '2026-11-30': null, '2026-12-01': { from: '12:00', to: '16:00' } } } });
  const r = await call('GET', '/api/availability?service=man-classic');
  assert.deepEqual(slotsOf(r.data, '2026-11-30'), [], 'особый выходной');
  assert.equal(slotsOf(r.data, '2026-12-01')[0], '12:00');
  const thu = slotsOf(r.data, '2026-11-26'); // запись 15:00–16:00 + буфер 30 мин
  assert.ok(!thu.includes('14:00') && !thu.includes('16:00') && thu.includes('16:30') && thu.includes('13:30') === false);
});

test('без заголовка X-Admin менять данные нельзя', async () => {
  const r = await call('PUT', '/api/admin/settings', { body: {}, csrf: false });
  assert.equal(r.status, 403);
});

test('смена пароля завершает старые сессии', async () => {
  process.env.ADMIN_PASSWORD = 'another-strong-password';
  assert.equal((await call('GET', '/api/admin/me')).data.authenticated, false);
  process.env.ADMIN_PASSWORD = 'correct-horse-battery';
  assert.equal((await call('GET', '/api/admin/me')).data.authenticated, true);
});

test('вход: блокировка после 10 неверных попыток', async () => {
  for (let i = 0; i < 10; i += 1) {
    assert.equal((await call('POST', '/api/admin/login', { body: { password: 'nope' }, ip: '10.9.9.9' })).status, 401);
  }
  const locked = await call('POST', '/api/admin/login', { body: { password: 'correct-horse-battery' }, ip: '10.9.9.9' });
  assert.equal(locked.status, 429);
  assert.ok(locked.data.retryAfter > 0);
  assert.equal((await call('POST', '/api/admin/login', { body: { password: 'correct-horse-battery' }, ip: '10.1.1.1' })).status, 200);
});

test('уборка удаляет записи старше срока хранения', async () => {
  await store.mutateDay('2025-01-10', (list) => ({ bookings: [...list, { id: 'aaaaaaaaaa', kind: 'block', status: 'confirmed', start: '09:00', end: '10:00' }], value: null }));
  const res = await store.cleanup('2026-11-23');
  assert.equal(res.removedDays, 1);
  const r = await call('GET', '/api/admin/bookings?from=2025-01-01&to=2025-02-01');
  assert.deepEqual(r.data.days, {});
});

// --- гонка: одновременные заявки на одно время (хранилище с честными ETag) ---
class FakeStore {
  constructor() { this.data = new Map(); }
  static etag(v) { return createHash('sha1').update(v).digest('hex'); }
  async pause() { await new Promise((r) => setTimeout(r, Math.random() * 15)); }
  async get(key, { type } = {}) {
    await this.pause();
    const v = this.data.get(key);
    if (v === undefined) return null;
    return type === 'json' ? JSON.parse(v) : v;
  }
  async getWithMetadata(key, { type } = {}) {
    await this.pause();
    const v = this.data.get(key);
    if (v === undefined) return null;
    return { data: type === 'json' ? JSON.parse(v) : v, etag: FakeStore.etag(v), metadata: {} };
  }
  async set(key, value, opts = {}) {
    await this.pause();
    const cur = this.data.get(key);
    if (opts.onlyIfNew && cur !== undefined) return { modified: false };
    if (opts.onlyIfMatch && (cur === undefined || FakeStore.etag(cur) !== opts.onlyIfMatch)) return { modified: false };
    this.data.set(key, value);
    return { modified: true, etag: FakeStore.etag(value) };
  }
  async setJSON(key, value, opts) { return this.set(key, JSON.stringify(value), opts); }
  async delete(key) { this.data.delete(key); }
  async list({ prefix = '' } = {}) {
    return { blobs: [...this.data.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key, etag: '' })), directories: [] };
  }
}

test('гонка: 8 одновременных заявок на одно время — успешна ровно одна', async () => {
  const fake = new FakeStore();
  fake.data.set('settings', JSON.stringify({ configured: true, weekly: WEEKLY, leadHours: 0, step: 30 }));
  store.setStoreFactory(() => fake);
  try {
    const results = await Promise.all(Array.from({ length: 8 }, (_, i) => call('POST', '/api/book', {
      body: { serviceId: 'man-classic', date: '2026-11-24', time: '12:00', name: `Клиент ${i}`, phone: `+372 5000 00${10 + i}` },
      ip: `10.2.0.${i}`,
    })));
    const codes = results.map((r) => r.status).sort();
    assert.deepEqual(codes, [201, 409, 409, 409, 409, 409, 409, 409]);
    const day = JSON.parse(fake.data.get('days/2026-11-24'));
    assert.equal(day.bookings.length, 1);
  } finally {
    store.setStoreFactory(() => { throw new Error('store reset'); });
  }
});
