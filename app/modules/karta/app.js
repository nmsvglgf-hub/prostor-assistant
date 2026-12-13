// Обложка есть у каждого ЖК выгрузки
const coverOf = it => 'img/' + it.i + '.jpg';
const CLASSES = ['Стандарт','Эконом','Комфорт','Комфорт+','Бизнес','Премиум','Элитный','Делюкс'];
const $ = id => document.getElementById(id);
// Копия esc из core/ui.js: скрипты карты обычные (не ES-модули) и импортировать его не могут
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Ссылка из фида — только http(s): «javascript:…» из чужих данных выполнился бы по клику (общая для app.js и feeds.js)
const safeUrl = s => /^https?:\/\//i.test(String(s ?? '').trim()) ? esc(String(s).trim()) : '';
// Цвет линии метро из данных — только #hex или имя, иначе через style можно подмешать свои правила
const safeColor = s => /^(#[0-9a-f]{3,8}|[a-z]+)$/i.test(String(s ?? '')) ? s : 'var(--muted)';
const store = { get(k){ try { return localStorage.getItem(k); } catch(e){ return null; } }, set(k,v){ try { localStorage.setItem(k,v); } catch(e){} } };
const narrow = () => matchMedia('(max-width:640px)').matches;

const ITEMS = DATA.items.map(it => {
  for (const k of ['pay','f','dog']) if (it[k]) it[k] = it[k].replace(/c/g,'с');
  it.payT = (it.pay||'').split(', ').filter(Boolean);
  it.dogT = (it.dog||'').split(', ').filter(Boolean);
  it.t = TA[it.i] || null;
  it.cls = it.t && it.t.cls || null;
  // Поиск — и по банку эскроу (как у TrendAgent: «…застройщик, банк»)
  it.hay = [it.n,it.a,it.r,it.o,it.d,it.m,it.cls,passOf(it,'Эскроу')].join(' ').toLowerCase().replace(/ё/g,'е');
  return it;
});
const BYID = new Map(ITEMS.map(it => [it.i, it]));
const ROOMKEYS = [['st','Студия'],['1','1-комнатные'],['2e','Евро-2'],['2','2-комнатные'],['3e','Евро-3'],['3','3-комнатные'],['4e','Евро-4'],['4','4-комнатные'],['5e','Евро-5'],['5','5-комнатные'],['6','6-комнатные'],['7','7-комнатные'],['sp','Свободная планировка']];
const SHORT = {st:'Ст','1':'1к','2e':'2Е','2':'2к','3e':'3Е','3':'3к','4e':'4Е','4':'4к','5e':'5Е','5':'5к','6':'6к','7':'7к',sp:'СП'};
const GROUPS = [['st','Студия',['st']],['1','1',['1']],['2e','2Е',['2e']],['2','2',['2']],['3e','3Е',['3e']],['3','3',['3']],['4e','4Е',['4e']],['4p','4+',['4','5e','5','6','7']],['sp','Своб. план',['sp']]];
const GROUPKEYS = Object.fromEntries(GROUPS.map(g => [g[0], g[2]]));
const GROUPLBL = Object.fromEntries(GROUPS.map(g => [g[0], g[1]]));
const ZONES = [['all','Москва и МО'],['Москва','Москва'],['Московская область','МО'],['Другой регион','Другие регионы']];
const SROK = [['any','Любой срок'],['done','Сдан'],['2026','До конца 2026'],['2027','До конца 2027'],['2028','До конца 2028'],['2029','До конца 2029'],['2030p','2030 и позже']];
const SROKSHORT = {done:'Сдан','2026':'до 2026','2027':'до 2027','2028':'до 2028','2029':'до 2029','2030p':'2030+'};
const TYPES = [['all','Все'],['flat','Квартиры'],['ap','Апартаменты']];
const PRESETS = [['0-10','до 10 млн',null,10],['10-20','10–20 млн',10,20],['20-40','20–40 млн',20,40],['40-','от 40 млн',40,null]];

const F = { q:'', zone:'all', rooms:new Set(), pmin:null, pmax:null, srok:'any', type:'all' };
// Поля окна «Все фильтры» (filters.js) — по набору выбранных значений на каждое
for (const f of FACETS) F[f.key] = new Set();
// Поля квартиры (по лотам фидов): диапазоны «от — до» и тип балкона
F.fr = Object.fromEntries(FLAT_RANGES.map(k => [k, [null, null]]));
F.bal = new Set();
// Наборы для сохранения состояния карты (feeds.js)
const FSETS = ['rooms', ...FACETS.map(f => f.key), 'bal'];
// Лоты всех фидов: { id ЖК: [лот] } (feeds/flats.json). Пока не загрузились — фильтр по квартире не находит ничего
let FLATS = null;
fetch('feeds/flats.json', { cache:'no-cache', credentials:'same-origin' }).then(r => r.ok ? r.json() : {}).catch(() => ({}))
  .then(j => { FLATS = j; const n = document.getElementById('flatN'); if (n) n.textContent = Object.keys(j).length; apply(true); });
// Выбран ли хоть один фильтр по квартире (кроме skip — поля, для которого считаются варианты)
function flatOn(skip){ return FLAT_RANGES.some(k => k !== skip && (F.fr[k][0] !== null || F.fr[k][1] !== null)) || (skip !== 'bal' && F.bal.size > 0); }
// Подходит ли лот: поля квартиры и общие фильтры, применённые к самому лоту (комнатность, цена, отделка, срок сдачи)
function flatOk(f, skip){
  for (const k of FLAT_RANGES){
    if (k === skip) continue;
    const [lo, hi] = F.fr[k];
    if (lo === null && hi === null) continue;
    if (typeof f[k] !== 'number' || (lo !== null && f[k] < lo) || (hi !== null && f[k] > hi)) return false;
  }
  if (skip !== 'bal' && F.bal.size && !F.bal.has(balOf(f))) return false;
  // Евро-1 в фидах — однокомнатная
  if (F.rooms.size && !activeKeys().includes(f.r === '1e' ? '1' : f.r)) return false;
  if (F.pmin !== null && !(f.p >= F.pmin * 1e6)) return false;
  if (F.pmax !== null && !(f.p <= F.pmax * 1e6)) return false;
  if (skip !== 'fin' && F.fin.size && !F.fin.has(LOT_FIN[f.d])) return false;
  if (skip !== 'srok' && F.srok !== 'any'){
    const y = lotYear(f);
    if (F.srok === 'done' ? !f.done : f.done ? F.srok === '2030p' : F.srok === '2030p' ? y < 2030 : !y || y > +String(F.srok).slice(0, 4)) return false;
  }
  return true;
}
let showFee = store.get('showFee') !== '0';
let sortBy = store.get('sort') || 'pa';
let filtered = [], selected = null, shown = 60, annMode = false;
// Кнопки над картой — независимые переключатели маркеров: обычные ЖК, анонсы, «Выгодно» (пометки ставит editor.js)
const show = { sale:true, ann:false, hot:true };

function fmtM(v){
  if (v === 'q') return 'по запросу';
  if (typeof v !== 'number') return '—';
  if (v >= 1e9) return (v/1e9).toLocaleString('ru-RU',{maximumFractionDigits:2}) + ' млрд';
  const m = v/1e6;
  return m.toLocaleString('ru-RU',{maximumFractionDigits: m < 100 ? 1 : 0, minimumFractionDigits: m < 100 ? 1 : 0}) + ' млн';
}
function fmtShort(v){
  if (v === 'q') return 'Под запрос';
  if (v >= 1e9) return (v/1e9).toLocaleString('ru-RU',{maximumFractionDigits:1}) + ' млрд';
  const m = v/1e6; return m.toLocaleString('ru-RU',{maximumFractionDigits: m < 100 ? 1 : 0}) + ' млн';
}
function groupPrice(it, keys){
  let best = null, q = false;
  for (const k of keys){ const v = it.pr[k]; if (v === 'q') q = true; else if (typeof v === 'number' && (best === null || v < best)) best = v; }
  return best !== null ? best : (q ? 'q' : undefined);
}
function activeKeys(){ const ks = []; F.rooms.forEach(g => ks.push(...GROUPKEYS[g])); return ks; }
function inRange(v){ return (F.pmin === null || v >= F.pmin*1e6) && (F.pmax === null || v <= F.pmax*1e6); }
function displayPrice(it){
  if (flatOn() && FLATS && FLATS[it.i]){ const ps = FLATS[it.i].filter(f => flatOk(f) && typeof f.p === 'number').map(f => f.p); if (ps.length) return Math.min(...ps); }
  if (F.rooms.size){
    const ks = activeKeys();
    if (F.pmin !== null || F.pmax !== null){
      let best = null;
      for (const k of ks){ const v = it.pr[k]; if (typeof v === 'number' && inRange(v) && (best === null || v < best)) best = v; }
      if (best !== null) return best;
    }
    return groupPrice(it, ks);
  }
  return it.pmin;
}
function dtOf(it){ return it.dt || it.df || ''; }

function srokOk(it, v){
  const done = it.s === 'Сдан', d = dtOf(it);
  if (v === 'done') return done;
  if (v === '2030p') return !done && d >= '2030-01-01';
  return done || d <= v + '-12-31';
}
// skip — поле, для которого считаются варианты: его собственный выбор не учитывается (иначе в нём остался бы один вариант)
function match(it, skip){
  if (!(it.hot ? show.hot : show.sale)) return false;
  if (F.q && !F.q.split(/\s+/).every(w => it.hay.includes(w))) return false;
  if (skip !== 'zone' && F.zone !== 'all' && it.z !== F.zone) return false;
  const priced = F.pmin !== null || F.pmax !== null;
  if (F.rooms.size){
    let ok = false;
    for (const k of activeKeys()){ const v = it.pr[k]; if (v === undefined) continue; if (!priced || (typeof v === 'number' && inRange(v))) { ok = true; break; } }
    if (!ok) return false;
  } else if (priced){
    if (typeof it.pmin !== 'number') return false;
    const hi = typeof it.pmax === 'number' ? it.pmax : it.pmin;
    if (F.pmax !== null && it.pmin > F.pmax*1e6) return false;
    if (F.pmin !== null && hi < F.pmin*1e6) return false;
  }
  if (skip !== 'srok' && F.srok !== 'any' && !srokOk(it, F.srok)) return false;
  if (skip !== 'type' && F.type !== 'all' && (F.type === 'ap') !== !!it.ap) return false;
  for (const f of FACETS){ const sel = F[f.key]; if (sel.size && skip !== f.key && !f.vals(it).some(v => sel.has(v))) return false; }
  // Фильтр по квартире: нужен хотя бы один подходящий лот в фиде застройщика; ЖК без фида не показываются
  if (flatOn(skip)){ const L = FLATS && FLATS[it.i]; if (!L || !L.some(f => flatOk(f, skip))) return false; }
  return true;
}

/* ---------- карта: открытая, MapLibre + OpenStreetMap (basemap.js) ---------- */
const map = kmap($('map'), { center:[55.74, 37.62], zoom:10 });
const wrapEl = $('map').parentElement;
wrapEl.insertAdjacentHTML('beforeend', '<div class="zoomb"><button type="button" data-z="1" aria-label="Приблизить" title="Приблизить">+</button><button type="button" data-z="-1" aria-label="Отдалить" title="Отдалить">−</button></div>');
wrapEl.querySelector('.zoomb').onclick = e => { const b = e.target.closest('button'); if (b) map.zoomBy(+b.dataset.z); };
// Переключатель «Метро» — в группе инструментов справа сверху (tools.js)

/* ---------- метки: точки и ценники рисует видеокарта (слои zk-dot, zk-label, zk-hot) ---------- */
// HTML-меток нет: браузер не двигает их на каждом кадре, поэтому прокрутка и масштаб плавные и на телефоне.
// Ценник — картинка в прежнем виде (значок дома + «от 9 млн»), рисуется один раз на подпись и цвет.
// Какие ценники помещаются, решает карта (без наложений); первыми — ЖК с большим числом квартир.
function labelOf(it){ const p = displayPrice(it); return p === undefined ? '—' : typeof p === 'number' ? 'от ' + fmtShort(p) : fmtShort(p); }
const cssVar = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const pt = (it, props) => ({ type:'Feature', id:it.i, properties:{ i:it.i, l:labelOf(it), g:it.hot ? 'g' : '', ...props }, geometry:{ type:'Point', coordinates:[it.lo, it.la] } });
function dotsData(){
  return { type:'FeatureCollection', features: filtered.map(it => pt(it, { k:it.hot ? -1e9 : -(it.c || 0) })) };
}
// Наведённый и выбранный ЖК — отдельный слой поверх: цвет ценника не может зависеть от наведения в обычном слое
let hotId = null;
function hotData(){
  const f = [], h = hotId !== null && BYID.get(hotId);
  if (h && h !== selected && filtered.includes(h)) f.push(pt(h, { v:'h' }));
  if (selected) f.push(pt(selected, { v:'s' }));
  return { type:'FeatureCollection', features:f };
}
// Ценник как прежняя HTML-метка: белая плашка, тень, значок дома цветом акцента, текст 13,5 px
const BLD_PATH = 'M3 18V7.5L9 5v13H3zm7 0V2l7 2.5V18h-7z';
const PAD = 10; // поле под тень вокруг плашки
function bubbleImage(variant, text){
  const r = 2, fs = 13.5, ic = 16, padL = 8, padR = 10, gap = 6, h = 28;
  const cv = document.createElement('canvas'), x = cv.getContext('2d');
  const font = '500 ' + fs + 'px Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  x.font = font;
  const w = Math.ceil(padL + ic + gap + x.measureText(text).width + padR);
  cv.width = (w + PAD * 2) * r; cv.height = (h + PAD * 2) * r;
  x.scale(r, r);
  let bg = variant === 's' ? cssVar('--orange') : variant === 'h' ? cssVar('--accent') : cssVar('--panel');
  // «Выгодно» — оранжевый градиент (как кнопка режима), чтобы выделялось среди белых ценников
  if (variant === 'g'){ bg = x.createLinearGradient(PAD, PAD, PAD + w, PAD + h); bg.addColorStop(0, '#ffc15c'); bg.addColorStop(1, cssVar('--orange')); }
  const fg = variant === 'g' ? '#2a1600' : variant ? '#ffffff' : cssVar('--ink'); // на светлом градиенте — тёмный текст (контраст)
  x.save();
  x.shadowColor = document.documentElement.dataset.theme === 'dark' ? 'rgba(0,0,0,.5)' : 'rgba(17,24,39,.16)';
  x.shadowBlur = 8; x.shadowOffsetY = 2;
  x.beginPath(); x.roundRect(PAD, PAD, w, h, 10); x.fillStyle = bg; x.fill();
  x.restore();
  x.save(); x.translate(PAD + padL, PAD + (h - ic) / 2); x.scale(ic / 20, ic / 20);
  x.fillStyle = variant ? fg : cssVar('--accent'); x.fill(new Path2D(BLD_PATH)); x.restore();
  x.font = font; x.fillStyle = fg; x.textBaseline = 'middle';
  x.fillText(text, PAD + padL + ic + gap, PAD + h / 2 + 0.5);
  return x.getImageData(0, 0, cv.width, cv.height);
}
// Картинку ценника карта просит сама, когда она впервые нужна: «zkb|вариант|подпись»
map.gl.on('styleimagemissing', e => {
  const m = /^zkb\|(\w*)\|(.*)$/.exec(e.id);
  if (m && !map.gl.hasImage(e.id)) map.gl.addImage(e.id, bubbleImage(m[1], m[2]), { pixelRatio:2 });
});
// Шрифт Inter — до первой отрисовки ценников, иначе картинки нарисовались бы запасным шрифтом
const fontReady = document.fonts.load('500 13.5px Inter').catch(() => {});
const BUB = { 'icon-anchor':'bottom', 'icon-offset':[0, PAD - 6] };
// Слои заново после каждой смены стиля (тема): цвета — из темы карты
map.onStyle(gl => fontReady.then(() => {
  if (gl.getSource('zk')) return;
  gl.addSource('zk', { type:'geojson', data:dotsData() });
  gl.addSource('zkh', { type:'geojson', data:hotData() });
  const hl = ['boolean', ['feature-state', 'hl'], false], sel = ['boolean', ['feature-state', 'sel'], false];
  // Под линейкой и площадью (их слои добавляются раньше — шрифт ценников грузится дольше)
  const under = gl.getLayer('tool-fill') ? 'tool-fill' : undefined;
  gl.addLayer({ id:'zk-dot', type:'circle', source:'zk', paint:{
    'circle-color':['case', ['any', sel, hl, ['==', ['get', 'g'], 'g']], cssVar('--orange'), cssVar('--accent')],
    'circle-radius':['case', ['any', sel, hl], 8.5, 7], 'circle-stroke-color':'#ffffff', 'circle-stroke-width':2 } }, under);
  // Ценник выбранного ЖК рисует zk-hot поверх; здесь он только прозрачный (состояние, без пересылки данных)
  gl.addLayer({ id:'zk-label', type:'symbol', source:'zk', minzoom:9, layout:{
    ...BUB, 'icon-image':['concat', 'zkb|', ['get', 'g'], '|', ['get', 'l']], 'symbol-sort-key':['get', 'k'], 'icon-padding':4 },
    paint:{ 'icon-opacity':['case', sel, 0, 1] } }, under);
  gl.addLayer({ id:'zk-hot', type:'symbol', source:'zkh', layout:{
    ...BUB, 'icon-image':['concat', 'zkb|', ['get', 'v'], '|', ['get', 'l']], 'icon-allow-overlap':true, 'icon-ignore-placement':true } }, under);
  gl.addSource('zka', { type:'geojson', data:{ type:'FeatureCollection', features:ANN.map((x, k) => ({ type:'Feature', id:k, properties:{ k, n:x.short },
    geometry:{ type:'Point', coordinates:[x.lo, x.la] } })) } });
  gl.addLayer({ id:'zka-dot', type:'circle', source:'zka', paint:{ 'circle-color':cssVar('--orange'), 'circle-radius':6.5,
    'circle-stroke-color':'#ffffff', 'circle-stroke-width':2, 'circle-stroke-opacity':0.95 } }, under);
  gl.addLayer({ id:'zka-label', type:'symbol', source:'zka', minzoom:10, layout:{ 'text-field':['concat', 'Анонс · ', ['get', 'n']],
    'text-font':['Noto Sans Bold'], 'text-size':12, 'text-anchor':'left', 'text-offset':[0.9, 0], 'text-optional':true, 'text-max-width':14 },
    paint:{ 'text-color':cssVar('--warn'), 'text-halo-color':cssVar('--panel'), 'text-halo-width':1.6 } }, under);
  annVis();
  selId = null; syncSel();
}));
// Анонсы: координат в выгрузке нет — ставим рядом с ЖК, чья это очередь (по словам названия), иначе в середину района (примерно)
const ANN = (() => {
  const norm = s => String(s || '').toLowerCase().replace(/ё/g, 'е'), avg = (a, k) => a.reduce((s, x) => s + x[k], 0) / a.length;
  return (DATA.ann || []).map(a => {
    const short = a.n.includes(' - ') ? a.n.split(' - ').slice(1).join(' - ') : a.n;
    const ws = norm(short).split(/[^a-zа-я0-9]+/).filter(x => x.length >= 4 && !/^очеред/.test(x));
    const zk = ws.length ? ITEMS.find(it => ws.every(x => norm(it.n).includes(x))) : null;
    const near = zk ? [zk] : ITEMS.filter(it => norm(it.r) === norm(a.r) || norm(it.o) === norm(a.r));
    // 0,0015° (~150 м) к северу — чтобы точка анонса не легла ровно на точку ЖК
    return near.length ? { a, zk, short, approx:!zk, la:avg(near, 'la') + 0.0015, lo:avg(near, 'lo') } : null;
  }).filter(Boolean);
})();
const annVis = () => { for (const id of ['zka-dot', 'zka-label']) if (map.gl.getLayer(id)) map.gl.setLayoutProperty(id, 'visibility', show.ann ? 'visible' : 'none'); };
let annPop = null;
for (const layer of ['zka-dot', 'zka-label']) map.layerEvents(layer, {
  click: f => {
    const x = ANN[f.properties.k], a = x.a;
    annPop?.remove();
    annPop = new maplibregl.Popup({ offset:12, maxWidth:'280px', className:'ann-pop' }).setLngLat([x.lo, x.la]).setHTML(
      '<small>Анонс · старт продаж: ' + esc(a.s) + '</small><b>' + esc(x.short) + '</b><span>' + esc(a.d) + '</span><span>' + esc(a.a) + '</span>'
      + (x.approx ? '<em>На карте — примерно, в середине района: точного места в выгрузке нет</em>' : '')
      + (x.zk ? '<button type="button" class="btn pri" data-zk="' + esc(x.zk.i) + '">ЖК «' + esc(x.zk.n) + '» →</button>' : '')
      + (safeUrl(a.u) ? '<a class="btn" href="' + safeUrl(a.u) + '" target="_blank" rel="noopener">Страница анонса ↗</a>' : '')).addTo(map.gl);
    const b = annPop.getElement().querySelector('[data-zk]');
    if (b) b.onclick = () => { annPop.remove(); select(x.zk, false); };
  },
  hover: () => {}, leave: () => {}
});
// Выбор ЖК — состояние метки (feature-state): пересылать все ЖК в карту заново не нужно, ценники не перескакивают
let selId = null;
function syncSel(){
  const g = map.gl; if (!g.getSource('zk')) return;
  if (selId !== null) g.setFeatureState({ source:'zk', id:selId }, { sel:false });
  selId = selected ? selected.i : null;
  if (selId !== null) g.setFeatureState({ source:'zk', id:selId }, { sel:true });
  g.getSource('zkh').setData(hotData());
}
// Полная пересылка — только когда изменился набор ЖК (фильтры)
const layout = () => { map.gl.getSource('zk')?.setData(dotsData()); syncSel(); };
// Точка и ценник: клик — карточка ЖК; наведение мышью — только подсветка (всплывающего окна нет)
for (const layer of ['zk-dot', 'zk-label', 'zk-hot']) map.layerEvents(layer, {
  click: f => select(BYID.get(f.properties.i), false),
  hover: f => { hlList(f.properties.i, true); hlMarker(f.properties.i, true); },
  leave: f => { hlList(f.properties.i, false); hlMarker(f.properties.i, false); }
});
// Свободная от карточки точка карты (в пикселях от левого верхнего угла)
function freePoint(){
  const c = $('card'), w = wrapEl.getBoundingClientRect();
  if (c.hidden) return { x:w.width / 2, y:w.height / 2, w, r:null, right:true };
  const r = c.getBoundingClientRect(), right = r.width < w.width * 0.7; // широкий экран — карточка справа, узкий — снизу
  return { ...(right ? { x:(r.left - w.left) / 2, y:w.height / 2 } : { x:w.width / 2, y:(r.top - w.top) / 2 + 30 }), w, r, right };
}
const freeOffset = () => { const f = freePoint(); return [f.x - f.w.width / 2, f.y - f.w.height / 2]; };
// «Только в границах карты»: список перерисовывается, только если изменился набор ЖК в кадре (иначе фото мигают, прокрутка сбивается)
let inviewKey = '';
map.on('moveend', () => {
  if (!$('inview').checked || annMode) return;
  const k = visibleList().map(it => it.i).join();
  if (k !== inviewKey){ inviewKey = k; renderList(); renderCounts(); }
});

/* ---------- state & rendering ---------- */
function apply(keepShown){
  filtered = ITEMS.filter(it => match(it));
  if (selected && !filtered.includes(selected)) closeCard();
  if (!keepShown) shown = 60;
  layout(); renderList(); renderCounts(); syncControls();
}
function sorted(arr){
  const pk = it => { const p = displayPrice(it); return typeof p === 'number' ? p : Infinity; };
  const a = arr.slice();
  if (sortBy === 'pa') a.sort((x,y) => pk(x) - pk(y));
  else if (sortBy === 'pd') a.sort((x,y) => (pk(y) === Infinity ? -1 : pk(y)) - (pk(x) === Infinity ? -1 : pk(x)));
  else if (sortBy === 'dt'){ const dk = it => it.s === 'Сдан' ? '0' : dtOf(it); a.sort((x,y) => { const p = dk(x), q = dk(y); return p > q ? 1 : p < q ? -1 : 0; }); }
  else if (sortBy === 'c') a.sort((x,y) => (y.c||0) - (x.c||0));
  else a.sort((x,y) => x.n.localeCompare(y.n, 'ru'));
  return a;
}
function visibleList(){
  if (!$('inview').checked) return filtered;
  const b = map.getBounds(); return filtered.filter(it => b.contains([it.la, it.lo]));
}
function roomsSummary(it){
  return ROOMKEYS.filter(([k]) => it.pr[k] !== undefined).map(([k]) => '<span><b>' + SHORT[k] + '</b>' + (it.pr[k] === 'q' ? 'запрос' : fmtShort(it.pr[k])) + '</span>').join('');
}
function renderList(){
  if (annMode){ renderAnn(); return; }
  const el = $('list'), arr = sorted(visibleList());
  if (!arr.length){ el.innerHTML = '<div class="empty">Под эти условия не подходит ни один ЖК.<br>Ослабьте фильтры или сбросьте их.</div>'; return; }
  el.innerHTML = arr.slice(0, shown).map(it => {
    const p = displayPrice(it);
    const cv = coverOf(it);
    return '<div class="it' + (selected === it ? ' cur' : '') + (cv ? ' wimg' : '') + '" data-i="' + esc(it.i) + '" tabindex="0" role="button">' +
      (cv ? '<img class="th" src="' + cv + '" alt="" loading="lazy">' : '') + '<div class="it-b">' +
      '<div class="it-h"><div class="it-n">' + esc(it.n) + '</div><div class="it-p">' + (p === undefined ? '' : (p === 'q' ? 'по запросу' : 'от ' + fmtM(p))) + '</div></div>' +
      '<div class="it-m">' + esc(it.r) + (it.o && it.o !== it.r ? ' · ' + esc(it.o) : '') + '<br>' + esc(it.d) + ' · ' + esc(it.s) + (it.c ? ' · ' + esc(it.c) + ' кв. в продаже' : '') + '</div>' +
      '<div class="rp">' + roomsSummary(it) + '</div>' +
      ((it.hot || it.tag || it.ap || it.cls) ? '<div class="bdg">' + (it.hot ? '<span class="badge hot">Выгодно</span>' : '') + (it.cls ? '<span class="badge cl">' + esc(it.cls) + '</span>' : '') + (it.tag ? '<span class="badge">' + esc(it.tag) + '</span>' : '') + (it.ap ? '<span class="badge ap">Апартаменты</span>' : '') + '</div>' : '') +
      '</div></div>';
  }).join('') + (arr.length > shown ? '<button class="btn more" id="moreBtn" type="button">Показать ещё ' + Math.min(60, arr.length - shown) + ' из ' + (arr.length - shown) + '</button>' : '');
  const mb = $('moreBtn'); if (mb) mb.onclick = () => { shown += 60; renderList(); };
}
function renderAnn(){
  $('list').innerHTML = '<div class="note">Анонсы — ЖК, продажи в которых ещё не начались. В выгрузке у них нет координат, поэтому на карте их нет.</div>' +
    DATA.ann.map(a => '<div class="ann"><div class="it-n">' + esc(a.n) + '</div><div class="it-m">' + esc(a.d) + ' · ' + esc(a.r) + '<br>' + esc(a.a) + '</div><div><span class="badge">Старт продаж: ' + esc(a.s) + '</span></div>' +
      (safeUrl(a.u) ? '<a class="src" href="' + safeUrl(a.u) + '" target="_blank" rel="noopener">Страница анонса ↗</a>' : '') + '</div>').join('');
}
function renderCounts(){
  const flats = filtered.reduce((s, it) => s + (it.c || 0), 0);
  $('total').textContent = flats.toLocaleString('ru-RU') + ' квартир';
  $('total').title = 'В ' + filtered.length + ' ЖК';
  $('listBtnT').innerHTML = 'Списком <span class="n">' + filtered.length + ' ЖК</span>';
  if (annMode){ $('sideTitle').textContent = 'Анонсы · ' + DATA.ann.length; }
  else { const n = visibleList().length; $('sideTitle').textContent = 'Найдено ' + filtered.length + ' ЖК' + ($('inview').checked ? ' · в кадре ' + n : ''); }
  $('sideCtl').hidden = annMode;
  const extra = FACETS.filter(f => F[f.key].size).length + FLAT_RANGES.filter(k => F.fr[k][0] !== null || F.fr[k][1] !== null).length + (F.bal.size > 0) + (F.zone !== 'all');
  const all = extra + F.rooms.size + (F.pmin !== null || F.pmax !== null) + (F.srok !== 'any') + (F.type !== 'all');
  const badge = matchMedia('(max-width:980px)').matches ? all : extra;
  $('fcount').hidden = !badge; $('fcount').textContent = badge;
  // button labels
  const rl = [...F.rooms].map(g => GROUPLBL[g]);
  const rv = (rl.length ? rl.join(', ') : 'Тип квартиры') + (F.type === 'ap' ? ' · апарт.' : F.type === 'flat' ? ' · кварт.' : '');
  $('fbRooms').querySelector('.v').textContent = rv; $('fbRooms').classList.toggle('on', !!rl.length || F.type !== 'all');
  const pv = F.pmin !== null && F.pmax !== null ? F.pmin + '–' + F.pmax + ' млн' : F.pmin !== null ? 'от ' + F.pmin + ' млн' : F.pmax !== null ? 'до ' + F.pmax + ' млн' : 'Цена от-до, ₽';
  $('fbPrice').querySelector('.v').textContent = pv; $('fbPrice').classList.toggle('on', F.pmin !== null || F.pmax !== null);
  $('fbSrok').querySelector('.v').textContent = F.srok === 'any' ? 'Срок сдачи' : 'Сдача: ' + SROKSHORT[F.srok]; $('fbSrok').classList.toggle('on', F.srok !== 'any');
  for (const [id, k] of [['modeSale', 'sale'], ['modeAnn', 'ann'], ['modeHot', 'hot']]) $(id).setAttribute('aria-pressed', String(show[k]));
}
function hlList(i, on){ const el = document.querySelector('.it[data-i="' + i + '"]'); if (el) el.classList.toggle('hl', on); }
function hlMarker(i, on){
  if (!map.gl.getSource('zk')) return;
  map.gl.setFeatureState({ source:'zk', id:i }, { hl:on });
  if (on) hotId = i; else if (hotId === i) hotId = null;
  map.gl.getSource('zkh').setData(hotData());
}

/* ---------- card ---------- */
function describe(it){
  const loc = [it.r, it.o && it.o !== it.r ? it.o : null].filter(Boolean).join(', ');
  const s = [(it.ap ? 'Апартаменты' : 'Жилой комплекс') + ' от застройщика ' + it.d + ', ' + loc + (it.a ? ', ' + it.a : '') + '.'];
  s.push(it.s === 'Сдан' ? 'Дом сдан.' : 'Срок сдачи: ' + it.s + '.');
  if (it.c) s.push('В продаже квартир: ' + it.c + (it.v ? ', из них видовых — ' + it.v : '') + '.');
  if (it.f) s.push('Отделка: ' + it.f.toLowerCase() + '.');
  return s.join(' ');
}
function shortDesc(it){
  if (it.edit && it.edit.about) return it.edit.about;
  const d = it.t && it.t.desc;
  if (!d) return describe(it);
  const first = d.split(/\n+/)[0];
  return first.length > 260 ? first.slice(0, 250).replace(/\s+\S*$/, '') + '…' : first;
}
// Показать / скрыть панель с анимацией ухода (style.css: .out). Повторный показ во время ухода отменяет уход.
const calmMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
function showEl(el){ el.classList.remove('out'); el.hidden = false; }
function hideEl(el){
  if (el.hidden || el.classList.contains('out')) return;
  if (calmMotion()) { el.hidden = true; return; }
  el.classList.add('out');
  const done = () => { if (el.classList.contains('out')){ el.classList.remove('out'); el.hidden = true; } };
  el.addEventListener('animationend', done, { once:true });
  setTimeout(done, 400); // без анимации (системная настройка «меньше движения») — всё равно скрыть
}
// Окно, которое при закрытии удаляется (квартира, просмотр фото — feeds.js): сначала уход, потом удаление
function dropEl(el){
  if (el.classList.contains('out')) return;
  if (calmMotion()) { el.remove(); return; }
  el.classList.add('out');
  el.addEventListener('animationend', e => { if (e.target === el) el.remove(); });
  setTimeout(() => el.remove(), 400);
}
const isOpen = el => !el.hidden && !el.classList.contains('out');
function setSideOpen(on){ if (on) showEl($('side')); else hideEl($('side')); $('listBtn').hidden = on && narrow(); }
function select(it, fly){
  const prev = selected; selected = it;
  if (narrow()) setSideOpen(false);
  const act = new Set(activeKeys());
  const rows = ROOMKEYS.filter(([k]) => it.pr[k] !== undefined).map(([k, l]) =>
    '<tr class="' + (act.has(k) ? 'on' : '') + '"><th>' + l + '</th><td>' + (it.pr[k] === 'q' ? '<small>по запросу</small>' : '<small>от</small> ' + fmtM(it.pr[k]) + ' ₽') + '</td></tr>').join('');
  const dd = d => (d || '').split('-').reverse().join('.');
  const dl = [['Срок сдачи', it.s + (it.df && it.dt && it.df !== it.dt ? ' (' + dd(it.df) + ' – ' + dd(it.dt) + ')' : '')],
    ['Старт продаж', it.ss ? it.ss.split('; ').map(x => { const [k, d] = x.split(':'); return 'корп. ' + k + ': ' + dd(d); }).join(', ') : null],
    ['Метро и станции', it.m], ['Оплата', it.pay], ['Договор', it.dog], ['Отделка', it.f],
    ['Вознаграждение', showFee ? it.fee : null]].filter(r => r[1]);
  const c = $('card');
  const cv = coverOf(it);
  // Карточку рисует feeds.js (kartaCard) — прежнюю здесь не собираем, чтобы не строить DOM дважды
  if (!window.kartaCard) c.innerHTML = '<button class="x" type="button" aria-label="Закрыть" id="cardX">×</button>' +
    (cv ? '<img class="cover" src="' + cv + '" alt="' + esc(it.n) + '">' : '') +
    '<div class="eyebrow">' + esc(it.z) + ' · ' + esc(it.o || it.r) + '</div><h2>' + esc(it.n) + '</h2>' +
    '<p class="desc">' + esc(shortDesc(it)) + '</p>' +
    ((it.tag || it.ap || it.cls) ? '<div class="badges">' + (it.cls ? '<span class="badge cl">' + esc(it.cls) + '</span>' : '') + (it.tag ? '<span class="badge">' + esc(it.tag) + '</span>' : '') + (it.ap ? '<span class="badge ap">Апартаменты</span>' : '') + '</div>' : '') +
    (rows ? '<table class="pt"><tbody>' + rows + '</tbody></table>' : '<p class="desc">Цены по комнатности в выгрузке не указаны.</p>') +
    '<div class="range">Весь диапазон: ' + (typeof it.pmin === 'number' ? fmtM(it.pmin) + ' – ' + fmtM(it.pmax) + ' ₽' : 'цены по запросу') + '. Цены за м² в выгрузке нет.</div>' +
    '<dl class="dl">' + dl.map(([k, v]) => '<dt>' + k + '</dt><dd>' + esc(v) + '</dd>').join('') + '</dl>' +
    '<button class="btn pri wide" type="button" id="openPage">Страница ЖК</button>';
  showEl(c);
  if (!window.kartaCard) { c.scrollTop = 0; $('cardX').onclick = closeCard; $('openPage').onclick = () => openPage(it); }
  document.querySelectorAll('.it.cur').forEach(e => e.classList.remove('cur'));
  const li = document.querySelector('.it[data-i="' + it.i + '"]'); if (li) li.classList.add('cur');
  if (prev !== it) syncSel();
  // После отрисовки карточки (и её версии из feeds.js) — убрать ЖК из-под неё
  // Из списка и с маркера — один плавный перелёт сразу после отрисовки карточки, в центр свободной от неё части карты.
  // С маркера — через 1,5 с (сначала видно карточку, карта не дёргается под курсором); из списка — сразу.
  // Масштаб только приближается: до среднего, а если уже ближе — на шаг, до уровня домов (отдаление воспринималось как рывок).
  // fly не задан — перерисовка (переключатель «Выгода», восстановление из ссылки): карту не двигаем.
  // Повторный клик по уже выбранному ЖК тоже приближает — раньше он молча ничего не делал.
  clearTimeout(flyTimer);
  const go = () => { if (selected === it) { const z = map.getZoom(); map.setView([it.la, it.lo], z < MID_ZOOM ? MID_ZOOM : Math.max(z, Math.min(z + 1, NEAR_ZOOM)), { offset:freeOffset() }); } };
  if (fly) requestAnimationFrame(go); else if (fly === false) flyTimer = setTimeout(go, FLY_DELAY);
}
// Средний масштаб: видно ЖК, соседние дома и ближайшее метро; ближний — отдельные дома
const MID_ZOOM = 14, NEAR_ZOOM = 16;
const FLY_DELAY = 1500;
let flyTimer = 0;
// Сотрудник сам двигает карту, пока ждёт перелёта, — перелёт отменяется
map.gl.on('movestart', e => { if (e.originalEvent) clearTimeout(flyTimer); });
/* ---------- full ЖК page ---------- */
function openPage(it){
  const dd = d => (d || '').split('-').reverse().join('.');
  const t = it.t || {};
  const act = new Set(activeKeys());
  const p0 = typeof it.pmin === 'number' ? 'от ' + fmtM(it.pmin) + ' ₽' : 'по запросу';
  const facts = [['Цена', p0], ['Класс', it.cls || '—'], ['Срок сдачи', it.s], ['В продаже', it.c ? it.c + ' кв.' : '—'], ['Застройщик', it.d]];
  const rooms = ROOMKEYS.filter(([k]) => it.pr[k] !== undefined).map(([k, l]) =>
    '<tr class="' + (act.has(k) ? 'on' : '') + '"><th>' + l + '</th><td>' + (it.pr[k] === 'q' ? 'по запросу' : 'от ' + fmtM(it.pr[k]) + ' ₽') + '</td></tr>').join('');
  const toks = s => (s || '').split(', ').filter(Boolean).map(x => '<span class="tok">' + esc(x) + '</span>').join('');
  const paras = s => (s || '').split(/\n{2,}/).map(p => p.trim()).filter(Boolean).map(p => '<p>' + esc(p).replace(/\n/g, '<br>') + '</p>').join('');
  const pass = t.pass || [];
  const pass0 = pass.filter(p => p[2] === 0 && p[1]), pass1 = pass.filter(p => p[2] !== 0 && p[1]);
  const adv = (t.adv || '').split('\n').map(s => s.replace(/^\s*\d+[.)]\s*/, '').trim()).filter(Boolean);
  const subs = (t.sub && t.sub.length) ? t.sub.map(s => '<li><i style="background:' + safeColor(s[3]) + '"></i>' + esc(s[0]) + '<span>' + (s[1] ? esc(s[1]) + ' мин ' + (s[2] === 1 ? 'пешком' : 'транспортом') : '') + '</span></li>').join('')
    : (it.m || '').split('; ').filter(Boolean).map(m => '<li>' + esc(m) + '</li>').join('');
  const bld = (t.bld || []).slice().sort((a, b) => (a[1] || 0) - (b[1] || 0) || String(a[0]).localeCompare(String(b[0]), 'ru', { numeric:true }));
  const bldRows = bld.map(b => '<tr><th>' + esc(b[0]) + '</th><td>' + esc(b[1] || '—') + '</td><td>' + esc(dd(b[2])) + '</td><td>' + esc(dd(b[3])) + '</td><td>' + esc(b[4] || 0) + '</td><td>' + esc(dd(b[5])) + '</td></tr>').join('');
  const about = [['Регион', it.z], ['Округ / населённый пункт', it.o], ['Район / ГО', it.r], ['Адрес', it.a], ['Тип недвижимости', it.ap ? 'Апартаменты' : 'Квартиры']].filter(r => r[1]);
  const cv = coverOf(it);
  const pg = $('page');
  pg.innerHTML = '<div class="pg-in">' +
    '<div class="pg-top"><button class="btn" type="button" id="pgBack">← К карте</button><button class="btn ghost" type="button" id="pgMap">Показать на карте</button></div>' +
    '<div class="eyebrow">' + esc(it.z) + ' · ' + esc(it.o || it.r) + '</div>' +
    '<h1>' + esc(it.n) + '</h1>' +
    '<p class="pg-addr">' + esc([it.r, it.a].filter(Boolean).join(', ')) + (it.m ? ' · ' + esc(it.m.split('; ')[0]) : '') + '</p>' +
    ((it.tag || it.ap || it.cls) ? '<div class="badges">' + (it.cls ? '<span class="badge cl">' + esc(it.cls) + '</span>' : '') + (it.tag ? '<span class="badge">' + esc(it.tag) + '</span>' : '') + (it.ap ? '<span class="badge ap">Апартаменты</span>' : '') + '</div>' : '') +
    (cv ? '<div class="gal" id="gal"><img class="g0" src="' + cv + '" alt="' + esc(it.n) + '"><div class="gth" id="gth"></div></div>' : '') +
    '<div class="facts">' + facts.map(([k, v]) => '<div><span>' + k + '</span><b>' + esc(v) + '</b></div>').join('') + '</div>' +
    '<section><h2>Квартиры</h2>' + (rooms ? '<table class="pt"><tbody>' + rooms + '</tbody></table>' : '<p class="desc">Цены по комнатности в выгрузке не указаны.</p>') +
      '<p class="range">Весь диапазон: ' + (typeof it.pmin === 'number' ? fmtM(it.pmin) + ' – ' + fmtM(it.pmax) + ' ₽' : 'цены по запросу') + '.' + (it.v ? ' Видовых квартир: ' + esc(it.v) + '.' : '') + '</p></section>' +
    (pass0.length ? '<section><h2>Характеристики</h2><dl class="dl">' + pass0.map(p => '<dt>' + esc(p[0]) + '</dt><dd>' + esc(p[1]) + '</dd>').join('') + '</dl></section>' : '') +
    '<section><h2>Об объекте</h2>' + (adv.length ? '<ul class="adv">' + adv.map(a => '<li>' + esc(a) + '</li>').join('') + '</ul>' : '') +
      '<div class="txt">' + (t.desc ? paras(t.desc) : '<p>' + esc(describe(it)) + '</p>') + '</div>' + (t.infra ? '<div class="txt">' + paras(t.infra) + '</div>' : '') + '</section>' +
    (bldRows ? '<section><h2>Корпуса</h2><div class="tw"><table class="bt"><thead><tr><th>Корпус</th><th>Очередь</th><th>Сдача</th><th>Ключи</th><th>Квартир</th><th>Старт продаж</th></tr></thead><tbody>' + bldRows + '</tbody></table></div></section>' : '') +
    '<section><h2>Оплата и документы</h2><dl class="dl">' + (pass1.length ? pass1.map(p => '<dt>' + esc(p[0]) + '</dt><dd>' + esc(p[1]) + '</dd>').join('') : '<dt>Оплата</dt><dd><div class="toks">' + (toks(it.pay) || '—') + '</div></dd><dt>Договор</dt><dd><div class="toks">' + (toks(it.dog) || '—') + '</div></dd>') + '</dl></section>' +
    (subs ? '<section><h2>Транспорт</h2><ul class="metro">' + subs + '</ul></section>' : '') +
    '<section><h2>Расположение</h2><dl class="dl">' + about.map(([k, v]) => '<dt>' + k + '</dt><dd>' + esc(v) + '</dd>').join('') + '</dl></section>' +
    (showFee && (it.fee || it.tag || (t.labels && t.labels.length)) ? '<section><h2>Для агента</h2><dl class="dl">' + (it.fee ? '<dt>Вознаграждение</dt><dd><b>' + esc(it.fee) + '</b></dd>' : '') + (it.tag ? '<dt>Условия</dt><dd>' + esc(it.tag) + '</dd>' : '') + (t.labels || []).map(l => '<dt>' + esc(l[0]) + '</dt><dd>' + esc(l[1]) + '</dd>').join('') + '</dl></section>' : '') +
    '<p class="pg-src">Данные TrendAgent на 11.11.2026.' + (safeUrl(it.u) ? ' <a href="' + safeUrl(it.u) + '" target="_blank" rel="noopener">Источник ↗</a>' : '') + '</p>' +
    '</div>';
  pg.hidden = false; pg.scrollTop = 0;
  $('pgBack').onclick = closePage;
  $('pgMap').onclick = () => { closePage(); map.setView([it.la, it.lo], 15); };
  $('pgBack').focus();
  if (cv) loadGallery(it);
}
// Галерея ЖК — свой файл gal/<id>.json со ссылками на фото (раньше — пачка на 65 ЖК в 9 МБ)
async function loadGallery(it){
  try {
    const r = await fetch('gal/' + it.i + '.json'); if (!r.ok) return;
    const imgs = [coverOf(it)].concat(await r.json());
    const th = $('gth'); if (!th || imgs.length < 2) return;
    th.innerHTML = imgs.map((src, k) => '<button type="button" data-k="' + k + '"' + (k === 0 ? ' class="on"' : '') + '><img src="' + esc(src) + '" alt="" loading="lazy"></button>').join('');
    th.onclick = e => { const b = e.target.closest('button'); if (!b) return; document.querySelector('#gal .g0').src = imgs[+b.dataset.k]; th.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); };
  } catch(e) {}
}
function closePage(){ $('page').hidden = true; window.kartaMiniClose?.(); }

