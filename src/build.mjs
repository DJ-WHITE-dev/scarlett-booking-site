// =============================================================================
//  Сборка сайта Scarlett:   node src/build.mjs
//  Берёт тексты и цены из src/content.mjs и записывает готовые HTML-страницы,
//  sitemap.xml, robots.txt и site.webmanifest в папку site/ (её и выкладываем).
//  Нужен только Node.js 18+ — никаких пакетов устанавливать не надо.
// =============================================================================
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { site, prices, t } from './content.mjs';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'site');

const PAGES = {
  ru: { home: '', prices: 'ceny/' },
  et: { home: 'et/', prices: 'et/hinnad/' },
};
const OTHER = { ru: 'et', et: 'ru' };
const LANG_NAMES = { ru: 'русский', et: 'eesti keel' };
const FONTS = {
  ru: ['manrope-var-cyrillic', 'manrope-var-latin', 'cormorant-garamond-600-cyrillic', 'cormorant-garamond-600-latin'],
  et: ['manrope-var-latin', 'cormorant-garamond-600-latin'],
};

// ---------------------------------------------------------------- helpers ----
const NB = ' ';
const esc = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Неразрывные пробелы: «12 €», «— », короткие русские предлоги и союзы.
function typo(s, lang) {
  let out = String(s)
    .replace(/\+372 (\d{4}) (\d{4})/g, `+372${NB}$1${NB}$2`)
    .replace(/(\d) (€|шт\.|tk|ноготь|küüs)/g, `$1${NB}$2`)
    .replace(/ ([—–]) /g, `${NB}$1 `);
  if (lang === 'ru') out = out.replace(/(?<=^|[\s («„])([а-яё]{1,2}) /giu, `$1${NB}`);
  return out.replace(/ /g, '&nbsp;');
}
const tx = (s, lang) => typo(esc(s), lang);

const priceText = (p) => (Array.isArray(p) ? `${p[0]}–${p[1]} €` : `${p} €`);
const priceHtml = (p) => priceText(p).replace(' €', '&nbsp;€');
const fullName = (item, lang) => (item.full && item.full[lang]) || item.name[lang];
const allItems = prices.flatMap((c) => c.items);
const findItem = (id) => allItems.find((i) => i.id === id);
const phoneHtml = esc(site.phone).replace(/ /g, '&nbsp;');
const icon = (name, cls = '') =>
  `<svg class="icon${cls ? ' ' + cls : ''}" aria-hidden="true" focusable="false"><use href="#i-${name}"></use></svg>`;

const depth = (p) => p.split('/').filter(Boolean).length;
const abs = (p) => `${site.url}/${p}`;
// ctx.root: относительный путь до корня сайта ('' | '../' | '../../'), для 404 — '/'
const to = (ctx, target) => (ctx.root === '/' ? '/' + target : ctx.root + target || './');
const asset = (ctx, p) => `${ctx.root === '/' ? '/' : ctx.root}assets/${p}`;
const rootFile = (ctx, p) => `${ctx.root === '/' ? '/' : ctx.root}${p}`;
const section = (ctx, key) => {
  const a = t[ctx.lang].anchors[key];
  return ctx.path === PAGES[ctx.lang].home ? `#${a}` : `${to(ctx, PAGES[ctx.lang].home)}#${a}`;
};
const newTab = (lang) => `<span class="visually-hidden"> ${esc(t[lang].newTab)}</span>`;
const ext = 'target="_blank" rel="noopener"';

const [opens, closes] = site.hours.split('–').map((h) => h.trim().padStart(5, '0'));
const allPrices = allItems.flatMap((i) => (Array.isArray(i.price) ? i.price : [i.price]));
const priceRange = `${Math.min(...allPrices)}–${Math.max(...allPrices)} €`;

function hoursBlock(lang, withDaysPh = true) {
  if (site.days) return `${esc(site.days[lang])}, ${esc(site.hours)}`;
  return `${esc(site.hours)}${withDaysPh && SHOW_PH ? ` <span class="ph">${esc(t[lang].contacts.daysPh)}</span>` : ''}`;
}

// Заглушки и пустые блоки (site.showPlaceholders в content.mjs)
const SHOW_PH = site.showPlaceholders !== false;
const filled = (arr) => Array.isArray(arr) && arr.length > 0;
const hasBio = (lang) => filled(t[lang].master.bio);
const hasSterility = (lang) => filled(t[lang].master.sterility);
const showAbout = (lang) => SHOW_PH || !!site.masterPhoto || hasBio(lang) || hasSterility(lang);
const showWorks = () => SHOW_PH || site.works.length > 0;

// ------------------------------------------------------------------ icons ----
const SPRITE = `<svg class="sprite" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg">
  <!-- Иконки: Lucide (lucide.dev), ISC License -->
  <symbol id="i-phone" viewBox="0 0 24 24"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/></symbol>
  <symbol id="i-calendar" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></symbol>
  <symbol id="i-pin" viewBox="0 0 24 24"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/></symbol>
  <symbol id="i-clock" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></symbol>
  <symbol id="i-instagram" viewBox="0 0 24 24"><rect x="2" y="2" width="20" height="20" rx="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><path d="M17.5 6.5h.01"/></symbol>
  <symbol id="i-arrow" viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></symbol>
  <symbol id="i-arrow-left" viewBox="0 0 24 24"><path d="M19 12H5M11 18l-6-6 6-6"/></symbol>
  <symbol id="i-menu" viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></symbol>
  <symbol id="i-close" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></symbol>
  <symbol id="i-info" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></symbol>
  <symbol id="i-alert" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/></symbol>
  <symbol id="i-check" viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5"/></symbol>
  <symbol id="i-shield" viewBox="0 0 24 24"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></symbol>
  <symbol id="i-image" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21"/></symbol>
  <symbol id="i-message" viewBox="0 0 24 24"><path d="M7.9 20A9 9 0 1 0 4 16.1L2 22z"/></symbol>
  <!-- WhatsApp, Telegram, Viber: Simple Icons (simpleicons.org), CC0 -->
  <symbol id="i-whatsapp" viewBox="0 0 24 24"><path fill="currentColor" stroke="none" d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z"/></symbol>
  <symbol id="i-telegram" viewBox="0 0 24 24"><path fill="currentColor" stroke="none" d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z"/></symbol>
  <symbol id="i-viber" viewBox="0 0 24 24"><path fill="currentColor" stroke="none" d="M11.4 0C9.473.028 5.333.344 3.02 2.467 1.302 4.187.696 6.7.633 9.817.57 12.933.488 18.776 6.12 20.36h.003l-.004 2.416s-.037.977.61 1.177c.777.242 1.234-.5 1.98-1.302.407-.44.972-1.084 1.397-1.58 3.85.326 6.812-.416 7.15-.525.776-.252 5.176-.816 5.892-6.657.74-6.02-.36-9.83-2.34-11.546-.596-.55-3.006-2.3-8.375-2.323 0 0-.395-.025-1.037-.017zm.058 1.693c.545-.004.88.017.88.017 4.542.02 6.717 1.388 7.222 1.846 1.675 1.435 2.53 4.868 1.906 9.897v.002c-.604 4.878-4.174 5.184-4.832 5.395-.28.09-2.882.737-6.153.524 0 0-2.436 2.94-3.197 3.704-.12.12-.26.167-.352.144-.13-.033-.166-.188-.165-.414l.02-4.018c-4.762-1.32-4.485-6.292-4.43-8.895.054-2.604.543-4.738 1.996-6.173 1.96-1.773 5.474-2.018 7.11-2.03zm.38 2.602c-.167 0-.303.135-.304.302 0 .167.133.303.3.305 1.624.01 2.946.537 4.028 1.592 1.073 1.046 1.62 2.468 1.633 4.334.002.167.14.3.307.3.166-.002.3-.138.3-.304-.014-1.984-.618-3.596-1.816-4.764-1.19-1.16-2.692-1.753-4.447-1.765zm-3.96.695c-.19-.032-.4.005-.616.117l-.01.002c-.43.247-.816.562-1.146.932-.002.004-.006.004-.008.008-.267.323-.42.638-.46.948-.008.046-.01.093-.007.14 0 .136.022.27.065.4l.013.01c.135.48.473 1.276 1.205 2.604.42.768.903 1.5 1.446 2.186.27.344.56.673.87.984l.132.132c.31.308.64.6.984.87.686.543 1.418 1.027 2.186 1.447 1.328.733 2.126 1.07 2.604 1.206l.01.014c.13.042.265.064.402.063.046.002.092 0 .138-.008.31-.036.627-.19.948-.46.004 0 .003-.002.008-.005.37-.33.683-.72.93-1.148l.003-.01c.225-.432.15-.842-.18-1.12-.004 0-.698-.58-1.037-.83-.36-.255-.73-.492-1.113-.71-.51-.285-1.032-.106-1.248.174l-.447.564c-.23.283-.657.246-.657.246-3.12-.796-3.955-3.955-3.955-3.955s-.037-.426.248-.656l.563-.448c.277-.215.456-.737.17-1.248-.217-.383-.454-.756-.71-1.115-.25-.34-.826-1.033-.83-1.035-.137-.165-.31-.265-.502-.297zm4.49.88c-.158.002-.29.124-.3.282-.01.167.115.312.282.324 1.16.085 2.017.466 2.645 1.15.63.688.93 1.524.906 2.57-.002.168.13.306.3.31.166.003.305-.13.31-.297.025-1.175-.334-2.193-1.067-2.994-.74-.81-1.777-1.253-3.05-1.346h-.024zm.463 1.63c-.16.002-.29.127-.3.287-.008.167.12.31.288.32.523.028.875.175 1.113.422.24.245.388.62.416 1.164.01.167.15.295.318.287.167-.008.295-.15.287-.317-.03-.644-.215-1.178-.58-1.557-.367-.378-.893-.574-1.52-.607h-.018z"/></symbol>
</svg>`;

// Дополнительные иконки только для админки (Lucide, ISC)
const ADMIN_ICONS = `<svg class="sprite" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg">
  <symbol id="i-plus" viewBox="0 0 24 24"><path d="M5 12h14M12 5v14"/></symbol>
  <symbol id="i-edit" viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/></symbol>
  <symbol id="i-refresh" viewBox="0 0 24 24"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></symbol>
  <symbol id="i-logout" viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/></symbol>
  <symbol id="i-chevron-left" viewBox="0 0 24 24"><path d="m15 18-6-6 6-6"/></symbol>
  <symbol id="i-chevron-right" viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></symbol>
  <symbol id="i-trash" viewBox="0 0 24 24"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></symbol>
</svg>`;

// ------------------------------------------------------------ messengers ----
const MSG = [['whatsapp', 'WhatsApp'], ['telegram', 'Telegram'], ['viber', 'Viber']]
  .filter(([id]) => site.messengers && site.messengers[id]);
const msgHref = (id, lang) => (id === 'whatsapp'
  ? `${site.messengers.whatsapp}?text=${encodeURIComponent(t[lang].messengers.waGreeting)}`
  : site.messengers[id]);
function msgLinks(ctx, cls) {
  return MSG.map(([id, name]) => {
    const href = msgHref(id, ctx.lang);
    const web = /^https?:/.test(href);
    return `<a class="${cls}" href="${esc(href)}"${web ? ' ' + ext : ''}>${icon(id)}${name}${web ? newTab(ctx.lang) : ''}</a>`;
  }).join('');
}
const chips = (ctx, mod = '') => (MSG.length
  ? `<div class="msgs${mod ? ' ' + mod : ''}"><div class="chips">${msgLinks(ctx, 'chip')}</div></div>`
  : '');

// ------------------------------------------------------------ fragments ----
function priceRow(item, lang, withNote = true) {
  const note = withNote && item.note ? `\n            <span class="price-row__note">${tx(item.note[lang], lang)}</span>` : '';
  return `
          <li class="price-row">
            <span class="price-row__name">${tx(item.name[lang], lang)}</span>
            <span class="price-row__price">${priceHtml(item.price)}</span>${note}
          </li>`;
}

function header(ctx, current) {
  const L = t[ctx.lang];
  const P = PAGES[ctx.lang];
  const target = (lng) => PAGES[lng][current];
  const langLink = (lng) => {
    const cur = lng === ctx.lang;
    return `<a href="${to(ctx, target(lng))}" hreflang="${lng}" lang="${lng}"${cur ? ' aria-current="page"' : ''}>${lng.toUpperCase()}<span class="visually-hidden"> — ${LANG_NAMES[lng]}</span></a>`;
  };
  const items = [
    ['services', section(ctx, 'services')],
    ['prices', to(ctx, P.prices)],
    ['problem', section(ctx, 'problem')],
    ['booking', section(ctx, 'booking'), 'nav__item--mobile'],
    ['master', section(ctx, 'master')],
    ['works', section(ctx, 'works')],
    ['contacts', section(ctx, 'contacts')],
  ].filter(([key]) => (key !== 'master' || showAbout(ctx.lang)) && (key !== 'works' || showWorks()));
  const navList = items.map(([key, href, cls]) =>
    `<li${cls ? ` class="${cls}"` : ''}><a href="${href}"${key === 'prices' && current === 'prices' ? ' aria-current="page"' : ''}>${esc(L.nav[key])}</a></li>`,
  ).join('\n          ');
  return `<header class="site-header">
    <div class="container header__inner">
      <a class="logo" href="${to(ctx, P.home)}" aria-label="${esc(L.homeLink)}">Scarlett</a>
      <nav class="lang" aria-label="${esc(L.langLabel)}">${langLink('ru')}${langLink('et')}</nav>
      <button class="menu-btn" type="button" aria-expanded="false" aria-controls="site-nav" data-menu-toggle data-label-open="${esc(L.menu)}" data-label-close="${esc(L.menuClose)}">${icon('menu')}<span class="menu-btn__label">${esc(L.menu)}</span></button>
      <nav class="nav" id="site-nav" aria-label="${esc(L.navLabel)}">
        <ul class="nav__list">
          ${navList}
        </ul>
      </nav>
      <a class="btn btn--primary btn--sm header__cta" href="${section(ctx, 'booking')}">${esc(L.book)}</a>
    </div>
  </header>`;
}

function footer(ctx) {
  const L = t[ctx.lang];
  const F = L.footer;
  const other = OTHER[ctx.lang];
  return `<footer class="site-footer">
    <div class="container footer__inner">
      <div class="footer__brand">
        <a class="footer__logo" href="${to(ctx, PAGES[ctx.lang].home)}" aria-label="${esc(L.homeLink)}">Scarlett</a>
        <p class="footer__tagline">${tx(F.tagline, ctx.lang)}</p>
      </div>
      <address class="footer__contacts">
        <a href="${esc(site.mapsUrl)}" ${ext}>${esc(site.street)}, ${esc(site.postalCode)} ${esc(site.city)}${newTab(ctx.lang)}</a>
        <a href="${site.phoneHref}">${phoneHtml}</a>${MSG.length ? `
        <span class="footer__msgs">${msgLinks(ctx, 'footer__msg')}</span>` : ''}
      </address>
      <nav class="footer__nav" aria-label="${esc(F.nav)}">
        <a href="${to(ctx, PAGES[ctx.lang].prices)}">${esc(L.nav.prices)}</a>
        <a href="${esc(site.instagramUrl)}" ${ext}>Instagram${newTab(ctx.lang)}</a>
        <a href="${to(ctx, PAGES[other].home)}" hreflang="${other}" lang="${other}">${esc(F.other)}</a>
      </nav>
      <p class="footer__copy">© Scarlett, Narva</p>
    </div>
  </footer>`;
}

function callbar(ctx, startHidden) {
  const L = t[ctx.lang];
  const write = MSG.length ? `
    <a class="callbar__btn" href="${section(ctx, 'contacts')}" data-open-messengers>${icon('message')}<span>${esc(L.callbarWrite)}</span></a>` : '';
  return `<nav class="callbar${startHidden ? ' is-hidden' : ''}" aria-label="${esc(L.callbar)}" data-callbar>
    <a class="callbar__btn" href="${site.phoneHref}">${icon('phone')}<span>${esc(L.call)}</span></a>${write}
    <a class="callbar__btn callbar__btn--primary" href="${section(ctx, 'booking')}">${icon('calendar')}<span>${esc(L.callbarBook)}</span></a>
  </nav>${MSG.length ? messengerSheet(ctx) : ''}`;
}

// Окно «Написать мастеру» (открывается кнопкой «Написать» в нижней панели)
function messengerSheet(ctx) {
  const M = t[ctx.lang].messengers;
  return `
  <dialog class="sheet" id="msg-sheet" aria-labelledby="msg-sheet-title">
    <div class="sheet__inner">
      <h2 class="sheet__title" id="msg-sheet-title">${esc(M.title)}</h2>
      <p class="sheet__text">${tx(M.text, ctx.lang)}</p>
      <div class="sheet__list">${msgLinks(ctx, 'btn btn--ghost btn--lg btn--block sheet__link')}</div>
      <form method="dialog"><button class="btn btn--block sheet__close" type="submit">${esc(M.close)}</button></form>
    </div>
  </dialog>`;
}

// ------------------------------------------------------------- sections ----
function hero(ctx) {
  const L = t[ctx.lang];
  const H = L.hero;
  return `<section class="hero" aria-labelledby="hero-title">
      <div class="container hero__grid">
        <div class="hero__content">
          <h1 class="hero__title" id="hero-title"><span class="hero__brand">Scarlett</span> <span class="hero__sub">${tx(H.sub, ctx.lang)}</span></h1>
          <p class="hero__master">${tx(H.master, ctx.lang)} <strong>${tx(H.masterName, ctx.lang)}</strong></p>
          <p class="hero__address">${icon('pin')}<a href="${esc(site.mapsUrl)}" ${ext}>${esc(site.street)}, ${esc(site.city)}<span class="visually-hidden"> — ${esc(H.mapsLabel)} ${esc(L.newTab)}</span></a></p>
          <div class="hero__actions" data-hide-callbar>
            <a class="btn btn--primary btn--lg" href="${section(ctx, 'booking')}">${icon('calendar')}${esc(L.book)}</a>
            <a class="btn btn--ghost btn--lg" href="${site.phoneHref}">${icon('phone')}<span class="hide-desktop">${esc(L.call)}</span><span class="show-desktop">${phoneHtml}</span></a>
          </div>${MSG.length ? `
          <div class="hero__write"><p class="hero__write-label">${esc(L.write)}</p>${chips(ctx)}</div>` : ''}
          <p class="hero__from">${tx(H.from, ctx.lang)}&nbsp;<strong>${priceHtml(findItem('man-classic').price)}</strong><span class="hero__dot" aria-hidden="true">·</span><a href="${to(ctx, PAGES[ctx.lang].prices)}">${esc(H.allPrices)}</a></p>
        </div>
        <aside class="hero__card" aria-label="${esc(H.cardLabel)}">
          <p class="hero-card__label">${esc(H.cardPhone)}</p>
          <a class="hero-card__phone" href="${site.phoneHref}">${phoneHtml}</a>
          <dl class="hero-card__list">
            <div><dt>${esc(H.cardHours)}</dt><dd>${hoursBlock(ctx.lang)}</dd></div>
            <div><dt>${esc(H.cardAddress)}</dt><dd>${esc(site.street)}, ${esc(site.postalCode)} ${esc(site.city)}</dd></div>
            <div><dt>Instagram</dt><dd><a href="${esc(site.instagramUrl)}" ${ext}>${esc(site.instagramHandle)}${newTab(ctx.lang)}</a></dd></div>
          </dl>
        </aside>
      </div>
    </section>`;
}

function services(ctx) {
  const L = t[ctx.lang];
  const S = L.services;
  const card = (cat) => `
        <article class="card service-card reveal" aria-labelledby="card-${cat.id}">
          <h3 class="card__title" id="card-${cat.id}">${esc(cat.title[ctx.lang])}</h3>
          <ul class="price-list">${cat.items.filter((i) => i.card).map((i) => priceRow(i, ctx.lang, false)).join('')}
          </ul>
          <a class="btn btn--ghost btn--block" href="${to(ctx, PAGES[ctx.lang].prices)}#${cat.anchor[ctx.lang]}">${esc(S.allPrices)}<span class="visually-hidden">: ${esc(cat.title[ctx.lang].toLowerCase())}</span>${icon('arrow')}</a>
        </article>`;
  return `<section class="section section--alt" id="${L.anchors.services}" aria-labelledby="services-title">
      <div class="container">
        <header class="section__head reveal">
          <h2 class="h2" id="services-title">${esc(S.title)}</h2>
          <p class="lead">${tx(S.lead, ctx.lang)}</p>
        </header>
        <div class="cards">${prices.map(card).join('')}
        </div>
        <p class="cards__more reveal">${tx(S.more, ctx.lang)}</p>
      </div>
    </section>`;
}

function problem(ctx) {
  const L = t[ctx.lang];
  const Pr = L.problem;
  const methods = allItems.filter((i) => i.problem);
  const issues = Pr.issues.map((is) => `
            <li class="issue reveal">
              <h3 class="issue__title">${tx(is.title, ctx.lang)}</h3>
              <p class="issue__text">${tx(is.text, ctx.lang)}</p>
              <p class="issue__do"><span class="issue__label">${esc(Pr.doLabel)}</span>${tx(is.do, ctx.lang)}</p>
            </li>`).join('');
  return `<section class="section" id="${L.anchors.problem}" aria-labelledby="problem-title">
      <div class="container problem">
        <div class="problem__intro reveal">
          <h2 class="h2" id="problem-title">${tx(Pr.title, ctx.lang)}</h2>
          <p class="lead">${tx(Pr.lead, ctx.lang)}</p>
          <div class="notice" role="note">${icon('info')}<p>${tx(Pr.doctor, ctx.lang)}</p></div>
          <p class="problem__ask">${tx(Pr.ask, ctx.lang)}</p>
          <div class="btn-row">
            <a class="btn btn--primary" href="${section(ctx, 'booking')}" data-service="ped-problem">${icon('calendar')}${esc(L.book)}</a>
            <a class="btn btn--ghost" href="${site.phoneHref}">${icon('phone')}${esc(L.call)}</a>
          </div>
        </div>
        <div class="problem__body">
          <ul class="issues">${issues}
          </ul>
          <div class="card methods reveal">
            <h3 class="card__title card__title--sm">${esc(Pr.methodsTitle)}</h3>
            <ul class="price-list">${methods.map((i) => priceRow(i, ctx.lang, true)).join('')}
            </ul>
          </div>
        </div>
      </div>
    </section>`;
}

function booking(ctx) {
  const L = t[ctx.lang];
  const B = L.booking;
  const dash = ctx.lang === 'ru' ? '—' : '–';
  const options = prices.map((cat) => `
                <optgroup label="${esc(cat.title[ctx.lang])}">${cat.items.map((i) => `
                  <option value="${i.id}" data-id="${i.id}" data-price="${esc(priceText(i.price))}" data-label="${esc(fullName(i, ctx.lang))}">${esc(i.name[ctx.lang])} ${dash} ${esc(priceText(i.price))}</option>`).join('')}
                </optgroup>`).join('');
  const err = (id) => `<p class="field__error" id="${id}-error" hidden>${icon('alert')}<span></span></p>`;
  return `<section class="section section--booking" id="${L.anchors.booking}" aria-labelledby="booking-title">
      <div class="container booking">
        <div class="booking__intro reveal">
          <h2 class="h2" id="booking-title">${esc(B.title)}</h2>
          <p class="lead">${tx(B.lead, ctx.lang)}</p>
          <ol class="steps">${B.steps.map((s) => `
            <li>${tx(s, ctx.lang)}</li>`).join('')}
          </ol>
          <p class="booking__phone">${tx(B.phoneAlt, ctx.lang)} <a href="${site.phoneHref}">${phoneHtml}</a></p>
          ${chips(ctx, 'msgs--light booking__chips')}
        </div>
        <div class="booking__panel" data-hide-callbar>
          <form class="form-card" id="booking-form" method="post" data-api="/api" novalidate aria-label="${esc(B.formLabel)}">
            <p class="hp"><label>${esc(B.honeypot)} <input name="hp" tabindex="-1" autocomplete="off"></label></p>
            <noscript><p class="form-noscript">${tx(B.noscript, ctx.lang)} <a href="${site.phoneHref}">${phoneHtml}</a></p></noscript>

            <div class="form-step" data-step="1">
              <p class="form-step__label">${esc(B.step1)}</p>
              <div class="field">
                <label class="label" for="f-service">${esc(B.service)}</label>
                <select class="control" id="f-service" name="service" required>
                  <option value="">${esc(B.servicePlaceholder)}</option>${options}
                </select>
                ${err('f-service')}
              </div>
              <fieldset class="field" id="f-day">
                <legend class="label">${esc(B.day)}</legend>
                <p class="field__hint" data-cal-hint aria-live="polite">${esc(B.js.calHint)}</p>
                <div class="cal" data-cal></div>
                ${err('f-day')}
              </fieldset>
              <fieldset class="field" id="f-time" hidden>
                <legend class="label">${esc(B.time)}</legend>
                <div class="slots" data-slots></div>
                ${err('f-time')}
              </fieldset>
              <div class="field">
                <label class="label" for="f-name">${esc(B.name)}</label>
                <input class="control" type="text" id="f-name" name="name" autocomplete="name" maxlength="80" required>
                ${err('f-name')}
              </div>
              <div class="field">
                <label class="label" for="f-phone">${esc(B.phone)}</label>
                <input class="control" type="tel" id="f-phone" name="phone" autocomplete="tel" inputmode="tel" maxlength="25" placeholder="${esc(B.phonePlaceholder)}" required>
                ${err('f-phone')}
              </div>
              <div class="field">
                <label class="label" for="f-comment">${esc(B.comment)} <span class="label__opt">(${esc(B.optional)})</span></label>
                <textarea class="control" id="f-comment" name="comment" rows="3" maxlength="600" placeholder="${esc(B.commentPlaceholder)}"></textarea>
              </div>
              <button class="btn btn--primary btn--lg btn--block" type="submit" data-action="next">${esc(B.next)}</button>
              <p class="form-note">${tx(B.orCall, ctx.lang)} <a href="${site.phoneHref}">${phoneHtml}</a></p>
            </div>

            <div class="form-step" data-step="2" hidden>
              <p class="form-step__label">${esc(B.step2)}</p>
              <h3 class="form-step__title" tabindex="-1" data-focus>${esc(B.checkTitle)}</h3>
              <dl class="summary" data-summary></dl>
              <div class="form-error" role="alert" tabindex="-1" data-form-error hidden>${icon('alert')}<div class="form-error__body"><p><span data-form-error-text>${tx(B.error, ctx.lang)}</span> <a href="${site.phoneHref}">${phoneHtml}</a></p>${site.messengers && site.messengers.whatsapp ? `
                <a class="form-error__wa" href="${esc(site.messengers.whatsapp)}" data-wa-base="${esc(site.messengers.whatsapp)}" data-wa-booking ${ext}>${icon('whatsapp')}${esc(B.waFallback)}${newTab(ctx.lang)}</a>` : ''}</div></div>
              <p class="form-consent">${tx(B.consent, ctx.lang)}</p>
              <div class="form-actions">
                <button class="btn btn--primary btn--lg btn--block" type="button" data-action="send">${esc(B.send)}</button>
                <button class="btn btn--ghost btn--block" type="button" data-action="edit">${esc(B.edit)}</button>
              </div>
            </div>
          </form>
          <div class="form-card form-done" id="booking-done" tabindex="-1" hidden>
            <div class="done__icon">${icon('check')}</div>
            <h3 class="done__title">${esc(B.doneHello)}<span data-done-name></span>! ${esc(B.doneTitle)}</h3>
            <p class="done__details" data-done-details></p>
            <p class="done__text">${tx(B.doneText, ctx.lang)}</p>
            <p class="done__call">${tx(B.doneCall, ctx.lang)} <a href="${site.phoneHref}">${phoneHtml}</a></p>
            ${chips(ctx, 'msgs--center done__chips')}
            <button class="btn btn--ghost" type="button" data-action="again">${esc(B.again)}</button>
          </div>
          <div class="form-card form-done form-off" id="booking-off" hidden>
            <div class="done__icon">${icon('calendar')}</div>
            <h3 class="done__title">${esc(B.offTitle)}</h3>
            <p class="done__text">${tx(B.offText, ctx.lang)}</p>
            <a class="btn btn--primary btn--lg form-off__call" href="${site.phoneHref}">${icon('phone')}${phoneHtml}</a>
            ${chips(ctx, 'msgs--center done__chips')}
          </div>
          <script type="application/json" id="booking-i18n">${JSON.stringify(B.js)}</script>
        </div>
      </div>
    </section>`;
}

function about(ctx) {
  const L = t[ctx.lang];
  const M = L.master;
  if (!showAbout(ctx.lang)) return '';
  const photo = site.masterPhoto
    ? `<img class="about__img" src="${asset(ctx, 'img/' + site.masterPhoto)}" alt="${esc(M.photoAlt)}" width="880" height="1100" loading="lazy" decoding="async">`
    : `<div class="about__ph">${icon('image', 'icon--xl')}<span class="ph">${esc(M.photoPh)}</span></div>`;
  const paras = (arr, ph) => (arr && arr.length
    ? arr.map((p) => `<p>${tx(p, ctx.lang)}</p>`).join('\n            ')
    : (SHOW_PH ? `<p class="ph ph--block">${esc(ph)}</p>` : ''));
  const photoBlock = site.masterPhoto || SHOW_PH
    ? `\n        <div class="about__photo${site.masterPhoto ? '' : ' about__photo--ph'} reveal">${photo}</div>` : '';
  const sterilityBlock = hasSterility(ctx.lang) || SHOW_PH ? `
          <div class="sterility">
            <div class="sterility__icon">${icon('shield')}</div>
            <div class="sterility__body">
              <h3 class="sterility__title">${esc(M.sterilityTitle)}</h3>
              ${paras(M.sterility, M.sterilityPh)}
            </div>
          </div>` : '';
  return `<section class="section section--alt" id="${L.anchors.master}" aria-labelledby="master-title">
      <div class="container about">${photoBlock}
        <div class="about__text reveal">
          <h2 class="h2" id="master-title">${esc(M.title)}</h2>
          <p class="about__name">${esc(M.name)}</p>
          <p class="about__role">${tx(M.role, ctx.lang)}</p>
          <div class="about__bio">
            ${paras(M.bio, M.bioPh)}
          </div>${sterilityBlock}
        </div>
      </div>
    </section>`;
}

function works(ctx) {
  const L = t[ctx.lang];
  const W = L.works;
  if (!showWorks()) return '';
  const tiles = site.works.length
    ? site.works.map((w) => `
          <li class="work"><img src="${asset(ctx, 'img/works/' + w.file)}" alt="${esc(w.alt[ctx.lang])}" width="800" height="800" loading="lazy" decoding="async"></li>`)
    : Array.from({ length: 6 }, (_, i) => `
          <li class="work work--ph">${icon('image')}<span class="ph">${esc(W.ph.replace(']', ` ${i + 1}]`))}</span><span class="work__cap">${esc(W.cap)}</span></li>`);
  return `<section class="section" id="${L.anchors.works}" aria-labelledby="works-title">
      <div class="container">
        <header class="section__head reveal">
          <h2 class="h2" id="works-title">${esc(W.title)}</h2>
          <p class="lead">${tx(W.lead, ctx.lang)}</p>
        </header>
        <ul class="works reveal">${tiles.join('')}
        </ul>
        <div class="works__cta reveal">
          <a class="btn btn--dark btn--lg" href="${esc(site.instagramUrl)}" ${ext}>${icon('instagram')}${esc(W.insta)}${newTab(ctx.lang)}</a>
          <p class="works__handle">${esc(site.instagramHandle)}</p>
        </div>
      </div>
    </section>`;
}

