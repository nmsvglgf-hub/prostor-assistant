// Главная — «сводка дня»: что у сотрудника сегодня, поиск по разделам, турам и ЖК карты, быстрые действия, все его разделы.
// Всё собирается по галочкам доступа (me.modules): нет раздела — нет ни блока, ни его цифр.
// Данные: туры (/api/tours), дежурный (/api/duty), свежие сделки без агентов и комиссий (/api/deals/recent), ЖК карты.
// Статистика продаж остаётся внутри сборки — на неё только ссылка, без цифр.
import { MODULES } from '../../core/catalog.js';
import { api, esc, ask, busy, say, notice } from '../../core/ui.js';
import { icon } from '../../core/icons.js';

const MSK = { timeZone: 'Europe/Moscow' };
const at = (d) => new Date(d + 'T12:00:00+03:00');
const fmt = (d, o) => at(d).toLocaleDateString('ru-RU', { ...MSK, ...o });
const days = (a, b) => Math.round((at(b) - at(a)) / 86400000);
const plural = (n, one, few, many) => { const a = n % 100, b = n % 10; return a > 10 && a < 20 ? many : b === 1 ? one : b >= 2 && b <= 4 ? few : many; };
const when = (d, today) => { const n = days(today, d); return n === 0 ? 'сегодня' : n === 1 ? 'завтра' : n === 2 ? 'послезавтра' : fmt(d, { day: 'numeric', month: 'long', weekday: 'short' }); };
// «ё» и регистр не мешают поиску
const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е');

// Одна строка о разделе — вместо цифр из снимка сборки
const DESC = {
  studio: 'Сторис 1080×1920 по анкете объекта',
  promo: '12 промо 9:16 с вашим контактом',
  stories: 'Шаблоны сторис в фирменном стиле',
  tours: 'План туров, запись и лист ожидания',
  fixation: 'Заявка на фиксацию клиента у застройщика',
  'fixation-desk': 'Заявки агентов: зафиксировать и ответить',
  calculator: 'Платёж, переплата, отчёт клиенту',
  commission: 'Вознаграждение по каждому ЖК и контакты застройщиков',
  'dev-contacts': 'Менеджеры отделов продаж по ЖК',
  stats: 'Продажи по ЖК и застройщикам, Москва и МО',
  deals: 'Подтверждённые сделки агентства',
  rental: 'Арендные ставки в ЖК',
  duty: 'Кто дежурит по субботам',
  erz: 'ТОП застройщиков по ЕРЗ.РФ',
  karta: 'ЖК на карте, квартиры, подборка клиенту',
  brief: 'Анкета потребностей клиента',
  installments: 'Рассрочки застройщиков',
  'no-pv': 'Программы без первоначального взноса',
  'consult-dash': 'Консультации по новостройкам',
  'dev-console': 'Сотрудники и статистика использования'
};
// Быстрые действия по порядку важности; на экране — первые четыре из открытых сотруднику
const ACTIONS = [
  ['studio', 'Сделать сторис'],
  ['tours', 'Записаться на тур'],
  ['fixation', 'Зафиксировать клиента'],
  ['karta', 'Подобрать ЖК на карте'],
  ['calculator', 'Рассчитать ипотеку'],
  ['dev-contacts', 'Найти контакт застройщика'],
  ['commission', 'Узнать КВ'],
  ['consult-dash', 'Аналитика консультаций'],
  ['brief', 'Заполнить бриф клиента']
];
const SEARCH_ICON = '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>';

// Каталог ЖК карты (data/karta.json, только с доступом к карте) — грузится при первом поиске, один раз за сеанс
let zkLoad = null;
const loadZk = () => (zkLoad ||= fetch('/modules/karta/data/karta.json', { credentials: 'same-origin' })
  .then((r) => { if (!r.ok) throw new Error('http_' + r.status); return r.json(); })
  .then((d) => (d.DATA?.items || []).map((it) => ({ i: it.i, n: it.n || '', d: it.d || '', m: String(it.m || '').split(';')[0].trim(), name: norm(it.n), dev: norm(it.d), hay: norm([it.n, it.d, it.r, it.m].join(' ')) })))
  .catch((e) => { zkLoad = null; throw e; }));

function greeting() {
  const h = +new Date().toLocaleString('ru-RU', { ...MSK, hour: 'numeric', hour12: false });
  return h < 5 ? 'Доброй ночи' : h < 12 ? 'Доброе утро' : h < 18 ? 'Добрый день' : 'Добрый вечер';
}