function closeCard(){
  if (!selected) return;
  clearTimeout(flyTimer);
  selected = null; hideEl($('card'));
  document.querySelectorAll('.it.cur').forEach(e => e.classList.remove('cur'));
  syncSel();
}

/* ---------- controls ---------- */
const syncers = [];
function seg(el, opts, get, set){
  el.innerHTML = opts.map(([v, l]) => '<button type="button" data-v="' + esc(v) + '">' + esc(l) + '</button>').join('');
  el.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; set(b.dataset.v); apply(); });
  el._sync = () => el.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === get())));
  syncers.push(el);
}
function chips(el, opts, setObj){
  el.innerHTML = opts.map(([v, l]) => '<button type="button" class="chip" data-v="' + esc(v) + '">' + esc(l) + '</button>').join('');
  el.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const s = setObj(); s.has(b.dataset.v) ? s.delete(b.dataset.v) : s.add(b.dataset.v); apply(); });
  el._sync = () => el.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(setObj().has(b.dataset.v))));
  syncers.push(el);
}
/* ---------- окно «Все фильтры»: группы и поля TrendAgent (filters.js) ---------- */
const FACET = Object.fromEntries(FACETS.map(f => [f.key, f]));
const CHEV = '<svg class="ch" viewBox="0 0 24 24" fill="none" stroke-width="2" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
// Поля-списки, которые меняют общие значения F (они же — в верхней панели): срок сдачи, апартаменты, прописка
const typeOpts = (a, b) => [['flat', a], ['ap', b]];
const SPECIAL = {
  zone: { one:true, skip:'zone', opts:() => ZONES.filter(z => z[0] !== 'all'), get:() => F.zone === 'all' ? [] : [F.zone], set:v => { F.zone = v ?? 'all'; }, has:(it, v) => it.z === v },
  srok: { one:true, skip:'srok', opts:() => SROK.filter(o => o[0] !== 'any'), get:() => F.srok === 'any' ? [] : [F.srok], set:v => { F.srok = v ?? 'any'; }, has:(it, v) => srokOk(it, v) },
  apart: { one:true, skip:'type', opts:() => typeOpts('Без апартаментов', 'Только апартаменты'), get:() => F.type === 'all' ? [] : [F.type], set:v => { F.type = v ?? 'all'; }, has:(it, v) => (v === 'ap') === !!it.ap },
  // Апартаменты — нежилой фонд: постоянная регистрация в них невозможна, только временная
  reg: { one:true, skip:'type', opts:() => typeOpts('Постоянная (квартиры)', 'Временная (апартаменты)'), get:() => F.type === 'all' ? [] : [F.type], set:v => { F.type = v ?? 'all'; }, has:(it, v) => (v === 'ap') === !!it.ap }
};
// Единая модель поля-списка: варианты, выбранное, переключение, число ЖК у каждого варианта при остальных фильтрах
function model(key){
  const sp = SPECIAL[key];
  if (sp) return { one:true, opts:sp.opts, sel:() => sp.get(), toggle:v => sp.set(sp.get().includes(v) ? null : v),
    counts:() => { const c = new Map(), base = ITEMS.filter(it => match(it, sp.skip)); for (const [v] of sp.opts()) c.set(v, base.filter(it => sp.has(it, v)).length); return c; } };
  const fv = FLAT_FACETS[key];
  if (fv) return { opts:() => fv.opts, sel:() => [...F[key]], toggle:v => { F[key].has(v) ? F[key].delete(v) : F[key].add(v); },
    counts:() => { const c = new Map();
      for (const it of ITEMS){ const L = FLATS && FLATS[it.i]; if (!L || !match(it, key)) continue;
        const vs = new Set(); for (const f of L) if (flatOk(f, key)){ const v = fv.val(f); if (v) vs.add(v); } for (const v of vs) c.set(v, (c.get(v) || 0) + 1); }
      return c; } };
  const f = FACET[key], set = F[key];
  const counts = () => { const c = new Map(); for (const it of ITEMS) if (match(it, key)) for (const v of new Set(f.vals(it))) c.set(v, (c.get(v) || 0) + 1); return c; };
  const all = () => [...new Set(ITEMS.flatMap(it => f.vals(it)))];
  return { one:f.one, search:f.search, counts, sel:() => [...set],
    opts:() => { if (f.opts){ const has = new Set(all()); return f.opts.filter(([v]) => has.has(v)); } const c = counts(); return all().sort((x, y) => (c.get(y) || 0) - (c.get(x) || 0) || x.localeCompare(y, 'ru')).map(v => [v, v]); },
    toggle:v => { const on = set.has(v); if (f.one) set.clear(); if (on) set.delete(v); else set.add(v); } };
}
function fieldHtml([k, label, why], g){
  const lbl = '<span class="lbl">' + esc(label) + '</span>';
  if (k.startsWith('r:')){ const r = k.slice(2);
    return '<div class="fld" title="По лотам из фидов застройщиков">' + lbl + '<div class="price"><input data-r="' + r + '" data-e="0" inputmode="decimal" placeholder="от" aria-label="' + esc(label) + ' от"><span>—</span><input data-r="' + r + '" data-e="1" inputmode="decimal" placeholder="до" aria-label="' + esc(label) + ' до"></div></div>'; }
  // Поле без данных видит только разработчик; в группе «Квартира» — все (style.css, класс dev у страницы)
  if (k === 'na' || k === 'naT') return '<div class="fld na' + (g === 'Квартира' ? ' keep' : '') + '" title="' + esc(why) + '">' + lbl +
    (k === 'naT' ? '<span class="tg"><input type="checkbox" disabled tabindex="-1"><i></i></span>' : '<button class="dd" type="button" disabled tabindex="-1"><span class="v">Нет данных</span>' + CHEV + '</button>') + '</div>';
  if (k === 'rooms') return '<div class="fld wide">' + lbl + '<div class="chips" id="roomChips2"></div></div>';
  if (k === 'price') return '<div class="fld">' + lbl + '<div class="price"><input id="pmin2" inputmode="decimal" placeholder="от, млн" aria-label="Цена от, млн"><span>—</span><input id="pmax2" inputmode="decimal" placeholder="до, млн" aria-label="Цена до, млн"></div></div>';
  if (k === 'type') return '<div class="fld">' + lbl + '<div><div class="seg" id="typeSeg2" role="group" aria-label="Тип недвижимости"></div></div></div>';
  if (k === 'fee') return '<div class="fld">' + lbl + '<label class="tg"><input type="checkbox" id="showFee"><i></i></label></div>';
  if (FACET[k]?.toggle) return '<div class="fld">' + lbl + '<label class="tg"><input type="checkbox" data-t="' + k + '"><i></i><em data-n="' + k + '"></em></label></div>';
  return '<div class="fld">' + lbl + '<button class="dd" type="button" data-f="' + k + '" aria-haspopup="listbox" aria-expanded="false"><span class="v"></span>' + CHEV + '</button></div>';
}
$('dbody').innerHTML = FGROUPS.map(([g, fields]) => '<section class="fg"><h4>' + esc(g) + '</h4>' +
  (g === 'Квартира' ? '<p class="fnote">По лотам из фидов застройщиков (ЖК с фидом: <b id="flatN">…</b>). Пока выбран фильтр по квартире, ЖК без фида на карте не показываются.</p>' : '') +
  '<div class="fgrid">' + fields.map(fd => fieldHtml(fd, g)).join('') + '</div></section>').join('');