function contacts(ctx) {
  const L = t[ctx.lang];
  const C = L.contacts;
  const days = site.days || !SHOW_PH ? '' : `\n            <p class="contact__meta"><span class="ph">${esc(C.daysPh)}</span></p>`;
  return `<section class="section section--alt" id="${L.anchors.contacts}" aria-labelledby="contacts-title">
      <div class="container">
        <header class="section__head reveal">
          <h2 class="h2" id="contacts-title">${esc(C.title)}</h2>
        </header>
        <div class="contacts">
          <article class="card contact reveal">
            <div class="contact__icon">${icon('pin')}</div>
            <h3 class="contact__label">${esc(C.address)}</h3>
            <p class="contact__value">${esc(site.street)}<br>${esc(site.postalCode)} ${esc(site.city)}</p>
            <p class="contact__meta">${esc(C.salon)}</p>
            <a class="btn btn--primary btn--block" href="${esc(site.mapsUrl)}" ${ext}>${icon('pin')}${esc(C.maps)}${newTab(ctx.lang)}</a>
          </article>
          <article class="card contact reveal">
            <div class="contact__icon">${icon('phone')}</div>
            <h3 class="contact__label">${esc(C.phone)}</h3>
            <p class="contact__value"><a href="${site.phoneHref}">${phoneHtml}</a></p>
            <a class="btn btn--ghost btn--block" href="${site.phoneHref}">${icon('phone')}${esc(L.call)}</a>${MSG.length ? `
            <p class="contact__meta contact__write">${esc(L.write)}</p>
            ${chips(ctx)}` : ''}
          </article>
          <article class="card contact reveal">
            <div class="contact__icon">${icon('clock')}</div>
            <h3 class="contact__label">${esc(C.hours)}</h3>
            <p class="contact__value">${site.days ? hoursBlock(ctx.lang) : esc(site.hours)}</p>${days}
          </article>
          <article class="card contact reveal">
            <div class="contact__icon">${icon('instagram')}</div>
            <h3 class="contact__label">${esc(C.instagram)}</h3>
            <p class="contact__value"><a href="${esc(site.instagramUrl)}" ${ext}>${esc(site.instagramHandle)}${newTab(ctx.lang)}</a></p>
          </article>
        </div>
      </div>
    </section>`;
}

