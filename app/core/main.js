// Точка входа: адрес /<раздел> → сессия → оболочка. Дальше разделы переключаются без перезагрузки страницы
// (адрес меняется через history), а после входа остальные разделы подгружаются в фоне — переход незаметен.
// Тяжёлые разделы во встроенных окнах (сборка ПРОСТОРа, карта) живут всё время сеанса и только прячутся;
// лёгкие свои экраны (профиль, консоль, центр управления) рисуются заново при каждом открытии.
// Оболочка повторяет разметку сборки ПРОСТОРа (классы .shell, .nav, .topbar, .content) и берёт её стили.
import { MODULES, CONTROL_ID, OWNER_ONLY, PAGES, ROLES, legacyRole } from './catalog.js';
import { track, watchClicks } from './track.js';
import { api, esc, toggleTheme, passwordEyes, claimDevice, tell } from './ui.js';
import { icon } from './icons.js';
import { legacyFrame } from './legacy.js';
import { installDrops, flowPill, enter, appear, leave, EASE } from './drops.js';

const root = document.getElementById('root');
const LOGO = '/legacy/assets/logo-CWH-um2M.png';
const MARK = '/legacy/assets/mark-BKS-iaAD.png';
const KNOWN = new Set([...MODULES.map((m) => m.id), ...PAGES]);
const legacyOf = (id) => MODULES.find((m) => m.id === id)?.legacy;
const load = async (id) => (await import(`../modules/${id}/index.js`)).default;

installDrops(document);
const me = await api('/api/me').catch((e) => {
  if (e.status === 401) return null;
  // Сервер перезапускается или нет сети — не белый экран, а понятное сообщение и повтор
  root.innerHTML = `<main class="content"><div class="page-head"><div class="page-head__text"><span class="eyebrow">Нет связи</span>
    <h1 class="h1">Сервер не отвечает</h1><p class="lead">Проверьте интернет и попробуйте ещё раз через минуту.</p></div></div>
    <button class="btn btn--primary" type="button" data-retry>Повторить</button></main>`;
  root.querySelector('[data-retry]').onclick = () => location.reload();
  return undefined;
});

if (me === undefined) { /* сообщение об ошибке уже на экране */ } else if (!me) {
  const login = await load('login');
  root.innerHTML = login.render();
  login.mount(root);
  passwordEyes(root);
} else {
  await start(me);
}