// Диапазоны по лотам: ввод «от — до»
const rngT = {};
$('dbody').addEventListener('input', e => { const r = e.target.dataset.r; if (!r) return;
  clearTimeout(rngT[r]); rngT[r] = setTimeout(() => { F.fr[r][+e.target.dataset.e] = num(e.target.value); apply(); }, 300); });
// Режим разработчика — видны и поля, для которых в выгрузке нет данных
fetch('/api/me', { credentials:'same-origin' }).then(r => r.ok ? r.json() : null).then(me => document.documentElement.classList.toggle('dev', me?.role === 'developer')).catch(() => {});

$('zoneSel').innerHTML = ZONES.map(([v, l]) => '<option value="' + esc(v) + '">' + esc(l) + '</option>').join('');
$('zoneSel').onchange = () => { F.zone = $('zoneSel').value; apply(); };
for (const id of ['roomChips', 'roomChips2']) chips($(id), GROUPS.map(g => [g[0], g[1]]), () => F.rooms);
for (const id of ['typeSeg', 'typeSeg2']) seg($(id), TYPES, () => F.type, v => F.type = v);
const sl = $('srokList');
sl.innerHTML = SROK.map(([v, l]) => '<button type="button" class="opt one" data-v="' + v + '"><b></b><span>' + l + '</span></button>').join('');
sl.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; F.srok = b.dataset.v; apply(); closePops(); });
sl._sync = () => sl.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === F.srok))); syncers.push(sl);
const pp = $('pricePresets');
pp.innerHTML = PRESETS.map(p => '<button type="button" class="chip" data-v="' + p[0] + '">' + p[1] + '</button>').join('');
pp.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const p = PRESETS.find(x => x[0] === b.dataset.v);
  const same = F.pmin === p[2] && F.pmax === p[3]; F.pmin = same ? null : p[2]; F.pmax = same ? null : p[3]; apply(); });
