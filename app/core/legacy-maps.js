// Карты разделов сборки «Подтверждённые сделки» и «Аналитика аренды» — с подложкой «Карты новостроек»:
// под картой Leaflet сборки — окно basemap.html (karta/basemap.js), его плитки прячем, двигаем окно вслед за картой.
// Метки, группировка и всплывающие окна остаются сборки. Подключает legacy.js в окно сборки.
const ROUTES = ['deals', 'rental'];
const CSS = `
.pa-gl{position:absolute;inset:0;width:100%;height:100%;border:0;z-index:0;pointer-events:none;background:transparent}
.pa-gl-on .leaflet-tile-pane,.pa-gl-on .leaflet-control-attribution{visibility:hidden}`;

const route = (w) => w.location.hash.slice(1).split(/[/?]/)[0];

export function installMaps(d) {
  const w = d.defaultView;
  d.head.append(Object.assign(d.createElement('style'), { textContent: CSS }));
  const frames = new Set();
  // Тема сборки (data-pa-theme ставит оболочка) → окна подложки
  const theme = () => frames.forEach((f) => { try { f.contentWindow.theme?.(d.documentElement.dataset.paTheme); } catch {} });
  new w.MutationObserver(theme).observe(d.documentElement, { attributes: true, attributeFilter: ['data-pa-theme'] });

  function attach(map) {
    const el = map.getContainer(), f = d.createElement('iframe');
    f.className = 'pa-gl';
    f.title = '';
    f.tabIndex = -1;
    f.setAttribute('aria-hidden', 'true');
    f.src = '/core/basemap.html';
    el.prepend(f);
    frames.add(f);
    const gl = () => { try { return f.contentWindow.basemapReady ? f.contentWindow : null; } catch { return null; } };
    const sync = (dur) => { const v = gl(); if (!v) return; const c = map.getCenter(); v.view(c.lat, c.lng, map.getZoom() - 1, dur); };
    f.addEventListener('load', () => {
      const go = () => { el.classList.add('pa-gl-on'); theme(); sync(); };
      if (gl()) go(); else f.contentWindow.addEventListener('basemap-ready', go, { once: true });
    });
    map.on('move resize viewreset zoomend', () => sync());
    // Анимация масштаба Leaflet (250 мс) — подложка едет к той же цели за то же время
    map.on('zoomanim', (e) => { const v = gl(); if (v) v.view(e.center.lat, e.center.lng, e.zoom - 1, 250); });
    map.on('unload', () => { frames.delete(f); f.remove(); });
  }

  const hook = (L) => L?.Map?.addInitHook?.(function () { if (ROUTES.includes(route(w))) attach(this); });
  if (w.L?.Map) hook(w.L);
  else { // Leaflet ещё не загружен — ловим момент, когда сборка его объявит
    let v;
    Object.defineProperty(w, 'L', { configurable: true, enumerable: true, get: () => v, set(x) { v = x; try { hook(x); } catch {} } });
  }
}
