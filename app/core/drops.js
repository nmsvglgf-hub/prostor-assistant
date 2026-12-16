// Движение интерфейса в духе cube CRM: волна отклика на нажатие, подсветка выбранного пункта меню, вход раздела.
// installDrops(doc) — на любой документ: оболочку и встроенные окна (разделы сборки, карта, вложенные окна).
// Двигаются только transform и opacity; при «уменьшении движения» в системе — ничего не анимируется.

export const EASE = 'cubic-bezier(.22,1,.36,1)'; // --ease CRM
export const EASE_IN = 'cubic-bezier(.4,0,1,1)'; // --ease-in CRM: уход
const SLOW = 600, STAGGER = 40;
const OUT = 'cubic-bezier(.16,1,.3,1)'; // вход блоков — долгий выдох, как в образце dashboard-v55
const THEME = '/core/cube-theme.css';

const calm = (w) => w.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Вход раздела: блоки поднимаются на 18 px каскадом (стиль dashboard-v55).
// Анимация без заливки после конца: на элементе не остаётся сдвига, и окна position:fixed внутри него не съезжают.
// frame — окно раздела (iframe): только проявление, сдвиг крупного окна дорого перерисовывать.
export function enter(el, { frame = false } = {}) {
  const w = el?.ownerDocument?.defaultView;
  if (!w || calm(w)) return;
  const run = (n, delay) => {
    n.getAnimations().forEach((a) => a.id === 'pa-enter' && a.cancel());
    const a = n.animate(frame ? [{ opacity: 0 }, { opacity: 1 }]
      : [{ opacity: 0, translate: '0 18px', scale: '.98' }, { opacity: 1, translate: '0 0', scale: '1' }],
    { duration: frame ? 260 : SLOW, delay, easing: frame ? EASE : OUT, fill: 'backwards' });
    a.id = 'pa-enter';
  };
  if (frame) return run(el, 0);
  [...el.children].slice(0, 8).forEach((n, i) => run(n, i * STAGGER * 1.5));
}

// Всплывающее (панель, подложка, окно) уходит обратным движением, короче входа: 240 мс с ускорением к концу,
// затем hidden или удаление. Вход — CSS (cube-theme.css) или enter(). Показ во время ухода — appear(el): уход отменяется.
// to — куда уезжает кроме затухания, например { translate: '48px 0' }.
export function leave(el, { remove = false, to = {} } = {}) {
  const w = el?.ownerDocument?.defaultView;
  if (!el || el.hidden || el.dataset.paLeaving) return;
  const end = () => { delete el.dataset.paLeaving; if (remove) el.remove(); else el.hidden = true; };
  if (!w || calm(w)) return end();
  el.dataset.paLeaving = '1';
  const a = el.animate([{ opacity: 1 }, { opacity: 0, ...to }], { duration: 240, easing: EASE_IN, fill: 'forwards' });
  a.id = 'pa-leave';
  a.finished.then(() => { end(); a.cancel(); }, () => {});
}
export function appear(el) {
  el.getAnimations().forEach((a) => a.id === 'pa-leave' && a.cancel());
  delete el.dataset.paLeaving;
  el.hidden = false;
}

// Экран, который дорисовывается данными с сервера: прячем до ответа и показываем каскадом уже целиком —
// иначе блоки въезжают пустыми, а таблицы появляются посреди движения и сдвигают всё ниже.
// Ответ дольше wait мс — показываем как есть, чтобы пустой экран не висел.
export function enterWhen(el, ready, wait = 700) {
  if (!el) return;
  el.style.visibility = 'hidden';
  let shown = false;
  const show = () => { if (shown) return; shown = true; el.style.visibility = ''; enter(el); };
  const t = setTimeout(show, wait);
  Promise.resolve(ready).finally(() => { clearTimeout(t); show(); });
}

// Что отвечает волной: всё нажимаемое. Огромные области (карта, полотна) — без волны.
const PRESS = 'a[href],button:not(:disabled),[role=button],[role=tab],[role=menuitem],[role=option],[role=switch],summary,label,select,input[type=checkbox],input[type=radio],input[type=button],input[type=submit],.chip,.fd-card,.fd-row';

// Мягкое нажатие (стили — [data-press=soft] в cube-theme.css): класс держится, пока палец прижат,
// но не меньше 140 мс — короткий клик тоже успевает «вдавить» карточку, а возврат идёт пружиной.
function softPress(el, w) {
  const t0 = Date.now();
  el.classList.add('is-pressed');
  const up = () => {
    w.removeEventListener('pointerup', up, true); w.removeEventListener('pointercancel', up, true);
    setTimeout(() => el.classList.remove('is-pressed'), Math.max(0, 140 - (Date.now() - t0)));
  };
  w.addEventListener('pointerup', up, true); w.addEventListener('pointercancel', up, true);
}

