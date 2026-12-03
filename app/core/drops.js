// Капельные анимации: «жидкий» отклик на нажатие и перетекающая подсветка выбранного пункта.
// Как в исходной сборке ПРОСТОРа (подложка пункта перетекала за выбором) и капли cube CRM: пружина + SVG-фильтр «goo».
// installDrops(doc) — на любой документ: оболочку и встроенные окна (разделы сборки, карта). Без зависимостей.
// Двигаются только transform и opacity; при «уменьшении движения» в системе — ничего не анимируется.

// Плавное замедление без перелёта: перелёт пружины вместе с фильтром «goo» давал дрожащие края
export const EASE = 'cubic-bezier(.2,0,0,1)';
const GOO = '<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>'
  + '<filter id="pa-goo"><feGaussianBlur in="SourceGraphic" stdDeviation="5" result="b"/><feColorMatrix in="b" values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 22 -9"/></filter>'
  + '</defs></svg>';
const CSS = [
  '.pa-drops{position:fixed;inset:0;pointer-events:none;z-index:2147483000}',
  '.pa-clip{position:fixed;overflow:hidden;pointer-events:none}',
  '.pa-splash{position:absolute;inset:0;filter:url(#pa-goo)}',
  '.pa-splash i{position:absolute;border-radius:50%;background:currentColor}',
  // Вход раздела: подъём на 8 px и проявление, один раз при открытии (enter)
  '@keyframes pa-enter{from{opacity:0;translate:0 8px}}',
  '@media (prefers-reduced-motion:reduce){@keyframes pa-enter{from{opacity:0}}}',
  '.pa-wait{opacity:0}',
  '.pa-enter{animation:pa-enter .3s ' + 'cubic-bezier(.2,0,0,1) both}',
].join('');

// Вход раздела. Класс снимается по окончании: сдвиг, оставшийся на элементе, ломал бы окна position:fixed внутри него
export function enter(el) {
  if (!el) return;
  el.classList.remove('pa-wait', 'pa-enter'); void el.offsetWidth; el.classList.add('pa-enter');
  el.addEventListener('animationend', (e) => { if (e.target === el) el.classList.remove('pa-enter'); }, { once: true });
}
// Что отвечает каплей: всё нажимаемое. Огромные области (карта, полотна) — без капли.
const PRESS = 'a[href],button:not(:disabled),[role=button],[role=tab],[role=menuitem],[role=option],[role=switch],summary,label,select,input[type=checkbox],input[type=radio],input[type=button],input[type=submit],.chip,.fd-card,.fd-row';

const calm = (w) => w.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function installDrops(doc = document) {
  if (!doc || doc.documentElement.dataset.paDrops) return;
  doc.documentElement.dataset.paDrops = '1';
  const w = doc.defaultView;
  doc.head.append(Object.assign(doc.createElement('style'), { textContent: CSS }));
  const svg = doc.createElement('div'); svg.innerHTML = GOO; doc.body.append(svg.firstChild);
  const layer = Object.assign(doc.createElement('div'), { className: 'pa-drops' }); layer.setAttribute('aria-hidden', 'true');
  doc.body.append(layer);

  doc.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || calm(w)) return;
    const el = e.target.closest?.(PRESS); if (!el) return;
    const r = el.getBoundingClientRect();
    if (!r.width || r.width * r.height > 420000) return;
    const cs = w.getComputedStyle(el);
    // Капля — цветом текста элемента, прозрачная: на заливке акцентом — светлая, на светлом — тёмная
    const clip = doc.createElement('span'); clip.className = 'pa-clip';
    Object.assign(clip.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', borderRadius: cs.borderRadius, color: cs.color, opacity: '.16' });
    const x = e.clientX - r.left, y = e.clientY - r.top;
    const R = Math.hypot(Math.max(x, r.width - x), Math.max(y, r.height - y)); // радиус, чтобы залить весь элемент
    const sp = doc.createElement('span'); sp.className = 'pa-splash';
    // Основная капля и две маленькие: вылетают и сливаются с ней (фильтр goo склеивает их края)
    const drops = [[1, 0, 0], [0.32, -0.55, -0.35], [0.26, 0.6, 0.3]].map(([k, dx, dy]) => {
      const i = doc.createElement('i'); const s = Math.max(8, R * 2 * k);
      Object.assign(i.style, { width: s + 'px', height: s + 'px', left: x - s / 2 + 'px', top: y - s / 2 + 'px' });
      sp.append(i); return [i, dx * R * 0.5, dy * R * 0.5, k];
    });
    clip.append(sp); layer.append(clip);
    const grow = drops.map(([i, dx, dy, k], n) => i.animate(
      [{ transform: 'translate(0,0) scale(0)' }, { transform: `translate(${dx}px,${dy}px) scale(${k === 1 ? 1 : 1.1})` }],
      { duration: 400 + n * 60, easing: EASE, fill: 'forwards' }));
    let gone = false;
    const leave = () => {
      if (gone) return; gone = true;
      clip.animate([{ opacity: 0.16 }, { opacity: 0 }], { duration: 200, easing: 'ease-out', fill: 'forwards' }).finished.then(() => clip.remove(), () => clip.remove());
    };
    // Держит палец/кнопку — капля остаётся; отпустил — растворяется (но не раньше, чем доросла наполовину)
    const up = () => { w.removeEventListener('pointerup', up, true); w.removeEventListener('pointercancel', up, true); setTimeout(leave, 160); };
    w.addEventListener('pointerup', up, true); w.addEventListener('pointercancel', up, true);
    grow[0].finished.then(() => setTimeout(leave, 900), () => {});
  }, { capture: true, passive: true });
}

