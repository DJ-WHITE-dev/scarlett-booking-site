// =============================================================================
//  API сайта Scarlett (Netlify Functions).
//  Публично:  GET  /api/availability?service=ID   свободные дни и время
//             POST /api/book                       новая заявка
//  Админка:   /api/admin/*  — только после входа (cookie), запись — с заголовком X-Admin: 1
// =============================================================================
import { randomBytes } from 'node:crypto';
import { SERVICES, SERVICE_BY_ID } from '../lib/services.mjs';
import { freeSlots, isActive, inHorizon, bookableDates, dayHours, normalizeSettings } from '../lib/schedule.mjs';
import { nowInSalon, isISODate, isHHMM, toMin, toHHMM, addDays, daysBetween } from '../lib/time.mjs';
import * as db from '../lib/store.mjs';
import * as auth from '../lib/auth.mjs';
import { sendTelegram, findChat, telegramToken } from '../lib/telegram.mjs';
import { HttpError, json, readJson, clientIp } from '../lib/http.mjs';

export const config = { path: '/api/*' };

const STATUSES = ['new', 'confirmed', 'cancelled'];
const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const cleanText = (v, max) => String(v ?? '').replace(/\r\n?/g, '\n')
  .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, max);
const digits = (v) => String(v ?? '').replace(/\D/g, '');
const newId = () => randomBytes(5).toString('hex');
const endOf = (start, duration) => toHHMM(Math.min(toMin(start) + duration, 24 * 60 - 1));
const dateFmt = new Intl.DateTimeFormat('ru-RU', { weekday: 'short', day: 'numeric', month: 'long', timeZone: 'UTC' });
const humanDate = (iso) => dateFmt.format(new Date(`${iso}T00:00:00Z`));

export default async function handler(req, context) {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, '');
  try {
    if (path === '/api/status' && req.method === 'GET') {
      return json(200, { configured: (await db.readSettings()).configured });
    }
    if (path === '/api/availability' && req.method === 'GET') return await availability(url);
    if (path === '/api/book' && req.method === 'POST') return await book(req, context, url);
    if (path === '/api/admin' || path.startsWith('/api/admin/')) return await admin(req, context, url, path);
    throw new HttpError(404, 'not_found');
  } catch (err) {
    if (err instanceof HttpError) {
      const headers = err.extra && err.extra.retryAfter ? { 'retry-after': String(err.extra.retryAfter) } : {};
      return json(err.status, { error: err.code, ...err.extra }, headers);
    }
    console.error(err);
    return json(500, { error: 'server_error' });
  }
}

// ----------------------------------------------------------------- публичное
async function availability(url) {
  const svc = SERVICE_BY_ID[url.searchParams.get('service')];
  if (!svc) throw new HttpError(400, 'bad_service');
  const settings = await db.readSettings();
  if (!settings.configured) return json(200, { configured: false, days: [] });
  const now = nowInSalon();
  const dates = bookableDates(settings, now);
  const byDay = await db.readDates(dates.filter((d) => dayHours(settings, d)));
  const duration = settings.durations[svc.id];
  const days = dates.map((date) => ({
    date,
    slots: byDay[date] ? freeSlots({ settings, date, duration, bookings: byDay[date], now }) : [],
  }));
  return json(200, { configured: true, today: now.date, days });
}

