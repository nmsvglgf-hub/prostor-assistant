// Общие помощники интерфейса: запросы к ядру, экранирование, даты, тексты ошибок, поля пароля.
import { icon } from './icons.js';

// Демо на GitHub Pages: сервера нет — входим сразу разработчиком, запись никуда не уходит
const DEMO = globalThis.location?.hostname.endsWith('.github.io');
async function demoApi(path, method) {
  const { MODULES, ROLES, DEFAULT_ACCESS, CONTROL_ID } = await import('./catalog.js');
  const me = { id: 'demo', email: 'demo@prostor', name: 'Демо-доступ', role: 'developer', isOwner: true };
  const roles = Object.entries(ROLES).map(([id, r]) => ({ id, title: r.title, pinned: true, seesAll: !!r.seesAll, ownerGrants: !!r.ownerGrants, users: id === 'developer' ? 1 : 0, isDefault: id === 'agent' }));
  if (path === '/api/me') return { ...me, roleTitle: ROLES.developer.title, modules: [...MODULES.map((m) => m.id), CONTROL_ID], roles };
  // Консоль разработчика и центр управления в демо — с одним демо-аккаунтом и без активности
  if (path === '/api/dev/users' || path === '/api/control/users') return [me];
  if (path.startsWith('/api/dev/stats')) return { now: Date.now(), active: 0, users: [], modules: [], daily: [] };
  if (path.startsWith('/api/dev/users/')) return { user: me, modules: [], top: [], recent: [] };
  if (path === '/api/control') return { roles, access: DEFAULT_ACCESS, log: [] };
  // Рейтинг ЕРЗ (публичные данные) — снимок, который tools/pages.sh кладёт в демо
  if (path.startsWith('/api/erz/')) return fetch(`/data/erz-${path.slice(9)}.json`).then((r) => r.ok ? r.json() : Promise.reject(Object.assign(new Error('Нет данных'), { status: r.status })));
  // Аналитика консультаций — внутренние данные: в публичном демо их нет, только в рабочем ассистенте по допускам
  if (path === '/api/consult/dashboard') throw Object.assign(new Error('Нет в демо'), { code: 'consult_demo', status: 403 });
  if (path === '/api/tours') return { today: new Date().toISOString().slice(0, 10), canManage: true, tours: [] };
  if (method === 'GET') return {};
  if (path === '/api/track' || path === '/api/auth/logout') return {};
  throw Object.assign(new Error('В демо-версии изменения не сохраняются'), { code: 'demo', status: 403 });
}

export async function api(path, { method = 'GET', body, keepalive = false } = {}) {
  if (DEMO) return demoApi(path, method);
  const r = await fetch(path, {
    method, keepalive, credentials: 'same-origin',
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error || 'http_' + r.status), { code: data.error || 'http_' + r.status, status: r.status });
  return data;
}

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

// Всё время в интерфейсе — московское, на каком бы часовом поясе ни был компьютер сотрудника
const MSK = { timeZone: 'Europe/Moscow' };
export const mskTime = (ts) => new Date(ts).toLocaleTimeString('ru-RU', { ...MSK, hour: '2-digit', minute: '2-digit' });
export const mskDate = (day) => new Date(day + 'T12:00:00+03:00').toLocaleDateString('ru-RU', { ...MSK, day: 'numeric', month: 'short' });

