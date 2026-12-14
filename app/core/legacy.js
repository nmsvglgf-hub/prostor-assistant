// Разделы из готовой сборки ПРОСТОРа (app/legacy) — код раздела не меняется.
// Одно встроенное окно на роль сборки: сборка грузится один раз, разделы внутри переключаются её же маршрутом (#раздел) —
// мгновенно, без новой загрузки. Роль сборка читает только при запуске, поэтому окно на каждую роль своё.
// Своей папки у такого раздела нет: оболочка берёт его по пометке legacy в каталоге. Переписать по-своему —
// убрать legacy в catalog.js и создать app/modules/<id>/index.js; галочки доступа и учёт кликов останутся.
import { MODULES, REMOVED_LEGACY } from './catalog.js';
import { watchClicks } from './track.js';
import { installDrops } from './drops.js';
import { installDevContacts } from './legacy-dev-contacts.js';
import { installDeals } from './legacy-deals.js';
import { installMaps } from './legacy-maps.js';
import { installConsult } from './legacy-consult.js';

// Своё меню и верхнюю панель сборки прячем: навигация, роль и профиль — в оболочке
const HIDE = '.shell>.nav,.shell>.main>.topbar{display:none!important}.shell{display:block!important;grid-template-columns:1fr!important}.shell>.main{margin:0!important;padding-left:0!important;max-width:none!important}';
const routeOf = (w) => w.location.hash.slice(1).split(/[/?]/)[0];

/**
 * Окно сборки в виде роли role (роль — legacyRole из catalog.js: вид не выше уровня сотрудника).
 * route — раздел сборки при запуске; active() — открытый сейчас раздел оболочки (null — окно скрыто);
 * go(id) — открыть раздел оболочки. Окна создаются по одному: роль сборка берёт из общего localStorage,
 * поэтому следующее окно — только после загрузки предыдущего (ready).
 */
export function legacyFrame(role, route, active, go) {
  try {
    // Замок сборки снимаем только с роли, в виде которой открыт раздел, — остальные её роли остаются под паролем сборки
    localStorage.setItem('pa.role', JSON.stringify(role));
    sessionStorage.setItem('pa.unlocked', JSON.stringify([role]));
  } catch {}
  const frame = document.createElement('iframe');
  frame.className = 'legacy-frame';
  frame.title = 'Раздел ПРОСТОРа';
  frame.src = '/legacy/index.html#' + route;
  const ready = new Promise((resolve) => frame.addEventListener('load', () => {
    const w = frame.contentWindow, d = w.document;
    d.head.append(Object.assign(d.createElement('style'), { textContent: HIDE }));
    watchClicks(d, active);
    installDrops(d);
    installDevContacts(d); // свои верхние блоки «Контактов застройщиков»
    installDeals(d); // «Подтверждённые сделки»: карта по умолчанию, «Аналитика» — только «Разработчику»
    installMaps(d); // карты «Сделок» и «Аренды» — на подложке «Карты новостроек»
    installConsult(d); // «Аналитика консультаций»: без заголовка и без ввода пароля
    // Переход по ссылке внутри сборки в другой раздел → маршрут оболочки (там проверка допуска).
    // Только после клика: свои перенаправления сборки и смену раздела оболочкой не трогаем.
    let clicked = 0;
    d.addEventListener('click', () => (clicked = Date.now()), true);
    w.addEventListener('hashchange', (e) => {
      // Убранный раздел сборки не открываем — возвращаемся туда, откуда пришли
      if (REMOVED_LEGACY.includes(routeOf(w))) { w.location.replace(e.oldURL || new URL('#dashboard', w.location.href).href); return; }
      if (Date.now() - clicked > 1500 || !active()) return;
      const target = MODULES.find((x) => (x.legacy || x.id) === routeOf(w)); // раздел, переписанный своим модулем, открывает оболочка
      if (target && target.id !== active()) go(target.id);
    });
    resolve(frame);
  }, { once: true }));
  return {
    frame, ready,
    // Открыть раздел сборки в этом окне — её маршрутом, без перезагрузки. Вход раздела анимирует сама сборка
    // (framer-motion, ключ — раздел): свой вход поверх неё прятал раздел и при частых кликах оставлял пустой экран.
    open(r) {
      const w = frame.contentWindow; if (!w || routeOf(w) === r) return;
      w.addEventListener('hashchange', () => w.scrollTo(0, 0), { once: true });
      // Без своей записи в истории: «назад» — забота оболочки, иначе откатывалось только окно.
      // Адрес полный: относительный «#раздел» браузер разрешает от документа оболочки (/deals#deals) — окно грузило оболочку в себя
      w.location.replace(new URL('#' + r, w.location.href).href);
    }
  };
}
