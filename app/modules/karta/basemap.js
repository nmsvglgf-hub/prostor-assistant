// Открытая карта для карты новостроек: MapLibre GL + данные OpenStreetMap (стили OpenFreeMap) — бесплатно, без ключа и лимитов.
// Здесь — создание карты и те вызовы, которыми пользуется код раздела (getCenter, getZoom, setView, getBounds, on, point, panBy).
// В коде раздела координаты — [широта, долгота], у MapLibre — [долгота, широта]: переворот только здесь.
// Подписи — по-русски; метро — свой слой поверх (линии в цветах линий, станции подсвечены). Тема — как у ассистента.
// Карта цветная: зелёные зоны, вода, дороги по классам; стройплощадки — оранжевые зоны поверх.
// shortcut: тайлы с публичного tiles.openfreemap.org; для закрытого контура поднять свой сервер тайлов (OpenFreeMap ставится у себя) и поменять STYLE
const STYLE = { light: 'https://tiles.openfreemap.org/styles/liberty', dark: 'https://tiles.openfreemap.org/styles/fiord' };
const KMAPS = new Set();
const kartaTheme = () => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
// diff: false — стиль целиком заново, чтобы сработал style.load и вернулись русские подписи и метро
new MutationObserver(() => KMAPS.forEach((m) => { m.styled = false; m.gl.setStyle(STYLE[kartaTheme()], { diff: false }); }))
  .observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

const NAME = ['coalesce', ['get', 'name:ru'], ['get', 'name']];
// Стили показывают «латиница + оригинал»; нам нужно одно русское название
function russify(gl) {
  for (const l of gl.getStyle().layers) {
    const tf = l.type === 'symbol' && l.layout && l.layout['text-field'];
    if (tf && JSON.stringify(tf).includes('name')) gl.setLayoutProperty(l.id, 'text-field', NAME);
  }
}
// Подложка как у Яндекс Карт: плоская, по зонам — жилые кварталы, дома, зелень между ними, вода, промзоны.
// 3D-домов и рельефа нет: они тяжёлые для слабых компьютеров и телефонов и мешают читать кварталы.
// Палитра по образцу Яндекс Карт: светлая земля, дома чуть темнее фона (не спорят с метками ЖК), сочная зелень и вода,
// белые улицы с серым контуром, крупные — светло-жёлтые, шоссе (МКАД, ТТК, вылетные) — жёлтые с оранжевым контуром.
// Дороги: [заливка, контур] по классам; rail — железная дорога; text/halo — подписи стиля.
const PAL = {
  light: { bg: '#f3f1ec', res: '#efece6', ind: '#ebe9ec', bld: '#e5e1da', bldLine: '#dad5cc', green: '#c9e9b3', wood: '#b4dd98', water: '#94cbf5', build: '#f08a00',
    mw: ['#ffcd57', '#e19b2f'], pri: ['#ffe8a0', '#dcb767'], sec: ['#ffffff', '#cbc4b8'], min: ['#ffffff', '#d9d4cb'], path: '#ffffff', rail: '#b5b0a8',
    text: '#2f3238', halo: '#ffffff' },
  dark: { bg: '#1b2028', res: '#1f252e', ind: '#22252e', bld: '#262d37', bldLine: '#2c3440', green: '#1f3a2a', wood: '#1d3d2b', water: '#1d4166', build: '#c77d1a',
    mw: ['#c9963a', '#7a5a22'], pri: ['#7d6d45', '#4a4030'], sec: ['#525c6c', '#323946'], min: ['#454e5c', '#2e3540'], path: '#3f4754', rail: '#566070',
    text: '#d9dee5', halo: '#14181f' }
};
// Класс дороги по имени слоя (liberty: road_*/bridge_*/tunnel_*, fiord: highway_*); подложки (subtle, штриховка рельсов) — тем же цветом
const roadClass = (id) => /rail|railway/.test(id) ? 'rail' : /motorway/.test(id) ? 'mw' : /trunk_primary|highway_major/.test(id) ? 'pri'
  : /secondary_tertiary|_link/.test(id) ? 'sec' : /minor|street|service_track/.test(id) ? 'min' : /path|pedestrian/.test(id) ? 'path' : null;
