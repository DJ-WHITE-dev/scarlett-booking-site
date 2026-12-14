// Расписание мастера и расчёт свободного времени. Чистые функции — без хранилища.
import { SERVICES } from './services.mjs';
import { isHHMM, isISODate, toMin, toHHMM, weekday, addDays, absMinute, daysBetween } from './time.mjs';

export const WEEKDAYS = ['1', '2', '3', '4', '5', '6', '0']; // Пн…Вс (getUTCDay)

export function defaultSettings() {
  return {
    configured: false, // пока мастер не сохранит настройки, онлайн-запись на сайте выключена
    weekly: Object.fromEntries(WEEKDAYS.map((d) => [d, null])), // { from, to } или null — выходной
    lunch: null, // { from, to } — общий перерыв, или null
    special: {}, // 'YYYY-MM-DD': null (выходной) | { from, to } (другие часы)
    durations: Object.fromEntries(SERVICES.map((s) => [s.id, s.duration])), // из src/content.mjs

    step: 30, // шаг начала записи, мин
    buffer: 0, // перерыв между клиентами, мин
    leadHours: 2, // записаться можно не позднее чем за N часов
    horizonDays: 30, // на сколько дней вперёд открыта запись
    retentionMonths: 12, // сколько хранить прошедшие записи
    telegramChatId: null,
  };
}

const interval = (v) => (v && isHHMM(v.from) && isHHMM(v.to) && toMin(v.from) < toMin(v.to)
  ? { from: v.from, to: v.to } : null);
const pick = (v, allowed, fallback) => (allowed.includes(Number(v)) ? Number(v) : fallback);

/** Приводит сохранённые/присланные настройки к безопасному виду. */
export function normalizeSettings(raw) {
  const d = defaultSettings();
  const s = raw && typeof raw === 'object' ? raw : {};
  const out = { ...d };
  out.configured = s.configured === true;
  out.weekly = Object.fromEntries(WEEKDAYS.map((k) => [k, interval(s.weekly && s.weekly[k])]));
  out.lunch = interval(s.lunch);
  out.special = {};
  if (s.special && typeof s.special === 'object') {
    for (const [date, v] of Object.entries(s.special)) {
      if (isISODate(date)) out.special[date] = v === null ? null : interval(v);
    }
  }
  out.durations = { ...d.durations };
  if (s.durations && typeof s.durations === 'object') {
    for (const svc of SERVICES) {
      const m = Math.round(Number(s.durations[svc.id]));
      if (Number.isFinite(m) && m >= 5 && m <= 600) out.durations[svc.id] = m;
    }
  }
  out.step = pick(s.step, [10, 15, 20, 30, 45, 60], d.step);
  out.buffer = pick(s.buffer, [0, 5, 10, 15, 20, 30, 45, 60], d.buffer);
  out.leadHours = pick(s.leadHours, [0, 1, 2, 3, 4, 6, 12, 24, 48], d.leadHours);
  out.horizonDays = pick(s.horizonDays, [7, 14, 21, 30, 45, 60, 90], d.horizonDays);
  out.retentionMonths = pick(s.retentionMonths, [3, 6, 12, 24, 36], d.retentionMonths);
  out.telegramChatId = typeof s.telegramChatId === 'string' || typeof s.telegramChatId === 'number'
    ? String(s.telegramChatId) : null;
  return out;
}

/** Рабочие часы на дату: особый день важнее недельного графика. */
export function dayHours(settings, iso) {
  if (Object.prototype.hasOwnProperty.call(settings.special, iso)) return settings.special[iso];
  return settings.weekly[String(weekday(iso))] || null;
}

/** Занимает ли запись время (новые, подтверждённые и «занято»). */
export const isActive = (b) => b.kind === 'block' || b.status === 'new' || b.status === 'confirmed';

/**
 * Свободные времена начала на день.
 * @param {object} o
 * @param {object} o.settings нормализованные настройки
 * @param {string} o.date 'YYYY-MM-DD'
 * @param {number} o.duration длительность, мин
 * @param {Array}  o.bookings записи этого дня
 * @param {{date:string,minutes:number}} o.now текущее время салона
 * @param {string} [o.ignoreId] не учитывать запись (при переносе)
 * @param {boolean} [o.ignoreLead] не учитывать «за N часов» (для мастера)
 */
export function freeSlots({ settings, date, duration, bookings, now, ignoreId, ignoreLead = false }) {
  const hours = dayHours(settings, date);
  if (!hours || !duration) return [];
  const open = toMin(hours.from);
  const close = toMin(hours.to);
  // Перерыв между клиентами (buffer) нужен только рядом с другими клиентами,
  // а не перед обедом или «занятым» временем мастера.
  const buffer = settings.buffer || 0;
  const busy = bookings
    .filter((b) => isActive(b) && b.id !== ignoreId)
    .map((b) => [toMin(b.start), toMin(b.end), b.kind === 'booking' ? buffer : 0]);
  if (settings.lunch) busy.push([toMin(settings.lunch.from), toMin(settings.lunch.to), 0]);
  const earliest = ignoreLead ? absMinute(now.date, now.minutes) : absMinute(now.date, now.minutes) + settings.leadHours * 60;
  const out = [];
  for (let start = open; start + duration <= close; start += settings.step) {
    const end = start + duration;
    if (absMinute(date, start) < earliest) continue;
    const clash = busy.some(([bs, be, gap]) => start < be + gap && end + gap > bs);
    if (!clash) out.push(toHHMM(start));
  }
  return out;
}

/** Даты, открытые для записи клиентами: сегодня … сегодня + horizonDays. */
export function bookableDates(settings, now) {
  const dates = [];
  for (let i = 0; i <= settings.horizonDays; i += 1) dates.push(addDays(now.date, i));
  return dates;
}

export const inHorizon = (settings, now, iso) => {
  const diff = daysBetween(now.date, iso);
  return diff >= 0 && diff <= settings.horizonDays;
};