// ---------------------------------------------------------------- pages ----
function homeMain(ctx) {
  return `<main id="main">
    ${hero(ctx)}

    ${services(ctx)}

    ${problem(ctx)}

    ${booking(ctx)}

    ${about(ctx)}

    ${works(ctx)}

    ${contacts(ctx)}
  </main>`;
}

function pricesMain(ctx) {
  const L = t[ctx.lang];
  const Pp = L.prices;
  const tabs = prices.map((cat, i) =>
    `<li><a href="#${cat.anchor[ctx.lang]}" data-tab${i === 0 ? ' class="is-active" aria-current="true"' : ''}>${esc(cat.title[ctx.lang])}</a></li>`,
  ).join('');
  const sections = prices.map((cat) => `
      <section class="price-section reveal" id="${cat.anchor[ctx.lang]}" aria-labelledby="${cat.anchor[ctx.lang]}-title">
        <h2 class="price-section__title" id="${cat.anchor[ctx.lang]}-title">${esc(cat.title[ctx.lang])}</h2>
        <ul class="price-list price-list--full">${cat.items.map((i) => priceRow(i, ctx.lang, true)).join('')}
        </ul>${cat.id === 'pedicure' ? `
        <a class="note-link" href="${section(ctx, 'problem')}">${icon('info')}<span>${tx(Pp.problemLink, ctx.lang)}</span>${icon('arrow')}</a>` : ''}
      </section>`).join('');
  return `<main id="main">
    <section class="page-head">
      <div class="container">
        <a class="back-link" href="${to(ctx, PAGES[ctx.lang].home)}">${icon('arrow-left')}${esc(Pp.back)}</a>
        <h1 class="h1">${tx(Pp.h1, ctx.lang)}</h1>
        <p class="lead">${tx(Pp.lead, ctx.lang)}</p>
      </div>
    </section>
    <nav class="tabs" aria-label="${esc(Pp.tabsLabel)}">
      <div class="container">
        <ul class="tabs__list">${tabs}</ul>
      </div>
    </nav>
    <div class="container price-columns">${sections}
    </div>
    <section class="cta-band" aria-labelledby="cta-title">
      <div class="container">
        <div class="cta-card reveal">
          <h2 class="cta-card__title" id="cta-title">${esc(Pp.ctaTitle)}</h2>
          <p class="cta-card__text">${tx(Pp.ctaText, ctx.lang)}</p>
          <div class="btn-row btn-row--center">
            <a class="btn btn--light btn--lg" href="${section(ctx, 'booking')}">${icon('calendar')}${esc(Pp.ctaBook)}</a>
            <a class="btn btn--outline-light btn--lg" href="${site.phoneHref}">${icon('phone')}${esc(L.call)}</a>
          </div>${MSG.length ? `
          <div class="cta-card__write"><p>${esc(L.write)}</p>${chips(ctx, 'msgs--center msgs--light')}</div>` : ''}
        </div>
      </div>
    </section>
  </main>`;
}