function zones(gl) {
  const dark = kartaTheme() === 'dark', P = PAL[dark ? 'dark' : 'light'], layers = gl.getStyle().layers;
  const paint = (id, prop, v) => { if (gl.getLayer(id)) gl.setPaintProperty(id, prop, v); };
  const hide = (id) => { if (gl.getLayer(id)) gl.setLayoutProperty(id, 'visibility', 'none'); };
  // 3D-дома, рельеф и собственная зелень стиля (её заменяют слои ниже, в правильном порядке над кварталами)
  for (const l of layers) if (l.type === 'fill-extrusion' || l.type === 'raster' || l.type === 'hillshade') hide(l.id);
  for (const id of ['park', 'park_outline', 'landcover_wood', 'landcover_grass', 'zone-green']) hide(id);
  paint('background', 'background-color', P.bg);
  paint('landuse_residential', 'fill-color', P.res);
  paint('landuse_residential', 'fill-opacity', 1);
  paint('water', 'fill-color', P.water);
  for (const l of layers) if (l.type === 'line' && l['source-layer'] === 'waterway') paint(l.id, 'line-color', P.water);
  for (const l of layers) {
    if (l.type === 'line' && !/water|boundary|aeroway|park/.test(l.id)) {
      const k = roadClass(l.id), c = k && P[k];
      if (c) paint(l.id, 'line-color', typeof c === 'string' ? c : c[/casing/.test(l.id) ? 1 : 0]);
    }
    // Подписи стиля — тёмно-серые с белым ореолом, как у Яндекса (метро и ЖК — свои слои, их не трогаем)
    if (l.type === 'symbol' && l.layout && l.layout['text-field']) { if (!/water/.test(l.id)) paint(l.id, 'text-color', P.text); paint(l.id, 'text-halo-color', P.halo); }
  }
  // Над жилыми кварталами: промзоны, затем зелень (парки, скверы, газоны, лес) — видно, где между домами дворы и деревья
  const after = layers.findIndex((l) => l.id === 'landuse_residential'), next = layers[after + 1]?.id;
  gl.addLayer({ id: 'z-ind', type: 'fill', source: 'openmaptiles', 'source-layer': 'landuse',
    filter: ['in', ['get', 'class'], ['literal', ['industrial', 'commercial', 'retail', 'garages', 'railway']]],
    paint: { 'fill-color': P.ind } }, next);
  gl.addLayer({ id: 'z-green', type: 'fill', source: 'openmaptiles', 'source-layer': 'landcover',
    filter: ['in', ['get', 'class'], ['literal', ['grass', 'farmland']]], paint: { 'fill-color': P.green } }, next);
  gl.addLayer({ id: 'z-wood', type: 'fill', source: 'openmaptiles', 'source-layer': 'landcover',
    filter: ['in', ['get', 'class'], ['literal', ['wood', 'wetland']]], paint: { 'fill-color': P.wood } }, next);
  gl.addLayer({ id: 'z-park', type: 'fill', source: 'openmaptiles', 'source-layer': 'park', paint: { 'fill-color': P.green } }, next);
  // Дома — плоские, с тонким контуром, крупнее с приближением
  // В светлом стиле плоские дома только до 14-го масштаба, дальше — 3D; у нас плоские на любом приближении
  if (gl.getLayer('building')) gl.setLayerZoomRange('building', 12.5, 24);
  paint('building', 'fill-color', P.bld);
  paint('building', 'fill-outline-color', P.bldLine);
  paint('building', 'fill-opacity', ['interpolate', ['linear'], ['zoom'], 13, 0.6, 15, 1]);
  const before = layers.find((l) => l.type === 'symbol')?.id;
  gl.addLayer({ id: 'zone-build', type: 'fill', source: 'openmaptiles', 'source-layer': 'landuse', minzoom: 10,
    filter: ['==', ['get', 'class'], 'construction'], paint: { 'fill-color': P.build, 'fill-opacity': dark ? 0.22 : 0.18 } }, before);
  gl.addLayer({ id: 'zone-build-line', type: 'line', source: 'openmaptiles', 'source-layer': 'landuse', minzoom: 12,
    filter: ['==', ['get', 'class'], 'construction'], paint: { 'line-color': P.build, 'line-width': 1.2, 'line-dasharray': [3, 2], 'line-opacity': 0.8 } }, before);
  // Дальше 450 км от Красной площади — туман: карту туда не грузим (maxBounds), край мягко затухает
  gl.addSource('far', { type: 'geojson', data: FAR });
  for (const [i, w] of [[0, 0], [1, 90], [2, 40]]) gl.addLayer(i ? { id: 'far' + i, type: 'line', source: 'far',
    paint: { 'line-color': P.bg, 'line-width': w, 'line-blur': w, 'line-opacity': 0.7 } }
    : { id: 'far0', type: 'fill', source: 'far', paint: { 'fill-color': P.bg, 'fill-opacity': 0.82 } });
}
// Круг 450 км вокруг Красной площади: дыра в «тумане» на весь мир (обход дыры — по часовой, обратно внешнему контуру)
const RED_SQ = [37.6208, 55.7539], FAR_KM = 450;
const FAR = (() => {
  const ring = [], [lo, la] = RED_SQ, kLa = FAR_KM / 111.32, kLo = kLa / Math.cos(la * Math.PI / 180);
  for (let i = 128; i >= 0; i--) { const t = (i / 128) * 2 * Math.PI; ring.push([lo + kLo * Math.cos(t), la + kLa * Math.sin(t)]); }
  return { type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]], ring] } };
})();
// Карту можно увести чуть за край круга, чтобы было видно, что дальше пусто, — не дальше
const FAR_BOUNDS = [[RED_SQ[0] - 9, RED_SQ[1] - 5], [RED_SQ[0] + 9, RED_SQ[1] + 5]];

