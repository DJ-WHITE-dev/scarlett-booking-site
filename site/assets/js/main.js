/* =============================================================================
   Scarlett — main.js (без библиотек)
   ============================================================================= */
(function () {
  'use strict';

  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var hasIO = 'IntersectionObserver' in window;

  /* ---------- 1. Просмотр с диска (file://): ссылки на папки → index.html ---------- */
  if (location.protocol === 'file:') {
    document.querySelectorAll('a[href]').forEach(function (a) {
      var href = a.getAttribute('href');
      if (/^([a-z]+:|#|\/\/)/i.test(href)) return;
      var i = href.indexOf('#');
      var path = i < 0 ? href : href.slice(0, i);
      var hash = i < 0 ? '' : href.slice(i);
      if (path && path.slice(-1) === '/') a.setAttribute('href', path + 'index.html' + hash);
    });
  }

  /* ---------- 2. Меню на телефоне ---------- */
  var menuBtn = document.querySelector('[data-menu-toggle]');
  var nav = document.getElementById('site-nav');
  if (menuBtn && nav) {
    var menuLabel = menuBtn.querySelector('.menu-btn__label');
    var menuIcon = menuBtn.querySelector('use');
    var isOpen = function () { return menuBtn.getAttribute('aria-expanded') === 'true'; };
    var setOpen = function (open) {
      menuBtn.setAttribute('aria-expanded', String(open));
      nav.classList.toggle('is-open', open);
      if (menuLabel) menuLabel.textContent = open ? menuBtn.dataset.labelClose : menuBtn.dataset.labelOpen;
      if (menuIcon) menuIcon.setAttribute('href', open ? '#i-close' : '#i-menu');
    };
    menuBtn.addEventListener('click', function () { setOpen(!isOpen()); });
    nav.addEventListener('click', function (e) { if (e.target.closest('a')) setOpen(false); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && isOpen()) { setOpen(false); menuBtn.focus(); }
    });
    document.addEventListener('click', function (e) {
      if (isOpen() && !nav.contains(e.target) && !menuBtn.contains(e.target)) setOpen(false);
    });
  }

  /* ---------- 3. Тень у закреплённой шапки (компьютер) ---------- */
  var header = document.querySelector('.site-header');
  if (header) {
    var onScroll = function () { header.classList.toggle('is-scrolled', window.scrollY > 4); };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  /* ---------- 4. Плавное появление блоков при прокрутке ----------
     Первый ответ IntersectionObserver прячет только блоки за пределами экрана,
     поэтому видимое при загрузке не мигает, а принудительного пересчёта раскладки нет. */
  if (hasIO && !reduceMotion) {
    var revealEls = document.querySelectorAll('.reveal');
    var seen = typeof WeakSet === 'function' ? new WeakSet() : null;
    var revealIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        var el = entry.target;
        var first = seen && !seen.has(el);
        if (seen) seen.add(el);
        if (entry.isIntersecting) {
          el.classList.remove('is-pending');
          revealIO.unobserve(el);
        } else if (first && entry.boundingClientRect.top > 0) {
          el.classList.add('is-pending');
        }
      });
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.05 });
    Array.prototype.forEach.call(revealEls, function (el) { revealIO.observe(el); });
  }

  /* ---------- 5. Нижняя панель «Позвонить / Написать / Записаться» ----------
     Прячется, пока видны кнопки первого экрана или форма записи. */
  var bar = document.querySelector('[data-callbar]');
  var blockers = document.querySelectorAll('[data-hide-callbar]');
  if (bar && blockers.length) {
    if (hasIO) {
      var visible = [];
      var barIO = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          var idx = visible.indexOf(entry.target);
          if (entry.isIntersecting && idx < 0) visible.push(entry.target);
          if (!entry.isIntersecting && idx > -1) visible.splice(idx, 1);
        });
        bar.classList.toggle('is-hidden', visible.length > 0);
      });
      Array.prototype.forEach.call(blockers, function (el) { barIO.observe(el); });
    } else {
      bar.classList.remove('is-hidden');
    }
  }

  /* ---------- 6. Вкладки прайса: подсветка текущего раздела ---------- */
  var tabLinks = Array.prototype.slice.call(document.querySelectorAll('[data-tab]'));
  if (tabLinks.length) {
    var setActive = function (link) {
      tabLinks.forEach(function (a) {
        var on = a === link;
        a.classList.toggle('is-active', on);
        if (on) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
      });
    };
    tabLinks.forEach(function (a) { a.addEventListener('click', function () { setActive(a); }); });
    if (hasIO) {
      var tabIO = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          var link = tabLinks.filter(function (a) { return a.hash === '#' + entry.target.id; })[0];
          if (link) setActive(link);
        });
      }, { rootMargin: '-35% 0px -60% 0px' });
      tabLinks.forEach(function (a) {
        var target = document.getElementById(a.hash.slice(1));
        if (target) tabIO.observe(target);
      });
    }
  }

  /* ---------- 7. Окно «Написать мастеру» (кнопка «Написать» в нижней панели) ----------
     Без поддержки <dialog> ссылка просто ведёт к блоку «Контакты». */
  var sheet = document.getElementById('msg-sheet');
  if (sheet && typeof sheet.showModal === 'function') {
    document.addEventListener('click', function (e) {
      var opener = e.target.closest('[data-open-messengers]');
      if (opener) {
        e.preventDefault();
        sheet.showModal();
        return;
      }
      if (e.target === sheet) sheet.close(); // нажатие на затемнённый фон
    });
    sheet.addEventListener('click', function (e) {
      if (e.target.closest('a')) sheet.close();
    });
  }

  /* ---------- 8. Онлайн-запись: свободные дни и время из расписания мастера ---------- */
  var bookingForm = document.getElementById('booking-form');
  if (bookingForm) initBooking(bookingForm);

  function initBooking(form) {
    var T = JSON.parse(document.getElementById('booking-i18n').textContent);
    var API = form.getAttribute('data-api') || '/api';
    var step1 = form.querySelector('[data-step="1"]');
    var step2 = form.querySelector('[data-step="2"]');
    var done = document.getElementById('booking-done');
    var off = document.getElementById('booking-off');
    var summary = form.querySelector('[data-summary]');
    var errorBox = form.querySelector('[data-form-error]');
    var errorText = errorBox.querySelector('[data-form-error-text]');
    var defaultError = errorText.textContent;
    var sendBtn = form.querySelector('[data-action="send"]');
    var editBtn = form.querySelector('[data-action="edit"]');
    var againBtn = done.querySelector('[data-action="again"]');
    var dayGroup = document.getElementById('f-day');
    var timeGroup = document.getElementById('f-time');
    var cal = form.querySelector('[data-cal]');
    var hint = form.querySelector('[data-cal-hint]');
    var slotsBox = form.querySelector('[data-slots]');
    var els = form.elements;
    var f = {
      service: els.namedItem('service'),
      name: els.namedItem('name'),
      phone: els.namedItem('phone'),
      comment: els.namedItem('comment'),
      hp: els.namedItem('hp')
    };
    var state = { days: null, today: null, date: null, time: null, fetchedAt: 0, req: 0 };
    var sending = false;

    var asDate = function (iso) { return new Date(iso + 'T00:00:00Z'); };
    var fmtLong = new Intl.DateTimeFormat(T.locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
    var fmtMonth = new Intl.DateTimeFormat(T.locale, { month: 'long', timeZone: 'UTC' });
    var fmtWd = new Intl.DateTimeFormat(T.locale, { weekday: 'short', timeZone: 'UTC' });
    var longDate = function (iso) { return fmtLong.format(asDate(iso)); };
    var cap = function (s) { return s.charAt(0).toUpperCase() + s.slice(1); };
    var toMin = function (hhmm) { return Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5)); };
    var weekdayNames = [];
    for (var w = 0; w < 7; w += 1) weekdayNames.push(fmtWd.format(new Date(Date.UTC(2024, 0, 1 + w)))); // 01.01.2024 — понедельник

    function el(tag, cls, text) {
      var node = document.createElement(tag);
      if (cls) node.className = cls;
      if (text !== undefined) node.textContent = text;
      return node;
    }
    function fetchJSON(url, opts) {
      return fetch(url, opts).then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (!res.ok) {
            var err = new Error(data.error || 'http_' + res.status);
            err.status = res.status;
            err.data = data;
            throw err;
          }
          return data;
        });
      });
    }

    // Запись ещё не настроена или сервер недоступен — показываем телефон и мессенджеры
    function showOff() {
      form.hidden = true;
      done.hidden = true;
      off.hidden = false;
    }
    fetchJSON(API + '/status').then(function (r) { if (!r.configured) showOff(); }).catch(showOff);

    /* --- календарь --- */
    function setHint(text, warning, withRetry) {
      hint.textContent = text || '';
      hint.hidden = !text;
      hint.classList.toggle('is-warning', Boolean(warning));
      if (withRetry) {
        var retry = el('button', 'link-btn', T.retry);
        retry.type = 'button';
        retry.addEventListener('click', loadAvailability);
        hint.appendChild(document.createTextNode(' '));
        hint.appendChild(retry);
      }
    }
    function slotsFor(date) {
      var days = state.days || [];
      for (var i = 0; i < days.length; i += 1) if (days[i].date === date) return days[i].slots;
      return [];
    }
    function clearSlots() {
      slotsBox.textContent = '';
      timeGroup.hidden = true;
    }
    function loadAvailability() {
      var id = f.service.value;
      state.days = null;
      cal.textContent = '';
      clearSlots();
      if (!id) { setHint(T.calHint); return; }
      setHint(T.calLoading);
      dayGroup.setAttribute('aria-busy', 'true');
      var req = (state.req += 1);
      fetchJSON(API + '/availability?service=' + encodeURIComponent(id)).then(function (data) {
        if (req !== state.req) return;
        dayGroup.removeAttribute('aria-busy');
        if (!data.configured) { showOff(); return; }
        state.days = data.days || [];
        state.today = data.today;
        state.fetchedAt = Date.now();
        renderCalendar();
      }).catch(function () {
        if (req !== state.req) return;
        dayGroup.removeAttribute('aria-busy');
        setHint(T.calError, true, true);
      });
    }
    function renderCalendar() {
      cal.textContent = '';
      var days = state.days || [];
      if (!days.some(function (d) { return d.slots.length; })) {
        state.date = null;
        state.time = null;
        clearSlots();
        setHint(T.calEmpty, true);
        return;
      }
      setHint('');
      if (state.date && !slotsFor(state.date).length) { state.date = null; state.time = null; }
      var months = [];
      days.forEach(function (d) {
        var key = d.date.slice(0, 7);
        var last = months[months.length - 1];
        if (!last || last.key !== key) { last = { key: key, days: [] }; months.push(last); }
        last.days.push(d);
      });
      months.forEach(function (m) { cal.appendChild(renderMonth(m)); });
      if (state.date) renderSlots(); else clearSlots();
    }
    function renderMonth(m) {
      var box = el('div', 'cal__month');
      box.appendChild(el('p', 'cal__title', cap(fmtMonth.format(asDate(m.key + '-01'))) + ' ' + m.key.slice(0, 4)));
      var grid = el('div', 'cal__grid');
      weekdayNames.forEach(function (name) {
        var h = el('span', 'cal__wd', name);
        h.setAttribute('aria-hidden', 'true');
        grid.appendChild(h);
      });
      var offset = (asDate(m.days[0].date).getUTCDay() + 6) % 7;
      for (var i = 0; i < offset; i += 1) grid.appendChild(el('span', 'cal__pad'));
      m.days.forEach(function (d) {
        var label = el('label', 'cal__day' + (d.date === state.today ? ' is-today' : ''));
        var input = document.createElement('input');
        input.type = 'radio';
        input.name = 'day';
        input.value = d.date;
        input.disabled = !d.slots.length;
        input.checked = d.date === state.date;
        input.setAttribute('aria-label', longDate(d.date) + (d.slots.length ? '' : ' — ' + T.dayFull));
        label.appendChild(input);
        label.appendChild(el('span', null, String(Number(d.date.slice(8)))));
        grid.appendChild(label);
      });
      box.appendChild(grid);
      return box;
    }
    function renderSlots() {
      slotsBox.textContent = '';
      var slots = slotsFor(state.date);
      if (!slots.length) { clearSlots(); return; }
      if (state.time && slots.indexOf(state.time) < 0) state.time = null;
      timeGroup.hidden = false;
      [[0, 720], [720, 1020], [1020, 1440]].forEach(function (range, idx) {
        var list = slots.filter(function (s) { var m = toMin(s); return m >= range[0] && m < range[1]; });
        if (!list.length) return;
        var group = el('div', 'slots__group');
        group.appendChild(el('p', 'slots__title', T.parts[idx]));
        var grid = el('div', 'slots__grid');
        list.forEach(function (s) {
          var label = el('label', 'slot');
          var input = document.createElement('input');
          input.type = 'radio';
          input.name = 'time';
          input.value = s;
          input.checked = s === state.time;
          label.appendChild(input);
          label.appendChild(el('span', null, s));
          grid.appendChild(label);
        });
        group.appendChild(grid);
        slotsBox.appendChild(group);
      });
    }
    cal.addEventListener('change', function (e) {
      if (e.target.name !== 'day') return;
      state.date = e.target.value;
      state.time = null;
      clearError(dayGroup);
      clearError(timeGroup);
      renderSlots();
    });
    slotsBox.addEventListener('change', function (e) {
      if (e.target.name !== 'time') return;
      state.time = e.target.value;
      clearError(timeGroup);
    });
    f.service.addEventListener('change', function () {
      clearError(f.service);
      clearError(dayGroup);
      loadAvailability();
    });
    // Кнопки «Записаться» с data-service сразу выбирают услугу в форме
    document.addEventListener('click', function (e) {
      var trigger = e.target.closest('[data-service]');
      if (!trigger) return;
      var id = trigger.getAttribute('data-service');
      if (f.service.value !== id && f.service.querySelector('option[value="' + id + '"]')) {
        f.service.value = id;
        clearError(f.service);
        loadAvailability();
      }
    });

    /* --- ошибки полей --- */
    function errorBoxOf(target) { return document.getElementById(target.id + '-error'); }
    function setError(target, msg) {
      var box = errorBoxOf(target);
      box.querySelector('span').textContent = msg;
      box.hidden = false;
      var group = target.tagName === 'FIELDSET';
      (group ? target : target.closest('.field')).classList.add('is-invalid');
      if (!group) target.setAttribute('aria-invalid', 'true');
      target.setAttribute('aria-describedby', box.id);
    }
    function clearError(target) {
      var box = errorBoxOf(target);
      if (!box || box.hidden) return;
      box.hidden = true;
      box.querySelector('span').textContent = '';
      (target.tagName === 'FIELDSET' ? target : target.closest('.field')).classList.remove('is-invalid');
      target.removeAttribute('aria-invalid');
      target.removeAttribute('aria-describedby');
    }
    [f.name, f.phone].forEach(function (input) {
      input.addEventListener('input', function () { clearError(input); });
    });

    function validate() {
      var first = null;
      var fail = function (target, msg, focusEl) {
        setError(target, msg);
        if (!first) first = focusEl || target;
      };
      if (!f.service.value) fail(f.service, T.err.service);
      else if (!state.date) fail(dayGroup, T.err.day, cal.querySelector('input:not(:disabled)') || f.service);
      else if (!state.time) fail(timeGroup, T.err.time, slotsBox.querySelector('input'));
      if (f.name.value.trim().length < 2) fail(f.name, T.err.name);
      var digits = f.phone.value.replace(/\D/g, '');
      if (!digits) fail(f.phone, T.err.phone);
      else if (digits.length < 7 || digits.length > 15) fail(f.phone, T.err.phoneBad);
      if (first) first.focus();
      return !first;
    }

    /* --- шаги --- */
    function scrollToEl(node) {
      node.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    }
    function showStep(n) {
      step1.hidden = n !== 1;
      step2.hidden = n !== 2;
      errorBox.hidden = true;
      scrollToEl(form);
      (n === 2 ? step2.querySelector('[data-focus]') : f.service).focus({ preventScroll: true });
    }
    function summaryRows() {
      var opt = f.service.options[f.service.selectedIndex];
      var rows = [
        [T.sum.service, opt.getAttribute('data-label')],
        [T.sum.price, opt.getAttribute('data-price'), 'price'],
        [T.sum.date, cap(longDate(state.date))],
        [T.sum.time, state.time],
        [T.sum.name, f.name.value.trim()],
        [T.sum.phone, f.phone.value.trim()]
      ];
      if (f.comment.value.trim()) rows.push([T.sum.comment, f.comment.value.trim()]);
      return rows;
    }
    function fillSummary() {
      var rows = summaryRows();
      summary.textContent = '';
      rows.forEach(function (r) {
        var row = el('div', 'summary__row' + (r[2] ? ' summary__row--' + r[2] : ''));
        row.appendChild(el('dt', null, r[0]));
        row.appendChild(el('dd', null, r[1]));
        summary.appendChild(row);
      });
      // Запасной путь при ошибке отправки: та же заявка готовым сообщением в WhatsApp
      var wa = form.querySelector('[data-wa-booking]');
      if (wa) {
        var text = [T.waIntro].concat(rows.map(function (r) { return r[0] + ': ' + r[1]; })).join('\n');
        wa.href = wa.getAttribute('data-wa-base') + '?text=' + encodeURIComponent(text);
      }
    }

    /* --- отправка --- */
    function showError(msg) {
      errorText.textContent = msg || defaultError;
      errorBox.hidden = false;
      errorBox.focus({ preventScroll: true });
      errorBox.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
    }
    function send() {
      if (sending) return;
      sending = true;
      errorBox.hidden = true;
      var label = sendBtn.textContent;
      sendBtn.textContent = T.sending;
      sendBtn.disabled = true;
      editBtn.disabled = true;
      var finish = function () {
        sending = false;
        sendBtn.textContent = label;
        sendBtn.disabled = false;
        editBtn.disabled = false;
      };
      var payload = {
        serviceId: f.service.value,
        date: state.date,
        time: state.time,
        name: f.name.value.trim(),
        phone: f.phone.value.trim(),
        comment: f.comment.value.trim(),
        lang: T.lang,
        hp: f.hp ? f.hp.value : ''
      };
      fetchJSON(API + '/book', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload)
      }).then(function () {
        finish();
        showDone();
      }).catch(function (err) {
        finish();
        var code = err.data && err.data.error;
        if (err.status === 409 && code === 'slot_taken') {
          state.time = null;
          showStep(1);
          loadAvailability();
          setError(dayGroup, T.slotTaken);
          return;
        }
        if (err.status === 503 && code === 'not_configured') { showOff(); return; }
        if (err.status === 400 && code === 'validation') { showStep(1); validate(); return; }
        if (err.status === 409 && code === 'too_many') { showError(T.tooMany); return; }
        if (err.status === 429) { showError(T.tooFast); return; }
        showError();
      });
    }

    function showDone() {
      var name = f.name.value.trim();
      var opt = f.service.options[f.service.selectedIndex];
      done.querySelector('[data-done-name]').textContent = name ? ', ' + name : '';
      done.querySelector('[data-done-details]').textContent =
        cap(longDate(state.date)) + ', ' + state.time + ' · ' + opt.getAttribute('data-label');
      form.hidden = true;
      done.hidden = false;
      scrollToEl(done);
      done.focus({ preventScroll: true });
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!step1.hidden && validate()) {
        fillSummary();
        showStep(2);
      }
    });
    sendBtn.addEventListener('click', send);
    editBtn.addEventListener('click', function () {
      showStep(1);
      if (Date.now() - state.fetchedAt > 120000) loadAvailability();
    });
    againBtn.addEventListener('click', function () {
      form.reset();
      state.days = null;
      state.date = null;
      state.time = null;
      cal.textContent = '';
      clearSlots();
      setHint(T.calHint);
      summary.textContent = '';
      done.hidden = true;
      form.hidden = false;
      showStep(1);
    });
  }
})();
