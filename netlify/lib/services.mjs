// Услуги берём из того же файла, что и сайт: прайс всегда один.
import { prices } from '../../src/content.mjs';

const priceText = (p) => (Array.isArray(p) ? `${p[0]}–${p[1]} €` : `${p} €`);

export const SERVICES = prices.flatMap((cat) => cat.items.map((i) => ({
  id: i.id,
  category: cat.id,
  categoryName: cat.title,
  name: i.name,
  full: {
    ru: (i.full && i.full.ru) || i.name.ru,
    et: (i.full && i.full.et) || i.name.et,
  },
  price: priceText(i.price),
  duration: Number(i.duration) || 60, // мин, по умолчанию для записи
})));

export const SERVICE_BY_ID = Object.fromEntries(SERVICES.map((s) => [s.id, s]));