// Метро можно спрятать кнопкой «Метро» в шапке карты; выбор запоминается на устройстве
const METRO_LAYERS = ['metro-line', 'metro-station', 'metro-name', 'mnew-line', 'mnew-st', 'mnew-name'];
let metroOn = true;
try { metroOn = localStorage.getItem('karta.metro') !== '0'; } catch {}
function kartaMetro(on) {
  metroOn = on;
  try { localStorage.setItem('karta.metro', on ? '1' : '0'); } catch {}
  KMAPS.forEach((m) => METRO_LAYERS.forEach((id) => m.gl.getLayer(id) && m.gl.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none')));
}
const kartaMetroOn = () => metroOn;

function addMetro(gl) {
  const dark = kartaTheme() === 'dark', before = gl.getStyle().layers.find((l) => l.type === 'symbol')?.id;
  if (window.METRO) {
    gl.addSource('metro', { type: 'geojson', data: window.METRO });
    gl.addLayer({ id: 'metro-line', type: 'line', source: 'metro', filter: ['==', ['geometry-type'], 'LineString'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['get', 'c'], 'line-opacity': 0.9, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 1.2, 12, 2.6, 16, 5] } }, before);
    gl.addLayer({ id: 'metro-station', type: 'circle', source: 'metro', filter: ['==', ['geometry-type'], 'Point'], minzoom: 10,
      paint: { 'circle-color': dark ? '#161c25' : '#ffffff', 'circle-stroke-color': ['get', 'c'],
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 2.4, 13, 4, 16, 6.5], 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 10, 1.4, 16, 3] } }, before);
  }
  gl.addLayer({ id: 'metro-name', type: 'symbol', source: 'openmaptiles', 'source-layer': 'poi', minzoom: 12,
    filter: ['all', ['==', ['get', 'class'], 'railway'], ['in', ['get', 'subclass'], ['literal', ['subway', 'station', 'halt']]]],
    layout: { 'text-field': NAME, 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 12, 11, 16, 14],
      'text-anchor': 'left', 'text-offset': [0.8, 0], 'text-optional': true },
    paint: { 'text-color': dark ? '#e7ebf0' : '#1c1f24', 'text-halo-color': dark ? '#0f141b' : '#ffffff', 'text-halo-width': 1.6 } });
  // Новые станции и МЦД (metro-new.js): линии пунктиром, станции залиты цветом линии, под названием — срок.
  // Цвет срока: зелёный — до 2027, жёлтый — 2028–2030, серый — позже
  if (window.METRO_NEW) {
    const halo = dark ? '#0f141b' : '#ffffff';
    const when = ['step', ['get', 'y'], '#7b8494', 1, '#1f9d55', 2028, '#d98200', 2031, '#7b8494'];
    gl.addSource('mnew', { type: 'geojson', data: window.METRO_NEW });
    gl.addLayer({ id: 'mnew-line', type: 'line', source: 'mnew', filter: ['==', ['geometry-type'], 'LineString'],
      layout: { 'line-cap': 'butt', 'line-join': 'round' },
      paint: { 'line-color': ['get', 'c'], 'line-opacity': 0.85, 'line-dasharray': [2, 1.2],
        'line-width': ['interpolate', ['linear'], ['zoom'], 8, 1.6, 12, 3, 16, 5.5] } }, before);
    gl.addLayer({ id: 'mnew-st', type: 'circle', source: 'mnew', filter: ['==', ['geometry-type'], 'Point'], minzoom: 9,
      paint: { 'circle-color': ['get', 'c'], 'circle-stroke-color': halo,
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 2.6, 13, 5, 16, 7.5], 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 9, 1, 16, 2.4] } });
    gl.addLayer({ id: 'mnew-name', type: 'symbol', source: 'mnew', filter: ['==', ['geometry-type'], 'Point'], minzoom: 10.5,
      layout: { 'text-field': ['format', ['get', 'n'], {}, '\n', {}, ['get', 's'], { 'text-color': when, 'font-scale': 0.88 }],
        'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 10.5, 10.5, 16, 13.5],
        'text-anchor': 'left', 'text-justify': 'left', 'text-offset': [0.9, 0], 'text-optional': true },
      paint: { 'text-color': dark ? '#e7ebf0' : '#1c1f24', 'text-halo-color': halo, 'text-halo-width': 1.6 } });
  }
  if (!metroOn) METRO_LAYERS.forEach((id) => gl.getLayer(id) && gl.setLayoutProperty(id, 'visibility', 'none'));
}