async function book(req, context, url) {
  const ip = clientIp(req, context);
  const body = await readJson(req, 4000);
  await db.rateLimit('book', ip, 10, 3600);
  if (body.hp) return json(201, { ok: true }); // ловушка для ботов: человек это поле не видит

  const svc = SERVICE_BY_ID[body.serviceId];
  const lang = body.lang === 'et' ? 'et' : 'ru';
  const name = clean(body.name, 80);
  const phone = clean(body.phone, 25);
  const comment = cleanText(body.comment, 600);
  const pd = digits(phone);
  const fields = [];
  if (!svc) fields.push('service');
  if (!isISODate(body.date)) fields.push('date');
  if (!isHHMM(body.time)) fields.push('time');
  if (name.length < 2) fields.push('name');
  if (pd.length < 7 || pd.length > 15) fields.push('phone');
  if (fields.length) throw new HttpError(400, 'validation', { fields });

  const settings = await db.readSettings();
  if (!settings.configured) throw new HttpError(503, 'not_configured');
  const now = nowInSalon();
  if (!inHorizon(settings, now, body.date)) throw new HttpError(409, 'slot_taken');
  const duration = settings.durations[svc.id];

  const booking = await db.mutateDay(body.date, (bookings) => {
    const slots = freeSlots({ settings, date: body.date, duration, bookings, now });
    if (!slots.includes(body.time)) throw new HttpError(409, 'slot_taken');
    const samePhone = bookings.filter((b) => b.kind === 'booking' && isActive(b) && digits(b.phone) === pd).length;
    if (samePhone >= 2) throw new HttpError(409, 'too_many');
    const b = makeBooking({
      kind: 'booking', status: 'new', date: body.date, start: body.time, duration, svc, name, phone, comment, lang, source: 'site',
    });
    return { bookings: [...bookings, b], value: b };
  });

  if (settings.telegramChatId) await sendTelegram(settings.telegramChatId, telegramText(booking, url.origin));
  return json(201, { ok: true, booking: { date: booking.date, start: booking.start, serviceId: svc.id } });
}

function makeBooking({ kind, status, date, start, duration, svc, name = '', phone = '', comment = '', note = '', title = '', lang = 'ru', source }) {
  const at = new Date().toISOString();
  return {
    id: newId(),
    kind,
    status,
    date,
    start,
    end: endOf(start, duration),
    duration,
    serviceId: svc ? svc.id : null,
    service: svc ? svc.full.ru : null,
    price: svc ? svc.price : null,
    name,
    phone,
    comment,
    note,
    title,
    lang,
    source,
    createdAt: at,
    updatedAt: at,
  };
}

function telegramText(b, origin) {
  const lines = [
    '🆕 Новая заявка с сайта',
    `📅 ${humanDate(b.date)} · ${b.start}–${b.end}`,
    `💅 ${b.service} — ${b.price}`,
    `👤 ${b.name} · ${b.phone}`,
  ];
  if (b.comment) lines.push(`💬 ${b.comment}`);
  if (b.lang === 'et') lines.push('🇪🇪 клиент оформил заявку на эстонском');
  lines.push('', `Подтвердить: ${origin}/admin/`);
  return lines.join('\n');
}

// -------------------------------------------------------------------- админка
async function admin(req, context, url, path) {
  const { method } = req;
  // Защита от подделки запросов: менять данные можно только из нашего JS
  if (method !== 'GET' && req.headers.get('x-admin') !== '1') throw new HttpError(403, 'forbidden');
  if (path === '/api/admin/login' && method === 'POST') return login(req, context);
  if (path === '/api/admin/logout' && method === 'POST') return json(200, { ok: true }, { 'set-cookie': auth.clearCookie() });
  // Проверка «вошла ли мастер» — без ошибки 401, чтобы не сорить в консоли браузера
  if (path === '/api/admin/me' && method === 'GET') {
    return json(200, { authenticated: await auth.verifySession(auth.readCookie(req)) });
  }
  if (!(await auth.verifySession(auth.readCookie(req)))) throw new HttpError(401, 'unauthorized');
  if (path === '/api/admin/settings') {
    if (method === 'GET') return json(200, await settingsPayload());
    if (method === 'PUT') return saveSettings(req);
  }
  if (path === '/api/admin/bookings') {
    if (method === 'GET') return listBookings(url);
    if (method === 'POST') return createBooking(req);
  }
  const m = path.match(/^\/api\/admin\/bookings\/(\d{4}-\d{2}-\d{2})\/([a-f0-9]{10})$/);
  if (m) {
    if (method === 'PATCH') return updateBooking(req, m[1], m[2]);
    if (method === 'DELETE') return deleteBooking(m[1], m[2]);
  }
  if (path === '/api/admin/slots' && method === 'GET') return adminSlots(url);
  if (path === '/api/admin/telegram/connect' && method === 'POST') return telegramConnect(url);
  if (path === '/api/admin/telegram/test' && method === 'POST') return telegramTest();
  throw new HttpError(404, 'not_found');
}

