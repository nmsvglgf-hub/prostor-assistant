// Сайты застройщиков для карты новостроек: адреса ЖК и правила разбора — всё здесь, в одном месте.
// Сборщик (загрузка, сохранение фото, откат на прежние данные) — karta-photos.js.
// Порядок предпочтения: открытое API → JSON, который сайт сам кладёт в страницу (Nuxt __NUXT_DATA__, Next __NEXT_DATA__,
// schema.org ld+json) → ссылки на фото в HTML. Сайты за защитой от ботов (Самолёт, ПИК, ФСК, ДСК-1, Страна, MR, ЛСР —
// Qrator/403) здесь не перечислены: их не обходим, у таких ЖК остаются данные TrendAgent.
// Правило разбора возвращает сырые поля { src, photos, about, facts, feats, rooms }; чистит и ограничивает их сборщик.

// ——— Общие помощники разбора ———

/** Nuxt 3: __NUXT_DATA__ — плоский массив devalue (значения ссылаются на номера). Разворачиваем без eval. */
export function unflatten(arr) {
  const memo = new Map();
  const h = (i) => {
    if (typeof i !== 'number' || i < 0) return i === -1 ? undefined : null;
    if (memo.has(i)) return memo.get(i);
    const v = arr[i];
    if (v === null || typeof v !== 'object') { memo.set(i, v); return v; }
    if (Array.isArray(v)) {
      if (typeof v[0] === 'string') { // особые значения: ['Date', …], ['Set', …], ['Reactive', номер] …
        const t = v[0];
        if (t === 'Date') return v[1];
        if (t === 'Set') { const o = []; memo.set(i, o); for (const x of v.slice(1)) o.push(h(x)); return o; }
        if (t === 'Map' || t === 'null') { const o = {}; memo.set(i, o); for (let k = 1; k < v.length; k += 2) o[t === 'Map' ? h(v[k]) : v[k]] = h(v[k + 1]); return o; }
        if (t === 'RegExp' || t === 'BigInt') return null;
        return h(v[1]); // Reactive, ShallowReactive, Ref, ShallowRef, NuxtError…
      }
      const o = []; memo.set(i, o); for (const x of v) o.push(h(x)); return o;
    }
    const o = {}; memo.set(i, o); for (const [k, x] of Object.entries(v)) o[k] = h(x); return o;
  };
  return h(0);
}
export function nuxtData(html) {
  const m = /<script[^>]*id="__NUXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(html);
  return m ? unflatten(JSON.parse(m[1])) : null;
}
export function nextData(html) {
  const m = /<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(html);
  return m ? JSON.parse(m[1]) : null;
}
/** schema.org в странице: все объекты ld+json (с раскрытым @graph). Битый блок пропускается. */
export function ldJson(html) {
  const out = [];
  for (const m of String(html).matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g)) {
    try { const v = JSON.parse(m[1]); for (const x of [].concat(v)) out.push(...(x && x['@graph'] ? x['@graph'] : [x])); } catch { /* чужая разметка — пропускаем */ }
  }
  return out;
}
const isType = (o, t) => [].concat(o && o['@type']).includes(t);
/** Next.js (app router): данные страницы — строки self.__next_f.push([1,"…"]), склеенные по порядку. */
export function rscText(html) {
  let s = '';
  for (const m of String(html).matchAll(/self\.__next_f\.push\((\[[\s\S]*?\])\)<\/script>/g)) { try { const a = JSON.parse(m[1]); if (typeof a[1] === 'string') s += a[1]; } catch { /* не JSON — пропускаем */ } }
  return s;
}
/** JSON-объект, который начинается в тексте с позиции i (скобки считаются с учётом строк). */
export function objectAt(text, i) {
  let depth = 0, str = false;
  for (let k = i; k < text.length; k++) {
    const ch = text[k];
    if (str) { if (ch === '\\') k++; else if (ch === '"') str = false; continue; }
    if (ch === '"') str = true; else if (ch === '{') depth++; else if (ch === '}' && --depth === 0) return JSON.parse(text.slice(i, k + 1));
  }
  return null;
}
const meta = (html, n) => (new RegExp('<meta[^>]+(?:name|property)="' + n + '"[^>]+content="([^"]*)"', 'i').exec(html) || [])[1];
const uniq = (a) => [...new Set(a.filter(Boolean))];
const area = (a, b) => (a && b ? (a + '–' + b + ' м²').replace(/\./g, ',') : '');
const rub = (v) => (v > 0 ? 'от ' + (v / 1e6).toFixed(1).replace('.', ',') + ' млн ₽' : '');
const find = (o, re) => o && Object.entries(o).find(([k]) => re.test(k))?.[1];

// ——— Брусника (только фото для ЖК с фидом) ———
// Путь как у самой страницы ЖК (moskva.brusnika.ru/projects/<slug>/): в странице — номер верхнего блока (#comp-d-tile,
// главные виды) и номер галереи (.js-scroll-section-new); /api/blocks/<номер>/ — виды, /api/scroll-lists/<номер>/ →
// /api/blocks/?ids=… — разделы галереи со слайдами. Фильтр /api/blocks/?complex= сайт молча не применяет — им не пользуемся.
// Берём проект, двор, лобби, общественные пространства; район, инфраструктуру, коммерцию, управление — нет.
export const BRUSNIKA_SITE = 'https://moskva.brusnika.ru/';
const BR_CDN = 'https://cdn.brusnika.ru/media/';
// id ЖК на карте → адрес ЖК на сайте Брусники (те же, что в brusnika/tools/update.py)
export const BRUSNIKA = { 23: 'mons', 26: 'gertzena', 42: 'dom-a', 99: 'metronom', 126: 'izdanie', 347: 'perviy', 360: 'belata', 403: 'rublevskie-dvory' };
const BR_SKIP = /район|инфраструкт|коммерч|управлен|образоват|школ|детск|сад/i;
const PHOTO_MAX = 30;

