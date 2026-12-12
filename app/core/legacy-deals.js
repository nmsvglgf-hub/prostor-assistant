// «Подтверждённые сделки» (раздел сборки): без подсказки под заголовком, вид «Аналитика» — только «Разработчику»,
// при входе в раздел сразу открыта «Карта». Код сборки не меняется; подключает legacy.js в окно сборки.
// shortcut: «Аналитика» прячется только кнопкой — данные сделок в сборке и так у браузера; закрыть по-настоящему —
// когда раздел станет своим модулем.
import { api } from './ui.js';

const CSS = `
html[data-pa-route=deals] main.content .page-head .lead{display:none}
html[data-pa-route=deals] .st__filters .seg__btn.pa-deals-off{display:none!important}`;

const route = (w) => w.location.hash.slice(1).split(/[/?]/)[0];
// Кнопки вида — в одной группе с «Карточками»: при смене раздела на экране ещё может быть прошлая страница
const segBtn = (d, re) => {
  const cards = [...d.querySelectorAll('main.content .st__filters .seg__btn')].find((b) => /Карточки/.test(b.textContent));
  return cards && [...cards.parentElement.querySelectorAll('.seg__btn')].find((b) => re.test(b.textContent));
};

export function installDeals(d) {
  const w = d.defaultView;
  d.head.append(Object.assign(d.createElement('style'), { textContent: CSS }));
  let dev = false, known = false, chose = false; // chose — сотрудник сам выбрал вид при этом входе: «Карту» больше не навязываем
  api('/api/me').then((me) => { dev = me.role === 'developer'; known = true; apply(); }, () => {});

  function apply() {
    const r = route(w);
    if (d.documentElement.dataset.paRoute !== r) { d.documentElement.dataset.paRoute = r; chose = false; }
    if (r !== 'deals') return;
    const stats = segBtn(d, /Аналитика/);
    stats?.classList.toggle('pa-deals-off', !dev);
    // Сборка перерисовывает переключатель после загрузки данных — «Карту» держим, пока сотрудник не выбрал вид сам;
    // «Аналитику» не «Разработчику» не оставляем открытой никогда
    const map = segBtn(d, /Карта/), on = (b) => b?.getAttribute('aria-pressed') === 'true';
    if (map && !on(map) && (!chose || (known && !dev && on(stats)))) map.click();
  }

  // Нажатие сотрудника (не наше программное) на кнопку вида
  d.addEventListener('click', (e) => { if (e.isTrusted && route(w) === 'deals' && e.target.closest('.seg__btn') && segBtn(d, /Карточки/)?.parentElement.contains(e.target)) chose = true; }, true);
  let queued = false;
  new w.MutationObserver(() => { if (!queued) { queued = true; w.requestAnimationFrame(() => { queued = false; apply(); }); } }).observe(d.body, { childList: true, subtree: true });
  w.addEventListener('hashchange', apply);
  apply();
}