async function login(req, context) {
  if (!auth.passwordConfigured()) throw new HttpError(503, 'password_not_set');
  const ip = clientIp(req, context);
  await db.checkLimit('login', ip, 10);
  const body = await readJson(req, 2000);
  if (!auth.passwordMatches(body.password)) {
    await db.rateLimit('login', ip, 10, 15 * 60).catch(() => {});
    await new Promise((r) => setTimeout(r, 300));
    throw new HttpError(401, 'wrong_password');
  }
  await db.resetLimit('login', ip);
  return json(200, { ok: true }, { 'set-cookie': auth.sessionCookie(await auth.issueSession()) });
}

async function settingsPayload() {
  const settings = await db.readSettings();
  return {
    settings,
    services: SERVICES,
    telegram: { tokenSet: Boolean(telegramToken()), chatConnected: Boolean(settings.telegramChatId) },
    now: nowInSalon(),
  };
}

async function saveSettings(req) {
  const body = await readJson(req, 30000);
  const current = await db.readSettings();
  const next = normalizeSettings({
    ...body,
    configured: true,
    telegramChatId: body.telegramDisconnect === true ? null : current.telegramChatId,
  });
  const yesterday = addDays(nowInSalon().date, -1);
  for (const d of Object.keys(next.special)) if (d < yesterday) delete next.special[d];
  await db.writeSettings(next);
  return json(200, await settingsPayload());
}

async function listBookings(url) {
  const from = url.searchParams.get('from');
  const to = url.searchParams.get('to');
  if (!isISODate(from) || !isISODate(to) || daysBetween(from, to) < 0 || daysBetween(from, to) > 120) {
    throw new HttpError(400, 'bad_range');
  }
  return json(200, { days: await db.readRange(from, to) });
}

/** Проверяет и собирает поля записи (новой или изменённой). */
function draftFrom(body, existing, settings) {
  const kind = existing ? existing.kind : (body.kind === 'block' ? 'block' : 'booking');
  const val = (k, fallback) => (body[k] !== undefined ? body[k] : fallback);
  const date = val('date', existing && existing.date);
  const start = val('start', existing && existing.start);
  const serviceId = kind === 'booking' ? val('serviceId', existing && existing.serviceId) : null;
  const svc = serviceId ? SERVICE_BY_ID[serviceId] : null;
  let duration = Number(val('duration', existing ? existing.duration : (svc ? settings.durations[svc.id] : 60)));
  if (existing && svc && body.serviceId && body.serviceId !== existing.serviceId && body.duration === undefined) {
    duration = settings.durations[svc.id];
  }
  duration = Math.round(duration);
  const status = kind === 'block' ? 'confirmed' : val('status', existing ? existing.status : 'confirmed');
  const name = kind === 'block' ? '' : clean(val('name', existing && existing.name), 80);
  const phone = kind === 'block' ? '' : clean(val('phone', existing && existing.phone), 25);

  const fields = [];
  if (!isISODate(date)) fields.push('date');
  if (!isHHMM(start)) fields.push('start');
  if (kind === 'booking' && !svc) fields.push('service');
  if (!Number.isFinite(duration) || duration < 5 || duration > 600) fields.push('duration');
  if (kind === 'booking' && !name && !phone) fields.push('name');
  if (!STATUSES.includes(status)) fields.push('status');
  if (fields.length) throw new HttpError(400, 'validation', { fields });

  return {
    kind,
    status,
    date,
    start,
    duration,
    svc,
    name,
    phone,
    comment: cleanText(val('comment', existing && existing.comment), 600),
    note: cleanText(val('note', existing && existing.note), 600),
    title: kind === 'block' ? clean(val('title', existing && existing.title) || 'Занято', 60) : '',
    lang: existing ? existing.lang : (body.lang === 'et' ? 'et' : 'ru'),
  };
}

function checkOverlap(bookings, draft, ignoreId, force) {
  if (force || draft.status === 'cancelled') return;
  const s = toMin(draft.start);
  const e = s + draft.duration;
  const clash = bookings.filter((b) => b.id !== ignoreId && isActive(b) && s < toMin(b.end) && e > toMin(b.start));
  if (clash.length) {
    throw new HttpError(409, 'overlap', {
      with: clash.map((b) => ({ id: b.id, start: b.start, end: b.end, name: b.name || b.title })),
    });
  }
}