async function start(me) {
  claimDevice(me.id);
  const has = (id) => me.modules.includes(id);
  const of = (group) => MODULES.filter((m) => m.group === group && !m.hidden && has(m.id));
  // Карта новостроек — отдельной заметной кнопкой над меню (решение владельца 2026-12-13)
  const karta = of('main').find((m) => m.id === 'karta');
  const work = of('main').filter((m) => m !== karta);
  const tools = of('tools');
  const admin = [...of('system'), ...(has(CONTROL_ID) ? [{ id: CONTROL_ID, title: 'Центр управления' }] : [])];
  const first = [...work, ...(karta ? [karta] : []), ...tools, ...admin][0]?.id || 'profile';
  const pathId = () => location.pathname.slice(1).replace(/\/$/, '');
  const asked = pathId();
  // Пароль выдан системой — сначала профиль со сменой пароля (по ссылкам внутри можно уйти, при новой загрузке спросим снова)
  if (me.mustChange && asked !== 'profile') return location.replace('/profile');
  if (!asked || asked === 'login') return location.replace('/' + first);
  // Сервер всё равно проверяет допуск к данным; здесь — чтобы не показывать закрытый экран
  const allowed = (id) => KNOWN.has(id) && (id === 'profile' || has(id));

  const item = (m) => `<a href="/${m.id}" class="nav__item" title="${esc(m.title)}" data-nav="${m.id}">${icon(m.id)}<span>${esc(m.title)}</span></a>`;
  // Инструменты — раскрывающийся блок с подзаголовками, как в сборке
  const subs = [...new Set(tools.map((m) => m.sub))];
  let toolsOpen = true;
  try { toolsOpen = localStorage.getItem('pa.toolsOpen') !== '0'; } catch {}
  const toolsBlock = tools.length ? `<div class="nav__group">
      <button class="nav__item nav__toggle" type="button" aria-expanded="${toolsOpen}" title="Инструменты" data-tools>${icon('tools')}<span>Инструменты</span><span class="nav__item-tag">${tools.length}</span>${icon('chevron')}</button>
      <div class="nav__tools"${toolsOpen ? '' : ' hidden'}>${subs.map((s) => `<div class="nav__sub"><span class="nav__label">${esc(s)}</span>${tools.filter((m) => m.sub === s).map(item).join('')}</div>`).join('')}</div>
    </div>` : '';
  const adminBlock = admin.length ? `<div class="nav__group"><div class="nav__sub"><span class="nav__label">Управление</span>${admin.map(item).join('')}</div></div>` : '';
  const initials = (me.name || me.email).split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  let userCollapsed = false;
  try { userCollapsed = localStorage.getItem('pa.navCollapsed') === '1'; } catch {}

  root.innerHTML = `<a class="skip-link" href="#" data-skip>К содержимому</a><div class="shell${userCollapsed ? ' is-collapsed' : ''}">
    <nav class="nav" data-open="false" aria-label="Разделы платформы">
      <div class="nav__brand">
        <div class="nav__top">
          <button class="nav__burger" type="button" aria-expanded="${!userCollapsed}" aria-label="Свернуть меню" title="Свернуть меню" data-collapse>${icon('menu')}</button>
          <a class="nav__logo" href="/${first}" aria-label="ПРОСТОР недвижимость — на главную"><img class="nav__logo-full" src="${LOGO}" alt="ПРОСТОР недвижимость" width="176" height="50"><img class="nav__logo-mark" src="${MARK}" alt="ПРОСТОР" width="36" height="36"></a>
        </div>
        <div class="nav__product"><span class="nav__product-dot" aria-hidden="true"></span><div><b>Ассистент по новостройкам</b>Рабочее пространство</div></div>
      </div>
      ${karta ? `<div class="nav__group nav__group--feature">${item(karta).replace('class="nav__item"', 'class="nav__item nav__item--feature"')}</div>` : ''}
      ${work.length ? `<div class="nav__group">${work.map(item).join('')}</div>` : ''}
      ${toolsBlock}
      ${adminBlock}
      <div class="nav__foot">Прототип · у каждого блока указан источник данных</div>
    </nav>
    <div class="scrim" data-scrim hidden></div>
    <div class="main">
      <header class="topbar">
        <button class="btn btn--ghost btn--icon topbar__menu" type="button" aria-label="Открыть меню" data-menu>${icon('menu')}</button>
        <a class="topbar__logo" href="/${first}" aria-label="ПРОСТОР недвижимость — на главную"><img src="${MARK}" alt="ПРОСТОР" width="32" height="32"></a>
        <div class="topbar__spacer"></div>
        ${ROLES[me.realRole]?.seesAll ? `<label class="topbar__as" title="Смотреть платформу глазами роли"><span>Вид</span><select class="select" aria-label="Смотреть платформу как" data-view-as>
          <option value="">${esc(ROLES[me.realRole].title)} (свой)</option>${me.roles.filter((r) => !ROLES[r.id]?.seesAll).map((r) => `<option value="${esc(r.id)}"${r.id === me.role && me.realRole !== me.role ? ' selected' : ''}>${esc(r.title)}</option>`).join('')}
        </select></label>` : ''}
        <a class="topbar__user" href="/profile"><span class="avatar" aria-hidden="true">${esc(initials)}</span><span class="topbar__who"><b>${esc(me.name || me.email)}</b><small>${esc(me.roleTitle)}${me.isOwner ? ' · владелец' : ''}</small></span></a>
        <button class="btn btn--ghost btn--icon topbar__glass" type="button" aria-label="Жидкое стекло (тест)" title="Жидкое стекло (тест)" aria-pressed="true" data-glass>${icon('glass')}</button>
        <button class="btn btn--ghost btn--icon" type="button" aria-label="Сменить тему" data-theme>${icon('sun', 17, 'theme-light')}${icon('moon', 17, 'theme-dark')}</button>
      </header>
    </div>
  </div>`;

  const shell = root.querySelector('.shell');
  const nav = root.querySelector('.nav');
  const main = root.querySelector('.main');
  const scrim = root.querySelector('[data-scrim]');
  const collapseBtn = root.querySelector('[data-collapse]');
  // Шторка меню на телефоне: подложка проявляется и гаснет (drops.js), фокус уходит в меню и возвращается на «☰»
  // Пока шторка открыта, страница за подложкой недоступна с клавиатуры и для читалки (inert) — Tab не уходит за меню
  const setMenu = (open) => {
    main.inert = open && !desk();
    if (open) { appear(scrim); nav.querySelector('[data-nav]')?.focus({ preventScroll: true }); } else leave(scrim);
    nav.dataset.open = open;
  };
  const desk = () => matchMedia('(min-width:961px)').matches;
  let focus = false; // раздел на весь экран (карта): меню свёрнуто, шапка скрыта — остаются «☰» и логотип
  const pill = flowPill(nav, { className: 'nav__drop' });
  const navItem = (id) => nav.querySelector(`[data-nav="${id}"]`);
  // Вкладки центра управления (источники данных) подсвечивают в меню сам центр
  const navOf = (id) => (OWNER_ONLY.includes(id) ? CONTROL_ID : id);
  const placePill = (animate) => { const a = navItem(navOf(active)); pill(a && a.offsetParent ? a : null, animate); };
  // На карте раскрытое меню лежит поверх неё (app.css), поэтому нужна подложка для закрытия кликом мимо
  const setCollapsed = (c) => {
    // Меню сворачивается сразу, а рабочая область доезжает сдвигом (FLIP): раньше анимировалась ширина сетки,
    // и каждый кадр пересчитывал всю страницу вместе со встроенными окнами — движение рвалось
    const x0 = main.getBoundingClientRect().left;
    shell.classList.toggle('is-collapsed', c);
    const dx = x0 - main.getBoundingClientRect().left;
    if (dx && !focus && !matchMedia('(prefers-reduced-motion: reduce)').matches)
      main.animate([{ translate: `${dx}px 0` }, { translate: '0 0' }], { duration: 420, easing: EASE });
    collapseBtn.setAttribute('aria-expanded', !c);
    if (focus) { if (c || !desk()) scrim.hidden = true; else appear(scrim); }
    else { userCollapsed = c; try { localStorage.setItem('pa.navCollapsed', c ? '1' : '0'); } catch {} }
    requestAnimationFrame(() => placePill(false));
  };
  scrim.onclick = () => { setMenu(false); if (focus && desk() && !shell.classList.contains('is-collapsed')) collapseBtn.click(); };
  root.querySelector('[data-menu]').onclick = () => setMenu(true);
  root.querySelector('[data-theme]').onclick = toggleTheme;
  // Тест «жидкого стекла»: здесь — сразу, во встроенных окнах — по событию storage (drops.js)
  const glassBtn = root.querySelector('[data-glass]');
  const glassOn = () => document.documentElement.dataset.paGlass !== 'off';
  glassBtn.setAttribute('aria-pressed', glassOn());
  glassBtn.onclick = () => {
    const on = !glassOn();
    try { localStorage.setItem('pa.glass', JSON.stringify(on)); } catch {}
    document.documentElement.dataset.paGlass = on ? 'on' : 'off';
    glassBtn.setAttribute('aria-pressed', on);
  };
  // «Смотреть как»: роль меняется на сервере (сессия), страница перезагружается — меню, разделы и права уже другой роли
  root.querySelector('[data-view-as]')?.addEventListener('change', async (e) => {
    e.target.disabled = true;
    try { await api('/api/me/view-as', { method: 'POST', body: { role: e.target.value } }); location.assign('/'); }
    catch { e.target.disabled = false; e.target.value = [...e.target.options].find((o) => o.defaultSelected)?.value ?? e.target.options[0].value; tell('Не удалось сменить вид. Попробуйте ещё раз.'); }
  });
  collapseBtn.onclick = () => {
    if (!desk()) return setMenu(false); // телефон: «☰» в открытой шторке закрывает её (стоит там же, где «☰» шапки)
    const c = !shell.classList.contains('is-collapsed');
    if (!(focus && c && desk())) return setCollapsed(c);
    // Сворачивание поверх карты — сначала доиграть уход, потом сменить разметку
    if (shell.classList.contains('is-closing')) return;
    shell.classList.add('is-closing'); scrim.hidden = true;
    let done = false;
    const end = () => { if (done) return; done = true; shell.classList.remove('is-closing'); setCollapsed(true); };
    nav.addEventListener('animationend', function h(e) { if (e.target === nav) { nav.removeEventListener('animationend', h); end(); } });
    setTimeout(end, 400);
  };
  root.querySelector('[data-tools]')?.addEventListener('click', (e) => {
    const open = e.currentTarget.getAttribute('aria-expanded') !== 'true';
    e.currentTarget.setAttribute('aria-expanded', open);
    root.querySelector('.nav__tools').hidden = !open;
    try { localStorage.setItem('pa.toolsOpen', open ? '1' : '0'); } catch {}
    placePill(false);
  });
  addEventListener('resize', () => placePill(false));
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && nav.dataset.open === 'true') { setMenu(false); root.querySelector('[data-menu]').focus(); } });
  // Фокус — на заголовок раздела (или в окно сборки/карты): после перехода читалка начинает с нового экрана, а не с меню
  const focusView = () => {
    const v = main.querySelector(':scope>.view:not(.view--off)');
    const t = v?.querySelector('h1') || v?.querySelector('iframe') || v;
    if (!t) return;
    if (!t.matches('iframe,a,button,input,select,textarea,[tabindex]')) t.tabIndex = -1;
    t.focus({ preventScroll: true });
  };
  root.querySelector('[data-skip]').onclick = (e) => { e.preventDefault(); focusView(); };

  // ——— Разделы ———
  // Вид раздела — обёртка .view в .main. Скрытые встроенные окна — .view--off: того же размера, что экран,
  // но невидимые, — сборка и карта в фоне раскладываются по-настоящему и открываются без пересчёта.
  let active = null;
  const frames = new Map(); // роль сборки → { el, lf } — одно окно на роль
  const fullViews = new Map();
  let light = null; // { id, el, cleanup } — лёгкий свой экран, рисуется заново
  let chain = Promise.resolve(); // окна сборки создаются по одному (роль — в общем localStorage)
  const activeId = () => active;
  const view = (cls) => { const el = document.createElement('div'); el.className = 'view ' + cls + ' view--off'; main.append(el); return el; };

  function frameFor(id) {
    const role = legacyRole(id, me.role);
    if (!frames.has(role)) {
      const el = view('view--frame');
      const rec = { el, route: legacyOf(id), lf: null };
      frames.set(role, rec);
      chain = chain.then(() => {
        rec.lf = legacyFrame(role, rec.route, () => (el.classList.contains('view--off') ? null : active), go);
        el.append(rec.lf.frame);
        return rec.lf.ready.then(() => rec.lf.open(rec.route)); // пока грузилось, могли выбрать другой раздел этой роли
      });
    }
    return frames.get(role);
  }
  async function fullView(id) {
    if (!fullViews.has(id)) {
      const mod = await load(id);
      const el = view('view--frame');
      el.innerHTML = mod.render();
      fullViews.set(id, { el, mod });
      await mod.mount?.(el, { me });
      el.querySelectorAll('iframe').forEach((f) => { const inj = () => { try { installDrops(f.contentDocument); } catch {} }; f.addEventListener('load', inj); if (f.contentDocument?.readyState === 'complete') inj(); });
    }
    return fullViews.get(id);
  }

  async function show(id) {
    const ok = allowed(id), moved = active !== null; // первый показ — фокус не трогаем, переход — на новый экран
    const lg = ok && legacyOf(id);
    const mod = ok && !lg ? await load(id) : null;
    if (pathId() !== id) return; // пока грузился модуль, выбрали другой раздел
    active = id;
    // какой вид показать
    let el;
    if (lg) { const rec = frameFor(id); rec.route = lg; rec.lf?.ready.then(() => rec.lf.open(lg)); el = rec.el; }
    else if (mod?.full) el = (await fullView(id)).el;
    else {
      el = document.createElement('div'); el.className = 'view view--page';
      el.innerHTML = `<main class="content">${ok ? mod.render() : `<div class="page-head"><div class="page-head__text"><span class="eyebrow">Доступ</span><h1 class="h1">Нет доступа</h1><p class="lead">Этот раздел не открыт для вашего уровня допуска. Уровни выдаёт центр управления.</p></div></div>`}</main>`;
    }
    if (active !== id) return;
    // убрать прошлый лёгкий экран, спрятать остальные окна, показать нужный вид
    if (light && light.el !== el) { try { light.cleanup?.(); } catch {} light.el.remove(); light = null; }
    main.querySelectorAll(':scope>.view').forEach((v) => { if (v !== el) v.classList.add('view--off'); });
    if (!el.isConnected) main.append(el);
    const changed = el.classList.contains('view--off');
    el.classList.remove('view--off');
    const isFull = !!(lg || mod?.full);
    // Вход: свой экран — каскадом блоков; окно (сборка, карта) — проявлением, только когда сменилось само окно.
    // Смену раздела внутри окна сборки анимирует сама сборка.
    if (!isFull) enter(el.firstElementChild); else if (changed) enter(el, { frame: true });
    main.classList.toggle('main--frame', isFull);
    // режим на весь экран: меню свёрнуто (выбор сотрудника не трогаем — вернётся при уходе с карты)
    const f = !!mod?.focus;
    if (f !== focus) { focus = f; shell.classList.toggle('is-focus', f); shell.classList.toggle('is-collapsed', f || userCollapsed); collapseBtn.setAttribute('aria-expanded', !(f || userCollapsed)); scrim.hidden = true; }
    nav.querySelectorAll('[data-nav]').forEach((a) => { if (a.dataset.nav === navOf(id)) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    requestAnimationFrame(() => placePill(true));
    setMenu(false);
    document.title = (ok ? (mod?.title || MODULES.find((m) => m.id === id)?.title) : 'Нет доступа') + ' — Ассистент по новостройкам';
    if (!isFull) window.scrollTo(0, 0);
    if (!ok) return;
    // Окно на весь экран живёт между переходами: модуль может вернуть его к началу при повторном показе (карта — к посадочной карте)
    if (isFull && changed && !lg) try { mod.shown?.(el); } catch {}
    if (!isFull) {
      light = { id, el, cleanup: null };
      const c = mod.mount?.(el, { me }); light.cleanup = typeof c === 'function' ? c : null;
      passwordEyes(el);
    }
    if (moved && (changed || !isFull)) focusView();
    track(id, 'open');
  }
  function go(id, replace = false) {
    if (id === active && pathId() === id) return;
    // pa — глубина внутри ассистента: «назад» свайпом не уводит со страницы, а с первого экрана ведёт на главный
    history[replace ? 'replaceState' : 'pushState']({ pa: (history.state?.pa || 0) + (replace ? 0 : 1) }, '', '/' + id);
    show(id);
  }
  window.paGo = (id) => go(id); // переход из встроенных окон (карта → «КВ застройщиков»)
  let popAt = 0;
  addEventListener('popstate', () => { popAt = Date.now(); show(pathId()); });
  const kartaWin = () => fullViews.get('karta')?.el.querySelector('iframe')?.contentWindow;
  // Свайп от левого края в любом окне (drops.js): меню → слой карты → прошлый экран → главный
  window.paBack = () => {
    if (Date.now() - popAt < 700) return; // жест браузера (Safari) уже вернул назад
    if (nav.dataset.open === 'true') return setMenu(false);
    if (active === 'karta' && kartaWin()?.kartaBack?.()) return;
    if (history.state?.pa > 0) history.back(); else if (active !== first) go(first, true);
  };
  // Логотип: в карте — к самой карте (закрыть ЖК, застройщика, квартиру), в остальных разделах — на главный экран
  root.querySelectorAll('.nav__logo, .topbar__logo').forEach((a) => a.addEventListener('click', (e) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault(); setMenu(false);
    if (active === 'karta') kartaWin()?.kartaHome?.(); else go(first);
  }));
  // Ссылки на разделы — без перезагрузки страницы
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="/"]');
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target || a.hasAttribute('download')) return;
    const id = new URL(a.href).pathname.slice(1).replace(/\/$/, '');
    if (!KNOWN.has(id)) return;
    e.preventDefault();
    go(id);
  });
  watchClicks(document, activeId);
  await show(asked);

  // Заранее — остальные разделы: после первого экрана, в простое, по одному, чтобы не тормозить то, что на экране
  const idle = (fn) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 2500 }) : setTimeout(fn, 600));
  const rest = [...work, ...tools, ...admin].map((m) => m.id).filter((id) => id !== asked);
  idle(async () => {
    for (const id of rest) {
      if (legacyOf(id)) { frameFor(id); await chain; }
      else { const mod = await load(id).catch(() => null); if (mod?.full) await fullView(id).catch(() => {}); }
    }
  });
}