// ---------------------------------------------------------------- schema ----
function offer(item, lang) {
  const o = { '@type': 'Offer', itemOffered: { '@type': 'Service', name: fullName(item, lang) } };
  if (item.note) o.itemOffered.description = item.note[lang];
  if (Array.isArray(item.price)) {
    o.priceSpecification = { '@type': 'PriceSpecification', minPrice: item.price[0], maxPrice: item.price[1], priceCurrency: 'EUR' };
  } else {
    o.price = item.price;
    o.priceCurrency = 'EUR';
  }
  return o;
}

function jsonLd(lang) {
  const L = t[lang];
  const home = abs(PAGES[lang].home);
  const data = {
    '@context': 'https://schema.org',
    '@type': ['NailSalon', 'BeautySalon'],
    '@id': `${home}#salon`,
    name: site.name,
    description: L.meta.schemaDesc,
    url: home,
    image: abs(`assets/img/og-${lang}.jpg`),
    logo: abs('assets/img/icon-512.png'),
    telephone: site.phone,
    priceRange,
    currenciesAccepted: 'EUR',
    address: {
      '@type': 'PostalAddress',
      streetAddress: site.street,
      postalCode: site.postalCode,
      addressLocality: site.city,
      addressCountry: site.country,
    },
    hasMap: site.mapsUrl,
    sameAs: [site.instagramUrl],
    areaServed: { '@type': 'City', name: 'Narva' },
    hasOfferCatalog: {
      '@type': 'OfferCatalog',
      name: L.meta.catalog,
      itemListElement: prices.map((cat) => ({
        '@type': 'OfferCatalog',
        name: cat.title[lang],
        itemListElement: cat.items.map((i) => offer(i, lang)),
      })),
    },
  };
  if (site.schemaDays && site.schemaDays.length) {
    data.openingHoursSpecification = [{
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: site.schemaDays.map((d) => `https://schema.org/${d}`),
      opens,
      closes,
    }];
  }
  return data;
}