async function createBooking(req) {
  const body = await readJson(req, 6000);
  const settings = await db.readSettings();
  const draft = draftFrom(body, null, settings);
  const booking = await db.mutateDay(draft.date, (bookings) => {
    checkOverlap(bookings, draft, null, body.force === true);
    const b = makeBooking({ ...draft, source: 'admin' });
    return { bookings: [...bookings, b], value: b };
  });
  return json(201, { booking });
}

async function updateBooking(req, date, id) {
  const body = await readJson(req, 6000);
  const settings = await db.readSettings();
  const { bookings } = await db.readDay(date);
  const existing = bookings.find((b) => b.id === id);
  if (!existing) throw new HttpError(404, 'not_found');
  const draft = draftFrom(body, existing, settings);
  const force = body.force === true;
  const apply = (b) => ({
    ...b,
    status: draft.status,
    date: draft.date,
    start: draft.start,
    duration: draft.duration,
    end: endOf(draft.start, draft.duration),
    serviceId: draft.svc ? draft.svc.id : null,
    service: draft.svc ? draft.svc.full.ru : null,
    price: draft.svc ? draft.svc.price : null,
    name: draft.name,
    phone: draft.phone,
    comment: draft.comment,
    note: draft.note,
    title: draft.title,
    updatedAt: new Date().toISOString(),
  });

  if (draft.date === date) {
    const updated = await db.mutateDay(date, (list) => {
      const i = list.findIndex((b) => b.id === id);
      if (i < 0) throw new HttpError(404, 'not_found');
      checkOverlap(list, draft, id, force);
      list[i] = apply(list[i]);
      return { bookings: list, value: list[i] };
    });
    return json(200, { booking: updated });
  }
  // Перенос на другой день: сначала занимаем новое время, потом убираем из старого дня
  const moved = apply(existing);
  await db.mutateDay(draft.date, (list) => {
    checkOverlap(list, draft, id, force);
    return { bookings: [...list.filter((b) => b.id !== id), moved], value: moved };
  });
  await db.mutateDay(date, (list) => ({ bookings: list.filter((b) => b.id !== id), value: null }));
  return json(200, { booking: moved });
}

async function deleteBooking(date, id) {
  await db.mutateDay(date, (list) => {
    if (!list.some((b) => b.id === id)) throw new HttpError(404, 'not_found');
    return { bookings: list.filter((b) => b.id !== id), value: null };
  });
  return json(200, { ok: true });
}

async function adminSlots(url) {
  const date = url.searchParams.get('date');
  if (!isISODate(date)) throw new HttpError(400, 'bad_date');
  const settings = await db.readSettings();
  const svc = SERVICE_BY_ID[url.searchParams.get('service')];
  const duration = Math.round(Number(url.searchParams.get('duration'))) || (svc ? settings.durations[svc.id] : 60);
  const { bookings } = await db.readDay(date);
  const slots = freeSlots({
    settings, date, duration, bookings, now: nowInSalon(), ignoreId: url.searchParams.get('exclude') || undefined, ignoreLead: true,
  });
  return json(200, { date, duration, hours: dayHours(settings, date), slots });
}

async function telegramConnect(url) {
  if (!telegramToken()) throw new HttpError(400, 'telegram_token_missing');
  const chat = await findChat();
  if (!chat) throw new HttpError(404, 'telegram_no_chat');
  const settings = await db.readSettings();
  settings.telegramChatId = String(chat.id);
  await db.writeSettings(settings);
  await sendTelegram(settings.telegramChatId, `✅ Уведомления о заявках с сайта подключены.\n${url.origin}/admin/`);
  const name = [chat.first_name, chat.last_name].filter(Boolean).join(' ') || chat.username || '';
  return json(200, { ok: true, chat: { name } });
}

async function telegramTest() {
  const settings = await db.readSettings();
  return json(200, await sendTelegram(settings.telegramChatId, '🔔 Тестовое сообщение из админки Scarlett'));
}
