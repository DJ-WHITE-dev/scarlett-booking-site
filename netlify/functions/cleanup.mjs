// Ежедневная уборка: удаляет прошедшие записи старше срока хранения из настроек
// (по умолчанию 12 месяцев) и устаревшие счётчики попыток входа.
import { cleanup } from '../lib/store.mjs';
import { nowInSalon } from '../lib/time.mjs';

export default async () => {
  const result = await cleanup(nowInSalon().date);
  console.log('cleanup', result);
  return new Response(JSON.stringify(result), { headers: { 'content-type': 'application/json' } });
};

export const config = { schedule: '@daily' };
