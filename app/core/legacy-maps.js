// Карты разделов сборки «Подтверждённые сделки» и «Аналитика аренды» — карта «Карты новостроек»:
// под картой Leaflet сборки — окно basemap.html (karta/basemap.js, karta/style.css): подложка, жесты и плавность, кнопки ± и «Метро».
// Метки, группы и всплывающие окна — сборки (точек ЖК «Карты новостроек» здесь нет): карта сборки каждый кадр встаёт в вид окна.
// Подключает legacy.js.
const ROUTES = ['deals', 'rental'];
// Пустое место карты сборки пропускает указатель к окну; метки и всплывающие окна — сборки; её кнопки ± заменяют кнопки окна
const CSS = `
.pa-gl{position:absolute;inset:0;width:100%;height:100%;border:0;z-index:0;background:transparent}
.pa-gl-on .leaflet-pane,.pa-gl-on .leaflet-control-container{pointer-events:none}
.pa-gl-on .leaflet-marker-icon,.pa-gl-on .leaflet-popup,.pa-gl-on .leaflet-control,.pa-gl-on .leaflet-interactive{pointer-events:auto}
.pa-gl-on .leaflet-control-zoom,.pa-gl-on .leaflet-control-attribution,.pa-gl-on .leaflet-base-pane{display:none}`;
// Масштаб Leaflet (плитки 256 px) на единицу больше, чем у MapLibre (512 px)
const Z = 1;

const route = (w) => w.location.hash.slice(1).split(/[/?]/)[0];
export function installMaps(d) {
  const w = d.defaultView;
  d.head.append(Object.assign(d.createElement('style'), { textContent: CSS }));
  const frames = new Set();
  // Тема сборки (data-pa-theme ставит оболочка) → окна карты
  const theme = () => frames.forEach((f) => { try { f.contentWindow.theme?.(d.documentElement.dataset.paTheme); } catch {} });
  new w.MutationObserver(theme).observe(d.documentElement, { attributes: true, attributeFilter: ['data-pa-theme'] });

  function attach(map, L) {
    const el = map.getContainer(), f = d.createElement('iframe');
    Object.assign(f, { className: 'pa-gl', title: 'Карта', src: '/core/basemap.html' });
    el.prepend(f);
    frames.add(f);
    const gl = () => { try { return f.contentWindow.basemapReady ? f.contentWindow : null; } catch { return null; } };
    map.options.zoomSnap = 0; // промежуточный масштаб — чтобы метки шли за плавным приближением

    // Карта сборки → окно (фильтры, начальная рамка, сдвиг под всплывающее окно)
    let fromGl = false;
    const sync = () => { const v = gl(); if (!v || fromGl) return; const c = map.getCenter(); v.view(c.lat, c.lng, map.getZoom() - Z); };
    map.on('move resize viewreset', sync);
    // Анимированное приближение сборки ведёт окно — с плавностью «Карты новостроек»
    const tryZoom = map._tryAnimatedZoom;
    map._tryAnimatedZoom = function (center, zoom, opt) {
      const v = gl();
      if (!v || opt?.animate === false) return tryZoom.call(this, center, zoom, opt);
      v.ease(center.lat, center.lng, zoom - Z);
      return true;
    };
    // Окно → карта сборки: каждый кадр движения, в конце — moveend/zoomend
    // shortcut: _move/_moveStart/_moveEnd — внутренние вызовы Leaflet 1.9 (ими же он ведёт щипок); при обновлении Leaflet в сборке проверить
    let moving = false, z0 = 0;
    const onView = (lat, lng, zoom, end) => {
      fromGl = true;
      try {
        if (!moving) { moving = true; z0 = map.getZoom(); map._stop?.(); map._moveStart(true, false); }
        // pinch — как щипок Leaflet: событие zoom и при чистом сдвиге, по нему метки и окна встают на место
        map._move(L.latLng(lat, lng), zoom + Z, { pinch: true });
        if (end) { moving = false; map._moveEnd(map.getZoom() !== z0); }
      } finally { fromGl = false; }
    };

    // Колесо и перетаскивание, начатые над меткой, достаются карте, а не пропадают
    // shortcut: касание пальцем над меткой карту не двигает (только мышь и колесо); если будут жалобы с телефонов — пересылать и touch
    const fwd = (type, e, target) => {
      const r = f.getBoundingClientRect(), V = f.contentWindow;
      const init = { bubbles: true, cancelable: true, clientX: e.clientX - r.left, clientY: e.clientY - r.top, screenX: e.screenX, screenY: e.screenY,
        button: 0, buttons: e.buttons, ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey, altKey: e.altKey };
      target.dispatchEvent(type === 'wheel' ? new V.WheelEvent('wheel', { ...init, deltaX: e.deltaX, deltaY: e.deltaY, deltaMode: e.deltaMode }) : new V.MouseEvent(type, init));
    };
    const canvas = () => f.contentDocument?.querySelector('canvas');
    let drag = null;
    el.addEventListener('wheel', (e) => { const c = canvas(); if (c && gl() && e.target.closest('.leaflet-marker-icon')) { e.preventDefault(); fwd('wheel', e, c); } }, { passive: false });
    el.addEventListener('mousedown', (e) => {
      const c = canvas();
      if (!c || !gl() || e.button !== 0 || !e.target.closest('.leaflet-marker-icon')) return;
      drag = { x: e.clientX, y: e.clientY, moved: false };
      fwd('mousedown', e, c);
    });
    d.addEventListener('mousemove', (e) => {
      if (!drag) return;
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 3) drag.moved = true;
      fwd('mousemove', e, f.contentDocument);
    });
    d.addEventListener('mouseup', (e) => { if (drag) { fwd('mouseup', e, f.contentDocument); if (!drag.moved) drag = null; } });
    // Метку тащили — это не клик по ней
    d.addEventListener('click', (e) => { if (drag) { if (drag.moved) { e.stopPropagation(); e.preventDefault(); } drag = null; } }, true);

    f.addEventListener('load', () => {
      const go = () => {
        const v = gl();
        Object.assign(v, { onView, onClick: () => map.closePopup() });
        v.limits(map.getMinZoom() - Z, map.getMaxZoom() - Z);
        el.classList.add('pa-gl-on');
        // Жесты — у окна (свои жесты сборки над метками дублировали бы их)
        ['dragging', 'scrollWheelZoom', 'doubleClickZoom', 'touchZoom', 'boxZoom'].forEach((k) => map[k]?.disable());
        // Плитки и своя нарисованная подложка сборки (панель base: метро, дороги, парки) — иначе лежат поверх и не едут за окном
        const noTiles = (l) => { if (l instanceof L.GridLayer || l.options?.pane === 'base') map.removeLayer(l); };
        map.eachLayer(noTiles);
        map.on('layeradd', (e) => noTiles(e.layer));
        theme(); sync();
      };
      if (gl()) go(); else f.contentWindow.addEventListener('basemap-ready', go, { once: true });
    });
    map.on('unload', () => { frames.delete(f); f.remove(); });
  }

  const hook = (L) => L?.Map?.addInitHook?.(function () { if (ROUTES.includes(route(w))) attach(this, L); });
  if (w.L?.Map) hook(w.L);
  else { // Leaflet ещё не загружен — ловим момент, когда сборка его объявит
    let v;
    Object.defineProperty(w, 'L', { configurable: true, enumerable: true, get: () => v, set(x) { v = x; try { hook(x); } catch {} } });
  }
}