pp._sync = () => pp.querySelectorAll('button').forEach(b => { const p = PRESETS.find(x => x[0] === b.dataset.v); b.setAttribute('aria-pressed', String(F.pmin === p[2] && F.pmax === p[3])); }); syncers.push(pp);
const num = v => { const x = parseFloat(String(v).replace(',', '.').replace(/\s/g, '')); return isFinite(x) && x >= 0 ? x : null; };
for (const [key, ids] of [['pmin', ['pmin', 'pmin2']], ['pmax', ['pmax', 'pmax2']]]){
  for (const id of ids){ let t; $(id).addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { F[key] = num($(id).value); apply(); }, 300); }); }
}
let qt; $('q').addEventListener('input', () => { clearTimeout(qt); qt = setTimeout(() => { F.q = $('q').value.trim().toLowerCase().replace(/ё/g, 'е'); apply(); }, 200); });
$('showFee').checked = showFee;
$('showFee').onchange = () => { showFee = $('showFee').checked; store.set('showFee', showFee ? '1' : '0'); if (selected) select(selected); };
// Переключатели «Есть» (ПВ от застройщика, видовые квартиры)
$('dbody').addEventListener('change', e => { const k = e.target.dataset.t; if (!k) return; F[k].clear(); if (e.target.checked) F[k].add('yes'); apply(); });

