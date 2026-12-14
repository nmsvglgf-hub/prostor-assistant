// Колокольчик в шапке: число непрочитанных (спрашиваем раз в минуту, пока вкладка на экране) и выпадающая лента
// последних уведомлений. Полная лента и настройки — в личном кабинете (app/modules/cabinet). Сервер — modules/notifications.js.
// notifItem — разметка одного уведомления, общая с кабинетом.
import { api, esc, when } from './ui.js';
import { icon } from './icons.js';

const KIND_ICON = { fixation: 'fixation', tours: 'tours', access: 'dashboard', account: 'cabinet' };
const POLL = 60000;

export const notifItem = (n) => `<li class="notif${n.read ? '' : ' is-new'}" data-notif="${n.id}">
  <a class="notif__link" href="${esc(n.link || '/cabinet')}"><span class="notif__icon">${icon(KIND_ICON[n.kind] || 'bell', 16)}</span>
    <span class="notif__text"><b>${esc(n.title)}</b>${n.body ? `<span>${esc(n.body)}</span>` : ''}<small>${esc(when(n.at))}</small></span>
    ${n.read ? '' : '<span class="notif__dot"><span class="sr-only">Новое</span></span>'}</a></li>`;

// Отметить прочитанным и пойти по ссылке (переход делает оболочка — main.js ловит клик по ссылке)
export const readOne = (id) => api('/api/notifications/read', { method: 'POST', body: { ids: [id] } });

export function installBell(host) {
  host.innerHTML = `<button class="btn btn--ghost btn--icon topbar__bell" type="button" aria-haspopup="true" aria-expanded="false" data-bell>
      ${icon('bell')}<span class="topbar__count" data-count hidden></span></button>
    <div class="bell-panel" data-panel hidden role="region" aria-label="Уведомления">
      <div class="bell-panel__head"><b>Уведомления</b><button class="btn btn--ghost btn--sm" type="button" data-all>Прочитать все</button></div>
      <ul class="bell-panel__list" data-list></ul>
      <a class="bell-panel__foot" href="/cabinet">Все уведомления и настройки</a>
    </div>
    <span class="sr-only" aria-live="polite" data-live></span>`;
  const btn = host.querySelector('[data-bell]'), panel = host.querySelector('[data-panel]'), list = host.querySelector('[data-list]');
  const count = host.querySelector('[data-count]'), live = host.querySelector('[data-live]');
  let unread = 0, ready = false; // при загрузке страницы о старых непрочитанных не объявляем

  const setCount = (n) => {
    if (ready && n > unread) live.textContent = n === 1 ? 'Новое уведомление' : `Новых уведомлений: ${n}`;
    unread = n; ready = true;
    count.hidden = !n;
    count.textContent = n > 99 ? '99+' : n;
    btn.setAttribute('aria-label', n ? `Уведомления, новых: ${n}` : 'Уведомления');
  };
  const poll = () => api('/api/notifications/unread').then((r) => setCount(r.unread)).catch(() => {});
  async function fill() {
    list.innerHTML = '<li class="bell-panel__empty">Загружаем…</li>';
    try {
      const r = await api('/api/notifications');
      setCount(r.unread);
      list.innerHTML = r.items.slice(0, 8).map(notifItem).join('') || '<li class="bell-panel__empty">Уведомлений пока нет. Сюда придут ответы фиксатора, сроки и новости туров.</li>';
    } catch { list.innerHTML = '<li class="bell-panel__empty">Не удалось загрузить. Попробуйте ещё раз.</li>'; }
  }
  const open = (on) => {
    panel.hidden = !on;
    btn.setAttribute('aria-expanded', on);
    if (on) fill();
  };
  btn.onclick = () => open(panel.hidden);
  host.querySelector('[data-all]').onclick = async (e) => {
    const r = await api('/api/notifications/read', { method: 'POST', body: {} }).catch(() => null);
    if (!r) return;
    setCount(r.unread);
    list.querySelectorAll('.is-new').forEach((li) => { li.classList.remove('is-new'); li.querySelector('.notif__dot')?.remove(); });
    e.currentTarget.blur(); btn.focus();
  };
  list.addEventListener('click', (e) => {
    const li = e.target.closest('[data-notif]');
    if (li?.classList.contains('is-new')) readOne(+li.dataset.notif).then((r) => setCount(r.unread)).catch(() => {});
    if (e.target.closest('a')) open(false);
  });
  panel.querySelector('.bell-panel__foot').addEventListener('click', () => open(false));
  document.addEventListener('click', (e) => { if (!panel.hidden && !host.contains(e.target)) open(false); });
  host.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) { open(false); btn.focus(); } });
  // Кабинет отметил прочитанным — число в шапке сразу то же
  addEventListener('pa:notifications', (e) => setCount(e.detail));

  poll();
  setInterval(() => { if (document.visibilityState === 'visible') poll(); }, POLL);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') poll(); });
}
