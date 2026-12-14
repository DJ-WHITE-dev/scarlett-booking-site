/* =============================================================================
   Scarlett — админка мастера (без библиотек).
   Данные — через /api/admin (вход по паролю, сессия в защищённой cookie).
   Тексты клиентов выводятся только как текст (textContent), не как HTML.
   ============================================================================= */
(() => {
  'use strict';

  const CONFIG = JSON.parse(document.getElementById('admin-config').textContent);
  const app = document.getElementById('app');
  const nav = document.querySelector('[data-nav]');
  const badge = document.querySelector('[data-badge]');
  const logoutBtn = document.querySelector('[data-logout]');
  const toastEl = document.querySelector('[data-toast]');
  const editor = document.getElementById('editor');

  const state = {
    view: 'requests',
    settings: null,
    services: [],
    byId: {},
    telegram: {},
    today: null,
    days: {},
    loaded: null, // { from, to }
    day: null,
    showCancelled: false,
  };

  // ------------------------------------------------------------------ утилиты
  const pad = (n) => String(n).padStart(2, '0');
  const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const toHHMM = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
  const asDate = (iso) => new Date(`${iso}T00:00:00Z`);
  const addDays = (iso, n) => new Date(asDate(iso).getTime() + n * 864e5).toISOString().slice(0, 10);
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const fmt = (o, locale = 'ru-RU') => new Intl.DateTimeFormat(locale, { timeZone: 'UTC', ...o });
  const fShort = fmt({ weekday: 'short', day: 'numeric', month: 'short' });
  const fLong = fmt({ weekday: 'long', day: 'numeric', month: 'long' });
  const fWd = fmt({ weekday: 'short' });
  const fCreated = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Tallinn', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const dayShort = (iso) => fShort.format(asDate(iso));
  const dayLong = (iso) => cap(fLong.format(asDate(iso)));
  const byStart = (a, b) => `${a.date}${a.start}`.localeCompare(`${b.date}${b.start}`);
  const STATUS = { new: 'Новая', confirmed: 'Подтверждена', cancelled: 'Отменена' };
  const WEEK = [['1', 'Понедельник'], ['2', 'Вторник'], ['3', 'Среда'], ['4', 'Четверг'], ['5', 'Пятница'], ['6', 'Суббота'], ['0', 'Воскресенье']];

  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else if (k === 'checked' || k === 'disabled' || k === 'hidden' || k === 'selected') el[k] = Boolean(v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid === null || kid === undefined || kid === false) continue;
      el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }
  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', `#i-${name}`);
    svg.append(use);
    return svg;
  }
  const btn = (cls, label, onclick, ic) => h('button', { class: `btn ${cls}`, type: 'button', onclick }, ic ? icon(ic) : null, label);

  function dayHours(iso) {
    const s = state.settings;
    if (Object.prototype.hasOwnProperty.call(s.special, iso)) return s.special[iso];
    return s.weekly[String(asDate(iso).getUTCDay())] || null;
  }
  const telHref = (phone) => `tel:${phone.replace(/[^\d+]/g, '')}`;
  function waNumber(phone) {
    let d = phone.replace(/\D/g, '');
    if (d.startsWith('00')) d = d.slice(2);
    if (d.length <= 8 && /^[3-9]/.test(d)) d = `372${d}`; // эстонский номер без кода страны
    return d;
  }
  /** Ссылка WhatsApp с готовым текстом подтверждения на языке клиента. */
  function waConfirm(b) {
    const et = b.lang === 'et';
    const svc = state.byId[b.serviceId];
    const service = svc ? svc.full[et ? 'et' : 'ru'] : (b.service || '');
    const date = fmt({ weekday: 'long', day: 'numeric', month: 'long' }, et ? 'et-EE' : 'ru-RU').format(asDate(b.date));
    const text = et
      ? `Tere, ${b.name}! Kinnitan teie broneeringu: ${date} kell ${b.start} – ${service}. Aadress: ${CONFIG.address}. Kohtumiseni! ${CONFIG.master.et}, ${CONFIG.salon}`
      : `Здравствуйте, ${b.name}! Подтверждаю вашу запись: ${date}, ${b.start} — ${service}. Адрес: ${CONFIG.address}. До встречи! ${CONFIG.master.ru}, ${CONFIG.salon}`;
    return `https://wa.me/${waNumber(b.phone)}?text=${encodeURIComponent(text)}`;
  }

  // ----------------------------------------------------------------------- API
  async function api(path, { method = 'GET', body } = {}) {
    let res;
    try {
      res = await fetch(`/api/admin${path}`, {
        method,
        credentials: 'same-origin',
        headers: { 'x-admin': '1', ...(body ? { 'content-type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw Object.assign(new Error('network'), { status: 0, data: {} });
    }
    let data = {};
    try { data = await res.json(); } catch { /* пустой ответ */ }
    if (res.status === 401 && path !== '/login') {
      showLogin(path === '/me' ? '' : 'Сессия закончилась — войдите снова.');
      throw Object.assign(new Error('unauthorized'), { status: 401, data, handled: true });
    }
    if (!res.ok) throw Object.assign(new Error(data.error || `http_${res.status}`), { status: res.status, data });
    return data;
  }
  function errorText(e) {
    if (e.status === 0) return 'Нет связи с сервером. Проверьте интернет.';
    if (e.message === 'busy') return 'Сервер занят — попробуйте ещё раз.';
    if (e.message === 'not_found') return 'Запись не найдена — возможно, её уже изменили. Обновите страницу.';
    return `Не получилось: ${e.message}`;
  }
  function handleError(e) {
    if (e.handled) return;
    toast(errorText(e));
  }

  let toastTimer;
  function toast(text, link) {
    toastEl.textContent = '';
    toastEl.append(h('span', null, text));
    if (link) toastEl.append(h('a', { href: link.href, target: '_blank', rel: 'noopener' }, link.label));
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.hidden = true; }, link ? 10000 : 4000);
  }

  // ------------------------------------------------------------ загрузка данных
  function applySettings(s) {
    state.settings = s.settings;
    state.services = s.services;
    state.byId = Object.fromEntries(s.services.map((x) => [x.id, x]));
    state.telegram = s.telegram;
    state.today = s.now.date;
    if (!state.day) state.day = state.today;
  }
  async function loadRange(from, to) {
    const r = await api(`/bookings?from=${from}&to=${to}`);
    for (let d = from; d <= to; d = addDays(d, 1)) delete state.days[d];
    Object.assign(state.days, r.days);
    state.loaded = state.loaded
      ? { from: from < state.loaded.from ? from : state.loaded.from, to: to > state.loaded.to ? to : state.loaded.to }
      : { from, to };
  }
  const mainRange = () => [addDays(state.today, -7), addDays(state.today, 90)];
  async function loadAll() {
    applySettings(await api('/settings'));
    state.loaded = null;
    state.days = {};
    await loadRange(...mainRange());
    if (state.day < state.loaded.from || state.day > state.loaded.to) await loadRange(addDays(state.day, -7), addDays(state.day, 14));
  }
  async function refresh(rerender = true) {
    await loadRange(...mainRange());
    if (state.day < mainRange()[0] || state.day > mainRange()[1]) await loadRange(addDays(state.day, -7), addDays(state.day, 14));
    if (rerender && state.view !== 'settings') render();
    else updateBadge();
  }

  const allBookings = () => Object.values(state.days).flat();
  const pending = () => allBookings().filter((b) => b.kind === 'booking' && b.status === 'new').sort(byStart);

  function updateBadge() {
    const n = state.settings ? pending().length : 0;
    badge.hidden = !n;
    badge.textContent = n ? String(n) : '';
    document.title = `${n ? `(${n}) ` : ''}Админка · Scarlett`;
  }

  // -------------------------------------------------------------------- вход
  function showLogin(message) {
    state.settings = null;
    nav.hidden = true;
    logoutBtn.hidden = true;
    if (editor.open) editor.close();
    updateBadge();
    const input = h('input', { class: 'control', type: 'password', id: 'pw', name: 'password', autocomplete: 'current-password', required: true });
    const err = h('p', { class: 'adm-form__error', role: 'alert', hidden: !message }, message || '');
    const submit = h('button', { class: 'btn btn--primary btn--lg btn--block', type: 'submit' }, 'Войти');
    const form = h('form', {
      class: 'form-card adm-login',
      async onsubmit(e) {
        e.preventDefault();
        submit.disabled = true;
        err.hidden = true;
        try {
          await api('/login', { method: 'POST', body: { password: input.value } });
          await loadAll();
          route();
        } catch (ex) {
          submit.disabled = false;
          err.hidden = false;
          if (ex.status === 401) err.textContent = 'Неверный пароль.';
          else if (ex.status === 429) err.textContent = `Слишком много попыток. Попробуйте через ${Math.ceil((ex.data.retryAfter || 900) / 60)} мин.`;
          else if (ex.status === 503) err.textContent = 'Пароль админки не задан на сервере (переменная ADMIN_PASSWORD).';
          else err.textContent = errorText(ex);
          input.select();
        }
      },
    },
    h('h1', { class: 'adm-title' }, 'Вход в админку'),
    h('label', { class: 'label', for: 'pw' }, 'Пароль'),
    input, err, submit);
    app.textContent = '';
    app.append(form);
    input.focus();
  }
  logoutBtn.addEventListener('click', async () => {
    try { await api('/logout', { method: 'POST' }); } catch { /* всё равно выходим */ }
    location.hash = '';
    showLogin();
  });

  // ----------------------------------------------------------------- маршруты
  function route() {
    const v = location.hash.slice(1);
    state.view = ['requests', 'schedule', 'settings'].includes(v) ? v : 'requests';
    nav.hidden = false;
    logoutBtn.hidden = false;
    for (const a of nav.querySelectorAll('a')) {
      if (a.dataset.view === state.view) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    render();
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', () => { if (state.settings) route(); });

  function render() {
    if (!state.settings) return;
    updateBadge();
    app.textContent = '';
    if (!state.settings.configured && state.view !== 'settings') {
      app.append(h('div', { class: 'adm-banner' },
        h('p', null, 'Онлайн-запись на сайте выключена, пока вы не сохраните настройки: рабочие дни, часы и длительность услуг. Сейчас клиенты видят телефон и мессенджеры.'),
        h('a', { class: 'btn btn--primary btn--sm', href: '#settings' }, 'Открыть настройки')));
    }
    if (state.view === 'requests') app.append(viewRequests());
    else if (state.view === 'schedule') app.append(viewSchedule());
    else app.append(viewSettings());
  }

  // ---------------------------------------------------------------- карточка
  function bookingCard(b, { compact = false } = {}) {
    const when = h('p', { class: 'adm-card__when' }, h('strong', null, compact ? `${b.start}–${b.end}` : dayShort(b.date)), compact ? null : ` · ${b.start}–${b.end}`);
    if (b.kind === 'block') {
      return h('article', { class: 'adm-card adm-card--block' },
        h('div', { class: 'adm-card__top' }, h('span', { class: 'badge badge--block' }, 'Занято'), when),
        h('p', { class: 'adm-card__title' }, b.title || 'Занято'),
        b.note ? h('p', { class: 'adm-card__note' }, b.note) : null,
        h('div', { class: 'adm-card__actions' }, btn('btn--ghost btn--sm', 'Изменить', () => openEditor(b), 'edit')));
    }
    const svc = state.byId[b.serviceId];
    const actions = h('div', { class: 'adm-card__actions' });
    if (b.status === 'new') actions.append(btn('btn--primary btn--sm', 'Подтвердить', () => setStatus(b, 'confirmed'), 'check'));
    actions.append(btn('btn--ghost btn--sm', 'Изменить', () => openEditor(b), 'edit'));
    if (b.status !== 'cancelled') actions.append(btn('btn--ghost btn--sm btn--danger', 'Отменить', () => cancelBooking(b), 'close'));
    return h('article', { class: `adm-card adm-card--${b.status}` },
      h('div', { class: 'adm-card__top' }, h('span', { class: `badge badge--${b.status}` }, STATUS[b.status]), when),
      h('p', { class: 'adm-card__title' }, b.service || (svc && svc.full.ru) || 'Услуга', b.price ? h('span', { class: 'adm-card__price' }, ` · ${b.price}`) : null),
      h('p', { class: 'adm-card__client' }, b.name || 'Без имени', b.lang === 'et' ? h('span', { class: 'tag', title: 'Клиент писал на эстонском' }, 'ET') : null),
      b.phone ? h('p', { class: 'adm-card__phone' },
        h('a', { href: telHref(b.phone) }, b.phone),
        h('a', { class: 'icon-btn', href: telHref(b.phone), 'aria-label': `Позвонить: ${b.phone}` }, icon('phone')),
        b.status !== 'cancelled' ? h('a', { class: 'icon-btn', href: waConfirm(b), target: '_blank', rel: 'noopener', 'aria-label': 'Написать в WhatsApp (готовый текст подтверждения)' }, icon('whatsapp')) : null) : null,
      b.comment ? h('p', { class: 'adm-card__comment' }, b.comment) : null,
      b.note ? h('p', { class: 'adm-card__note' }, `Заметка: ${b.note}`) : null,
      compact ? null : h('p', { class: 'adm-card__meta' }, `${b.source === 'site' ? 'Заявка с сайта' : 'Добавлено вручную'} · ${fCreated.format(new Date(b.createdAt))}`),
      actions);
  }

  async function setStatus(b, status) {
    try {
      await api(`/bookings/${b.date}/${b.id}`, { method: 'PATCH', body: { status } });
      if (status === 'confirmed' && b.phone) toast('Запись подтверждена.', { href: waConfirm(b), label: 'Сообщить клиенту в WhatsApp' });
      else toast(status === 'cancelled' ? 'Запись отменена, время освободилось.' : 'Сохранено.');
      await refresh();
    } catch (e) { handleError(e); }
  }
  function cancelBooking(b) {
    const who = b.name ? `${b.name}, ` : '';
    if (window.confirm(`Отменить запись: ${who}${dayShort(b.date)}, ${b.start}?\nВремя освободится для других клиентов.`)) setStatus(b, 'cancelled');
  }

  // ------------------------------------------------------------------ заявки
  function viewRequests() {
    const list = pending();
    const upcoming = allBookings()
      .filter((b) => b.kind === 'booking' && b.status === 'confirmed' && b.date >= state.today && b.date <= addDays(state.today, 6))
      .sort(byStart);
    return h('section', { class: 'adm-section' },
      h('div', { class: 'adm-head' },
        h('h1', { class: 'adm-title' }, 'Новые заявки'),
        btn('btn--ghost btn--sm', 'Обновить', async () => { try { await refresh(); toast('Обновлено.'); } catch (e) { handleError(e); } }, 'refresh')),
      list.length
        ? h('ul', { class: 'adm-list' }, list.map((b) => h('li', null, bookingCard(b))))
        : h('p', { class: 'adm-empty' }, 'Новых заявок нет. Все записи — во вкладке «Расписание».'),
      h('h2', { class: 'adm-subtitle' }, 'Подтверждённые на 7 дней'),
      upcoming.length
        ? h('ul', { class: 'adm-list' }, upcoming.map((b) => h('li', null, bookingCard(b))))
        : h('p', { class: 'adm-empty' }, 'На ближайшую неделю подтверждённых записей нет.'));
  }

  // -------------------------------------------------------------- расписание
  async function goDay(day) {
    if (!day) return;
    state.day = day;
    if (!state.loaded || day < state.loaded.from || day > state.loaded.to) {
      try { await loadRange(addDays(day, -7), addDays(day, 14)); } catch (e) { handleError(e); }
    }
    render();
  }
  function weekStrip(d) {
    const monday = addDays(d, -((asDate(d).getUTCDay() + 6) % 7));
    return h('div', { class: 'adm-week', role: 'group', 'aria-label': 'Дни недели' }, Array.from({ length: 7 }, (_, i) => {
      const day = addDays(monday, i);
      const list = state.days[day] || [];
      const n = list.filter((b) => b.kind === 'booking' && b.status !== 'cancelled').length;
      const hasNew = list.some((b) => b.kind === 'booking' && b.status === 'new');
      const cls = ['adm-week__day', day === d && 'is-active', day === state.today && 'is-today', !dayHours(day) && 'is-off'].filter(Boolean).join(' ');
      return h('button', { type: 'button', class: cls, 'aria-pressed': day === d ? 'true' : 'false', 'aria-label': `${dayLong(day)}${n ? `, записей: ${n}` : ''}`, onclick: () => goDay(day) },
        h('span', { class: 'adm-week__wd' }, fWd.format(asDate(day))),
        h('span', { class: 'adm-week__num' }, String(Number(day.slice(8)))),
        n ? h('span', { class: `adm-week__count${hasNew ? ' has-new' : ''}` }, String(n)) : null);
    }));
  }
  function viewSchedule() {
    const d = state.day;
    const hours = dayHours(d);
    const lunch = state.settings.lunch;
    const special = Object.prototype.hasOwnProperty.call(state.settings.special, d);
    const list = (state.days[d] || []).slice().sort((a, b) => a.start.localeCompare(b.start));
    const active = list.filter((b) => b.kind === 'block' || b.status !== 'cancelled');
    const cancelled = list.filter((b) => b.kind === 'booking' && b.status === 'cancelled');

    const items = [];
    const entries = active.map((b) => ({ s: toMin(b.start), e: toMin(b.end), b }));
    if (hours && lunch) entries.push({ s: toMin(lunch.from), e: toMin(lunch.to), lunch: true });
    entries.sort((a, b) => a.s - b.s);
    let cursor = hours ? toMin(hours.from) : null;
    const close = hours ? toMin(hours.to) : null;
    const gap = (from, to) => {
      if (to - from < 15) return;
      items.push(h('li', { class: 'adm-gap' },
        h('span', null, `Свободно ${toHHMM(from)}–${toHHMM(to)}`),
        h('button', { class: 'link-btn', type: 'button', onclick: () => openEditor(null, { kind: 'booking', date: d, start: toHHMM(from) }) }, '+ записать')));
    };
    for (const it of entries) {
      if (cursor !== null && it.s > cursor) gap(cursor, Math.min(it.s, close));
      items.push(it.lunch
        ? h('li', { class: 'adm-lunch' }, `Перерыв ${lunch.from}–${lunch.to}`)
        : h('li', null, bookingCard(it.b, { compact: true })));
      if (cursor !== null) cursor = Math.max(cursor, it.e);
    }
    if (cursor !== null && close > cursor) gap(cursor, close);
    if (!items.length) items.push(h('li', { class: 'adm-empty' }, hours ? 'Записей нет' : 'Выходной, записей нет'));

    const section = h('section', { class: 'adm-section' },
      h('div', { class: 'adm-daynav' },
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Предыдущий день', onclick: () => goDay(addDays(d, -1)) }, icon('chevron-left')),
        h('div', null, h('h1', { class: 'adm-title' }, dayLong(d)), d === state.today ? h('span', { class: 'tag' }, 'сегодня') : null),
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Следующий день', onclick: () => goDay(addDays(d, 1)) }, icon('chevron-right'))),
      h('div', { class: 'adm-daynav__row' },
        h('input', { class: 'control adm-date', type: 'date', value: d, 'aria-label': 'Перейти к дате', onchange: (e) => goDay(e.target.value) }),
        d !== state.today ? btn('btn--ghost btn--sm', 'Сегодня', () => goDay(state.today)) : null),
      weekStrip(d),
      h('p', { class: 'adm-hours' },
        hours ? `Рабочее время ${hours.from}–${hours.to}${lunch ? ` · перерыв ${lunch.from}–${lunch.to}` : ''}` : 'Выходной',
        special ? h('span', { class: 'tag' }, 'особый день') : null),
      h('div', { class: 'adm-toolbar' },
        btn('btn--primary btn--sm', 'Запись', () => openEditor(null, { kind: 'booking', date: d }), 'plus'),
        btn('btn--ghost btn--sm', 'Занять время', () => openEditor(null, { kind: 'block', date: d }), 'plus')),
      h('ol', { class: 'adm-timeline' }, items));
    if (cancelled.length) {
      section.append(h('button', {
        class: 'link-btn adm-toggle',
        type: 'button',
        onclick: () => { state.showCancelled = !state.showCancelled; render(); },
      }, state.showCancelled ? 'Скрыть отменённые' : `Показать отменённые (${cancelled.length})`));
      if (state.showCancelled) section.append(h('ul', { class: 'adm-list' }, cancelled.map((b) => h('li', null, bookingCard(b, { compact: true })))));
    }
    return section;
  }

  // ------------------------------------------------------------ окно записи
  function serviceSelect(value) {
    const groups = {};
    for (const s of state.services) (groups[s.category] ||= { name: s.categoryName.ru, items: [] }).items.push(s);
    return h('select', { class: 'control', id: 'ed-service', required: true },
      h('option', { value: '' }, 'Выберите услугу'),
      Object.values(groups).map((g) => h('optgroup', { label: g.name },
        g.items.map((s) => h('option', { value: s.id, selected: s.id === value }, `${s.full.ru} — ${s.price}`)))));
  }
  const field = (label, control, id, extra) => h('div', { class: 'field' }, h('label', { class: 'label', for: id }, label), control, extra || null);

  function openEditor(b, preset = {}) {
    const kind = b ? b.kind : preset.kind || 'booking';
    const isBlock = kind === 'block';
    const data = b ? { ...b } : {
      kind,
      date: preset.date || state.day || state.today,
      start: preset.start || '',
      serviceId: '',
      duration: isBlock ? 60 : null,
      status: 'confirmed',
      name: '',
      phone: '',
      comment: '',
      note: '',
      title: isBlock ? 'Занято' : '',
    };
    const title = b ? (isBlock ? 'Занятое время' : 'Запись') : (isBlock ? 'Занять время' : 'Новая запись');
    const errBox = h('p', { class: 'adm-form__error', role: 'alert', hidden: true });

    const date = h('input', { class: 'control', type: 'date', id: 'ed-date', value: data.date, required: true });
    const start = h('input', { class: 'control', type: 'time', id: 'ed-start', value: data.start, step: 300, required: true });
    const note = h('textarea', { class: 'control', id: 'ed-note', rows: 2, maxlength: 600 });
    note.value = data.note || '';
    const fields = [];
    let collect;

    if (isBlock) {
      const what = h('input', { class: 'control', type: 'text', id: 'ed-title', value: data.title || 'Занято', maxlength: 60 });
      const end = h('input', { class: 'control', type: 'time', id: 'ed-end', value: b ? b.end : '', step: 300, required: true });
      fields.push(
        field('Что', what, 'ed-title'),
        field('Дата', date, 'ed-date', h('p', { class: 'adm-free__note' }, 'Чтобы закрыть весь день или отпуск, добавьте дни в «Особые дни» в настройках.')),
        h('div', { class: 'adm-grid2' }, field('С', start, 'ed-start'), field('До', end, 'ed-end')),
        field('Заметка', note, 'ed-note'));
      collect = () => {
        const dur = end.value && start.value ? toMin(end.value) - toMin(start.value) : 0;
        if (dur <= 0) throw new Error('«До» должно быть позже, чем «С».');
        return { kind: 'block', title: what.value, date: date.value, start: start.value, duration: dur, note: note.value };
      };
    } else {
      const service = serviceSelect(data.serviceId);
      const svcDuration = () => (service.value ? state.settings.durations[service.value] : 60);
      const duration = h('input', { class: 'control', type: 'number', id: 'ed-duration', min: 5, max: 600, step: 5, value: data.duration || svcDuration() });
      let durationTouched = Boolean(b);
      const endNote = h('p', { class: 'adm-free__note' });
      const free = h('div', { class: 'adm-free', role: 'group', 'aria-label': 'Свободное время' });
      const freeNote = h('p', { class: 'adm-free__note' });
      const name = h('input', { class: 'control', type: 'text', id: 'ed-name', value: data.name, maxlength: 80, autocomplete: 'off' });
      const phone = h('input', { class: 'control', type: 'tel', id: 'ed-phone', value: data.phone, maxlength: 25, autocomplete: 'off' });
      const comment = h('textarea', { class: 'control', id: 'ed-comment', rows: 2, maxlength: 600 });
      comment.value = data.comment || '';
      const status = h('select', { class: 'control', id: 'ed-status' },
        Object.entries(STATUS).map(([v, l]) => h('option', { value: v, selected: v === data.status }, l)));

      const showEnd = () => {
        endNote.textContent = start.value && duration.value ? `Закончится в ${toHHMM(Math.min(toMin(start.value) + Number(duration.value), 1439))}` : '';
      };
      let slotReq = 0;
      const loadFree = async () => {
        free.textContent = '';
        freeNote.textContent = '';
        if (!date.value || !duration.value) return;
        const req = (slotReq += 1);
        try {
          const q = new URLSearchParams({ date: date.value, duration: duration.value, service: service.value || '' });
          if (b) q.set('exclude', b.id);
          const r = await api(`/slots?${q}`);
          if (req !== slotReq) return;
          if (!r.hours) freeNote.textContent = 'По графику это выходной — время можно указать вручную.';
          else if (!r.slots.length) freeNote.textContent = 'Свободного времени нет — можно указать время вручную.';
          else freeNote.textContent = 'Свободно — нажмите, чтобы выбрать:';
          for (const s of r.slots) {
            free.append(h('button', {
              type: 'button',
              'aria-pressed': s === start.value ? 'true' : 'false',
              onclick: () => {
                start.value = s;
                for (const x of free.children) x.setAttribute('aria-pressed', x.textContent === s ? 'true' : 'false');
                showEnd();
              },
            }, s));
          }
        } catch (e) { if (!e.handled) freeNote.textContent = errorText(e); }
      };
      service.addEventListener('change', () => { if (!durationTouched) duration.value = svcDuration(); showEnd(); loadFree(); });
      duration.addEventListener('input', () => { durationTouched = true; showEnd(); });
      duration.addEventListener('change', loadFree);
      date.addEventListener('change', loadFree);
      start.addEventListener('input', () => {
        for (const x of free.children) x.setAttribute('aria-pressed', x.textContent === start.value ? 'true' : 'false');
        showEnd();
      });

      fields.push(
        field('Услуга', service, 'ed-service'),
        h('div', { class: 'adm-grid2' }, field('Дата', date, 'ed-date'), field('Время', start, 'ed-start')),
        h('div', null, freeNote, free),
        field('Длительность, мин', duration, 'ed-duration', endNote),
        b ? field('Статус', status, 'ed-status') : null,
        h('div', { class: 'adm-grid2' }, field('Имя', name, 'ed-name'), field('Телефон', phone, 'ed-phone')),
        field('Комментарий клиента', comment, 'ed-comment'),
        field('Заметка (видна только вам)', note, 'ed-note'));
      collect = () => ({
        kind: 'booking',
        serviceId: service.value,
        date: date.value,
        start: start.value,
        duration: Number(duration.value),
        ...(b ? { status: status.value } : {}),
        name: name.value,
        phone: phone.value,
        comment: comment.value,
        note: note.value,
      });
      showEnd();
      loadFree();
    }

    const save = async (force) => {
      errBox.hidden = true;
      let body;
      try { body = collect(); } catch (e) { errBox.textContent = e.message; errBox.hidden = false; return; }
      if (force) body.force = true;
      try {
        if (b) await api(`/bookings/${b.date}/${b.id}`, { method: 'PATCH', body });
        else await api('/bookings', { method: 'POST', body });
        editor.close();
        toast('Сохранено.');
        await refresh();
      } catch (e) {
        if (e.status === 409 && e.data.error === 'overlap') {
          const list = e.data.with.map((x) => `${x.start}–${x.end} ${x.name || ''}`.trim()).join(', ');
          if (window.confirm(`Время пересекается: ${list}.\nВсё равно сохранить?`)) save(true);
          return;
        }
        if (e.status === 400 && e.data.fields) {
          const names = { date: 'дату', start: 'время', service: 'услугу', duration: 'длительность (5–600 мин)', name: 'имя или телефон', status: 'статус' };
          errBox.textContent = `Проверьте: ${e.data.fields.map((x) => names[x] || x).join(', ')}.`;
          errBox.hidden = false;
          return;
        }
        if (e.handled) return;
        errBox.textContent = errorText(e);
        errBox.hidden = false;
      }
    };
    const remove = async () => {
      if (!window.confirm('Удалить запись навсегда? Это нельзя отменить.\nЕсли клиент просто не придёт — лучше «Отменить».')) return;
      try {
        await api(`/bookings/${b.date}/${b.id}`, { method: 'DELETE' });
        editor.close();
        toast('Запись удалена.');
        await refresh();
      } catch (e) { handleError(e); }
    };

    const form = h('form', { class: 'adm-form', onsubmit: (e) => { e.preventDefault(); save(false); } },
      fields,
      errBox,
      h('div', { class: 'adm-form__actions' },
        h('button', { class: 'btn btn--primary btn--lg btn--block', type: 'submit' }, 'Сохранить'),
        b ? btn('btn--ghost btn--block btn--danger', 'Удалить', remove, 'trash') : null,
        btn('btn--block sheet__close', 'Закрыть', () => editor.close())));
    editor.textContent = '';
    editor.append(h('div', { class: 'sheet__inner' }, h('h2', { class: 'sheet__title', id: 'editor-title' }, title), form));
    editor.showModal();
  }
  editor.addEventListener('click', (e) => { if (e.target === editor) editor.close(); });

  // --------------------------------------------------------------- настройки
  function viewSettings() {
    const s = JSON.parse(JSON.stringify(state.settings));
    const DEFAULT = { from: '09:00', to: '19:00' };

    // Рабочие дни
    const weekRows = WEEK.map(([key, label]) => {
      const cur = s.weekly[key];
      const on = h('input', { type: 'checkbox', checked: Boolean(cur) });
      const from = h('input', { class: 'control adm-time', type: 'time', step: 900, value: (cur || DEFAULT).from, 'aria-label': `${label}: с`, disabled: !cur });
      const to = h('input', { class: 'control adm-time', type: 'time', step: 900, value: (cur || DEFAULT).to, 'aria-label': `${label}: до`, disabled: !cur });
      const row = h('div', { class: `adm-row${cur ? '' : ' is-off'}` }, h('label', { class: 'adm-check' }, on, label), from, to);
      on.addEventListener('change', () => { from.disabled = !on.checked; to.disabled = !on.checked; row.classList.toggle('is-off', !on.checked); });
      return { key, label, on, from, to, row };
    });

    // Перерыв
    const lunchOn = h('input', { type: 'checkbox', checked: Boolean(s.lunch) });
    const lunchFrom = h('input', { class: 'control adm-time', type: 'time', step: 900, value: (s.lunch || { from: '13:00' }).from, 'aria-label': 'Перерыв: с', disabled: !s.lunch });
    const lunchTo = h('input', { class: 'control adm-time', type: 'time', step: 900, value: (s.lunch || { to: '14:00' }).to, 'aria-label': 'Перерыв: до', disabled: !s.lunch });
    lunchOn.addEventListener('change', () => { lunchFrom.disabled = !lunchOn.checked; lunchTo.disabled = !lunchOn.checked; });

    // Особые дни
    const specialList = h('div', { class: 'adm-special' });
    const renderSpecial = () => {
      specialList.textContent = '';
      const dates = Object.keys(s.special).sort();
      if (!dates.length) specialList.append(h('p', { class: 'adm-box__text' }, 'Особых дней нет.'));
      for (const d of dates) {
        const v = s.special[d];
        specialList.append(h('div', { class: 'adm-special__row' },
          h('span', null, h('strong', null, dayShort(d)), ' — ', v ? `${v.from}–${v.to}` : 'выходной'),
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Убрать ${dayShort(d)}`, onclick: () => { delete s.special[d]; renderSpecial(); } }, icon('trash'))));
      }
    };
    renderSpecial();
    const spDate = h('input', { class: 'control', type: 'date', min: state.today, 'aria-label': 'Дата' });
    const spType = h('select', { class: 'control', 'aria-label': 'Что в этот день' }, h('option', { value: 'off' }, 'Выходной'), h('option', { value: 'hours' }, 'Другие часы'));
    const spFrom = h('input', { class: 'control', type: 'time', step: 900, value: '10:00', 'aria-label': 'С', disabled: true });
    const spTo = h('input', { class: 'control', type: 'time', step: 900, value: '16:00', 'aria-label': 'До', disabled: true });
    spType.addEventListener('change', () => { spFrom.disabled = spTo.disabled = spType.value === 'off'; });
    const spAdd = btn('btn--ghost btn--sm', 'Добавить', () => {
      if (!spDate.value) { toast('Выберите дату.'); return; }
      if (spType.value === 'hours' && !(spFrom.value && spTo.value && spFrom.value < spTo.value)) { toast('Проверьте часы: «С» раньше, чем «До».'); return; }
      s.special[spDate.value] = spType.value === 'off' ? null : { from: spFrom.value, to: spTo.value };
      spDate.value = '';
      renderSpecial();
    }, 'plus');

    // Длительность услуг
    const durInputs = {};
    const groups = {};
    for (const svc of state.services) (groups[svc.category] ||= { name: svc.categoryName.ru, items: [] }).items.push(svc);
    const durBlocks = Object.values(groups).map((g) => [
      h('p', { class: 'adm-cat' }, g.name),
      g.items.map((svc) => {
        const id = `dur-${svc.id}`;
        durInputs[svc.id] = h('input', { class: 'control', type: 'number', id, min: 5, max: 600, step: 5, value: s.durations[svc.id], inputmode: 'numeric' });
        return h('div', { class: 'adm-dur' }, h('label', { for: id }, svc.full.ru), durInputs[svc.id]);
      }),
    ]);

    // Правила записи
    const select = (label, id, value, options) => field(label, h('select', { class: 'control', id },
      options.map(([v, l]) => h('option', { value: v, selected: Number(v) === Number(value) }, l))), id);
    const rules = h('div', { class: 'adm-selects' },
      select('Время записи с шагом', 'st-step', s.step, [10, 15, 20, 30, 45, 60].map((v) => [v, `${v} мин`])),
      select('Перерыв между клиентами', 'st-buffer', s.buffer, [0, 5, 10, 15, 20, 30, 45, 60].map((v) => [v, v ? `${v} мин` : 'без перерыва'])),
      select('Записаться можно не позднее чем за', 'st-lead', s.leadHours, [0, 1, 2, 3, 4, 6, 12, 24, 48].map((v) => [v, v ? `${v} ч` : 'в любое время'])),
      select('Запись открыта вперёд на', 'st-horizon', s.horizonDays, [7, 14, 21, 30, 45, 60, 90].map((v) => [v, `${v} дней`])),
      select('Хранить прошедшие записи', 'st-retention', s.retentionMonths, [3, 6, 12, 24, 36].map((v) => [v, `${v} мес.`])));

    // Telegram
    const tg = state.telegram;
    const tgBox = h('div', { class: 'adm-tg' });
    if (!tg.tokenSet) {
      tgBox.append(h('p', { class: 'adm-box__text' }, 'Не настроено: на Netlify не задан токен бота (переменная TELEGRAM_BOT_TOKEN). Как его получить — в README, раздел про Telegram.'));
    } else if (!tg.chatConnected) {
      tgBox.append(
        h('ol', null,
          h('li', null, 'Откройте своего бота в Telegram и нажмите «Start».'),
          h('li', null, 'Вернитесь сюда и нажмите «Подключить».')),
        btn('btn--primary btn--sm', 'Подключить', async () => {
          try {
            const r = await api('/telegram/connect', { method: 'POST' });
            toast(`Подключено${r.chat.name ? `: ${r.chat.name}` : ''}. В Telegram пришло проверочное сообщение.`);
            applySettings(await api('/settings'));
            render();
          } catch (e) {
            if (e.data && e.data.error === 'telegram_no_chat') toast('Бот ещё не получил ваше сообщение. Откройте бота, нажмите «Start» и повторите.');
            else handleError(e);
          }
        }));
    } else {
      tgBox.append(
        h('p', null, '✓ Уведомления о новых заявках приходят в Telegram.'),
        h('div', { class: 'adm-toolbar' },
          btn('btn--ghost btn--sm', 'Отправить тест', async () => {
            try {
              const r = await api('/telegram/test', { method: 'POST' });
              toast(r.sent ? 'Тестовое сообщение отправлено.' : 'Не удалось отправить. Проверьте токен бота.');
            } catch (e) { handleError(e); }
          }),
          btn('btn--ghost btn--sm btn--danger', 'Отключить', async () => {
            if (!window.confirm('Отключить уведомления в Telegram?')) return;
            try {
              applySettings(await api('/settings', { method: 'PUT', body: { ...state.settings, telegramDisconnect: true } }));
              render();
            } catch (e) { handleError(e); }
          })));
    }

    const saveError = h('p', { class: 'adm-form__error', role: 'alert', hidden: true });
    const collect = () => {
      const weekly = {};
      for (const r of weekRows) {
        if (!r.on.checked) { weekly[r.key] = null; continue; }
        if (!(r.from.value && r.to.value && r.from.value < r.to.value)) throw new Error(`${r.label}: время «с» должно быть раньше «до».`);
        weekly[r.key] = { from: r.from.value, to: r.to.value };
      }
      if (lunchOn.checked && !(lunchFrom.value && lunchTo.value && lunchFrom.value < lunchTo.value)) throw new Error('Перерыв: время «с» должно быть раньше «до».');
      const durations = {};
      for (const [id, input] of Object.entries(durInputs)) {
        const m = Math.round(Number(input.value));
        if (!(m >= 5 && m <= 600)) throw new Error(`Длительность «${state.byId[id].full.ru}»: от 5 до 600 минут.`);
        durations[id] = m;
      }
      const val = (id) => Number(document.getElementById(id).value);
      return {
        weekly,
        lunch: lunchOn.checked ? { from: lunchFrom.value, to: lunchTo.value } : null,
        special: s.special,
        durations,
        step: val('st-step'),
        buffer: val('st-buffer'),
        leadHours: val('st-lead'),
        horizonDays: val('st-horizon'),
        retentionMonths: val('st-retention'),
      };
    };
    const form = h('form', {
      class: 'adm-settings',
      async onsubmit(e) {
        e.preventDefault();
        saveError.hidden = true;
        let body;
        try { body = collect(); } catch (ex) { saveError.textContent = ex.message; saveError.hidden = false; return; }
        if (!Object.values(body.weekly).some(Boolean)) { saveError.textContent = 'Отметьте хотя бы один рабочий день.'; saveError.hidden = false; return; }
        const wasConfigured = state.settings.configured;
        try {
          applySettings(await api('/settings', { method: 'PUT', body }));
          toast(wasConfigured ? 'Настройки сохранены.' : 'Настройки сохранены — онлайн-запись на сайте включена.');
          await refresh(false);
          render();
        } catch (ex) { handleError(ex); }
      },
    },
    h('h1', { class: 'adm-title' }, 'Настройки'),
    !state.settings.configured ? h('div', { class: 'adm-banner' }, h('p', null, 'Заполните рабочие дни, часы и длительность услуг и нажмите «Сохранить» — после этого клиенты смогут записываться на сайте.')) : null,
    h('section', { class: 'adm-box' }, h('h2', null, 'Рабочие дни и часы'), weekRows.map((r) => r.row)),
    h('section', { class: 'adm-box' }, h('h2', null, 'Перерыв'),
      h('div', { class: 'adm-row' }, h('label', { class: 'adm-check' }, lunchOn, 'Каждый рабочий день'), lunchFrom, lunchTo)),
    h('section', { class: 'adm-box' }, h('h2', null, 'Особые дни'),
      h('p', { class: 'adm-box__text' }, 'Отпуск, праздники или другие часы работы в конкретный день.'),
      specialList,
      h('div', { class: 'adm-add' }, spDate, spType, spFrom, spTo, spAdd)),
    h('section', { class: 'adm-box' }, h('h2', null, 'Длительность услуг'),
      h('p', { class: 'adm-box__text' }, 'От длительности зависит, какое время увидят клиенты. Заполнено так: классический маникюр и эстетический педикюр — 1 час, наращивание — 3 часа, остальное — 2 часа. Поправьте, если какой-то услуге нужно меньше.'),
      durBlocks),
    h('section', { class: 'adm-box' }, h('h2', null, 'Правила записи'), rules),
    h('section', { class: 'adm-box' }, h('h2', null, 'Уведомления в Telegram'), tgBox),
    h('div', { class: 'adm-savebar' }, saveError, h('button', { class: 'btn btn--primary btn--lg btn--block', type: 'submit' }, 'Сохранить настройки')));
    return form;
  }

  // --------------------------------------------------------------- запуск
  async function start() {
    try {
      const me = await api('/me');
      if (!me.authenticated) { showLogin(); return; }
    } catch (e) {
      if (!e.handled) app.replaceChildren(h('p', { class: 'adm-empty' }, errorText(e)));
      return;
    }
    try {
      await loadAll();
      route();
    } catch (e) { if (!e.handled) app.replaceChildren(h('p', { class: 'adm-empty' }, errorText(e))); }
  }

  // Новые заявки подгружаются сами раз в минуту (когда вкладка открыта)
  setInterval(() => {
    if (document.hidden || !state.settings || editor.open || state.view === 'settings') return;
    refresh().catch(() => {});
  }, 60000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && state.settings && !editor.open && state.view !== 'settings') refresh().catch(() => {});
  });

  start();
})();