// ------------------------------------------------------------- document ----
function documentHtml(ctx, o) {
  const L = t[ctx.lang];
  const other = OTHER[ctx.lang];
  const alt = o.alternates
    ? `
  <link rel="alternate" hreflang="ru" href="${abs(o.alternates.ru)}">
  <link rel="alternate" hreflang="et" href="${abs(o.alternates.et)}">
  <link rel="alternate" hreflang="x-default" href="${abs(o.alternates.ru)}">`
    : '';
  const preload = FONTS[ctx.lang].map((f) =>
    `\n  <link rel="preload" href="${asset(ctx, `fonts/${f}.woff2`)}" as="font" type="font/woff2" crossorigin>`).join('');
  const og = o.noindex ? '' : `
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Scarlett">
  <meta property="og:title" content="${esc(o.title)}">
  <meta property="og:description" content="${esc(o.desc)}">
  <meta property="og:url" content="${abs(o.canonical)}">
  <meta property="og:image" content="${abs(`assets/img/og-${ctx.lang}.jpg`)}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="${esc(L.meta.ogAlt)}">
  <meta property="og:locale" content="${L.ogLocale}">
  <meta property="og:locale:alternate" content="${t[other].ogLocale}">
  <meta name="twitter:card" content="summary_large_image">`;
  const ld = o.jsonld ? `\n  <script type="application/ld+json">\n${JSON.stringify(o.jsonld, null, 2)}\n  </script>` : '';
  return `<!doctype html>
<!-- Страница собрана скриптом src/build.mjs. Тексты и цены правьте в src/content.mjs и запускайте: node src/build.mjs -->
<html lang="${ctx.lang}" class="no-js">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>${esc(o.title)}</title>
  <meta name="description" content="${esc(o.desc)}">
  ${o.noindex ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${abs(o.canonical)}">`}${alt}
  <meta name="theme-color" content="#FBF7F1">
  <meta name="format-detection" content="telephone=no">${preload}
  <link rel="stylesheet" href="${asset(ctx, 'css/style.css')}?v=${HASH.css}">
  <link rel="icon" href="${rootFile(ctx, 'favicon.ico')}" sizes="32x32">
  <link rel="icon" href="${rootFile(ctx, 'favicon.svg')}" type="image/svg+xml">
  <link rel="apple-touch-icon" href="${rootFile(ctx, 'apple-touch-icon.png')}">
  <link rel="manifest" href="${rootFile(ctx, 'site.webmanifest')}">${og}
  <script>document.documentElement.className = 'js';</script>
  <script src="${asset(ctx, 'js/main.js')}?v=${HASH.js}" defer></script>${ld}
