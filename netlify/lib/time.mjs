// Время салона: всё считаем по Таллину (Europe/Tallinn), даты — строки 'YYYY-MM-DD',
// время — 'HH:MM'. Серверные функции работают в UTC, поэтому «сейчас» берём через Intl.
export const TZ = 'Europe/Tallinn';

const partsFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Текущие дата и минуты от полуночи в Таллине (SCARLETT_FAKE_NOW — только для тестов). */
export function nowInSalon(at) {
  const when = at || (process.env.SCARLETT_FAKE_NOW ? new Date(process.env.SCARLETT_FAKE_NOW) : new Date());
  const p = Object.fromEntries(partsFmt.formatToParts(when).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

export const isISODate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));
export const isHHMM = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
export const toMin = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
export const toHHMM = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

const dayNumber = (iso) => Math.round(Date.parse(iso + 'T00:00:00Z') / 86400000);
export const daysBetween = (a, b) => dayNumber(b) - dayNumber(a);
export function addDays(iso, n) {
  const d = new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000);
  return d.toISOString().slice(0, 10);
}
/** 0 — воскресенье … 6 — суббота */
export const weekday = (iso) => new Date(iso + 'T00:00:00Z').getUTCDay();
/** Абсолютная минута (для сравнения «не раньше чем через N часов»). */
export const absMinute = (iso, minutes) => dayNumber(iso) * 1440 + minutes;