/* Выпадающий список поля — одно окно на всю страницу (того же вида, что и окна верхней панели) */
const ddPop = Object.assign(document.createElement('div'), { className:'pop dd-pop', hidden:true, id:'ddPop' });
ddPop.setAttribute('role', 'listbox');
document.body.append(ddPop);
let ddKey = null, ddBtn = null;
function ddSummary(k){
  // Подписи — без пересчёта вариантов (у полей без своего списка подпись = значение)
  const sel = model(k).sel(), lab = new Map(SPECIAL[k] ? SPECIAL[k].opts() : FLAT_FACETS[k] ? FLAT_FACETS[k].opts : FACET[k].opts || []);
  return sel.length ? (lab.get(sel[0]) || sel[0]) + (sel.length > 1 ? ' +' + (sel.length - 1) : '') : 'Не важно';
}
function ddDraw(){
  const m = model(ddKey), c = m.counts(), sel = new Set(m.sel()), q = (ddPop.querySelector('input')?.value || '').trim().toLowerCase();
  const list = m.opts().filter(([, l]) => !q || l.toLowerCase().includes(q));
  ddPop.querySelector('.ol').innerHTML = list.map(([v, l]) => { const n = c.get(v) || 0;
    return '<button type="button" class="opt' + (m.one ? ' one' : '') + (n ? '' : ' zero') + '" data-v="' + esc(v) + '" aria-pressed="' + sel.has(v) + '"><b></b><span>' + esc(l) + '</span><i>' + n + '</i></button>'; }).join('')
    || '<div class="note">Ничего не найдено</div>';
}
function ddPlace(){
  const r = ddBtn.getBoundingClientRect(), h = ddPop.offsetHeight, below = innerHeight - r.bottom - 8;
  ddPop.style.width = Math.max(r.width, 240) + 'px';
  ddPop.style.left = Math.min(r.left, innerWidth - Math.max(r.width, 240) - 8) + 'px';
  ddPop.style.top = (below >= h || below > r.top ? r.bottom + 6 : r.top - h - 6) + 'px';
}
function ddOpen(btn){
  const k = btn.dataset.f;
  if (ddKey === k && isOpen(ddPop)) return ddClose();
  ddClose(); ddKey = k; ddBtn = btn; btn.setAttribute('aria-expanded', 'true');
  const m = model(k);
  ddPop.innerHTML = (m.search || m.opts().length > 12 ? '<input type="search" class="dd-q" placeholder="Найти" aria-label="Найти">' : '') + '<div class="ol"></div>';
  ddDraw(); showEl(ddPop); ddPlace();
  ddPop.querySelector('input')?.focus();
}
function ddClose(){ if (!ddKey) return; ddBtn.setAttribute('aria-expanded', 'false'); ddKey = null; hideEl(ddPop); }
ddPop.addEventListener('input', ddDraw);
ddPop.addEventListener('click', e => {
  e.stopPropagation();
  const b = e.target.closest('.opt'); if (!b) return;
  const m = model(ddKey); m.toggle(b.dataset.v); apply();
  if (m.one) ddClose(); else ddDraw();
});
$('dbody').addEventListener('click', e => { const b = e.target.closest('.dd[data-f]'); if (b){ e.stopPropagation(); ddOpen(b); } });
$('dbody').addEventListener('scroll', ddClose, { passive:true });
document.addEventListener('click', ddClose);
// Поля окна — вид выбранного и число ЖК у переключателей (пересчёт при каждом изменении — так подтягиваются связи)
const dbSync = { _sync(){
  if ($('drawer').hidden) return;
  document.querySelectorAll('#dbody .dd[data-f]').forEach(b => { b.querySelector('.v').textContent = ddSummary(b.dataset.f); b.classList.toggle('on', model(b.dataset.f).sel().length > 0); });
  document.querySelectorAll('#dbody [data-t]').forEach(i => { i.checked = F[i.dataset.t].size > 0; });
  document.querySelectorAll('#dbody [data-n]').forEach(el => { const k = el.dataset.n; el.textContent = ITEMS.filter(it => match(it, k) && FACET[k].vals(it).length).length + ' ЖК'; });
  $('applyDrawer').textContent = 'Показать ' + filtered.length + ' ЖК';
} };
syncers.push(dbSync);