// Явка за 30 дней: отметки организаторов (going.attended) и листы туров (sheet.came); считаем только отмеченных
export function attendance(tours, today) {
  let came = 0, marked = 0;
  for (const t of tours) {
    if (t.status === 'cancelled' || !t.date || t.date >= today || days(t.date, today) > 30) continue;
    for (const p of t.going) if (p.attended != null) { marked++; if (p.attended) came++; }
    for (const p of t.sheet) if (p.came != null) { marked++; if (p.came) came++; }
  }
  return { came, marked };
}

const tel = (p) => p.length === 11 ? `+7 ${p.slice(1, 4)} ${p.slice(4, 7)}-${p.slice(7, 9)}-${p.slice(9)}` : '+' + p;
// Дежурный: смена идёт — «сейчас», иначе ближайшая. Время смены и телефон — из таблицы графика (сервер, duty.js)
function dutyHtml({ now, next }, today) {
  const r = now || next;
  if (!r) return `<span class="home-duty__label">${icon('duty', 18)}Дежурства</span><span class="home-duty__who">Ближайших дежурств в графике нет</span><a class="link-btn" href="/duty">График</a>`;
  const slot = r.from ? `${r.from}–${r.to}` : 'весь день';
  return `<span class="home-duty__label${now ? ' is-live' : ''}">${icon('duty', 18)}${now ? 'Сейчас дежурит' : 'Следующее дежурство'}</span>
    <span class="home-duty__who"><b>${esc(r.name)}</b><small>${now ? `до ${esc(r.to || 'конца дня')}` : `${when(r.date, today)}, ${esc(slot)}`}</small></span>
    ${r.phone ? `<a class="home-duty__tel tnum" href="tel:+${esc(r.phone)}">${esc(tel(r.phone))}</a>` : ''}
    <a class="link-btn" href="/duty">График</a>`;
}
// Свежие сделки: сервер отдаёт только ЖК, площадь и стоимость (server/src/modules/deals.js)
const money = (n) => n >= 1e6 ? `${(n / 1e6).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} млн ₽` : `${Math.round(n).toLocaleString('ru-RU')} ₽`;
function dealsHtml({ deals, month, fetchedAt }) {
  const asOf = fetchedAt ? new Date(fetchedAt).toLocaleDateString('ru-RU', { ...MSK, day: 'numeric', month: 'long' }) : '';
  return `<div class="home-card__head"><h2 class="card__title">Свежие сделки</h2><a class="link-btn" href="/deals">Все сделки</a></div>
    <p class="home-deals__sum">${month} ${plural(month, 'сделка', 'сделки', 'сделок')} за 30 дней${asOf ? ` · данные на ${asOf}` : ''}</p>
    ${deals.length ? `<ul class="home-deals__list">${deals.map((d) => `<li><span class="home-deals__zk" title="${esc(d.zk)}">${esc(d.zk)}</span><span class="tnum">${d.square ? `${d.square.toLocaleString('ru-RU', { maximumFractionDigits: 1 })} м²` : '—'}</span><b class="tnum">${money(d.price)}</b></li>`).join('')}</ul>`
      : '<p class="home-empty">Сделок пока нет.</p>'}`;
}
const seatsText = (t) => !t.seats ? `записано ${t.going.length}` : t.free ? `свободно ${t.free} из ${t.seats}` : 'мест нет';
// Цифры сводки набегают от нуля (как в образце dashboard-v55); при «уменьшении движения» — сразу итог
function countUp(el) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  el.querySelectorAll('.home-stats b').forEach((b) => {
    const m = b.textContent.match(/^(\d+)(.*)$/s);
    if (!m || +m[1] < 2) return;
    const end = +m[1], t0 = performance.now();
    const step = (t) => { const k = Math.min(1, (t - t0) / 900); b.textContent = Math.round(end * (1 - (1 - k) ** 4)) + m[2]; if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
}

const mineBadge = (t) => t.mine === 'going' ? '<span class="badge badge--ok">Вы едете</span>' : t.mine === 'wait' ? '<span class="badge badge--mo">Лист ожидания</span>' : '';
const tourBtn = (t) => t.mine
  ? `<button class="btn btn--ghost btn--sm" type="button" data-leave="${esc(t.id)}">Отменить</button>`
  : `<button class="btn btn--cta btn--sm" type="button" data-signup="${esc(t.id)}">${t.free === 0 ? 'В ожидание' : 'Записаться'}</button>`;

function tourRow(t, today) {
  return `<li class="home-tour">
    <span class="home-tour__date"><b class="tnum">${fmt(t.date, { day: 'numeric' })}</b><span>${fmt(t.date, { month: 'short' }).replace('.', '')}</span></span>
    <span class="home-tour__main"><span class="home-tour__title">${esc(t.project)}</span>
      <span class="row__meta"><span>${when(t.date, today)}${t.time ? ', ' + esc(t.time) : ''}</span>${t.developer ? `<span>${esc(t.developer)}</span>` : ''}<span>${seatsText(t)}</span></span></span>
    <span class="home-tour__side">${mineBadge(t)}${tourBtn(t)}</span>
  </li>`;
}

export default {
  id: 'dashboard',
  title: 'Главная',
  render: () => `<div class="page-head"><div class="page-head__text"><span class="eyebrow" data-date></span><h1 class="h1" data-hello></h1>
      <p class="lead" data-today>Собираем сводку…</p></div></div>
    <div class="home-search" data-search>
      <label class="search"><span class="sr-only">Поиск по разделам и турам</span>${SEARCH_ICON}<input class="input" type="search" data-q autocomplete="off" placeholder="Раздел, действие или ЖК тура" aria-controls="home-results" aria-expanded="false" role="combobox" aria-autocomplete="list"><kbd class="home-search__key" aria-hidden="true">/</kbd></label>
      <ul class="home-results" id="home-results" role="listbox" hidden data-results></ul>
    </div>
    <nav class="home-actions" aria-label="Быстрые действия" data-actions></nav>
    <div class="notice" data-msg hidden role="status"></div>
    <section class="card card--pad home-duty" data-duty hidden aria-live="polite"></section>
    <div class="home-grid" data-tours hidden>
      <section class="card card--pad"><div class="home-card__head"><h2 class="card__title">Ближайшие туры</h2><a class="link-btn" href="/tours">Весь план</a></div><ul class="home-list" data-next></ul></section>
      <section class="card card--pad" data-side></section>
    </div>
    <section class="card card--pad home-deals" data-deals hidden></section>
    <section class="home-mods" aria-label="Все разделы"><h2 class="card__title">Ваши разделы</h2><div class="home-mods__grid" data-mods></div></section>`,

  mount(root, { me }) {
    const $ = (s) => root.querySelector(s);
    const has = (id) => me.modules.includes(id);
    const mods = MODULES.filter((m) => m.id !== 'dashboard' && m.group !== 'control' && !m.hidden && has(m.id));
    const msg = $('[data-msg]');

    $('[data-date]').textContent = new Date().toLocaleDateString('ru-RU', { ...MSK, weekday: 'long', day: 'numeric', month: 'long' });
    $('[data-hello]').textContent = greeting();
    $('[data-actions]').innerHTML = ACTIONS.filter(([id]) => has(id)).slice(0, 4)
      .map(([id, label]) => `<a class="home-action" href="/${id}"><span class="home-ic">${icon(id, 18)}</span><span>${esc(label)}</span></a>`).join('');
    $('[data-mods]').innerHTML = mods.map((m) => `<a class="home-mod" href="/${m.id}"><span class="home-ic">${icon(m.id, 18)}</span><span><b>${esc(m.title)}</b><small>${esc(DESC[m.id] || '')}</small></span></a>`).join('');

    // ——— Дежурный: раз в 5 минут, чтобы «сейчас» не устаревало, пока главная открыта ———
    let dutyTimer = 0;
    const todayMsk = () => new Date().toLocaleDateString('sv-SE', MSK);
    const loadDuty = () => api('/api/duty').then((d) => { const el = $('[data-duty]'); el.innerHTML = dutyHtml(d, todayMsk()); el.hidden = false; }).catch(() => { $('[data-duty]').hidden = true; });
    if (has('duty')) { loadDuty(); dutyTimer = setInterval(loadDuty, 5 * 60 * 1000); }

    if (has('deals')) api('/api/deals/recent').then((d) => { const el = $('[data-deals]'); el.innerHTML = dealsHtml(d); el.hidden = false; })
      .catch(() => { const el = $('[data-deals]'); el.innerHTML = notice('Последние сделки не загрузились. Обновите страницу.', true); el.hidden = false; });

    // ——— Туры ———
    let tours = [], today = '';
    const upcoming = () => tours.filter((t) => t.status === 'open' && t.date && t.date >= today);
    function drawTours(data) {
      ({ tours, today } = data);
      const next = upcoming();
      const mine = next.filter((t) => t.mine);
      const lead = mine[0]
        ? `Вы ${mine[0].mine === 'wait' ? 'в листе ожидания на тур' : 'записаны на тур'} «${mine[0].project}» — ${when(mine[0].date, today)}${mine[0].time ? ', ' + mine[0].time : ''}.`
        : next[0] ? `Ближайший брокер-тур — «${next[0].project}», ${when(next[0].date, today)}${next[0].time ? ', ' + next[0].time : ''}: ${seatsText(next[0])}.`
        : 'Предстоящих брокер-туров пока нет.';
      $('[data-today]').textContent = lead;
      $('[data-next]').innerHTML = next.slice(0, 4).map((t) => tourRow(t, today)).join('') || '<li class="home-empty">Новых туров пока нет — план пополняется сам.</li>';
      $('[data-side]').innerHTML = data.canManage ? managerSide(next) : mySide(mine);
      countUp($('[data-side]'));
      $('[data-tours]').hidden = false;
    }
    // Организаторам (АУП, консультант, разработчик) — запись по турам и явка; остальным — свои туры
    function managerSide(next) {
      const { came, marked } = attendance(tours, today);
      const total = next.reduce((s, t) => s + t.going.length, 0);
      return `<div class="home-card__head"><h2 class="card__title">Запись на туры</h2></div>
        <div class="home-stats"><span><b class="tnum">${total}</b><small>${plural(total, 'сотрудник записан', 'сотрудника записаны', 'сотрудников записаны')} на ${next.length} ${plural(next.length, 'тур', 'тура', 'туров')}</small></span>
          <span><b class="tnum">${marked ? Math.round((came / marked) * 100) + ' %' : '—'}</b><small>${marked ? `явка за 30 дней · ${came} из ${marked}` : 'явку за 30 дней не отмечали'}</small></span></div>
        <ul class="home-bars">${next.slice(0, 5).map((t, i) => { const n = t.going.length, cap = t.seats || n || 1;
          return `<li><span class="home-bars__name">${esc(t.project)}</span><span class="home-bars__bar${t.seats && n >= t.seats ? ' is-full' : ''}"><i style="width:${Math.min(100, (n / cap) * 100)}%;--i:${i}"></i></span><span class="home-bars__val tnum">${n}${t.seats ? '/' + t.seats : ''}</span></li>`; }).join('')}</ul>`;
    }
    function mySide(mine) {
      const year = today.slice(0, 4);
      const went = tours.filter((t) => t.date && t.date < today && t.date.startsWith(year) && t.going.some((p) => p.mine)).length;
      return `<div class="home-card__head"><h2 class="card__title">Мои туры</h2></div>
        <div class="home-stats"><span><b class="tnum">${mine.length}</b><small>${plural(mine.length, 'предстоящая запись', 'предстоящие записи', 'предстоящих записей')}</small></span>
          <span><b class="tnum">${went}</b><small>${plural(went, 'тур', 'тура', 'туров')} в ${year} году с записью</small></span></div>
        ${mine.length ? `<ul class="home-bars">${mine.map((t) => `<li class="home-mine"><span class="home-bars__name">${esc(t.project)}</span><span class="home-bars__val">${when(t.date, today)}${t.mine === 'wait' ? ' · ожидание' : ''}</span></li>`).join('')}</ul>`
          : '<p class="home-empty">Вы пока никуда не записаны — выберите тур в списке ближайших.</p>'}`;
    }
    const loadTours = () => api('/api/tours').then(drawTours);
    if (has('tours')) loadTours().catch((e) => { $('[data-today]').textContent = 'Не удалось загрузить туры.'; say(msg, e); });
    else $('[data-today]').textContent = mods.length ? 'Ваши разделы и быстрые действия — ниже.' : 'Разделы пока не открыты — их выдаёт центр управления.';

    root.addEventListener('click', async (e) => {
      // ЖК из поиска: карта откроет его страницу (karta/index.js); переход по ссылке делает оболочка
      const zkLink = e.target.closest('a[data-zk]');
      if (zkLink) { try { sessionStorage.setItem('pa.karta.open', zkLink.dataset.zk); } catch {} window.dispatchEvent(new Event('pa:karta-open')); return; }
      const b = e.target.closest('[data-signup],[data-leave]');
      if (!b) return;
      const t = tours.find((x) => x.id === (b.dataset.signup || b.dataset.leave));
      if (!t) return;
      msg.hidden = true;
      try {
        await busy(b, async () => {
          if (b.dataset.signup) {
            const { status } = await api(`/api/tours/${encodeURIComponent(t.id)}/signup`, { method: 'POST', body: {} });
            say(msg, status === 'going' ? `Вы записаны: ${t.project}, ${when(t.date, today)}.` : `Мест нет — вы в листе ожидания: ${t.project}.`);
          } else {
            if (!(await ask(`Отменить запись на тур «${t.project}»?`, { ok: 'Отменить запись', cancel: 'Оставить', danger: true }))) return;
            await api(`/api/tours/${encodeURIComponent(t.id)}/signup`, { method: 'DELETE', body: {} });
            say(msg, 'Запись отменена.');
          }
        });
        await loadTours();
      } catch (err) { say(msg, err); }
    });

    // ——— Поиск: разделы, действия, предстоящие туры и ЖК карты ———
    const q = $('[data-q]'), list = $('[data-results]');
    const zkOn = has('karta');
    let hits = [], cur = 0, zk = null, zkState = '';
    if (zkOn) { q.placeholder = 'ЖК, застройщик, раздел или действие'; root.querySelector('.home-search .sr-only').textContent = 'Поиск по ЖК, разделам и турам'; }
    function find(text) {
      const s = norm(text.trim());
      if (!s) return [];
      const out = [];
      for (const m of mods) if (norm(m.title + ' ' + (DESC[m.id] || '')).includes(s)) out.push({ href: '/' + m.id, icon: m.id, title: m.title, sub: DESC[m.id] || '' });
      for (const [id, label] of ACTIONS) if (has(id) && norm(label).includes(s) && !out.some((h) => h.href === '/' + id)) out.push({ href: '/' + id, icon: id, title: label, sub: MODULES.find((m) => m.id === id)?.title || '' });
      for (const t of upcoming()) if (norm(t.project + ' ' + t.developer).includes(s)) out.push({ href: '/tours', icon: 'tours', title: t.project, sub: `Брокер-тур · ${when(t.date, today)}${t.time ? ', ' + t.time : ''}` });
      const base = out.slice(0, 4);
      // ЖК: название с начала → в названии → застройщик → прочее (район, метро)
      const rank = (x) => (x.name.startsWith(s) ? 0 : x.name.includes(s) ? 1 : x.dev.includes(s) ? 2 : 3);
      const found = (zk || []).filter((x) => x.hay.includes(s)).sort((a, b) => rank(a) - rank(b));
      return [...base, ...found.slice(0, 8 - base.length).map((x) => ({ href: '/karta', zk: x.i, icon: 'karta', title: x.n, sub: [x.d, x.m].filter(Boolean).join(' · ') }))];
    }
    function needZk() {
      if (!zkOn || zk || zkState) return;
      zkState = 'load';
      loadZk().then((a) => { zk = a; zkState = ''; drawHits(); }, () => { zkState = 'fail'; drawHits(); });
    }
    function drawHits() {
      if (q.value.trim()) needZk();
      hits = find(q.value); cur = 0;
      list.hidden = !q.value.trim();
      q.setAttribute('aria-expanded', String(!list.hidden));
      list.innerHTML = hits.length
        ? hits.map((h, i) => `<li role="option" id="home-hit-${i}" aria-selected="${i === cur}"><a href="${h.href}" tabindex="-1"${h.zk != null ? ` data-zk="${esc(JSON.stringify(h.zk))}"` : ''}>${icon(h.icon, 16)}<span><b>${esc(h.title)}</b><small>${esc(h.sub)}</small></span></a></li>`).join('')
        : `<li class="home-empty" role="option" aria-disabled="true">${zkState === 'load' ? 'Ищем по ЖК…' : `Ничего не нашлось. Поиск идёт по вашим разделам, предстоящим турам${zkOn ? ' и ЖК карты' : ''}.`}</li>`;
      if (zkState === 'fail' && hits.length) list.insertAdjacentHTML('beforeend', '<li class="home-empty" role="option" aria-disabled="true">ЖК карты сейчас не загрузились — попробуйте ещё раз позже.</li>');
      mark();
    }
    function mark() {
      list.querySelectorAll('[role=option][id]').forEach((li, i) => li.setAttribute('aria-selected', String(i === cur)));
      if (hits.length) q.setAttribute('aria-activedescendant', 'home-hit-' + cur); else q.removeAttribute('aria-activedescendant');
    }
    q.addEventListener('input', drawHits);
    q.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { if (!hits.length) return; e.preventDefault(); cur = (cur + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length; mark(); }
      else if (e.key === 'Enter' && hits[cur]) { e.preventDefault(); list.querySelector(`#home-hit-${cur} a`).click(); }
      else if (e.key === 'Escape') { q.value = ''; drawHits(); }
    });
    // «/» — к поиску, как в рабочих сервисах; не мешает печатать в полях
    const slash = (e) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input,textarea,select,[contenteditable]')) return;
      e.preventDefault(); q.focus();
    };
    document.addEventListener('keydown', slash);
    return () => { document.removeEventListener('keydown', slash); clearInterval(dutyTimer); };
  }
};