// Перетекающая подсветка выбранного пункта в группе (меню, переключатели): голова с пружиной, хвост догоняет.
// box — контейнер (position: relative или fixed), pick(el) → элемент-пункт; move(el, animate) двигает каплю к пункту.
export function flowPill(box, { className = 'pa-pill' } = {}) {
  const doc = box.ownerDocument, w = doc.defaultView;
  const goo = doc.createElement('div'); goo.className = className + '-goo'; goo.setAttribute('aria-hidden', 'true');
  const head = doc.createElement('span'), tail = doc.createElement('span');
  head.className = className; tail.className = className + ' ' + className + '--tail';
  goo.append(tail, head); box.prepend(goo);
  let cur = null;
  const rectOf = (el) => {
    const b = box.getBoundingClientRect(), r = el.getBoundingClientRect();
    return { x: r.left - b.left + box.scrollLeft, y: r.top - b.top + box.scrollTop, w: r.width, h: r.height };
  };
  const place = (n, p) => { n.style.width = p.w + 'px'; n.style.height = p.h + 'px'; n.style.transform = `translate(${p.x}px,${p.y}px)`; };
  return function move(el, animate = true) {
    if (!el) { goo.hidden = true; cur = null; return; }
    goo.hidden = false;
    goo.style.height = box.scrollHeight + 'px';
    const to = rectOf(el), from = cur;
    place(head, to); place(tail, to);
    cur = to;
    if (!animate || !from || calm(w) || (from.x === to.x && from.y === to.y)) return;
    // «Склейка» капель — только пока подсветка в пути: в покое фильтр делает края зубчатыми
    goo.classList.add('is-moving');
    const T = (p, sx = 1, sy = 1) => `translate(${p.x}px,${p.y}px) scale(${sx},${sy})`;
    const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    const vert = Math.abs(to.y - from.y) >= Math.abs(to.x - from.x);
    // голова вытягивается по ходу движения и пружинит на месте; хвост отстаёт и «втекает» в неё
    head.animate([{ transform: T(from) }, { transform: T(mid, vert ? 0.96 : 1.08, vert ? 1.14 : 0.94), offset: 0.45 }, { transform: T(to) }],
      { duration: 400, easing: EASE });
    const t = tail.animate([{ transform: T(from, 0.8, 0.8) }, { transform: T(from, 0.8, 0.8), offset: 0.15 }, { transform: T(to, 0.86, 0.86) }],
      { duration: 520, easing: EASE });
    t.finished.then(() => { if (cur === to) goo.classList.remove('is-moving'); }, () => {});
  };
}