export function installDrops(doc = document) {
  if (!doc?.documentElement || doc.documentElement.dataset.paDrops) return;
  doc.documentElement.dataset.paDrops = '1';
  const w = doc.defaultView;
  if (!doc.querySelector(`link[href="${THEME}"]`)) doc.head.append(Object.assign(doc.createElement('link'), { rel: 'stylesheet', href: THEME }));
  // Тестовое «жидкое стекло» (glass.css): ключ pa.glass, выключатель в шапке. Остальные окна узнают о смене через storage
  const glass = () => { try { doc.documentElement.dataset.paGlass = JSON.parse(w.localStorage.getItem('pa.glass')) === false ? 'off' : 'on'; } catch {} };
  glass(); w.addEventListener('storage', (e) => { if (e.key === 'pa.glass') glass(); });
  const layer = Object.assign(doc.createElement('div'), { className: 'pa-drops' }); layer.setAttribute('aria-hidden', 'true');
  doc.body.append(layer);

  // Волна — как .rpl в CRM: круг цветом текста элемента расходится от пальца и гаснет после отпускания
  doc.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || calm(w)) return;
    const el = e.target.closest?.(PRESS); if (!el) return;
    const soft = el.closest('[data-press=soft]');
    if (soft && soft === el) return softPress(soft, w);
    const r = el.getBoundingClientRect();
    if (!r.width || r.width * r.height > 420000) return;
    const cs = w.getComputedStyle(el);
    const clip = doc.createElement('span'); clip.className = 'pa-clip';
    // clip-path, а не только border-radius: Chrome не обрезает скруглением анимируемый слой, и волна заливала углы
    Object.assign(clip.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', borderRadius: cs.borderRadius, clipPath: `inset(0 round ${cs.borderRadius})`, color: cs.color, opacity: '.14' });
    const x = e.clientX - r.left, y = e.clientY - r.top;
    const s = 2 * Math.hypot(Math.max(x, r.width - x), Math.max(y, r.height - y)); // диаметр, чтобы залить весь элемент
    const i = doc.createElement('i');
    Object.assign(i.style, { width: s + 'px', height: s + 'px', left: x - s / 2 + 'px', top: y - s / 2 + 'px' });
    clip.append(i); layer.append(clip);
    const grow = i.animate([{ scale: 0 }, { scale: 1 }], { duration: 520, easing: EASE, fill: 'forwards' });
    let gone = false;
    const leave = () => {
      if (gone) return; gone = true;
      clip.animate([{ opacity: 0.14 }, { opacity: 0 }], { duration: 260, easing: 'ease-out', fill: 'forwards' }).finished.then(() => clip.remove(), () => clip.remove());
    };
    const up = () => { w.removeEventListener('pointerup', up, true); w.removeEventListener('pointercancel', up, true); setTimeout(leave, 120); };
    w.addEventListener('pointerup', up, true); w.addEventListener('pointercancel', up, true);
    grow.finished.then(() => setTimeout(leave, 600), () => {});
  }, { capture: true, passive: true });

  // Свайп от левого края экрана — «назад» (main.js → paBack). Ставится в каждое окно: касания внутри iframe до оболочки не доходят
  let sx = -1, sy = 0, st = 0;
  doc.addEventListener('touchstart', (e) => {
    const t = e.touches[0]; sx = -1;
    if (e.touches.length !== 1) return;
    let x = t.clientX; // от края экрана, а не окна
    try { for (let f = w; f.frameElement; f = f.parent) x += f.frameElement.getBoundingClientRect().left; } catch {}
    if (x < 24) { sx = t.clientX; sy = t.clientY; st = Date.now(); }
  }, { capture: true, passive: true });
  doc.addEventListener('touchend', (e) => {
    if (sx < 0) return;
    const t = e.changedTouches[0], dx = t.clientX - sx, dy = Math.abs(t.clientY - sy); sx = -1;
    if (dx > 70 && dy < dx / 2 && Date.now() - st < 800) { try { w.top.paBack?.(); } catch {} }
  }, { capture: true, passive: true });

  // Вложенные окна (Гранель, карта внутри сборки) получают ту же тему и отклик
  const hook = (f) => { const go = () => { try { installDrops(f.contentDocument); } catch {} }; f.addEventListener('load', go); if (f.contentDocument?.readyState === 'complete') go(); };
  doc.querySelectorAll('iframe').forEach(hook);
  new w.MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => {
    if (n.nodeType !== 1) return;
    if (n.tagName === 'IFRAME') hook(n); else n.querySelectorAll?.('iframe').forEach(hook);
  }))).observe(doc.body, { childList: true, subtree: true });
}

// Подсветка выбранного пункта — как .side-pill в CRM: одна плашка переезжает с пружиной (переход в CSS, app.css).
// Переход CSS при частых кликах продолжает движение из текущей точки, а не прыгает к прошлому пункту.
// box — контейнер (position: relative или fixed); move(el, animate) ставит плашку под пункт.
export function flowPill(box, { className = 'pa-pill' } = {}) {
  const pill = box.ownerDocument.createElement('span');
  pill.className = className; pill.setAttribute('aria-hidden', 'true');
  box.prepend(pill);
  return function move(el, animate = true) {
    if (!el) { pill.hidden = true; return; }
    const wasHidden = pill.hidden;
    pill.hidden = false;
    const b = box.getBoundingClientRect(), r = el.getBoundingClientRect();
    const jump = !animate || wasHidden;
    if (jump) pill.style.transition = 'none';
    Object.assign(pill.style, { width: r.width + 'px', height: r.height + 'px', transform: `translate(${r.left - b.left + box.scrollLeft}px,${r.top - b.top + box.scrollTop}px)` });
    if (jump) { void pill.offsetWidth; pill.style.transition = ''; }
  };
}