function syncControls(){
  syncers.forEach(el => el._sync && el._sync());
  $('zoneSel').value = F.zone;
  for (const [key, ids] of [['pmin', ['pmin', 'pmin2']], ['pmax', ['pmax', 'pmax2']]])
    for (const id of ids) if (document.activeElement !== $(id)) $(id).value = F[key] === null ? '' : String(F[key]).replace('.', ',');
  document.querySelectorAll('#dbody [data-r]').forEach(i => { if (document.activeElement !== i){ const v = F.fr[i.dataset.r][+i.dataset.e]; i.value = v === null ? '' : String(v).replace('.', ','); } });
}
function resetAll(){
  Object.assign(F, { q:'', zone:'all', pmin:null, pmax:null, srok:'any', type:'all' });
  for (const k of FSETS) F[k].clear();
  for (const k of FLAT_RANGES) F.fr[k] = [null, null];
  $('q').value = ''; apply();
}
$('reset2').onclick = resetAll;
$('sort').value = sortBy; $('sort').onchange = () => { sortBy = $('sort').value; store.set('sort', sortBy); shown = 60; renderList(); };
$('inview').onchange = () => { shown = 60; renderList(); renderCounts(); };

/* popovers */
const POPS = [['fbRooms', 'popRooms'], ['fbPrice', 'popPrice'], ['fbSrok', 'popSrok']];
function closePops(){ for (const [b, p] of POPS){ hideEl($(p)); $(b).setAttribute('aria-expanded', 'false'); } }
for (const [b, p] of POPS){
  $(b).addEventListener('click', e => {
    const open = !isOpen($(p)); closePops();
    if (open){ const sb = $('sbar').getBoundingClientRect(), br = $(b).getBoundingClientRect();
      $(p).style.left = Math.max(0, Math.min(br.left - sb.left, sb.width - 340)) + 'px';
      showEl($(p)); $(b).setAttribute('aria-expanded', 'true'); }
    e.stopPropagation();
  });
  $(p).addEventListener('click', e => e.stopPropagation());
}
document.addEventListener('click', closePops);

