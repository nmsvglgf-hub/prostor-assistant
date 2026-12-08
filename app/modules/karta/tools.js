// Инструменты карты: линейка (ломаная через несколько точек, км и время пешком) и площадь (контур → гектары).
// Точки ставятся кликом по карте, их можно перетаскивать; Backspace — убрать последнюю, Esc — закрыть инструмент.
// Расчёты — measure.js. Пока инструмент включён, клики по карте и ЖК достаются ему (map.tool в basemap.js).
(() => {
  const wrap = $('map').parentElement, gl = map.gl;
  const ICON = {
    metro: '<svg viewBox="0 0 24 24" fill="none" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 18 8.5 6l3.5 8 3.5-8L20 18"/><path d="M2.5 18h4M17.5 18h4"/></svg>',
    ruler: '<svg viewBox="0 0 24 24" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17 17 3l4 4L7 21z"/><path d="m7 13 2 2M10 10l2 2M13 7l2 2"/></svg>',
    area: '<svg viewBox="0 0 24 24" fill="none" stroke-width="1.8" stroke-linejoin="round"><path d="M4 7 11 3l9 6-3 11-12-2z" fill="currentColor" fill-opacity=".18"/><circle cx="4" cy="7" r="1.6"/><circle cx="20" cy="9" r="1.6"/><circle cx="5" cy="18" r="1.6"/></svg>'
  };
  const HINT = {
    ruler: 'Ставьте точки по карте — покажу расстояние и время пешком',
    area: 'Ставьте точки по контуру — посчитаю площадь в гектарах'
  };
  wrap.insertAdjacentHTML('beforeend',
    '<div class="tools" role="group" aria-label="Инструменты">' +
    '<button type="button" class="tm" id="metroBtn" aria-label="Метро">' + ICON.metro + '<span>Метро</span></button>' +
    '<button type="button" data-t="ruler" aria-pressed="false" title="Линейка: расстояние и время пешком" aria-label="Линейка">' + ICON.ruler + '</button>' +
    '<button type="button" data-t="area" aria-pressed="false" title="Площадь участка в гектарах" aria-label="Площадь">' + ICON.area + '</button></div>' +
    '<div class="thint" id="thint" hidden><span id="thintT"></span><button type="button" class="btn ghost" id="tUndo">Убрать точку</button><button type="button" class="btn ghost" id="tClear">Очистить</button><button type="button" class="x" id="tClose" aria-label="Закрыть инструмент">×</button></div>');
  const box = wrap.querySelector('.tools');
  let tool = null, pts = [], drag = null, marks = [];

  function setTool(t) {
    tool = t; map.tool = t; pts = [];
    box.querySelectorAll('button[data-t]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.t === t)));
    $('thint').hidden = !t; $('thintT').textContent = t ? HINT[t] : '';
    gl.getCanvas().style.cursor = t ? 'crosshair' : '';
    if (t) { closeCard(); closePops(); }
    draw();
  }
  box.onclick = (e) => { const b = e.target.closest('button[data-t]'); if (b) setTool(tool === b.dataset.t ? null : b.dataset.t); };
  // «Метро»: прячет линии, станции (в т. ч. новые и МЦД) и названия; выбор запоминается на устройстве (basemap.js)
  const metroBtn = $('metroBtn');
  const syncMetro = () => {
    const on = kartaMetroOn();
    metroBtn.setAttribute('aria-pressed', String(on));
    metroBtn.title = on ? 'Метро и новые станции на карте — нажмите, чтобы скрыть' : 'Метро скрыто — нажмите, чтобы показать';
  };
  metroBtn.onclick = () => { kartaMetro(!kartaMetroOn()); syncMetro(); };
  syncMetro();
  $('tClose').onclick = () => setTool(null);
  $('tClear').onclick = () => { pts = []; draw(); };
  $('tUndo').onclick = () => { pts.pop(); draw(); };

  const feature = (type, coordinates, properties = {}) => ({ type: 'Feature', properties, geometry: { type, coordinates } });
  function draw() {
    const src = gl.getSource('tool');
    if (src) src.setData({ type: 'FeatureCollection', features: [
      ...(pts.length > 2 && tool === 'area' ? [feature('Polygon', [[...pts, pts[0]]])] : pts.length > 1 ? [feature('LineString', pts)] : []),
      ...pts.map((p, i) => feature('Point', p, { i }))
    ] });
    labels();
  }
  // Подписи — HTML у точек (их единицы, на скорость карты не влияют).
  // При перетаскивании точки подписи не пересоздаются: меняются текст и место у уже стоящих (раньше — удалить и создать на каждое движение мыши)
  function labels() {
    let n = 0;
    const add = (at, html, cls, anchor = 'left') => {
      let m = marks[n];
      if (m && m.kAnchor !== anchor) { m.remove(); m = null; }
      if (!m) {
        m = marks[n] = new maplibregl.Marker({ element: Object.assign(document.createElement('div'), { className: 'ml' }), anchor, offset: anchor === 'left' ? [12, 0] : [0, 0] }).setLngLat(at).addTo(gl);
        m.kAnchor = anchor;
      }
      const el = m.getElement();
      if (el.innerHTML !== html) el.innerHTML = html;
      for (const c of ['end', 'area']) el.classList.toggle(c, cls.split(' ').includes(c));
      m.setLngLat(at); n++;
    };
    if (tool === 'ruler') {
      const lens = pathLens(pts);
      pts.forEach((p, i) => { if (i) add(p, '<b>' + fmtDist(lens[i]) + '</b><span>' + fmtWalk(lens[i]) + ' пешком</span>', i === pts.length - 1 ? 'end' : ''); });
    }
    if (tool === 'area' && pts.length > 2) {
      const c = pts.reduce((a, p) => [a[0] + p[0] / pts.length, a[1] + p[1] / pts.length], [0, 0]);
      add(c, '<b>' + fmtHa(geoArea(pts)) + '</b><span>' + fmtDist(pathLens([...pts, pts[0]]).pop()) + ' по контуру</span>', 'end area', 'center');
    }
    marks.splice(n).forEach((m) => m.remove());
  }

  // Слои заново после каждой смены стиля (тема стирает слои)
  map.onStyle((g) => {
    g.addSource('tool', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    const ink = getComputedStyle(document.documentElement).getPropertyValue('--ink').trim();
    const acc = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
    g.addLayer({ id: 'tool-fill', type: 'fill', source: 'tool', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#6b7280', 'fill-opacity': 0.28 } });
    g.addLayer({ id: 'tool-line', type: 'line', source: 'tool', filter: ['!=', ['geometry-type'], 'Point'], layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': ['case', ['==', ['geometry-type'], 'Polygon'], ink, acc], 'line-width': 2.5, 'line-opacity': 0.9 } });
    g.addLayer({ id: 'tool-pt', type: 'circle', source: 'tool', filter: ['==', ['geometry-type'], 'Point'],
      paint: { 'circle-radius': 5.5, 'circle-color': '#ffffff', 'circle-stroke-width': 2.5, 'circle-stroke-color': ['case', ['==', ['get', 'i'], 0], ink, acc] } });
    draw();
  });

  const onPoint = (e) => gl.getLayer('tool-pt') && gl.queryRenderedFeatures(e.point, { layers: ['tool-pt'] })[0];
  gl.on('click', (e) => {
    if (!tool || onPoint(e)) return;
    pts.push([e.lngLat.lng, e.lngLat.lat]); draw();
  });
  // Перетаскивание точки: мышью и пальцем; preventDefault — чтобы вместе с точкой не поехала карта
  const grab = (e) => { if (!tool) return; const f = onPoint(e); if (!f) return; e.preventDefault(); drag = f.properties.i; };
  const move = (e) => {
    if (drag === null) { if (tool) gl.getCanvas().style.cursor = onPoint(e) ? 'grab' : 'crosshair'; return; }
    pts[drag] = [e.lngLat.lng, e.lngLat.lat]; draw();
  };
  const drop = () => { drag = null; };
  gl.on('mousedown', grab); gl.on('touchstart', grab);
  gl.on('mousemove', move); gl.on('touchmove', move);
  gl.on('mouseup', drop); gl.on('touchend', drop);

  document.addEventListener('keydown', (e) => {
    if (!tool || /input|select|textarea/i.test(e.target.tagName)) return;
    if (e.key === 'Escape') { e.stopImmediatePropagation(); setTool(null); }
    else if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); pts.pop(); draw(); }
  }, true);
})();