</head>
<body>
  ${SPRITE}
  <a class="skip-link" href="#main">${esc(L.skip)}</a>

  ${header(ctx, o.current)}

  ${o.main}

  ${footer(ctx)}

  ${callbar(ctx, o.current === 'home')}
</body>
</html>
`;
}

function notFoundHtml() {
  const ctx = { lang: 'ru', path: '404', root: '/' };
  return `<!doctype html>
<!-- Страница собрана скриптом src/build.mjs -->
<html lang="ru" class="no-js">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>Страница не найдена · Lehte ei leitud | Scarlett</title>
  <meta name="robots" content="noindex">
  <meta name="theme-color" content="#FBF7F1">
  <link rel="stylesheet" href="${asset(ctx, 'css/style.css')}?v=${HASH.css}">
  <link rel="icon" href="/favicon.ico" sizes="32x32">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <script>document.documentElement.className = 'js';</script>
</head>
<body>
  ${SPRITE}
  <header class="site-header">
    <div class="container header__inner">
      <a class="logo" href="/" aria-label="Scarlett — на главную">Scarlett</a>
    </div>
  </header>
  <main id="main" class="thanks">
    <div class="container thanks__inner">
      <p class="notfound__code" aria-hidden="true">404</p>
      <h1 class="h1 thanks__title">Страница не&nbsp;найдена</h1>
      <p class="lead">Возможно, ссылка устарела. Перейдите на&nbsp;главную или позвоните: <a href="${site.phoneHref}">${phoneHtml}</a></p>
      <div class="btn-row btn-row--center">
        <a class="btn btn--primary btn--lg" href="/">На главную</a>
      </div>
      <div class="notfound__et" lang="et">
        <h2 class="h3">Lehte ei leitud</h2>
        <p>Link võib olla aegunud. Minge avalehele või helistage: <a href="${site.phoneHref}">${phoneHtml}</a></p>
        <div class="btn-row btn-row--center">
          <a class="btn btn--ghost" href="/et/">Avalehele</a>
        </div>
      </div>
    </div>
  </main>
  <footer class="site-footer">
    <div class="container footer__inner">
      <p class="footer__copy">© Scarlett, Narva</p>
    </div>
  </footer>
