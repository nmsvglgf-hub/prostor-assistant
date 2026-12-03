// Точка входа каждой страницы: адрес /<раздел> → сессия → оболочка → только модуль этого раздела.
// Каждый раздел — отдельная загрузка страницы: браузер не держит в памяти остальные разделы.
// Оболочка повторяет разметку сборки ПРОСТОРа (классы .shell, .nav, .topbar, .content) и берёт её стили.
import { MODULES, CONTROL_ID, PAGES } from './catalog.js';
import { track, watchClicks } from './track.js';
import { api, esc, toggleTheme, passwordEyes } from './ui.js';
import { icon } from './icons.js';
import { legacyModule } from './legacy.js';

const root = document.getElementById('root');
const LOGO = '/legacy/assets/logo-CWH-um2M.png';
const MARK = '/legacy/assets/mark-BKS-iaAD.png';
const KNOWN = new Set([...MODULES.map((m) => m.id), ...PAGES]);
// Раздел сборки ПРОСТОРа (legacy в каталоге) открывается без своей папки; остальные — из app/modules/<id>/
const load = async (id) => (MODULES.find((m) => m.id === id)?.legacy ? legacyModule(id) : (await import(`../modules/${id}/index.js`)).default);

const me = await api('/api/me').catch((e) => { if (e.status === 401) return null; throw e; });

if (!me) {
  const login = await load('login');
  root.innerHTML = login.render();
  login.mount(root);
  passwordEyes(root);
} else {
  await start(me);
}

async function start(me) {
  const has = (id) => me.modules.includes(id);
  const of = (group) => MODULES.filter((m) => m.group === group && has(m.id));
  const work = of('main');
  const tools = of('tools');
  const admin = [...of('system'), ...(has(CONTROL_ID) ? [{ id: CONTROL_ID, title: 'Центр управления' }] : [])];
  const first = [...work, ...tools, ...admin][0]?.id || 'profile';
  const asked = location.pathname.slice(1).replace(/\/$/, '');
  if (!asked || asked === 'login') return location.replace('/' + first);
  const id = asked;

  const item = (m) => `<a href="/${m.id}" class="nav__item" title="${esc(m.title)}"${m.id === id ? ' aria-current="page"' : ''}>${m.id === id ? '<span class="nav__item-bg"></span>' : ''}${icon(m.id)}<span>${esc(m.title)}</span></a>`;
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
  let collapsed = false;
  try { collapsed = localStorage.getItem('pa.navCollapsed') === '1'; } catch {}

  // Сервер всё равно проверяет допуск к данным; здесь — чтобы не показывать закрытый экран
  const ok = KNOWN.has(id) && (id === 'profile' || has(id));
  const mod = ok ? await load(id) : null;

  root.innerHTML = `<div class="shell${collapsed ? ' is-collapsed' : ''}">
    <nav class="nav" data-open="false" aria-label="Разделы платформы">
      <div class="nav__brand">
        <div class="nav__top">
          <button class="nav__burger" type="button" aria-expanded="${!collapsed}" aria-label="Свернуть меню" title="Свернуть меню" data-collapse>${icon('menu')}</button>
          <a class="nav__logo" href="/${first}" aria-label="ПРОСТОР недвижимость — на главную"><img class="nav__logo-full" src="${LOGO}" alt="ПРОСТОР недвижимость" width="176" height="50"><img class="nav__logo-mark" src="${MARK}" alt="ПРОСТОР" width="36" height="36"></a>
        </div>
        <div class="nav__product"><span class="nav__product-dot" aria-hidden="true"></span><div><b>Ассистент по новостройкам</b>Рабочее пространство</div></div>
      </div>
      ${work.length ? `<div class="nav__group">${work.map(item).join('')}</div>` : ''}
      ${toolsBlock}
      ${adminBlock}
      <div class="nav__foot">Прототип · у каждого блока указан источник данных</div>
    </nav>
    <div class="scrim" data-scrim hidden></div>
    <div class="main${ok && mod.full ? ' main--frame' : ''}">
      <header class="topbar">
        <button class="btn btn--ghost btn--icon topbar__menu" type="button" aria-label="Открыть меню" data-menu>${icon('menu')}</button>
        <div class="topbar__spacer"></div>
        <a class="topbar__user" href="/profile"><span class="avatar" aria-hidden="true">${esc(initials)}</span><div><b>${esc(me.name || me.email)}</b><br>${esc(me.roleTitle)}${me.isOwner ? ' · владелец' : ''}</div></a>
        <button class="btn btn--ghost btn--icon" type="button" aria-label="Сменить тему" data-theme>${icon('sun', 17, 'theme-light')}${icon('moon', 17, 'theme-dark')}</button>
      </header>
      ${ok ? (mod.full ? mod.render() : `<main class="content">${mod.render()}</main>`)
        : `<main class="content"><div class="page-head"><div class="page-head__text"><span class="eyebrow">Доступ</span><h1 class="h1">Нет доступа</h1><p class="lead">Этот раздел не открыт для вашего уровня допуска. Уровни выдаёт центр управления.</p></div></div></main>`}
    </div>
  </div>`;

  const shell = root.querySelector('.shell');
  const nav = root.querySelector('.nav');
  const scrim = root.querySelector('[data-scrim]');
  const setMenu = (open) => { nav.dataset.open = open; scrim.hidden = !open; };
  scrim.onclick = () => setMenu(false);
  root.querySelector('[data-menu]').onclick = () => setMenu(true);
  root.querySelector('[data-theme]').onclick = toggleTheme;
  root.querySelector('[data-collapse]').onclick = (e) => {
    const c = shell.classList.toggle('is-collapsed');
    e.currentTarget.setAttribute('aria-expanded', !c);
    try { localStorage.setItem('pa.navCollapsed', c ? '1' : '0'); } catch {}
  };
  root.querySelector('[data-tools]')?.addEventListener('click', (e) => {
    const open = e.currentTarget.getAttribute('aria-expanded') !== 'true';
    e.currentTarget.setAttribute('aria-expanded', open);
    root.querySelector('.nav__tools').hidden = !open;
    try { localStorage.setItem('pa.toolsOpen', open ? '1' : '0'); } catch {}
  });

  if (!ok) return;
  watchClicks(document, () => id);
  mod.mount?.(root.querySelector('.main'), { me });
  passwordEyes(root);
  document.title = mod.title + ' — Ассистент по новостройкам';
  track(id, 'open');
}