/** Номера блоков из страницы ЖК: главные виды и галерея. */
export function pageIds(html) {
  const tile = /id="comp-d-tile"[^>]*data-block-id="(\d+)"/.exec(html), list = /js-scroll-section-new"[^>]*data-id="(\d+)"/.exec(html);
  return { tile: tile && +tile[1], list: list && +list[1] };
}
/** Фото ЖК по порядку: главные виды, затем слайды разделов галереи (кроме района и сервисов); без повторов и миниатюр. */
export function pickPhotos(tile, blocks) {
  const out = [], add = (u) => { if (typeof u === 'string' && u.startsWith(BR_CDN) && !u.startsWith(BR_CDN + 'CACHE/') && /\.(jpe?g|png|webp)$/i.test(u) && !out.includes(u)) out.push(u); };
  if (tile) for (const u of JSON.stringify(tile).match(/https:\/\/cdn\.brusnika\.ru\/media\/[^"]+/g) || []) add(u);
  for (const b of blocks) if (!BR_SKIP.test(String(b.name || b.title || ''))) for (const s of b.sliderelement_set || []) if (!s.video_link) add(s.image);
  return out.slice(0, PHOTO_MAX);
}
/** Страница ЖК новой вёрстки (фото прямо в HTML): главное фото и слайды галереи по порядку; превью других ЖК из меню — нет. */
export function pickFromHtml(html) {
  const s = String(html).replace(/&amp;/g, '&').replace(/\\u002F|\\\//g, '/');
  const out = [];
  for (const u of s.match(/https:\/\/cdn\.brusnika\.ru\/media\/(?:custom_complex_page\/hat_image|blocks\/gallery_block_slide)\/[^"'\s<>),]+?\.(?:jpe?g|png|webp)/gi) || []) if (!out.includes(u)) out.push(u);
  out.sort((a, b) => /hat_image/.test(b) - /hat_image/.test(a)); // главное фото — первым
  return out.slice(0, PHOTO_MAX);
}
export async function brusnikaPhotos(slug, c) {
  const html = await c.text(BRUSNIKA_SITE + 'projects/' + slug + '/');
  const ids = pageIds(html);
  if (!ids.list) return pickFromHtml(html); // новая вёрстка страницы
  const tile = ids.tile ? await c.json(BRUSNIKA_SITE + 'api/blocks/' + ids.tile + '/').catch(() => null) : null;
  const bid = ((await c.json(BRUSNIKA_SITE + 'api/scroll-lists/' + ids.list + '/')).blocks || []).map((b) => b.id).filter(Number.isInteger);
  const blocks = bid.length ? ((await c.json(BRUSNIKA_SITE + 'api/blocks/?' + bid.map((i) => 'ids=' + i).join('&') + '&limit=' + bid.length)).results || []) : [];
  return pickPhotos(tile, blocks);
}

// ——— ЖК без фида: данные с сайта застройщика ———
// ids: номер ЖК на карте (it.i) → адрес ЖК на сайте. parse — разбор ответа без сети (его проверяют тесты).

export const SITES = {
  a101: {
    name: 'А101', // a101.ru/projects/<slug>/ — Nuxt 3, data.getProjectPageData_<slug>.pageStartRes
    ids: { 133: 'buninskiye-kvartaly', 135: 'desnarechie', 137: 'dzen-kvartaly', 151: 'prokshino', 153: 'rodniye-kvartaly', 154: 'skandinaviya', 160: 'holm', 229: 'dom-na-zorge', 288: 'yujnie-sadi' },
    url: (s) => 'https://a101.ru/projects/' + s + '/',
    parse(html) {
      const p = find(nuxtData(html)?.data, /^getProjectPageData/)?.pageStartRes;
      if (!p) return null;
      return {
        photos: [p.image, ...(p.slide_set || []).map((x) => x.image)],
        feats: (p.project_info?.project_feature?.card_set || []).map((x) => [x.title, x.text]),
        facts: [['Адрес', p.address], ['Квартир в продаже', p.flat_count], ['Цена', rub(p.flat_min_price)]],
      };
    },
  },
  level: {
    name: 'Level Group', // открытое API level.ru/api/project/<slug>/ (тот же объект, что страница кладёт в data['project-<slug>'])
    ids: { 1: 'akademicheskaya', 12: 'baumanskaya', 25: 'vojkovskaya', 46: 'paveletskaya-city', 71: 'seligerskaya', 127: 'nizhegorodskaya', 176: 'michurinskiy', 184: 'southport', 261: 'savvinskaya-17', 262: 'savvinskaya-27', 268: 'zvenigorodskaya', 269: 'zvenigorodskaya-2', 328: 'lesnoy' },
    url: (s) => 'https://level.ru/api/project/' + encodeURIComponent(s) + '/',
    parse(text, slug) {
      const p = JSON.parse(text);
      if (!p || !p.slug) return null;
      const rooms = [['st', 'studio'], ['1', 'room_1'], ['2', 'room_2'], ['3', 'room_3'], ['4', 'room_4'], ['5', 'room_5']].map(([k, f]) => {
        const bs = (p.building_set || []).filter((b) => b[f + '__count'] > 0);
        const ps = bs.map((b) => b[f + '__min_price']).filter((v) => v > 0);
        return [k, ps.length ? Math.min(...ps) : null, bs.reduce((s, b) => s + b[f + '__count'], 0)];
      }).filter((r) => r[2] > 0);
      return {
        src: 'https://level.ru/projects/' + encodeURIComponent(slug) + '/',
        photos: (p.projectimage_set || []).map((x) => x.file_display),
        about: p.description || p.description_mobile,
        facts: [['Адрес', p.address], ['Класс', p.category_class_name], ['Сдача', p.completion],
          ...(p.commoninfo_set?.[0]?.commoninfoitem_set || []).map((x) => [x.text, x.value]), ['Площади', area(p.min_area, p.max_area)]],
        rooms,
      };
    },
  },
  ci: {
    name: 'Центр-Инвест', // ci.ru/projects/<slug> — Nuxt 3, data['project-<slug>']
    ids: { 86: 'festival-park', 211: 'will-towers', 238: 'titul-na-serebryanicheskoy', 241: 'titul-imperial' }, // 101, 134 — сданы, на сайте страниц нет
    url: (s) => 'https://ci.ru/projects/' + s,
    parse(html) {
      const p = find(nuxtData(html)?.data, /^project-/);
      if (!p) return null;
      return {
        photos: [...(p.top?.slider || []).map((x) => x.img), ...(p.gallery?.tabs || []).flatMap((t) => t.items || [])],
        about: p.about?.text,
        facts: [['Адрес', p.about?.place], ['Класс', p.top?.tag], ...(p.about?.facts || []).map((x) => [x.label, x.value])],
        feats: (p.advantages || []).map((x) => [x.title, x.text_short || x.text]),
      };
    },
  },
  osnova: {
    name: 'ГК Основа', // gk-osnova.ru/<slug> — Nuxt 3, vue-query: ['projects','storage',…] с benefit_project
    ids: { 75: 'red-7', 89: 'very-botsad', 111: 'gorbunova', 167: 'mikluho-maklaya', 181: 'evoizmaylovo', 195: 'evosokolniki', 228: 'fizteh', 231: 'sokolinaya-gora', 275: 'emotion', 285: 'nametkin-tower', 298: 'mirapolis', 396: 'malinovo' },
    url: (s) => 'https://gk-osnova.ru/' + s,
    parse(html) {
      const qs = nuxtData(html)?.state?.['$svue-query']?.queries || [];
      const s = qs.find((q) => q.queryKey?.[1] === 'storage' && q.state?.data?.benefit_project)?.state.data;
      if (!s) return null;
      const bp = s.benefit_project || {}, addr = (s.addresses?.addr_list || []).find((a) => a.addr_main);
      return {
        photos: [s.main_offer?.image, ...(bp.slides || []).map((x) => x.presentation_file)].map((v) => (typeof v === 'string' ? v : v?.source)), // файл — объект { source, … }
        about: [bp.description, meta(html, 'description')].filter(Boolean).join(' '),
        feats: (bp.slides || []).map((x) => [x.name, x.description]),
        facts: [['Адрес', addr?.addr_location]],
      };
    },
  },
  etalon: {
    name: 'ГК Эталон', // etalongroup.ru/msk/object/<slug>/ — Nuxt 3, vue-query 'construction-object-unified'
    ids: { 21: 'dom-biom', 48: 'nagatino-i-land', 51: 'shagal', 61: 'voxhall', 91: '135', 453: 'desyatka' }, // на сайте переименованы: Соколинн Парк → «Дом Биом», Мариин Парк → «135»
    url: (s) => 'https://etalongroup.ru/msk/object/' + s + '/',
    parse(html) {
      const qs = nuxtData(html)?.state?.['$svue-query']?.queries || [];
      const d = qs.find((q) => q.queryKey?.[0] === 'construction-object-unified')?.state?.data?.data;
      const o = d?.objectDetail; if (!o) return null;
      const b = d.objectBlockDataList || {}, ready = b.objectReady || {};
      return {
        photos: [...(b.slider || []).map((x) => x.image), ...(b.feature || []).flatMap((f) => [f.image, ...(f.slideList || [])])],
        about: o.description,
        feats: (b.feature || []).map((f) => [f.title, f.detailDescription]),
        facts: [['Адрес', o.address], ['Цена', rub(o.minPrice)], ['Площади', area(o.minArea, o.maxArea)],
          ['Сдача', [ready.readyDiagramData?.diagramText, ready.notReadyDiagramData?.diagramText].filter(Boolean).join('; ')]],
      };
    },
  },
  forma: {
    name: 'FORMA', // forma.ru/market/projects/<slug> — Next.js __NEXT_DATA__ (props.pageProps)
    ids: { 8: 'soul', 50: 'pave', 80: 'indivo', 170: 'tatum', 178: 'nativ', 185: 'portland', 287: 'moments' },
    url: (s) => 'https://forma.ru/market/projects/' + s,
    parse(html) {
      const pp = nextData(html)?.props?.pageProps, a = pp?.aboutProjectShort;
      if (!a) return null;
      const pub = (dir, f) => (f ? 'https://forma.ru/public/' + dir + '/' + f : '');
      const paras = (s) => String(s || '').split(/<\/p>/i).map((x) => x.replace(/<[^>]+>/g, ' ').trim()).filter(Boolean);
      const keys = [...new Set((pp.bulkInfo || []).map((b) => b.isBuiltText).filter(Boolean))];
      return {
        photos: [...(pp.projectImages || []).filter((x) => x.url === 'desktop').map((x) => pub('promo_cards', x.img)), pub('projects', a.image_2), ...(pp.contactsData?.sliderImages || [])],
        about: a.about_project_full || a.about_project_short,
        feats: (pp.aboutUniqueCards || []).map((x) => paras(x.title)).filter((p) => p.length).map((p) => [p[0], p.slice(1).join(' ')]),
        facts: [['Сдача', keys.join('; ')], ['Корпусов в продаже', (pp.bulkInfo || []).length || '']],
        rooms: (pp.projectRoomsRes?.rooms || []).map((r) => [r.rooms === 'studio' ? 'st' : String(r.rooms), r.price?.min, r.total, r.area?.min, r.area?.max]),
      };
    },
  },
  granel: {
    name: 'Гранель', // granelle.ru/objects/<slug>/ — schema.org ApartmentComplex в ld+json; фото — ссылки хранилища в HTML
    ids: { 40: 'danilovskij-ot-granel', 64: 'mypriority-paveletskaya', 68: 'triniti', 117: 'beluck-kolomenskoe', 128: 'mypriority-nizhegorodskaya', 270: 'mypriority-mnevniki', 292: 'mypriority-dubrovka', 299: 'granel-alekseevskaya-rosha', 300: 'pehra', 324: 'anikeevskij', 325: 'ilinoys', 344: 'zhivopisnyj', 372: 'mytishi', 391: 'prityazhenie-city' },
    url: (s) => 'https://granelle.ru/objects/' + s + '/',
    parse(html) {
      const c = ldJson(html).find((x) => isType(x, 'ApartmentComplex'));
      if (!c) return null;
      const s = String(html).replace(/\\u002F/g, '/');
      const extra = s.match(/https:\/\/storage\.yandexcloud\.net\/granelleprod\/(?:media\/)?projects_content\/(?:banner_block\/images|comfort_features\/image)\/[^"'\s\\<>()]+?\.(?:jpe?g|png|webp)/gi) || [];
      return {
        photos: [...[].concat(c.image || []), ...extra],
        about: c.description,
        facts: [['Адрес', c.address?.streetAddress], ['Цена', rub(c.offers?.lowPrice)], ['Квартир в продаже', c.offers?.offerCount],
          ...[].concat(c.additionalProperty || []).map((x) => [x.name, x.value])],
      };
    },
  },
  akvilon: {
    name: 'Группа Аквилон', // msk.group-akvilon.ru/project/<slug>/ — Nuxt 2 (данные — код, не JSON): берём только фото из HTML
    // Слайды галереи проекта — data-background с …/media/CACHE/images/project/images/; остальные картинки страницы — планировки
    ids: { 45: 'lot-ot-akvilon', 81: 'neksus-ot-akvilon', 124: 'akvilon-bisajd-20', 174: 'akvilon-signal', 175: 'akvilon-signal', 279: 'indi-tauerz-ot-akvilon' },
    url: (s) => 'https://msk.group-akvilon.ru/project/' + s + '/',
    parse(html) {
      const photos = [...String(html).matchAll(/data-background="(https:\/\/storage\.yandexcloud\.net\/akvilon-media\/media\/CACHE\/images\/project\/images\/[^"]+?\.(?:jpe?g|png|webp))"/gi)].map((m) => m[1]);
      return photos.length ? { photos } : null; // описание в meta — рекламный шаблон, не берём
    },
  },
  kortros: {
    name: 'Кортрос', // открытое GraphQL API api.kortros.ru: extendedProject(code); фото — /files/catalog/<id>/<имя файла>
    ids: { 90: 'tate', 169: 'secretgarden', 172: 'ilove', 186: 'ultima', 197: 'headliner', 402: 'perhushkovo' },
    url: () => 'https://api.kortros.ru/graphql',
    body: (code) => JSON.stringify({ query: '{extendedProject(code:' + JSON.stringify(code) + '){name site characteristics{description location timeToMetro} mainImage{id fileName} projectCommonPrices{byRooms{cost count roomCount square}} buildings{deliveryPeriod countFree} gallery{galleries{images{id fileName}}}}}' }),
    parse(text) {
      const p = JSON.parse(text)?.data?.extendedProject;
      if (!p) return null;
      const img = (m) => (m && Number.isInteger(m.id) && m.fileName ? 'https://api.kortros.ru/files/catalog/' + m.id + '/' + encodeURIComponent(m.fileName) : '');
      const years = [...new Set((p.buildings || []).filter((b) => b.countFree > 0).map((b) => String(b.deliveryPeriod || '').slice(-4)).filter(Boolean))].sort();
      return {
        src: /^https:\/\/kortros\.ru\//.test(p.site || '') ? p.site : '',
        photos: [img(p.mainImage), ...(p.gallery?.galleries || []).flatMap((g) => (g.images || []).map(img))],
        about: p.characteristics?.description,
        facts: [['Район', p.characteristics?.location], ['До метро', p.characteristics?.timeToMetro], ['Сдача корпусов в продаже', years.join(', ')]],
        rooms: (p.projectCommonPrices?.byRooms || []).map((r) => [r.roomCount === 0 ? 'st' : String(r.roomCount), r.cost, r.count, r.square]),
      };
    },
  },
  sminex: {
    name: 'Sminex', // одна страница портфолио (Next.js, данные в self.__next_f): объект проекта { name, description, photos, url, map }
    ids: { 15: 'Фон Дессин', 35: 'Foriver', 203: 'Life Time', 204: 'Тишинский бульвар', 243: 'Палашёвский 11', 244: 'Ильинка 3/8', 257: 'Обыденский №1', 258: 'Фрунзенский', 295: 'Лаврушинский' },
    url: () => 'https://www.sminex.com/portfolio-proyectov',
    parse(html, name) {
      const t = rscText(html), i = t.indexOf('{"name":' + JSON.stringify(name) + ',"description"');
      const p = i >= 0 && objectAt(t, i);
      if (!p) return null;
      return {
        src: /^\/[\w-]+$/.test(p.url || '') ? 'https://www.sminex.com' + p.url : '',
        photos: [...(p.photos || []).map((x) => x.src), p.map?.imagePath],
        about: p.description,
        facts: [['Адрес', p.map?.address], ['Формат', p.map?.signature], ['Статус', p.statusText || p.status]],
      };
    },
  },
};

// ── Квартиры с сайтов: открытые списки квартир (JSON API). ───────────────────────────────────────────────
// list(c, slug) → сырые квартиры ЖК (c.json / c.text — загрузка, c.memo — один раз за запуск);
// flat(x) → квартира в виде фида (поля — как в karta-sync.js) + адреса картинок на сайте: plan — планировка, plan2 — с мебелью,
// pos — на этаже, view — вид из окна; vw — вид из окон словами. Картинки не скачиваются: показываются с сайта застройщика.
const Q = ['I', 'II', 'III', 'IV'];
const quarter = (q, y) => (+q >= 1 && +q <= 4 && +y > 2000 ? Q[q - 1] + ' кв. ' + y : '');
const pos = (v) => { const x = typeof v === 'string' ? parseFloat(v) : v; return Number.isFinite(x) && x > 0 ? x : null; };
const roomOf = (k, studio, euro) => (studio || k === 0 ? 'st' : !(k > 0) ? null : euro && k <= 4 ? k + 'e' : String(Math.min(k, 5)));
const words = (list, dict) => [...new Set((list || []).map((v) => dict[v]).filter(Boolean))].join(', ');
const disc = (p, p0) => (pos(p0) && pos(p) && p0 > p ? p0 : null);
// Страницы DRF-API: { results, next }. Адрес следующей — только на том же сайте и по https.
async function pages(c, url, max = 80) {
  const host = new URL(url).host, out = [];
  for (let i = 0; url && i < max; i++) {
    const d = await c.json(url);
    if (!Array.isArray(d?.results)) throw new Error('в ответе нет списка квартир — API поменялось?');
    out.push(...d.results);
    let next = null;
    try { const u = new URL(d.next, url); if (u.host === host) { u.protocol = 'https:'; next = u.href; } } catch (e) {} // next бывает относительным и с http://
    url = next;
  }
  return out;
}
const A101_VIEW = { view_apartment_water: 'на воду', view_apartment_forest_park: 'на парк', view_apartment_boulevard: 'на бульвар', view_apartment_courtyard: 'во двор' };
const GR_VIEW = { courtyard: 'во двор', street: 'на улицу', park: 'на парк', forest: 'на лес', water: 'на воду', river: 'на реку', city: 'на город', panorama: 'панорамный' };
const SIDES = { north: 'север', south: 'юг', east: 'восток', west: 'запад', northeast: 'северо-восток', northwest: 'северо-запад', southeast: 'юго-восток', southwest: 'юго-запад' };
const KORT_FIN = { withoutfinishing: 'без отделки', whitebox: 'предчистовая', finishing: 'чистовая', withfinishing: 'чистовая' };

export const FLATS = {
  a101: {
    list: (c, slug) => pages(c, 'https://a101.ru/api/flats/?limit=100&project=' + encodeURIComponent(slug)),
    flat: (x) => ({
      id: x.id, b: x.building || x.building_number, sec: x.section_number, no: x.number, fl: +x.floor, fls: x.max_floor,
      r: roomOf(x.room, x.studio, x.euro), a: x.area, p: pos(x.actual_price) || x.price, p0: disc(x.actual_price || x.price, x.price), ppm: x.actual_ppm || x.ppm,
      ch: x.ceiling_height, d: x.whitebox ? 'предчистовая' : '', done: !!x.building_realized,
      q: String(x.building_stage_rve_date || '').replace(/^([1-4]) кв\./, (m, k) => Q[k - 1] + ' кв.'),
      bal: [x.has_balcony && 'балкон', x.has_terrace && 'терраса'].filter(Boolean).join(', '), lot: x.article,
      vw: Object.entries(A101_VIEW).filter(([k]) => x[k]).map(([, v]) => v).join(', '),
      feat: [x.sale_value > 0 && 'скидка ' + x.sale_value + '%', x.master_bedroom && 'мастер-спальня', x.two_bathrooms && 'два санузла', x.has_dressing_room && 'гардеробная'].filter(Boolean),
      plan: x.big_layout_png || x.big_layout_jpg, plan2: x.furniture_layout_png, pos: x.floor_plan_png, view: x.window_view?.image,
    }),
  },
  granel: {
    list: (c, slug) => pages(c, 'https://granelle.ru/api/flats/?limit=500&project=' + encodeURIComponent(slug)),
    flat: (x) => ({
      id: x.id, b: x.building, sec: x.section, no: x.number, fl: x.floor, fls: x.floor_count,
      r: roomOf(x.rooms, x.rooms === 0, x.euro), a: x.area, p: pos(x.current_price) || x.price, p0: disc(pos(x.current_price) || x.price, x.price), ppm: x.price_per_meter,
      ch: x.ceiling_height, d: x.finish_type === 'finish' ? 'чистовая' : x.finish_type === 'without_finish' ? 'без отделки' : '',
      done: !!x.commissioned, q: quarter(x.completion_quarter, x.completion_year), lot: String(x.article || '').trim(),
      bal: (x.balconies || []).length ? 'балкон' : '',
      vw: [words(x.window_views, GR_VIEW), words(x.cardinal_directions, SIDES)].filter(Boolean).join('; стороны: '),
      plan: x.plan_png || x.plan, pos: x.floor_plan,
    }),
  },
  akvilon: {
    // фильтра по ЖК у API нет — весь список (≈40 страниц по 30) один раз за запуск, дальше выборка по slug
    // «Аквилон Сигнал» и «Апарт-отель Сигнал» на сайте — один проект: квартиры и апартаменты делятся по is_apartments
    ids: { ...SITES.akvilon.ids, 174: 'akvilon-signal:flats', 175: 'akvilon-signal:apart' },
    list: async (c, id) => {
      const [slug, kind] = id.split(':');
      return (await c.memo('akvilon-flats', () => pages(c, 'https://msk.group-akvilon.ru/api/flats/')))
        .filter((x) => x.project_slug === slug && (!kind || !!x.is_apartments === (kind === 'apart')));
    },
    flat: (x) => ({
      id: x.id, b: x.building_number, sec: x.entrance_number, no: x.number, fl: x.floor, fls: x.max_building_floor || x.total_floors,
      r: roomOf(x.rooms, x.rooms === 0, x.euro), a: pos(x.area), p: x.price, p0: disc(x.price, x.original_price),
      done: x.current_level >= 100, q: quarter(x.completion_quarter, x.completion_year), d: x.has_furnish ? 'чистовая' : '',
      plan: x.plan_display || x.plan_png, plan2: x.plan_furn_display,
    }),
  },
  kortros: {
    list: async (c, slug) => {
      const q = '{kortrosFlats(filter:{project:' + JSON.stringify(slug) + ',limit:3000,active:true}){flats{guid number square totalCost costPerMeter floorNumber sectionNumber realBuildingNum roomCount isStudio ceilingHeight typicalFinishingType plan plan3d windowViewRender readyQuarter readyYear keyIssuance}}}';
      const d = JSON.parse(await c.text('https://api.kortros.ru/graphql', { method: 'POST', body: JSON.stringify({ query: q }), headers: { 'Content-Type': 'application/json' } }));
      const list = d?.data?.kortrosFlats?.flats;
      if (!Array.isArray(list)) throw new Error('в ответе нет списка квартир — API поменялось?');
      return list;
    },
    flat: (x) => ({
      id: x.guid, b: x.realBuildingNum, sec: x.sectionNumber, no: x.number, fl: x.floorNumber,
      r: roomOf(x.roomCount, x.isStudio), a: x.square, p: x.totalCost, ppm: x.costPerMeter, ch: pos(x.ceilingHeight),
      d: KORT_FIN[x.typicalFinishingType] || '', done: !!x.keyIssuance, q: quarter(x.readyQuarter, x.readyYear),
      plan: x.plan, plan2: x.plan3d, view: x.windowViewRender,
    }),
  },
};

// Волна 1, квартиры (исследование — side-session-notes/research-flats-wave1.md). В списках есть брони — их не показываем.
const SIDE_RU = { north: 'север', south: 'юг', east: 'восток', west: 'запад' };
const LEVEL_FIN = { 0: 'без отделки', 1: 'чистовая', 2: 'предчистовая' };
const post = async (c, url, body) => JSON.parse(await c.text(url, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }));
const attrs = (list) => Object.fromEntries((list || []).map((a) => [a.name, a.value]));
const FORMA_FIN = { unfinished: 'без отделки', whiteBox: 'предчистовая' };
Object.assign(FLATS, {
  level: {
    // фильтр квартир — короткий slug проекта (short_slug в level.ru/api/project/<slug>/)
    ids: { 1: 'akadem', 12: 'bauman', 25: 'vojkov', 46: 'pav_city', 71: 'selig', 127: 'nizheg', 176: 'michur', 184: 'southport', 261: 'sav17', 262: 'sav27', 268: 'zvenig', 269: 'zvenig2', 328: 'les' },
    list: (c, short) => pages(c, 'https://level.ru/api/filter/?limit=500&project=' + encodeURIComponent(short)),
    flat: (x) => (x.status !== 1 ? null : {
      id: x.pk, b: x.building_number, sec: x.section_title, no: x.number, fl: x.floor, fls: x.floors_section_total || x.floors_total,
      r: roomOf(x.room, x.room === 0), a: x.area, p: x.price, p0: disc(x.price, x.old_price), ppm: x.ppm, ch: pos(x.ceilingheight),
      d: LEVEL_FIN[x.renovation] || '', done: !!x.house_handed, q: quarter(x.completion_quarter, x.completion_year),
      bal: [x.balcony && 'балкон', x.has_lodge && 'лоджия'].filter(Boolean).join(', '),
      vw: Object.keys(SIDE_RU).filter((k) => x[k]).map((k) => SIDE_RU[k]).join(', '),
      feat: [x.discount > 0 && !x.discount_is_sum && 'скидка ' + x.discount + '%', x.has_master_bedroom && 'мастер-спальня', x.has_dressing_room && 'гардеробная', x.has_laundry_room && 'постирочная', x.is_apartment && 'апартаменты'].filter(Boolean),
      url: x.url ? 'https://level.ru' + x.url : '', plan: x.plan, plan2: x.plan_3d_visualization, pos: x.floor_plan,
    }),
  },
  forma: {
    ids: { 8: 1246, 50: 2168, 80: 2192, 170: 2235, 178: 2127, 185: 1420, 287: 1457 }, // id проекта в каталоге (block.id)
    list: async (c, id) => {
      const d = await c.memo('forma-flats', () => post(c, 'https://manager.forma.ru/api/v2/marketplace', { page: 1, limit: 5000 }));
      if (!Array.isArray(d?.flats)) throw new Error('в ответе нет списка квартир — API поменялось?');
      return d.flats.filter((x) => x.block?.id === id);
    },
    // rooms — число спален: квартиры у FORMA евроформата
    flat: (x) => (x.status !== 'free' ? null : {
      id: x.id, b: x.bulk?.number, sec: x.section?.number, no: x.number, fl: x.floor, fls: x.section?.floorsCount,
      r: roomOf(x.rooms === 'studio' ? 0 : +x.rooms + 1, x.rooms === 'studio', true) /* 1 спальня = евро-двушка */, a: x.area, p: x.currentPrice, p0: disc(x.currentPrice, x.base_price),
      ppm: x.mainBenefit?.priceMeter || null, ch: pos(x.ceilingHeight), d: FORMA_FIN[x.finish?.name] || (/дизайн/i.test(x.finishing || '') ? 'чистовая' : ''),
      done: x.bulk?.building_status === 1, q: quarter(x.bulk?.settlement_quarter, x.bulk?.settlement_year),
      vw: (x.views || []).map((v) => v?.name).filter(Boolean).join(', '), lot: x.name, url: 'https://forma.ru/market/flat/' + x.id,
      plan: x.plans?.dimensionPlan, plan2: x.plans?.furniturePlan || x.layout?.flat_plan_png, pos: String(x.plans?.floorPlanSVG || x.plans?.floorPlanPNG || '').trim(),
    }),
  },
  etalon: {
    ids: { 21: 125, 48: 19, 51: 16, 61: 15, 91: 124, 453: 106 }, // id объекта в фильтре квартир
    // в списке нет корпуса, секции и этажности (они только в карточке квартиры — запрос на каждую, не берём)
    list: async (c, id) => {
      const d = await c.json('https://newsite.etalongroup.ru/api/filter/msk/flat/list/?object[]=' + id + '&pagination=' + encodeURIComponent(JSON.stringify({ page: 1, offset: 0, limit: 2000 })));
      if (!Array.isArray(d?.data?.itemList)) throw new Error('в ответе нет списка квартир — API поменялось?');
      return d.data.itemList;
    },
    flat: (x) => (x.isBooked ? null : {
      id: x.id, no: x.titleDataList?.number, fl: x.floor, r: roomOf(x.titleDataList?.rooms, x.titleDataList?.rooms === 0), a: x.area,
      p: x.priceTotal || x.price, p0: disc(x.priceTotal, x.price), done: x.deliveryName === 'Сдан', q: x.deliveryName === 'Сдан' ? '' : x.deliveryName,
      feat: x.isApart ? ['апартаменты'] : [], url: x.link, plan: x.img,
    }),
  },
  osnova: {
    ids: { 75: 2, 89: 1, 111: 19, 167: 13, 181: 17, 195: 16, 228: 8, 231: 18, 275: 14, 285: 9, 298: 12, 396: 15 }, // project_building_id
    list: async (c, id) => {
      const d = await c.json('https://gk-osnova.ru/api/building-objects/' + id + '/properties?detail=1');
      if (!Array.isArray(d?.data)) throw new Error('в ответе нет списка квартир — API поменялось?');
      return d.data;
    },
    flat: (x) => {
      const L = x.layout || {}, P = x.properties && !Array.isArray(x.properties) ? x.properties : {};
      if (x.status !== 'available' || !['flat', 'apartment'].includes(L.type)) return null;
      const rc = String(L.room_count || ''), k = rc === 'S' ? 0 : parseInt(rc.replace(/^E/, ''), 10);
      return {
        id: x.id, b: x.building, sec: x.section, no: x.number, fl: x.floor?.number, r: roomOf(k, rc === 'S', rc.startsWith('E')), // E2 — евро-двушка
        a: L.area, p: x.discount_cost || x.cost, p0: disc(x.discount_cost, x.cost), ppm: x.discount_meter_cost || x.meter_cost,
        d: P.with_decoration ? 'чистовая' : P.with_decoration_whitebox ? 'предчистовая' : '',
        bal: [P.with_balcony && 'балкон', P.with_terrace && 'терраса'].filter(Boolean).join(', '),
        feat: [x.discount > 0 && 'скидка ' + x.discount + '%', P.master_bedroom && 'мастер-спальня', P.two_bathrooms_and_more && 'два санузла', P.panoramic_windows && 'панорамные окна', L.type === 'apartment' && 'апартаменты'].filter(Boolean),
        plan: L.plan_image?.source, plan2: L.variants?.[0]?.images?.[0]?.source, pos: x.floor?.plan_image?.source,
      };
    },
  },
  ci: {
    ids: { 86: 198, 211: 11, 238: 200, 241: 1296 }, // project_id; фильтра по ЖК у API нет — весь список (≈10 страниц по 12) один раз
    list: async (c, id) => (await c.memo('ci-flats', async () => {
      const out = [];
      for (let page = 1; page <= 60; page++) {
        const d = await c.json('https://api.ci.ru/api/v1/flats/flats/?page=' + page);
        if (!Array.isArray(d?.items)) throw new Error('в ответе нет списка квартир — API поменялось?');
        out.push(...d.items);
        if (!d.items.length || out.length >= d.total) break;
      }
      return out;
    })).filter((x) => +x.project_id === id),
    flat: (x) => {
      const [fl, fls] = String(x.floor || '').split('/').map(Number), m = /^(\d)-комн/.exec(x.title || '');
      const tags = (x.tags || []).map((t) => t?.name).filter(Boolean);
      return {
        id: x.id, b: x.building, sec: x.section, no: x.number, fl, fls, r: /^студ/i.test(x.title || '') ? 'st' : m ? m[1] : null, a: x.area,
        p: x.price, p0: disc(x.price, x.price_old), ppm: x.price_per_meter, url: 'https://ci.ru/choose/' + x.id,
        vw: tags.filter((t) => /\(вид\)/.test(t)).map((t) => t.replace(/\s*\(вид\)/, '')).join(', '), feat: tags.filter((t) => !/\(вид\)/.test(t)), plan: x.plan,
      };
    },
  },
  sminex: {
    // GraphQL подбора квартир; ЖК — по названию (как SITES.sminex.ids), только жилые лоты в продаже
    list: async (c, name) => {
      const F = ['Наименование', 'Код', 'Профиль', 'ТипНедвижимости', 'КоличествоКомнат', 'ОсновнойЭтаж', 'Площадь', 'ЦенаСайт', 'ЦенаСайтКвМ', 'ЦенаЭкспонированияСоСкидкой', 'СостояниеПродажи', 'НомерСекции', 'ВыходОкон', 'ВысотаПомещения', 'СтороныСвета', 'СостояниеОтделки', 'Балкон', 'Терраса', 'ВидоваяКвартира'];
      const out = [];
      let after = null;
      for (let i = 0; i < 20; i++) {
        const q = '{pick(filter:{project:[{field:"Наименование",oneOf:[' + JSON.stringify(name) + ']}],building:[],floor:[],flat:[{field:"ТипНедвижимости",oneOf:["Жилая"]}]},order:{fields:[{entity:"flat",field:"ЦенаСайт",desc:false}]},pagination:{first:500' + (after ? ',after:' + JSON.stringify(after) : '') + '}){connection{pageInfo{hasNextPage endCursor} nodes{project{attributes(fields:["Стадия","СтадияДата"]){name value}} building{attributes(fields:["НомерСтроения","Этажность"]){name value}} flat{flatId attributes(fields:' + JSON.stringify(F) + '){name value} planes{link level planType}}}}}}';
        const d = await post(c, 'https://apikey.sminex.com', { query: q });
        const con = d?.data?.pick?.connection;
        if (!Array.isArray(con?.nodes)) throw new Error('в ответе нет списка квартир — API поменялось?');
        out.push(...con.nodes);
        if (!con.pageInfo?.hasNextPage) break;
        after = con.pageInfo.endCursor;
      }
      return out;
    },
    flat: (n) => {
      const f = attrs(n.flat?.attributes), b = attrs(n.building?.attributes), pr = attrs(n.project?.attributes);
      if (f.СостояниеПродажи && f.СостояниеПродажи !== 'Экспонирование') return null;
      const k = parseInt(f.КоличествоКомнат, 10), plane = (t) => (n.flat?.planes || []).find((p) => p.planType === t && (p.level == null || p.level === '1'))?.link;
      const [dd, mm, yy] = String(pr.СтадияДата || '').split(/[.\s]/);
      return {
        id: n.flat?.flatId, b: b.НомерСтроения, sec: f.НомерСекции !== '0' ? f.НомерСекции : '', no: f.Наименование, lot: f.Код, fl: +f.ОсновнойЭтаж, fls: +b.Этажность,
        r: roomOf(k, k === 0), a: f.Площадь, p: f.ЦенаЭкспонированияСоСкидкой || f.ЦенаСайт, p0: disc(+f.ЦенаЭкспонированияСоСкидкой, +f.ЦенаСайт), ppm: f.ЦенаСайтКвМ,
        ch: pos(f.ВысотаПомещения), d: f.СостояниеОтделки ? f.СостояниеОтделки.toLowerCase().replace('white box', 'предчистовая') : '',
        done: pr.Стадия === 'Построен', q: pr.Стадия === 'Построен' || !yy ? '' : quarter(Math.ceil(+mm / 3), +yy),
        vw: [f.СтороныСвета, f.ВыходОкон].filter(Boolean).join(', '), bal: [f.Балкон === 'true' && 'балкон', f.Терраса === 'true' && 'терраса'].filter(Boolean).join(', '),
        feat: [f.Профиль && f.Профиль !== 'Квартира' && f.Профиль.toLowerCase(), f.ВидоваяКвартира === 'true' && 'видовая'].filter(Boolean),
        plan: plane('ПланПомещенияСРазмерами'), plan2: plane('ПланПомещенияСМебелью'),
      };
    },
  },
});

// ── Волна 2b (исследование — side-session-notes/research-wave2b.md) ─────────────────────────────────────────────
const IDALITE = (path) => (path ? 'https://cdn.idalite.ru/i/insecure/q:85/rs:fit:1920:1920/plain/s3://idalite-media/' + path + '@jpg' : '');
// Фото из HTML конструктора idalite (plus.dev, grad.ru): блоки страницы и галерея
const idalitePhotos = (html) => uniq([...html.matchAll(/media\/(?:projects\/[\w-]+\/sites\/blocks|sites\/context\/gallery)\/[0-9a-f]{32}\.(?:jpe?g|png|webp)/g)].map((m) => IDALITE(m[0]))).slice(0, 30);
const htmlAbout = (html) => meta(html, 'description') || meta(html, 'og:description') || '';
const jsonOrNull = (t) => { try { return JSON.parse(t); } catch (e) { return null; } };
const IDA_FIN = { no: 'без отделки', pre_finishing: 'предчистовая', white_box: 'предчистовая', finishing: 'чистовая', fine: 'чистовая' };

Object.assign(SITES, {
  krost: {
    name: 'КРОСТ', ids: { 141: 'novaja-zvezda-2', 265: 'Vysotka_na_Zhukova', 274: 'crystal' }, // API r-complex; регистр slug важен
    url: (s) => 'https://krost.ru/api/r-complex/' + s + '/',
    parse(text, s) {
      const o = jsonOrNull(text); if (!o?.slug && !o?.name) return null;
      return { src: 'https://krost.ru/projects/' + s, photos: [o.index_image, o.preview, ...(o.top_slides || []).map((x) => x.image_display || x.video_image_display), ...(o.slides_gallery || []).map((x) => x?.image_display)],
        about: o.description, facts: [['Адрес', o.address], ['Округ', o.district], ['Сроки', o.stage_text], ['Квартир', o.flat_count]] };
    },
  },
  red3: {
    // id ЖК в API — _id объекта; фото и описание — карточки преимуществ (в объекте одна картинка)
    name: '3-RED', ids: { 341: 'vidnyy-bereg-20|5f3a476eceb1c7660f2ccec6', 365: 'novotomilino|5f3a47eaceb1c7660f2ccecb', 367: 'oblaka-20|5f3a43afceb1c7660f2ccec6' },
    url: (s) => 'https://3-red.com/api/jk-object/' + s.split('|')[1] + '/features',
    parse(text, s) {
      const cards = jsonOrNull(text)?.cards; if (!Array.isArray(cards) || !cards.length) return null;
      return { src: 'https://3-red.com/objects/' + s.split('|')[0], photos: cards.map((x) => x.img && 'https://3-red.com' + x.img),
        about: cards[0].description, feats: cards.map((x) => [x.title, x.description]) };
    },
  },
  dogma: {
    name: 'DOGMA', ids: { 415: 'publicist', 418: 'evo', 458: 'kosmopark' },
    url: (s) => 'https://dogma.ru/projects/' + s,
    parse(html) {
      const t = rscText(html), at = (k) => { const i = t.indexOf('{"' + k + '":'); return i < 0 ? null : objectAt(t, i)?.[k]; };
      const fb = at('firstBlock'), gal = at('galleryData');
      if (!fb && !gal) return null;
      const img = (k, f) => (k ? 'https://storage.yandexcloud.net/t2v-storage/images/' + k + '/w1500.' + (f || 'jpg') : '');
      return { photos: [...(gal?.elements || []).flatMap((e) => (e.images || []).map((x) => img(x.imageKey, x.imageFormat))), ...(fb?.images || fb?.elements || []).map((x) => img(x.imageKey, x.format))],
        about: fb?.text || htmlAbout(html), facts: [['Адрес', [fb?.addressLeft, fb?.addressRight].filter(Boolean).join(', ')]] };
    },
  },
  plus: {
    name: 'Plus Development', ids: { 27: 'aktsenty', 136: 'detali' },
    url: (s) => 'https://plus.dev/complexes/' + s,
    parse: (html) => { const photos = idalitePhotos(html); return photos.length ? { photos, about: htmlAbout(html) } : null; },
  },
  grad: {
    name: 'ГК Град', ids: { 210: 'ice-towers', 434: 'lesnaya-kollekciya', 307: 'domodedovo-park', 438: 'himki-time' },
    url: (s) => 'https://grad.ru/' + s,
    parse: (html) => { const photos = idalitePhotos(html); return photos.length ? { photos, about: htmlAbout(html) } : null; },
  },
  metrofond: {
    name: 'METROFOND', ids: { 83: 'kurkino', 332: 'zamitino' },
    url: (s) => 'https://metrofond.ru/portfolio/' + s + '/',
    parse: (html) => { const photos = uniq([...html.matchAll(/https:\/\/metrofond\.ru\/wp-content\/uploads\/[\w\/.-]+-scaled\.(?:jpe?g|png|webp)/g)].map((m) => m[0])); return photos.length ? { photos, about: htmlAbout(html) } : null; },
  },
  october: {
    name: 'October Group', ids: { 217: 'kingsons.ru', 219: 'storiesmoscow.ru' }, // у ЖК свои сайты; тексты — /api?url=/
    url: (host) => 'https://' + host + (host === 'storiesmoscow.ru' ? '/api?url=/gallery' : '/'),
    parse: (html, host) => {
      const g = jsonOrNull(html)?.[0]; // Сторис: галерея — список путей в content.body
      if (g) { const photos = String(g.content?.body || '').split(/\s+/).filter((p) => /^\/images\/.+\.(?:jpe?g|png|webp)$/i.test(p)).map((p) => 'https://' + host + encodeURI(p)); return photos.length ? { src: 'https://' + host + '/', photos, about: g.meta?.description } : null; } const photos = uniq([...html.matchAll(/(?:src|href|data-src)="(\/(?:assets\/images|images\/gallery)\/[^"]+\.(?:jpe?g|png|webp))"/g)].map((m) => 'https://' + host + m[1])).slice(0, 20); const about = htmlAbout(html); return photos.length || about ? { photos, about } : null; },
  },
  om: {
    name: 'ОМ Девелопмент', ids: { 227: 'om-botanicheskii', 337: 'om-stanislavskii' },
    url: (s) => 'https://om-development.ru/api/projects/' + s + '/',
    parse(text, s) {
      const o = jsonOrNull(text); if (!o?.slug && !o?.name) return null;
      const fc = o.feature_block?.feature_cards || [];
      return { src: 'https://om-development.ru/projects/' + s, photos: [...(o.project_images || []).map((x) => x.image), ...(o.albums || []).flatMap((a) => (a.slides || []).map((x) => x.image)), ...fc.map((x) => x.image)],
        about: fc.map((x) => x.description).filter(Boolean).slice(0, 2).join('\n'), feats: fc.map((x) => [x.title, x.description]),
        facts: [['Адрес', o.address], ['Класс', { premium: 'Премиум', business: 'Бизнес', comfort: 'Комфорт' }[o.housing_class] || o.housing_class], ['Квартир', o.flat_count],
          ...(o.section_group_set || []).map((g) => ['Сдача ' + g.name, quarter(g.completion_quarter, g.completion_year)])] };
    },
  },
  stmichael: {
    name: 'St Michael', ids: { 267: 'kvartal-serebryanyj-bor', 278: 'zorge-9' },
    url: (s) => 'https://stmichael.ru/api/projects/' + s + '/',
    parse(text, s) {
      const o = jsonOrNull(text); if (!o?.slug && !o?.title) return null;
      return { src: 'https://stmichael.ru/projects/' + s + '/', photos: [...(o.images || []).map((x) => x.image), ...(o.gallery || []).flatMap((g) => g.slides || []), o.image_1, ...(o.project_advantages || []).map((x) => x.image)],
        about: [o.about_title, o.location_subtitle].filter((x) => typeof x === 'string').join('\n'), feats: (o.features || []).map((x) => [x.title, x.description]),
        facts: [['Адрес', o.address], ['Класс', o.kind], ['Этажей', o.max_floor], ...(o.buildings || []).map((b) => ['Сдача ' + b.name, quarter(b.completion_quarter, b.completion_year)])] };
    },
  },
  ingrad: {
    name: 'INGRAD', ids: { 371: 'zk-belyi-grad', 376: 'mkr-novoe-medvedkovo' },
    url: (s) => 'https://new-api.ingrad.ru/api/estates/' + s,
    parse(text) {
      const r = jsonOrNull(text), o = r?.code ? r : r?.data; if (!o?.code && !o?.name) return null;
      const st = (u) => (typeof u === 'string' ? (/^https:/.test(u) ? u : 'https://new-api.ingrad.ru/storage/' + u) : u?.url ? st(u.url) : '');
      return { photos: [st(o.imageMain), ...(o.imageSlider || []).map(st), st(o.imageOnMain)], about: o.metaDescription,
        facts: [['Район', o.location?.name], ['До метро', o.timeToMetro ? o.timeToMetro + ' мин' : ''], ['Цена', rub(o.minPrice)], ['Квартир в продаже', o.flats_count]] };
    },
  },
  roseurocity: {
    name: 'РосЕвроСити', ids: { 379: 'https://sholohovo.ru/', 417: 'https://roseurocity.ru/case/zhk-yuzhnoe-pushkino/' },
    url: (u) => u,
    parse(html, u) {
      const i = html.indexOf('window.SHOLOHOVO_CMS'), cms = i >= 0 ? objectAt(html, html.indexOf('{', i)) : null;
      const host = new URL(u).origin;
      const photos = cms ? [...(cms.gallery || []).map((g) => g.url), ...(cms.slides || []).map((s) => s.image)].filter(Boolean).map((p) => (/^https:/.test(p) ? p : host + encodeURI(p)))
        : uniq([...html.matchAll(/https:\/\/roseurocity\.ru\/wp-content\/uploads\/[\w\/.-]+-scaled\.(?:jpe?g|png|webp)/g)].map((m) => m[0]));
      if (!photos.length) return null;
      return { photos, about: cms?.settings?.seoDescription || htmlAbout(html), facts: [['Адрес', cms?.settings?.address]] };
    },
  },
});

// idalite: /api/realty-filter/residential/real-estates?complex_id=<uuid> — массив по 100, без счётчика
async function idaliteFlats(c, host, id) {
  const out = [];
  for (let off = 0; off < 5000; off += 100) {
    const a = await c.json('https://' + host + '/api/realty-filter/residential/real-estates?complex_id=' + id + '&limit=100&offset=' + off);
    if (!Array.isArray(a)) throw new Error('в ответе нет списка квартир — API поменялось?');
    out.push(...a); if (a.length < 100) break;
  }
  return out;
}
const idaliteFlat = (x) => (x.status !== 'free' ? null : {
  id: x.id, b: x.building_number, sec: x.section_number, no: x.number, fl: +x.floor_number, fls: x.total_floors, r: roomOf(x.rooms, x.rooms === 0, x.is_euro),
  a: x.total_area, p: x.price, p0: disc(x.price, x.old_price), ppm: x.ppm, ch: pos(x.ceiling_height), d: IDA_FIN[x.finishing_type] || '',
  done: !!x.is_ready, q: quarter(x.completion_quarter, x.completion_year), lot: x.article, vw: (x.window_views || []).filter((v) => typeof v === 'string').join(', '),
  plan: IDALITE(x.plan), plan2: IDALITE(x.layout_plan), pos: IDALITE(x.floor_plan),
  view: IDALITE([...(x.images || []), ...(x.layout_images || [])].find((i) => /вид/i.test(i?.field_name || ''))?.value),
});
// «hydra» (kurkino15.ru, storiesmoscow.ru, kingsons.ru): /hydra/json/data.json + /hydra/svg/map.json; st 1 — свободна
async function hydraFlats(c, host) {
  const [d, m] = await Promise.all([c.json('https://' + host + '/hydra/json/data.json'), c.json('https://' + host + '/hydra/svg/map.json').catch(() => ({}))]);
  if (!d?.apartments || typeof d.apartments !== 'object') throw new Error('в ответе нет списка квартир — сайт поменялся?');
  const maxf = {}; for (const a of Object.values(d.apartments)) maxf[a.b] = Math.max(maxf[a.b] || 0, a.f);
  const svg = (p) => (typeof p === 'string' && p ? 'https://' + host + '/hydra/svg' + p : '');
  return Object.entries(d.apartments).map(([k, a]) => {
    const mp = m?.flats?.[k] || {};
    return { ...a, key: k, fls: d.buildings?.[a.b]?.maxf || maxf[a.b], plan: mp.apt ? 'https://' + host + '/hydra/png' + mp.apt.replace(/^\/apt/, '/apt_600x600').replace(/\.svg$/, '.png') : svg(mp.apartment?.[0]), pos: svg(mp.fl || mp.floor?.[0]) };
  });
}
const hydraFlat = (a) => (a.st !== 1 ? null : { id: a.id || a.key, b: a.b, sec: a.s, fl: a.f, fls: a.fls, no: a.n, r: roomOf(a.rc, a.rc === 0), a: a.sq,
  p: a.tcd || a.tc, p0: disc(a.tcd, a.tc), ppm: a.cpm, vw: a.view, feat: a.pent ? ['пентхаус'] : [], plan: a.plan, pos: a.pos });

Object.assign(FLATS, {
  krost: {
    ids: { 141: 70, 265: 88, 274: 28 }, // номер ЖК в API квартир
    // shortcut: ответ тяжёлый (inline-SVG layout_content до 3 МБ у квартиры) — поля API не отбирает; если станет долго, брать по limit=20
    list: (c, n) => pages(c, 'https://krost.ru/api/flats/?limit=100&complex=' + n),
    flat: (x) => (x.status !== 1 ? null : { id: x.id, b: x.building_name || x.building, sec: x.section, no: x.number, fl: x.floor, r: roomOf(x.rooms, x.rooms === 0, x.euro),
      a: x.area, p: x.price, p0: disc(x.price, x.old_price), ppm: x.ppm, done: !!(x.building_is_finished || x.completed), q: quarter(x.completion_quarter, x.completion_year),
      lot: x.article, plan: x.layout_without_furniture_png || x.layout_with_line_size_png, plan2: x.layout_with_furniture_png }),
  },
  red3: {
    ids: { 341: 'ВБ2', 365: 'НТМ', 367: 'ОБ2' }, // код ЖК (mod); поиск квартир — POST, как делает сам сайт
    list: async (c, mod) => { const a = await post(c, 'https://3-red.com/api/search/object', { search: { mod } }); if (!Array.isArray(a)) throw new Error('в ответе нет списка квартир — API поменялось?'); return a; },
    flat: (x) => {
      if (x.type !== 'КВ' || x.statusName !== 'Свободно') return null;
      const [dd, mm, yy] = String(x.deliveryDate || '').split('.').map(Number), passed = yy && new Date(yy, mm - 1, dd) < new Date();
      return { id: x.articleId || x._id, b: x.house, sec: x.section, no: x.flat, fl: x.floor, fls: x.floorsInSection, r: roomOf(x.isEuro ? x.eRooms : x.rooms, x.rooms === 0, x.isEuro),
        a: x.space, p: x.discountedPrice || x.price, p0: disc(x.discountedPrice, x.price), d: x.decorationName && x.decorationName !== 'Без отделки' ? (/white/i.test(x.decorationName) ? 'предчистовая' : 'чистовая') : x.decorationName ? 'без отделки' : '',
        done: !!passed, q: passed || !yy ? '' : quarter(Math.ceil(mm / 3), yy), lot: x.article,
        plan: 'https://3-red.com/assets/floor-plans/jk_' + encodeURIComponent(x.mod) + '/house_' + String(x.house).replace(/\D/g, '') + '/section_' + x.section + '/floor_' + x.floor + '/' + x.floor + 'floor_' + x.flat + 'flat.svg' };
    },
  },
  dogma: {
    ids: { 415: 1, 418: 2, 458: 7 }, // project_id; POST-фильтр — как делает сам сайт; limit не больше 100
    list: async (c, id) => {
      const out = [];
      for (let off = 0; off < 5000; off += 100) {
        const d = await post(c, 'https://service.dogma.ru/api/layouts-filter/v4/objects/filter', { type: 1, statuses: [2], project_ids: [id], limit: 100, offset: off, group_by: '' });
        const a = d?.data?.objects; if (!Array.isArray(a)) throw new Error('в ответе нет списка квартир — API поменялось?');
        out.push(...a); if (a.length < 100 || out.length >= d.data.count) break;
      }
      return out;
    },
    flat: (x) => {
      const p = x.cost_sale > 0 ? x.cost_sale : x.cost, [yy, mm] = String(x.construction_deadline || '').split('-').map(Number);
      return { id: x.id, b: x.letter_name, sec: x.entrance_number, no: x.flat_number || x.object_number, fl: x.floor, fls: x.floor_max, r: roomOf(x.room, x.room === 0, x.room_types === 'Евро'),
        a: x.area, p, p0: disc(p, x.cost), ppm: x.square_price, ch: pos(x.ceiling_height), d: String(x.finish_types || '').toLowerCase().replace('черновая', 'без отделки'),
        q: yy ? quarter(Math.ceil(mm / 3), yy) : '', vw: [x.views, x.window_views].filter(Boolean).join('; '), bal: [x.balcony && 'балкон', x.loggia && 'лоджия'].filter(Boolean).join(', '),
        plan: x.layout_url, plan2: x.layout_url_second, pos: x.floor_url };
    },
  },
  plus: {
    ids: { 27: '86b7784d-62e3-4e50-b48e-ba3a7d4739ef', 136: 'f7323813-09f9-4a40-9781-49438393321d' },
    list: (c, id) => idaliteFlats(c, 'plus.dev', id), flat: idaliteFlat,
  },
  grad: {
    // Айс Тауэрс — API idalite; Лесная Коллекция — HTML-каталог по 20 карточек; Домодедово Парк и Химки Тайм — сайты проектов закрыты (403)
    ids: { 210: 'ice:542d920e-79ab-4c46-a59b-8de3c282baca', 434: 'lesnaya' },
    list: async (c, id) => {
      if (id.startsWith('ice:')) return idaliteFlats(c, 'ice-towers.ru', id.slice(4));
      const host = 'https://xn----7sbocpkbcearp8a9etgj.xn--p1ai', out = [];
      for (let pos0 = 0; pos0 < 2000; pos0 += 20) {
        const html = await c.text(host + '/catalog/?curPos=' + pos0);
        const cards = html.split('<a class="catalog-card"').slice(1);
        for (const h of cards) {
          const at = (n) => (new RegExp(n + '="([^"]*)"').exec(h) || [])[1];
          const cost = (cls) => +((new RegExp('catalog-card__' + cls + '[^>]*>(?:<span[^>]*>)?([\\d\\s]+)₽').exec(h) || [])[1] || '').replace(/\s/g, '');
          out.push({ lesnaya: true, host, id: (at('href') || '').split('/').pop(), b: at('data-sort-building'), fl: at('data-sort-floor'), no: at('data-sort-number'), r: at('data-sort-rooms'),
            a: at('data-sort-square'), p: cost('cost-current') || +at('data-sort-cost'), p0: cost('cost-old'), q: (/,\s*([IV]+ кв) (\d{4})/.exec(h) || []).slice(1).join('. '),
            plan: at('data-img_Furniture'), plan2: at('data-img_Original') });
        }
        if (cards.length < 20) break;
      }
      return out;
    },
    flat: (x) => (!x.lesnaya ? idaliteFlat(x) : { id: x.id, b: x.b, fl: +x.fl, no: x.no, r: roomOf(+x.r, +x.r === 0), a: x.a, p: x.p, p0: disc(x.p, x.p0),
      q: x.q ? x.q.replace(/ кв\. /, ' кв. ') : '', url: x.host + '/catalog/' + x.id, plan: x.plan && x.host + encodeURI(x.plan), plan2: x.plan2 && x.host + encodeURI(x.plan2) }),
  },
  metrofond: { ids: { 83: 'kurkino15.ru' }, list: (c, host) => hydraFlats(c, host), flat: (a) => hydraFlat({ ...a, id: a.key }) },
  october: { list: (c, host) => hydraFlats(c, host), flat: hydraFlat },
  om: {
    list: (c, s) => pages(c, 'https://om-development.ru/api/flats/?limit=100&project=' + s),
    flat: (x) => (!x.is_active || x.status !== 1 ? null : { id: x.id, b: x.building?.name, sec: x.section?.number, fls: x.section?.floors_count, fl: x.floor?.number, no: x.number,
      r: roomOf(x.rooms, x.rooms === 0, x.euro_layout), a: x.area, p: x.price, p0: disc(+x.price, +x.original_price), q: quarter(x.building?.completion_quarter, x.building?.completion_year),
      plan: x.unfurnished_plan, plan2: x.plan_with_furniture, pos: x.floor?.plan }),
  },
  stmichael: {
    list: (c, s) => pages(c, 'https://stmichael.ru/api/apartments/?limit=200&project=' + s),
    flat: (x) => (x.status !== 'AVAILABLE' ? null : { id: x.id, b: x.building_name || x.building_number, fl: x.floor_number, fls: x.building_max_floor, no: x.number,
      r: roomOf(x.rooms, x.rooms === 0, x.euro), a: x.area, p: x.price, p0: disc(x.price, +x.original_price), ppm: x.price_per_meter, d: x.finishing_name || '',
      done: /сдан|введ/i.test(x.building_status || ''), q: quarter(x.completion_quarter, x.completion_year), feat: x.type === 'apartments' ? ['апартаменты'] : [],
      plan: x.plan_png, plan2: x.second_image || x.plan_png_3d_1, view: x.window_view_set?.[0]?.image }),
  },
  ingrad: {
    ids: { 371: 67, 376: 3 }, // estateId
    list: async (c, id) => {
      const out = [];
      for (let p = 1; p <= 60; p++) {
        const d = (await c.json('https://new-api.ingrad.ru/api/flats/search?estates=' + id + '&numberElementsPage=100&currentPage=' + p))?.data;
        if (!Array.isArray(d?.flats)) throw new Error('в ответе нет списка квартир — API поменялось?');
        out.push(...d.flats); if (p >= d.numberPages) break;
      }
      return out;
    },
    flat: (x) => {
      if (x.status !== 'free' || x.type !== 'flat') return null;
      const h = x.houseData || {}, cat = String(x.category || '');
      return { id: x.id, b: h.number, sec: x.sectionNum, fls: x.sectionData?.floorCount, fl: x.floorNum, no: x.number, r: roomOf(x.rooms, x.rooms === 0, /Е$/i.test(cat)),
        a: x.square, p: x.price?.[0], p0: disc(x.price?.[0], x.priceNoDiscount), ppm: x.squareCost?.[0], ch: pos(x.ceilingHeight),
        d: String(x.finishTypeData?.name || x.finish || '').toLowerCase(), done: h.settling === '0' && !h.settlement_year, q: quarter(h.settlement_quarter, h.settlement_year),
        bal: [x.balcony > 0 && 'балкон', x.loggia > 0 && 'лоджия', x.terrace > 0 && 'терраса'].filter(Boolean).join(', '), url: x.link ? 'https://www.ingrad.ru' + x.link : '',
        plan: x.planningData?.imageLink, plan2: x.planningData?.furnitureLink, pos: x.imageFloor ? 'https://new-api.ingrad.ru/storage/' + x.imageFloor : '' };
    },
  },
  roseurocity: {
    ids: { 379: 'https://sholohovo.ru/' }, // каталог — JSON в странице (window.APARTMENT_CATALOG)
    list: async (c, u) => {
      const html = await c.page(u), i = html.indexOf('window.APARTMENT_CATALOG');
      const o = i >= 0 ? objectAt(html, html.indexOf('{', i)) : null;
      if (!Array.isArray(o?.apartments)) throw new Error('в странице нет каталога квартир — сайт поменялся?');
      return o.apartments.map((a) => ({ ...a, host: new URL(u).origin }));
    },
    flat: (x) => (x.status !== 'available' || x.visible === false ? null : { id: x.id, b: x.building, sec: x.section, fl: x.floor, no: x.apartmentNumber, lot: x.code,
      r: roomOf(x.rooms, x.rooms === 0), a: x.area, p: x.discountedPrice || x.price, p0: disc(x.discountedPrice, x.price), ppm: x.discountedPricePerMeter || x.pricePerMeter,
      d: x.finish === 'Есть' ? 'чистовая' + (x.finishStyle ? ' («' + x.finishStyle + '»)' : '') : '', plan: x.plan ? x.host + encodeURI(x.plan) : '' }),
  },
});
