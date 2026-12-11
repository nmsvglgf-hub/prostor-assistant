// Учёт активности: открытия разделов и клики по элементам. Копит события и отправляет пачкой.
// Личные данные не собираются: текст из полей ввода не читается, у ссылок-телефонов и почты — только тип,
// цифры в подписи заменяются на # (номера, суммы, даты брифов не попадают в журнал).
import { api, maskLabel } from './ui.js';

let queue = [];

export function track(module, action, label = '') {
  queue.push({ module, action, label });
  if (queue.length >= 20) flush();
}

export function flush(keepalive = false) {
  if (!queue.length) return;
  const events = queue.splice(0, 100);
  api('/api/track', { method: 'POST', body: { events }, keepalive }).catch(() => {});
}

// Текст подписи без вложенных полей: у <label> с <textarea> или <select> textContent включает введённое и все варианты
const FIELDS = 'input,textarea,select,[contenteditable]';
const ownText = (el) => {
  if (!el.querySelector(FIELDS)) return el.textContent;
  const c = el.cloneNode(true);
  c.querySelectorAll(FIELDS).forEach((x) => x.remove());
  return c.textContent;
};
const CLICKABLE = 'a,button,[role=button],[role=tab],[role=link],summary,label';
export function clickLabel(target) {
  const el = target?.closest?.(CLICKABLE);
  if (!el) return null;
  return maskLabel(el.getAttribute('aria-label') || el.getAttribute('title') || ownText(el) || el.tagName.toLowerCase(), el.getAttribute('href'));
}

// Слушать клики в документе (оболочка или встроенный раздел ПРОСТОРа) от имени текущего раздела
export function watchClicks(doc, moduleOf) {
  doc.addEventListener('click', (e) => {
    const label = clickLabel(e.target);
    const module = moduleOf();
    if (label !== null && module) track(module, 'click', label);
  }, true);
}

setInterval(flush, 10000);
// При закрытии страницы или уходе со вкладки — дослать накопленное
addEventListener('pagehide', () => flush(true));
addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flush(true));