</body>
</html>
`;
}

// ---------------------------------------------------------------- админка ----
function adminHtml() {
  const ctx = { lang: 'ru', path: 'admin/', root: '../' };
  const config = {
    salon: site.name,
    address: `${site.street}, ${site.city}`,
    master: { ru: t.ru.master.name.split(' ')[0], et: t.et.master.name.split(' ')[0] },
  };
  return `<!doctype html>
<!-- Админка. Страница собрана скриптом src/build.mjs, логика — assets/js/admin.js, данные — через /api/admin -->
<html lang="ru" class="no-js">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>Админка · Scarlett</title>
  <meta name="robots" content="noindex, nofollow">
  <meta name="theme-color" content="#FBF7F1">
  <link rel="stylesheet" href="${asset(ctx, 'css/style.css')}?v=${HASH.css}">
  <link rel="stylesheet" href="${asset(ctx, 'css/admin.css')}?v=${HASH.adminCss}">
  <link rel="icon" href="../favicon.ico" sizes="32x32">
  <link rel="icon" href="../favicon.svg" type="image/svg+xml">
  <script>document.documentElement.className = 'js';</script>
  <script src="${asset(ctx, 'js/admin.js')}?v=${HASH.adminJs}" defer></script>
</head>
<body class="admin">
  ${SPRITE}
  ${ADMIN_ICONS}
  <header class="adm-top">
    <div class="container adm-top__inner">
      <p class="adm-logo">Scarlett <small>админка</small></p>
      <a class="btn btn--ghost btn--sm" href="../" target="_blank" rel="noopener">Сайт<span class="visually-hidden"> (откроется в новой вкладке)</span></a>
      <button class="icon-btn" type="button" data-logout hidden aria-label="Выйти">${icon('logout')}</button>
    </div>
  </header>
  <main class="container adm-main" id="main">
    <nav class="adm-nav" data-nav hidden aria-label="Разделы админки">
      <a href="#requests" data-view="requests">Заявки<span class="adm-badge" data-badge hidden></span></a>
      <a href="#schedule" data-view="schedule">Расписание</a>
      <a href="#settings" data-view="settings">Настройки</a>
    </nav>
    <div id="app"><p class="adm-loading">Загрузка…</p></div>
  </main>
  <dialog class="sheet adm-editor" id="editor" aria-labelledby="editor-title"></dialog>
  <div class="adm-toast" data-toast role="status" aria-live="polite" hidden></div>
  <noscript><p class="container">Для работы админки нужен JavaScript.</p></noscript>
  <script type="application/json" id="admin-config">${JSON.stringify(config)}</script>
