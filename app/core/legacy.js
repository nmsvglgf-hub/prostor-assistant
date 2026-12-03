// Раздел из готовой сборки ПРОСТОРа (app/legacy) — код раздела не меняется.
// Оболочка открывает сборку во встроенном окне на нужном маршруте, прячет её собственное меню и считает клики.
// Своей папки у такого раздела нет: оболочка берёт его по пометке legacy в каталоге. Переписать по-своему —
// убрать legacy в catalog.js и создать app/modules/<id>/index.js; галочки доступа и учёт кликов останутся.
import { MODULES, legacyRole } from './catalog.js';
import { watchClicks } from './track.js';
import { esc } from './ui.js';

// Своё меню и верхнюю панель сборки прячем: навигация, роль и профиль — в оболочке
const HIDE = '.shell>.nav,.shell>.main>.topbar{display:none!important}.shell{display:block!important;grid-template-columns:1fr!important}.shell>.main{margin:0!important;padding-left:0!important;max-width:none!important}';

// Роль сборки под раздел — legacyRole в catalog.js (вид не выше уровня сотрудника).

export function legacyModule(id) {
  const m = MODULES.find((x) => x.id === id);
  return {
    id,
    title: m.title,
    full: true,
    render: () => `<iframe class="legacy-frame" title="${esc(m.title)}" src="/legacy/index.html#${m.legacy}"></iframe>`,
    mount(root, { me }) {
      try {
        // Замок сборки снимаем только с роли, в виде которой открыт раздел, — остальные её роли остаются под паролем сборки
        const role = legacyRole(id, me.role);
        localStorage.setItem('pa.role', JSON.stringify(role));
        sessionStorage.setItem('pa.unlocked', JSON.stringify([role]));
      } catch {}
      const frame = root.querySelector('iframe');
      frame.addEventListener('load', () => {
        const w = frame.contentWindow;
        const d = w.document;
        d.head.append(Object.assign(d.createElement('style'), { textContent: HIDE }));
        watchClicks(d, () => id);
        // Переход по ссылке внутри сборки в другой раздел → маршрут оболочки (там проверка допуска).
        // Только после клика: собственные перенаправления сборки при загрузке не трогаем.
        let clicked = 0;
        d.addEventListener('click', () => (clicked = Date.now()), true);
        w.addEventListener('hashchange', () => {
          if (Date.now() - clicked > 1500) return;
          const target = MODULES.find((x) => x.legacy === w.location.hash.slice(1).split(/[/?]/)[0]);
          if (target && target.id !== id) location.assign('/' + target.id);
        });
      });
    }
  };
}
