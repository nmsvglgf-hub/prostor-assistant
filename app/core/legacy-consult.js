// «Аналитика консультаций» (раздел сборки) встроена в оболочку: без своего заголовка с подписью и без формы пароля.
// Данные сборки зашифрованы паролем дашборда — пароль даёт сервер (/api/consult/key, только с доступом к разделу),
// а мы вводим его в форму сборки сами. Пароля на сервере нет или он не подошёл — форма остаётся, как раньше.
// Код сборки не меняется; подключает legacy.js в окно сборки.
import { api } from './ui.js';

const CSS = `
html[data-pa-consult] main.content .page-head{display:none}
html[data-pa-consult=auto] main.content .cgate{visibility:hidden}`;

const route = (w) => w.location.hash.slice(1).split(/[/?]/)[0];

export function installConsult(d) {
  const w = d.defaultView, root = d.documentElement;
  d.head.append(Object.assign(d.createElement('style'), { textContent: CSS }));
  let key = null, tried = null; // tried — форма, в которую пароль уже вводили: пробуем один раз, без повторов

  function apply() {
    // Свой признак раздела (data-pa-route ведёт legacy-deals.js): on — раздел открыт, auto — вводим пароль
    if (route(w) !== 'consult-dash') { delete root.dataset.paConsult; return; }
    const form = d.querySelector('main.content form.cgate');
    if (!form) { root.dataset.paConsult = 'on'; return; } // данные открыты — форма не нужна
    // Сборка отметила поле неверным — форму показываем сразу, не дожидаясь срока ниже
    if (tried) { if (root.dataset.paConsult !== 'auto' || form.querySelector('[aria-invalid=true]')) root.dataset.paConsult = 'on'; return; }
    root.dataset.paConsult = 'auto'; // пока вводим пароль, формы не видно
    (key ||= api('/api/consult/key').then((r) => r.pass, () => '')).then((pass) => {
      if (tried || !form.isConnected) return;
      tried = form;
      const input = form.querySelector('input[type=password]');
      if (!pass || !input) { root.dataset.paConsult = 'on'; return; }
      // Поле сборки управляется её кодом: значение — через родной сеттер и событие input, иначе она его не увидит
      Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype, 'value').set.call(input, pass);
      input.dispatchEvent(new w.Event('input', { bubbles: true }));
      w.requestAnimationFrame(() => form.requestSubmit());
      // Пароль не подошёл (форма осталась) — показываем её сотруднику
      w.setTimeout(() => { if (form.isConnected && route(w) === 'consult-dash') root.dataset.paConsult = 'on'; }, 4000);
    });
  }

  let queued = false;
  new w.MutationObserver(() => { if (!queued) { queued = true; w.requestAnimationFrame(() => { queued = false; apply(); }); } }).observe(d.body, { childList: true, subtree: true });
  w.addEventListener('hashchange', apply);
  apply();
}