</body>
</html>
`;
}

// ------------------------------------------------------------ extra files ----
function sitemapXml() {
  const pairs = [['home', 'home'], ['prices', 'prices']];
  const urls = [];
  for (const lang of ['ru', 'et']) {
    for (const [key] of pairs) {
      urls.push(`  <url>
    <loc>${abs(PAGES[lang][key])}</loc>
    <lastmod>${site.lastmod}</lastmod>
    <xhtml:link rel="alternate" hreflang="ru" href="${abs(PAGES.ru[key])}"/>
    <xhtml:link rel="alternate" hreflang="et" href="${abs(PAGES.et[key])}"/>
    <xhtml:link rel="alternate" hreflang="x-default" href="${abs(PAGES.ru[key])}"/>
  </url>`);
    }
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls.join('\n')}
</urlset>
`;
}

const robotsTxt = () => `User-agent: *
Allow: /
Disallow: /admin/
Disallow: /api/

Sitemap: ${abs('sitemap.xml')}
`;

const manifest = () => JSON.stringify({
  name: 'Scarlett — маникюр и педикюр, Нарва',
  short_name: 'Scarlett',
  lang: 'ru',
  start_url: '/',
  display: 'browser',
  background_color: '#FBF7F1',
  theme_color: '#FBF7F1',
  icons: [
    { src: '/assets/img/icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: '/assets/img/icon-512.png', sizes: '512x512', type: 'image/png' },
  ],
}, null, 2) + '\n';

// ------------------------------------------------------------------ build ----
const HASH = {};
const hashOf = async (p) => createHash('sha1').update(await readFile(join(OUT, p))).digest('hex').slice(0, 8);

async function write(rel, content) {
  const file = join(OUT, rel);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, content, 'utf8');
  return rel;
}

async function build() {
  HASH.css = await hashOf('assets/css/style.css');
  HASH.js = await hashOf('assets/js/main.js');
  HASH.adminCss = await hashOf('assets/css/admin.css');
  HASH.adminJs = await hashOf('assets/js/admin.js');
  const written = [];

  for (const lang of ['ru', 'et']) {
    const L = t[lang];
    const P = PAGES[lang];
    const ctxFor = (path) => ({ lang, path, root: '../'.repeat(depth(path)) });

    written.push(await write(P.home + 'index.html', documentHtml(ctxFor(P.home), {
      current: 'home',
      title: L.meta.homeTitle,
      desc: L.meta.homeDesc,
      canonical: P.home,
      alternates: { ru: PAGES.ru.home, et: PAGES.et.home },
      jsonld: jsonLd(lang),
      main: homeMain(ctxFor(P.home)),
    })));

    written.push(await write(P.prices + 'index.html', documentHtml(ctxFor(P.prices), {
      current: 'prices',
      title: L.meta.pricesTitle,
      desc: L.meta.pricesDesc,
      canonical: P.prices,
      alternates: { ru: PAGES.ru.prices, et: PAGES.et.prices },
      jsonld: jsonLd(lang),
      main: pricesMain(ctxFor(P.prices)),
    })));
  }

  written.push(await write('admin/index.html', adminHtml()));
  written.push(await write('404.html', notFoundHtml()));
  written.push(await write('sitemap.xml', sitemapXml()));
  written.push(await write('robots.txt', robotsTxt()));
  written.push(await write('site.webmanifest', manifest()));

  // Отчёт о незаполненных заглушках
  const report = [];
  for (const rel of written.filter((f) => f.endsWith('.html'))) {
    const html = await readFile(join(OUT, rel), 'utf8');
    const found = [...html.matchAll(/\[(?:ВСТАВИТЬ|УТОЧНИТЬ|ФОТО|ТЕКСТ)[^\]]*\]/g)].map((m) => m[0]);
    if (found.length) report.push(`  ${rel}: ${[...new Set(found)].join(' · ')}`);
  }
  console.log(`Готово: ${written.length} файлов в site/`);
  console.log(written.map((f) => '  ' + f).join('\n'));
  if (site.url.includes('scarlett-narva.netlify.app')) {
    console.log(`\nДомен: ${site.url} (поменяйте site.url в src/content.mjs, если адрес другой)`);
  }
  if (report.length) console.log('\nОсталось заполнить заглушки:\n' + report.join('\n'));
}

build().catch((err) => {
  console.error(err);
  process.exit(1);
});