/* list panel & modes */
function openList(ann){ annMode = !!ann; shown = 60; setSideOpen(true); renderList(); renderCounts(); }
$('listBtn').onclick = () => { if (!isOpen($('side'))) openList(false); else setSideOpen(false); };
$('sideX').onclick = () => { setSideOpen(false); if (annMode){ annMode = false; renderCounts(); } };
$('modeSale').onclick = () => { show.sale = !show.sale; apply(); };
$('modeHot').onclick = () => { show.hot = !show.hot; apply(); };
$('modeAnn').onclick = () => { show.ann = !show.ann; annVis(); renderCounts(); };
const listEl = $('list');
listEl.addEventListener('click', e => { const el = e.target.closest('.it'); if (el) select(BYID.get(+el.dataset.i), true); });
listEl.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('it')) { e.preventDefault(); e.target.click(); } });
listEl.addEventListener('mouseover', e => { const el = e.target.closest('.it'); if (el) hlMarker(+el.dataset.i, true); });
listEl.addEventListener('mouseout', e => { const el = e.target.closest('.it'); if (el) hlMarker(+el.dataset.i, false); });

/* drawer */
function openDrawer(){ closePops(); showEl($('drawer')); showEl($('scrim')); syncControls(); }
function closeDrawer(){ ddClose(); hideEl($('drawer')); hideEl($('scrim')); }
$('openDrawer').onclick = e => { e.stopPropagation(); openDrawer(); };
$('closeDrawer').onclick = closeDrawer; $('scrim').onclick = closeDrawer; $('applyDrawer').onclick = closeDrawer;
// Открытое окно (правка ЖК, список правок, вопрос) закрывается своим Esc — слой под ним не трогаем
document.addEventListener('keydown', e => { if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return; if (ddKey) ddClose(); else if (!$('page').hidden) closePage(); else if (!$('drawer').hidden) closeDrawer(); else if (POPS.some(([, p]) => !$(p).hidden)) closePops(); else closeCard(); });
map.on('click', () => { closeCard(); closePops(); });
// «Назад» для оболочки (свайп от края, логотип): снимает один слой тем же путём, что Esc — каждый слой закрывает себя сам.
// true — что-то закрылось; false — уже голая карта (тогда оболочка идёт назад по своей истории).
window.kartaBack = () => {
  const mo = new MutationObserver(() => {});
  mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'class', 'style'] });
  (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  const changed = mo.takeRecords().length > 0; mo.disconnect();
  return changed;
};
window.kartaHome = () => { for (let i = 0; i < 10 && window.kartaBack(); i++); };
// Открыть страницу ЖК по номеру (поиск на главной → karta/index.js); false — такого ЖК нет
window.kartaOpen = (id) => { const it = BYID.get(id); if (!it) return false; window.kartaHome(); select(it); openPage(it); return true; };
document.querySelector('.top .logo')?.addEventListener('click', () => window.kartaHome());

apply();