// Мягкие кривые движения: перелёт — плавный разгон и долгое торможение (smootherstep, без рывка на старте и в конце), отклик на кнопки — сразу и с мягкой остановкой
const easeInOut = (t) => t * t * t * (t * (6 * t - 15) + 10);
const easeOut = (t) => 1 - (1 - t) ** 4;
// «Уменьшение движения» в системе — карта перескакивает без полёта
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

const WHEEL_RATE = 1 / 900, PAD_RATE = 1 / 450;

function kmap(el, { center, zoom, min = 7, max = 18, wheel = true }) {
  const gl = new maplibregl.Map({
    container: el, style: STYLE[kartaTheme()], center: [center[1], center[0]], zoom, minZoom: min, maxZoom: max,
    scrollZoom: wheel, dragRotate: false, pitchWithRotate: false, touchPitch: false, maxPitch: 0, attributionControl: { compact: true },
    maxBounds: FAR_BOUNDS, renderWorldCopies: false, refreshExpiredTiles: false, fadeDuration: 300,
    // Плотность пикселей не выше 2: на экранах 3x карта рисовала бы в 2,25 раза больше точек без видимой разницы
    pixelRatio: Math.min(devicePixelRatio || 1, 2)
  });
  gl.touchZoomRotate.disableRotation();
  // Инерция после перетаскивания: мягкое торможение, но короткий накат (путь ∝ 1/торможение; 3600 — вдвое короче, чем было при 1800)
  gl.dragPan.enable({ linearity: 0.3, easing: (t) => 1 - (1 - t) ** 3, deceleration: 3600, maxSpeed: 1400 });
  // Колесо и тачпад: встроенное плавное приближение MapLibre (без остановок и ступенек, к курсору), но тише стандартного —
  // щелчок колеса ≈ 0,1 уровня, жест тачпада вчетверо слабее стандартного: плитки успевают догрузиться (по умолчанию 1/450 и 1/100)
  gl.scrollZoom.setWheelZoomRate(WHEEL_RATE);
  gl.scrollZoom.setZoomRate(PAD_RATE);
  const styleHooks = [];
  gl.on('style.load', () => { russify(gl); zones(gl); addMetro(gl); m.styled = true; styleHooks.forEach((f) => f(gl)); });
  let markerAt = 0;
  const hitLayers = [];
  const m = {
    gl,
    // Включён инструмент (линейка, площадь): клики по карте и ЖК достаются ему
    tool: null,
    styled: false,
    getZoom: () => gl.getZoom(),
    getCenter: () => { const c = gl.getCenter(); return { lat: c.lat, lng: c.lng }; },
    // offset — куда в пикселях от центра поставить точку (например, в свободную от карточки часть)
    setView([la, lo], z = gl.getZoom(), opt = {}) {
      const to = { center: [lo, la], zoom: z, offset: opt.offset || [0, 0] };
      if (opt.animate === false || calm()) gl.jumpTo(to); else gl.easeTo({ ...to, duration: 1100, easing: easeInOut });
    },
    zoomBy: (d) => gl.easeTo({ zoom: Math.round(gl.getZoom()) + d, duration: calm() ? 0 : 650, easing: easeOut }),
    // Точка карты → пиксели внутри el
    point: ([la, lo]) => { const p = gl.project([lo, la]); return { x: p.x, y: p.y }; },
    // Сдвинуть карту: точка в dx, dy от центра станет центром
    panBy: (dx, dy) => gl.panBy([dx, dy], { duration: calm() ? 0 : 700, easing: easeInOut }),
    getBounds() {
      const b = gl.getBounds(), w = b.getWest(), e = b.getEast(), s = b.getSouth(), n = b.getNorth();
      const box = (k) => ({
        contains: ([la, lo]) => la >= s - (n - s) * k && la <= n + (n - s) * k && lo >= w - (e - w) * k && lo <= e + (e - w) * k,
        pad: (p) => box(k + p)
      });
      return box(0);
    },
    // Клик по метке до карты тоже доходит — такой клик картой не считаем (иначе карточка тут же закрылась бы)
    on(ev, f) {
      if (ev === 'click') gl.on('click', (e) => { if (!m.tool && Date.now() - markerAt > 300 && !(hitLayers.length && gl.queryRenderedFeatures(e.point, { layers: hitLayers.filter((l) => gl.getLayer(l)) }).length)) f(); });
      else gl.on(ev === 'zoomend' ? 'moveend' : ev, f);
    },
    marker([la, lo], element, onClick) {
      element.addEventListener('click', (e) => { markerAt = Date.now(); e.stopPropagation(); onClick?.(e); });
      return new maplibregl.Marker({ element, anchor: 'center' }).setLngLat([lo, la]);
    },
    // Код раздела добавляет свои слои после каждой загрузки стиля (смена темы стирает слои)
    // styled, а не isStyleLoaded(): та ложна, пока грузятся тайлы, и слой появился бы только после смены темы
    onStyle(f) { styleHooks.push(f); if (m.styled) f(gl); },
    // Слой с кликом и наведением (точки ЖК): клик по нему не считается кликом по пустой карте
    layerEvents(layer, { click, hover, leave }) {
      hitLayers.push(layer);
      let cur = null;
      gl.on('click', layer, (e) => { if (m.tool) return; markerAt = Date.now(); click(e.features[0]); });
      gl.on('mousemove', layer, (e) => {
        if (m.tool) return;
        const f = e.features[0]; gl.getCanvas().style.cursor = 'pointer';
        if (cur?.id === f.id) return; if (cur) leave(cur); cur = f; hover(f);
      });
      gl.on('mouseleave', layer, () => { if (!m.tool) gl.getCanvas().style.cursor = ''; if (cur) leave(cur); cur = null; });
    },
    add: (mk) => mk.addTo(gl),
    remove: (mk) => mk.remove(),
    // Карта держит WebGL: без remove каждое открытие мини-карты съедало бы контекст, и через ~16 карт они переставали рисоваться
    destroy() { KMAPS.delete(m); gl.remove(); }
  };
  KMAPS.add(m);
  return m;
}