export function when(ts) {
  if (!ts) return '—';
  const m = Math.round((Date.now() - ts) / 60000);
  if (m < 1) return 'только что';
  if (m < 60) return `${m} мин назад`;
  if (m < 24 * 60) return `${Math.round(m / 60)} ч назад`;
  return new Date(ts).toLocaleString('ru-RU', { ...MSK, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + ' МСК';
}

// Генератор паролей: 14 знаков без похожих символов (0/O, 1/l/I), криптостойкий случайный выбор
const ALPHABET = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function generatePassword(length = 14) {
  const out = [];
  const buf = new Uint32Array(1);
  while (out.length < length) {
    crypto.getRandomValues(buf);
    // Отбрасываем хвост диапазона, чтобы все символы выпадали одинаково часто
    if (buf[0] < Math.floor(2 ** 32 / ALPHABET.length) * ALPHABET.length) out.push(ALPHABET[buf[0] % ALPHABET.length]);
  }
  return out.join('');
}

export const ERRORS = {
  bad_credentials: 'Неверная почта или пароль.',
  locked: 'Слишком много неверных попыток с этого устройства — вход с него временно заблокирован. Каждая следующая блокировка дольше. Если пароль забыт, попросите разработчика выслать новый.',
  blocked: 'Аккаунт отключён. Обратитесь к руководителю.',
  bad_email: 'Проверьте адрес почты.',
  not_corporate: 'Доступ выдаётся только на корпоративную почту.',
  too_many_requests: 'Слишком много запросов с этого устройства. Подождите 10 минут.',
  weak_password: 'Новый пароль — не короче 10 символов.',
  same_password: 'Новый пароль совпадает со старым — придумайте другой.',
  last_owner: 'Нельзя отключить последнего владельца центра управления.',
  forbidden: 'Нет доступа.',
  exists: 'Такой аккаунт уже есть.',
  bad_code: 'Неверный код. Проверьте письмо и введите код ещё раз.',
  code_expired: 'Код устарел или попытки закончились. Войдите заново — придёт новый код.',
  mail_failed: 'Не удалось отправить письмо. Попробуйте позже или сообщите разработчику.',
  bad_phone: 'Проверьте номер: нужен российский, 10 или 11 цифр.',
  bad_role: 'Неизвестная роль.',
  role_exists: 'Роль с таким названием уже есть.',
  role_pinned: 'Роль закреплена — сначала снимите закрепление.',
  role_in_use: 'У этой роли есть сотрудники — сначала переведите их на другую роль.',
  role_default: 'Эту роль получают новые сотрудники — её нельзя удалить.',
  too_many: 'Слишком длинный список: не больше 500 строк за раз.',
  bad_url: 'Нужна ссылка на фид, начинающаяся с https:// или http://.',
  bad_request: 'Неверные данные запроса. Обновите страницу и попробуйте снова.',
  not_found: 'Не найдено — возможно, запись уже удалена. Обновите страницу.',
  bad_events: 'Не удалось записать действия. Обновите страницу.',
  too_large: 'Слишком большой объём данных за один раз.',
  bad_json: 'Неверный формат запроса. Обновите страницу.',
  bad_content_type: 'Неверный формат запроса. Обновите страницу.',
  unauthorized: 'Сессия закончилась. Войдите заново.',
  tour_closed: 'Запись на этот тур закрыта: он отменён или уже прошёл.',
  tour_past: 'Дата тура уже прошла — выберите сегодняшнюю или будущую.',
  too_many_fixations: 'Много заявок за час. Подождите немного и отправьте снова.',
  consult_no_pass: 'Дашборд консультаций не подключён: на сервере не задан его пароль (PA_CONSULT_PASS).',
  consult_demo: 'Аналитика консультаций доступна в рабочем ассистенте — по допускам сотрудника, без пароля.',
  consult_unavailable: 'Дашборд консультаций сейчас недоступен: пароль не подошёл или страница не загрузилась. Попробуйте позже.',
  tour_not_started: 'Явку можно отметить в день тура или позже.',
  fixation_duplicate: 'Этот клиент уже зафиксирован за вами в этом ЖК или заявка ещё ждёт ответа. Смотрите его карточку.',
  fixation_state: 'Заявка уже изменилась. Обновите страницу.',
  fixation_until: 'Укажите дату, до которой клиент уникален, — не раньше сегодняшней.',
  bad_file: 'Прикрепите картинку (PNG, JPG, WEBP, HEIC) или PDF не больше 3 МБ.',
  phone_required: 'Чтобы записаться, укажите телефон в профиле — его увидят организаторы тура.'
};
// Подпись клика для журнала без личных данных: у ссылок-телефонов и почты — только тип, цифры → #
export function maskLabel(text, href = '') {
  if (/^tel:/i.test(href || '')) return 'звонок';
  if (/^mailto:/i.test(href || '')) return 'письмо';
  return String(text || '').replace(/\d/g, '#').trim().replace(/\s+/g, ' ').slice(0, 80);
}

export const errText = (e) => ERRORS[e?.code] || 'Не получилось. Попробуйте ещё раз.';

// Сообщения на экранах: notice — разметка плашки, say — показать текст или ошибку в готовой плашке (el)
export const notice = (text, warn = false) => `<div class="notice${warn ? ' notice--warn' : ''}"${warn ? ' role="alert"' : ''}>${esc(text)}</div>`;
export function say(el, msg, warn = msg instanceof Error) {
  el.hidden = false;
  el.classList.toggle('notice--warn', warn);
  el.textContent = msg instanceof Error ? errText(msg) : msg;
}
// Кнопка на время запроса неактивна — двойной клик не отправит действие дважды
export async function busy(btn, fn) {
  btn.disabled = true;
  try { return await fn(); } finally { btn.disabled = false; }
}

// Тема — как в сборке ПРОСТОРа: атрибут data-pa-theme и ключ pa.theme (его же читают встроенные разделы)
export function toggleTheme() {
  const theme = document.documentElement.dataset.paTheme === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem('pa.theme', JSON.stringify(theme)); } catch {}
  // На время смены темы переходы выключены: иначе все цветовые переходы срабатывают разом и экран «смазывается»
  for (const doc of [document, ...[...document.querySelectorAll('iframe')].map((f) => f.contentDocument).filter(Boolean)]) {
    const off = doc.head.appendChild(Object.assign(doc.createElement('style'), { textContent: '*,*::before,*::after{transition:none!important}' }));
    doc.documentElement.dataset.paTheme = theme;
    void doc.documentElement.offsetHeight;
    doc.defaultView.requestAnimationFrame(() => doc.defaultView.requestAnimationFrame(() => off.remove()));
  }
}

// Данные разделов на устройстве (подборка карты, студия: имя, телефон, фото агента, расчёты) — не для следующего сотрудника
// за тем же компьютером. Остаются только настройки вида и запомненная почта входа (её сотрудник включает сам).
const DEVICE_KEEP = new Set(['pa.theme', 'pa.navCollapsed', 'pa.toolsOpen', 'pa.remember', 'pa.login', 'pa.user']);
export function forgetDevice() {
  try {
    for (const k of Object.keys(localStorage)) if (!DEVICE_KEEP.has(k)) localStorage.removeItem(k);
    sessionStorage.clear();
    indexedDB.deleteDatabase('prostor-studio3'); // проект студии (app/modules/studio/storage.js)
  } catch { /* приватный режим — хранить и так нечего */ }
}
// Вошёл другой сотрудник (прошлый не нажал «Выйти», а сессия истекла) — данные прошлого убрать до загрузки разделов
export function claimDevice(userId) {
  try { if (localStorage.getItem('pa.user') !== userId) { forgetDevice(); localStorage.setItem('pa.user', userId); } } catch {}
}

export async function logout() {
  await api('/api/auth/logout', { method: 'POST', body: {} }).catch(() => {});
  forgetDevice();
  location.assign('/');
}

// Глазок «показать / скрыть» у каждого поля пароля внутри root. Вызывать после отрисовки экрана.
export function passwordEyes(root) {
  root.querySelectorAll('input[type=password]:not([data-eye])').forEach((input) => {
    input.dataset.eye = '';
    const wrap = Object.assign(document.createElement('span'), { className: 'pass' });
    input.replaceWith(wrap);
    const btn = Object.assign(document.createElement('button'), { type: 'button', className: 'btn btn--ghost btn--icon pass__eye' });
    btn.onclick = () => showPassword(input, input.type === 'password');
    wrap.append(input, btn);
    showPassword(input, false);
  });
}

// Показать или скрыть пароль в поле и обновить его глазок (например, после «Сгенерировать»)
export function showPassword(input, shown) {
  input.type = shown ? 'text' : 'password';
  const btn = input.parentElement.querySelector('.pass__eye');
  if (!btn) return;
  btn.setAttribute('aria-label', shown ? 'Скрыть пароль' : 'Показать пароль');
  btn.setAttribute('aria-pressed', shown);
  btn.title = btn.getAttribute('aria-label');
  btn.innerHTML = icon(shown ? 'eye-off' : 'eye', 18);
}

// Подтверждение и сообщение вместо браузерных confirm / alert: окно <dialog> в стиле ассистента (cube-theme.css → .pa-ask).
// ask(text, { ok, cancel, danger }) → Promise<boolean>; tell(text) → Promise<void>. Escape и клик мимо окна — «нет».
// danger — кнопка действия красная, а фокус стоит на «Отмене»: случайный Enter ничего не удалит.
// Карта (обычные скрипты) берёт их через import('/core/ui.js').
export const ask = (text, { ok = 'Да', cancel = 'Отмена', danger = false } = {}) => dialogBox(text, ok, cancel, danger);
export const tell = (text) => dialogBox(text, 'Понятно', '', false).then(() => {});

const THEME = '/core/cube-theme.css';
// Уход окна: затухание с лёгким сжатием, затем close(). Для окон, которые живут в разметке раздела (erz).
export function shut(dlg) {
  if (!dlg.open) return Promise.resolve();
  const end = () => { if (dlg.open) dlg.close(); };
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return Promise.resolve(end());
  const out = { duration: 200, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' };
  try { dlg.animate([{ opacity: 1 }, { opacity: 0 }], { ...out, pseudoElement: '::backdrop' }); } catch {}
  return dlg.animate([{ opacity: 1 }, { opacity: 0, scale: '.97' }], out).finished.then(end, end);
}
// Окно ассистента (.pa-ask): показ, Esc, возврат фокуса и уход с анимацией. Одно на все разделы — своих <dialog> не заводить.
// onCancel — что делать по Esc (по умолчанию закрыть); форма с набранным может сначала спросить.
// → { dlg, close }; close() → Promise, повторный вызов не закрывает дважды.
export function openDialog(html, { label = '', className = '', onCancel } = {}) {
  const doc = document;
  // Вкладка карты без оболочки: тему окна подключаем сами
  if (!doc.querySelector(`link[href="${THEME}"]`)) doc.head.append(Object.assign(doc.createElement('link'), { rel: 'stylesheet', href: THEME }));
  const back = doc.activeElement;
  const dlg = doc.createElement('dialog');
  dlg.className = `pa-ask ${className}`.trim();
  if (label) dlg.setAttribute('aria-label', label);
  dlg.innerHTML = `<div class="pa-ask__in">${html}</div>`;
  doc.body.append(dlg);
  let closing = null;
  const close = () => closing ||= shut(dlg).then(() => { dlg.remove(); if (back?.isConnected) back.focus({ preventScroll: true }); });
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); (onCancel || close)(); });
  // Esc и Enter в окне не доходят до разделов: иначе тот же Esc закрыл бы и панель под окном
  dlg.addEventListener('keydown', (e) => e.stopPropagation());
  dlg.showModal();
  return { dlg, close };
}
function dialogBox(text, ok, cancel, danger) {
  return new Promise((done) => {
    let answered = false;
    const finish = (yes) => { if (answered) return; answered = true; close().then(() => done(yes)); };
    const { dlg, close } = openDialog(`<p class="pa-ask__text">${esc(text)}</p><div class="pa-ask__acts">`
      + (cancel ? `<button type="button" class="btn btn--ghost ghost" value="no">${esc(cancel)}</button>` : '')
      + `<button type="button" class="btn btn--primary pri${danger ? ' pa-ask__danger' : ''}" value="ok">${esc(ok)}</button></div>`,
      { onCancel: () => finish(false) });
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) return finish(false);
      const b = e.target.closest('button');
      if (b) finish(b.value === 'ok');
    });
    dlg.querySelector(danger && cancel ? '[value=no]' : '[value=ok]').focus();
  });
}
