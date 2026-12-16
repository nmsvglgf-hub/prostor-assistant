// Данные ЖК с сайтов застройщиков: разбор ответов без сети, на образцах того же устройства, что у сайтов (декабрь 2026),
// чистка данных и сборщик (успех, сбой сайта — прежние данные).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SITES, FLATS, unflatten, nuxtData, ldJson, rscText, objectAt } from '../src/karta-sites.js';
import { clean, cleanFlat, roomsOf, plain, syncSitePhotos, scheduleSitePhotos } from '../src/karta-photos.js';

// Nuxt 3 кладёт данные в страницу плоским массивом (devalue): объект → номера значений
function flatten(root) {
  const arr = [], idx = new Map();
  const f = (v) => {
    if (v === undefined) return -1;
    if (v !== null && typeof v === 'object') {
      if (idx.has(v)) return idx.get(v);
      const i = arr.push(null) - 1; idx.set(v, i);
      arr[i] = Array.isArray(v) ? v.map(f) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, f(x)]));
      return i;
    }
    return arr.push(v) - 1;
  };
  f(root);
  return arr;
}
const nuxt = (o) => '<html><script type="application/json" data-nuxt-data="nuxt-app" data-ssr="true" id="__NUXT_DATA__">' + JSON.stringify(flatten(o)) + '</script></html>';

test('разбор данных страницы: devalue (Reactive, общие ссылки), ld+json с @graph, данные Next.js app router', () => {
  // ['Reactive', 1] — обёртка Vue; 3 — одна строка на два места
  assert.deepEqual(unflatten([{ data: 1 }, ['Reactive', 2], { a: 3, b: 3, list: 4 }, 'x', [3, -1]]), { data: { a: 'x', b: 'x', list: ['x', undefined] } });
  assert.equal(nuxtData('<p>нет данных</p>'), null);
  const ld = ldJson('<script type="application/ld+json">{"@graph":[{"@type":"WebPage"},{"@type":["ApartmentComplex","Product"],"name":"ЖК"}]}</script><script type="application/ld+json">{битый</script>');
  assert.equal(ld.length, 2); assert.equal(ld[1].name, 'ЖК');
  const rsc = '<script>self.__next_f.push([1,"a:{\\"name\\":\\"Дом\\",\\"x\\":\\"}{\\"}"])</script><script>self.__next_f.push([1,",\\"z\\":1"])</script>';
  const t = rscText(rsc);
  assert.equal(t, 'a:{"name":"Дом","x":"}{"},"z":1');
  assert.deepEqual(objectAt(t, 2), { name: 'Дом', x: '}{' }); // скобки внутри строки не сбивают
});

test('А101: фото проекта, особенности, адрес и цена из pageStartRes', () => {
  const html = nuxt({ data: { getProjectPageData_prokshino: { pageStartRes: {
    image: 'https://cdn.a101.ru/mmedia/p/p/i/main.jpg', slide_set: [{ image: 'https://cdn.a101.ru/mmedia/p/pg/1.jpg' }],
    address: 'Москва, Коммунарка', flat_count: 586, flat_min_price: 13822390,
    project_info: { project_feature: { card_set: [{ title: 'Экология <br>и природа', text: 'Пруд<br> и дубрава' }] } } } } } });
  const r = SITES.a101.parse(html);
  assert.deepEqual(r.photos, ['https://cdn.a101.ru/mmedia/p/p/i/main.jpg', 'https://cdn.a101.ru/mmedia/p/pg/1.jpg']);
  assert.deepEqual(clean(r).facts, [['Адрес', 'Москва, Коммунарка'], ['Квартир в продаже', '586'], ['Цена', 'от 13,8 млн ₽']]);
  assert.deepEqual(clean(r).feats, [['Экология и природа', 'Пруд и дубрава']]);
  assert.equal(SITES.a101.parse(nuxt({ data: {} })), null); // сайт поменялся — нет данных, а не мусор
});

test('Level (API): цены по комнатам — минимум по корпусам, квартиры — сумма; корпуса без квартир не считаются', () => {
  const b = (studio, r1) => ({ studio__count: studio[0], studio__min_price: studio[1], room_1__count: r1[0], room_1__min_price: r1[1] });
  const json = JSON.stringify({
    slug: 'vojkovskaya', address: 'Старопетровский пр., 11', category_class_name: 'Бизнес', completion: 'III кв. 2028 г.', min_area: 29, max_area: 120.5,
    description_mobile: 'Жилой комплекс&nbsp;бизнес-класса.\r\n<br>\r\nСеверный округ',
    projectimage_set: [{ file_display: 'https://cdn.level.ru/media/CACHE/images/project/images/a/1.jpg' }],
    commoninfo_set: [{ commoninfoitem_set: [{ value: '1173', text: 'Количество квартир' }, { value: 'Бизнес', text: 'Класс' }] }],
    building_set: [b([5, 18278656], [0, 0]), b([3, 18256026], [18, 24873037]), b([0, 1], [2, 25000000])] });
  assert.equal(SITES.level.url('vojkovskaya'), 'https://level.ru/api/project/vojkovskaya/');
  const r = clean(SITES.level.parse(json, 'vojkovskaya'));
  assert.equal(r.src, 'https://level.ru/projects/vojkovskaya/'); // ссылка для людей — страница ЖК, не API
  assert.equal(SITES.level.parse('{"detail":"Not found."}', 'x'), null);
  assert.deepEqual(r.rooms, [['st', 18256026, 8, null, null], ['1', 24873037, 20, null, null]]);
  assert.equal(r.about, 'Жилой комплекс бизнес-класса.\nСеверный округ');
  assert.deepEqual(r.facts.map((f) => f[0]), ['Адрес', 'Класс', 'Сдача', 'Количество квартир', 'Площади']); // «Класс» второй раз не повторяется
});

test('Центр-Инвест, Основа, Эталон: фото, описание и характеристики из данных страницы', () => {
  const ci = SITES.ci.parse(nuxt({ data: { 'project-titul-imperial': {
    top: { tag: 'Элитный', slider: [{ img: 'https://api.ci.ru/upload/vote/1.jpg' }] },
    about: { text: '12 квартир клубного дома', place: 'Серебрянический пер., 11', facts: [{ label: 'Этажа', value: '4' }] },
    gallery: { tabs: [{ title: 'Лобби', items: ['https://api.ci.ru/upload/iblock/2.jpg'] }] },
    advantages: [{ title: 'Вид на Кремль', text_short: 'с террас' }] } } }));
  assert.equal(ci.photos.length, 2);
  assert.deepEqual(clean(ci).facts, [['Адрес', 'Серебрянический пер., 11'], ['Класс', 'Элитный'], ['Этажа', '4']]);

  const img = (u) => ({ id: 1, source: u, is_image: true });
  const os = SITES.osnova.parse(nuxt({ state: { '$svue-query': { queries: [
    { queryKey: ['projects', 'storage', 34, false], state: { data: { mortgage: {} } } }, // общий блок сайта — не тот
    { queryKey: ['projects', 'storage', 35, false], state: { data: {
      main_offer: { image: img('https://api.gkosnova.tech/public/storage/media/main.jpg') },
      benefit_project: { description: 'ЖК МАЛИНОВО — комфорт.', slides: [{ name: 'Экология', description: 'Лес рядом', presentation_file: img('https://api.gkosnova.tech/public/storage/media/s1.jpg') }] },
      addresses: { addr_list: [{ addr_name: 'Офис продаж', addr_location: 'офис' }, { addr_main: true, addr_location: 'Звенигород, мкр. Восточный' }] } } } }] } } }));
  assert.deepEqual(os.photos, ['https://api.gkosnova.tech/public/storage/media/main.jpg', 'https://api.gkosnova.tech/public/storage/media/s1.jpg']);
  assert.deepEqual(os.facts, [['Адрес', 'Звенигород, мкр. Восточный']]);

  const et = SITES.etalon.parse(nuxt({ state: { '$svue-query': { queries: [{ queryKey: ['construction-object-unified', 'msk', 'shagal'], state: { data: { data: {
    objectDetail: { address: 'ул. Автозаводская, 23', description: '<p>«Шагал» — квартал</p>', minPrice: 19573986, minArea: 23, maxArea: 135.6 },
    objectBlockDataList: { slider: [{ image: 'https://etalongroup.ru/upload/1.webp' }], feature: [{ title: 'Архитектура', detailDescription: '<p>Текст</p>', image: 'https://etalongroup.ru/upload/2.jpg', slideList: ['https://etalongroup.ru/upload/3.jpg'] }],
      objectReady: { readyDiagramData: { diagramText: 'Есть сданные корпуса' }, notReadyDiagramData: { diagramText: 'IV квартал 2028' } } } } } } }] } } }));
  assert.equal(et.photos.length, 3);
  assert.deepEqual(clean(et).facts.find((f) => f[0] === 'Сдача'), ['Сдача', 'Есть сданные корпуса; IV квартал 2028']);
  assert.equal(clean(et).about, '«Шагал» — квартал');
});

test('FORMA: комнаты из projectRoomsRes (студии — st), фото с адресом хранилища, сроки корпусов', () => {
  const html = '<script id="__NEXT_DATA__" type="application/json">' + JSON.stringify({ props: { pageProps: {
    aboutProjectShort: { slug: 'soul', image_2: 'p1/Soul_projects.jpg', about_project_full: '<p>Квартал у&nbsp;метро</p>' },
    projectImages: [{ url: 'desktop', img: 'c1/d.jpg' }, { url: 'mobile', img: 'c1/m.jpg' }],
    contactsData: { sliderImages: ['https://forma.ru/public/slider/s/1.jpeg'] },
    aboutUniqueCards: [{ title: '<p>От 6 до 9 этажей</p>\r\n<p>Историческая этажность</p>' }],
    bulkInfo: [{ isBuiltText: 'Ключи до 30.09.2027' }, { isBuiltText: 'Ключи до 30.09.2027' }],
    projectRoomsRes: { rooms: [{ rooms: 3, total: 41, price: { min: 38754178 }, area: { min: 76.6, max: 152.8 } }, { rooms: 'studio', total: 10, price: { min: 19553568 }, area: { min: 26.8, max: 30.4 } }] } } } }) + '</script>';
  const r = SITES.forma.parse(html);
  assert.deepEqual(r.photos, ['https://forma.ru/public/promo_cards/c1/d.jpg', 'https://forma.ru/public/projects/p1/Soul_projects.jpg', 'https://forma.ru/public/slider/s/1.jpeg']);
  const c = clean(r);
  assert.deepEqual(c.rooms, [['st', 19553568, 10, 26.8, 30.4], ['3', 38754178, 41, 76.6, 152.8]]);
  assert.deepEqual(c.feats, [['От 6 до 9 этажей', 'Историческая этажность']]);
  assert.deepEqual(c.facts[0], ['Сдача', 'Ключи до 30.09.2027']);
});

test('Гранель: schema.org ApartmentComplex + фото проекта из хранилища; Аквилон: только слайды галереи, не планировки', () => {
  const ld = { '@context': 'https://schema.org', '@graph': [{ '@type': 'WebPage' }, { '@type': ['ApartmentComplex', 'Product'], description: 'Комплекс в Балашихе',
    image: ['https://storage.yandexcloud.net/granelleprod/media/projects/images/image/a.jpg'], address: { streetAddress: 'Балашиха, ул. Яганова' },
    offers: { lowPrice: 5552358, offerCount: 224 }, additionalProperty: [{ name: 'Срок сдачи', value: '4 кв. 2026 г.' }] }] };
  const gr = SITES.granel.parse('<script type="application/ld+json">' + JSON.stringify(ld) + '</script>'
    + '<img src="https://storage.yandexcloud.net/granelleprod/media/projects_content/banner_block/images/b.jpg">'
    + '<img src="https://storage.yandexcloud.net/granelleprod/media/projects_content/purchasing_options/banner/promo.jpg">');
  assert.deepEqual(gr.photos, ['https://storage.yandexcloud.net/granelleprod/media/projects/images/image/a.jpg', 'https://storage.yandexcloud.net/granelleprod/media/projects_content/banner_block/images/b.jpg']);
  assert.deepEqual(clean(gr).facts, [['Адрес', 'Балашиха, ул. Яганова'], ['Цена', 'от 5,6 млн ₽'], ['Квартир в продаже', '224'], ['Срок сдачи', '4 кв. 2026 г.']]);
  assert.equal(SITES.granel.parse('<html>без разметки</html>'), null);

  const ak = SITES.akvilon.parse('<div data-background="https://storage.yandexcloud.net/akvilon-media/media/CACHE/images/project/images/1/a.jpg"></div>'
    + '<div data-background="https://storage.yandexcloud.net/akvilon-media/media/p/pp/plan.png"></div>');
  assert.deepEqual(ak.photos, ['https://storage.yandexcloud.net/akvilon-media/media/CACHE/images/project/images/1/a.jpg']);
});

test('Кортрос: ответ GraphQL → фото по номеру файла, комнаты (0 — студии), годы сдачи корпусов в продаже', () => {
  const body = JSON.parse(SITES.kortros.body('headliner'));
  assert.match(body.query, /extendedProject\(code:"headliner"\)/);
  const r = SITES.kortros.parse(JSON.stringify({ data: { extendedProject: {
    site: 'https://kortros.ru/projects/headliner', characteristics: { description: 'ЖК Headliner —\n<br>\nбизнес-класс', location: 'Пресненский', timeToMetro: '2 мин' },
    mainImage: { id: 5265, fileName: 'main image.jpg' }, gallery: { galleries: [{ images: [{ id: 2611, fileName: 'g.png' }, { id: null, fileName: 'x.jpg' }] }] },
    projectCommonPrices: { byRooms: [{ cost: 34000000, count: 1, roomCount: 1, square: 44 }, { cost: 20000000, count: 2, roomCount: 0, square: 25 }] },
    buildings: [{ deliveryPeriod: '31.12.2024', countFree: 1 }, { deliveryPeriod: '31.12.2020', countFree: 0 }, { deliveryPeriod: '31.03.2027', countFree: 3 }] } } }));
  assert.deepEqual(r.photos.filter(Boolean), ['https://api.kortros.ru/files/catalog/5265/main%20image.jpg', 'https://api.kortros.ru/files/catalog/2611/g.png']);
  const c = clean(r);
  assert.deepEqual(c.rooms.map((x) => x.slice(0, 3)), [['st', 20000000, 2], ['1', 34000000, 1]]);
  assert.deepEqual(c.facts.at(-1), ['Сдача корпусов в продаже', '2024, 2027']);
  assert.equal(c.src, 'https://kortros.ru/projects/headliner');
  assert.equal(SITES.kortros.parse('{"errors":[{"message":"Access denied"}],"data":{"extendedProject":null}}'), null);
});

test('Sminex: проект по названию из данных страницы портфолио', () => {
  const p = { name: 'Фон Дессин', description: 'Клубный дом на&nbsp;Чистых прудах', photos: [{ alt: '1', src: 'https://storage.yandexcloud.net/s3smx/1.jpg' }],
    url: '/fon-dessin', map: { imagePath: 'https://storage.yandexcloud.net/s3smx/map.jpg', address: 'Потаповский пер., 5', signature: 'Клубный дом' }, statusText: 'Продаём новый дом' };
  const html = '<script>self.__next_f.push([1,' + JSON.stringify('5:[{"name":"Другой","description":"x"},' + JSON.stringify(p) + ']') + '])</script>';
  const r = SITES.sminex.parse(html, 'Фон Дессин');
  assert.equal(r.src, 'https://www.sminex.com/fon-dessin');
  assert.deepEqual(r.photos, ['https://storage.yandexcloud.net/s3smx/1.jpg', 'https://storage.yandexcloud.net/s3smx/map.jpg']);
  assert.equal(clean(r).about, 'Клубный дом на Чистых прудах');
  assert.equal(SITES.sminex.parse(html, 'Нет такого'), null);
});

test('чистка: без разметки и сущностей, длины ограничены, чужие адреса и неверные комнаты отброшены', () => {
  assert.equal(plain('<p>A&nbsp;&laquo;B&raquo; &#8212; C&#x2F;D</p><p>E</p>'), 'A «B» — C/D\nE');
  assert.equal(plain('слово '.repeat(100), 30).length <= 30, true);
  const c = clean({ src: 'javascript:alert(1)', about: '<script>x</script>Текст', facts: [['', 'x'], ['Цена', ''], ['Класс', 'Бизнес']],
    rooms: [['9', 1, 1], ['2', -5, 3], ['1', 'дорого', 2], ['st', 1e7, 0]], feats: [['', 'без заголовка']] });
  assert.equal(c.src, undefined);
  assert.equal(c.about, 'x Текст'); // текст тега остаётся текстом; на странице выводится через esc()
  assert.deepEqual(c.facts, [['Класс', 'Бизнес']]);
  assert.deepEqual(c.rooms, [['1', null, 2, null, null], ['2', null, 3, null, null]]);
  assert.deepEqual(c.feats, []);
});

test('сборщик: данные сайта и фото в media/, сайт не ответил или поменялся — у ЖК прежние данные', async () => {
  const out = mkdtempSync(join(tmpdir(), 'karta-sd-'));
  mkdirSync(join(out, 'feeds'));
  writeFileSync(join(out, 'feeds/site-data.json'), JSON.stringify({ 137: { dev: 'А101', about: 'старое', photos: ['/old.jpg'], at: '2026-12-01' }, 999: { about: 'не из списка' } }));
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 7]);
  const page = nuxt({ data: { getProjectPageData_prokshino: { pageStartRes: { image: 'https://cdn.a101.ru/1.jpg', slide_set: [{ image: 'https://cdn.a101.ru/1.jpg' }, { image: 'https://cdn.a101.ru/big.jpg' }], address: 'Коммунарка', flat_count: 5 } } } });
  const get = async (url) => {
    if (url.endsWith('/projects/prokshino/')) return Buffer.from(page);
    if (url.endsWith('/projects/dzen-kvartaly/')) return Buffer.from('<html>новая вёрстка без данных</html>');
    if (url === 'https://cdn.a101.ru/big.jpg') return Buffer.alloc(4 * 1024 * 1024, 0xff); // тяжелее 3 МБ — не берём
    if (url.startsWith('https://cdn.a101.ru/')) return jpg;
    throw new Error('503');
  };
  const logs = [];
  const r = await syncSitePhotos(out, (m) => logs.push(m), get, ['a101']);
  const res = JSON.parse(readFileSync(join(out, 'feeds/site-data.json'), 'utf8'));
  assert.equal(res[151].dev, 'А101');
  assert.equal(res[151].src, 'https://a101.ru/projects/prokshino/');
  assert.equal(res[151].photos.length, 1); // одно и то же фото дважды — один файл; тяжёлое отброшено
  assert.match(res[151].photos[0], /^\/modules\/karta\/media\/[0-9a-f]{32}\.jpg$/);
  assert.deepEqual(res[151].facts, [['Адрес', 'Коммунарка'], ['Квартир в продаже', '5']]);
  assert.match(res[151].at, /^\d{4}-\d\d-\d\d$/);
  assert.equal(res[137].about, 'старое'); // страница без данных — прежние
  assert.equal(res[999].about, 'не из списка');
  assert.ok(r.report.some(([zk, , st, why]) => zk === '137' && st === 'ошибка' && /поменялся/.test(why) && /2026-12-01/.test(why)));
  assert.ok(logs.some((m) => /ЖК 133 .*503/.test(m))); // сайт не ответил — в журнале
  assert.equal(r.saved, 1);
});

test('сборщик раз в час: уже сохранённое фото не качается снова; файл пропал — качается', async () => {
  const out = mkdtempSync(join(tmpdir(), 'karta-sd2-'));
  const page = nuxt({ data: { getProjectPageData_holm: { pageStartRes: { image: 'https://cdn.a101.ru/h.jpg', address: 'Хольм' } } } });
  const hits = [];
  const get = async (url) => { hits.push(url); if (url.endsWith('/projects/holm/')) return Buffer.from(page); if (url === 'https://cdn.a101.ru/h.jpg') return Buffer.from([0xff, 0xd8, 0xff, 1]); throw new Error('503'); };
  await syncSitePhotos(out, () => {}, get, ['a101']);
  assert.equal(hits.filter((u) => u.endsWith('h.jpg')).length, 1);
  const first = JSON.parse(readFileSync(join(out, 'feeds/site-data.json'), 'utf8'))[160].photos;
  await syncSitePhotos(out, () => {}, get, ['a101']);
  assert.equal(hits.filter((u) => u.endsWith('h.jpg')).length, 1); // второй запуск — без загрузки фото
  assert.deepEqual(JSON.parse(readFileSync(join(out, 'feeds/site-data.json'), 'utf8'))[160].photos, first);
  rmSync(join(out, first[0].replace('/modules/karta/', '')));
  await syncSitePhotos(out, () => {}, get, ['a101']);
  assert.equal(hits.filter((u) => u.endsWith('h.jpg')).length, 2);
  const rep = JSON.parse(readFileSync(join(out, 'feeds/site-report.json'), 'utf8'));
  assert.ok(rep.at && rep.report.some(([zk, , st]) => zk === '160' && st === 'ok'));
});

test('расписание: первый запуск после паузы, следующий — через «every» после конца прошлого, сбой не останавливает, стоп работает', async () => {
  const runs = [];
  let n = 0;
  const stop = scheduleSitePhotos({ first: 5, every: 10, run: async () => { runs.push(Date.now()); if (++n === 1) throw new Error('сайт лёг'); await new Promise((r) => setTimeout(r, 15)); } });
  await new Promise((r) => setTimeout(r, 80));
  stop();
  const done = runs.length;
  assert.ok(done >= 2, 'после сбоя расписание продолжается');
  for (let k = 2; k < runs.length; k++) assert.ok(runs[k] - runs[k - 1] >= 24, 'запуски не накладываются: пауза отсчитывается от конца прошлого');
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(runs.length, done); // после стопа — ни одного запуска
});

test('квартиры с сайтов: А101, Гранель, Аквилон, Кортрос → лот фида; планировки — ключи, адреса в media', async () => {
  const m = { p: {}, i: {} };
  const a = cleanFlat(FLATS.a101.flat({ id: 1, building: '9.2', section_number: '4', number: 178, floor: '10', max_floor: 14, room: 2, studio: false, euro: true, area: 59.8,
    price: 26704288, actual_price: 21897564, ppm: 446560, actual_ppm: 366180, ceiling_height: 2.95, building_realized: false, building_stage_rve_date: '4 кв. 2027',
    has_balcony: true, view_apartment_water: true, view_apartment_courtyard: true, big_layout_png: 'https://cdn.a101.ru/p.png', furniture_layout_png: 'https://cdn.a101.ru/f.png',
    floor_plan_png: 'http://cdn.a101.ru/fl.png', window_view: { image: 'https://cdn.a101.ru/v.jpg' }, sale_value: 18 }), m);
  assert.deepEqual([a.r, a.fl, a.fls, a.p, a.p0, a.ppm, a.ch, a.q, a.bal, a.vw, a.b, a.no], ['2e', 10, 14, 21897564, 26704288, 366180, 2.95, 'IV кв. 2027', 'балкон', 'на воду, во двор', '9.2', '178']);
  assert.equal(m.p[a.pk], 'https://cdn.a101.ru/p.png');
  assert.equal(m.i[a.view], 'https://cdn.a101.ru/v.jpg');
  assert.equal(a.pos, undefined); // не https — не берём
  const g = cleanFlat(FLATS.granel.flat({ id: 2, building: '8', section: 1, number: '6', floor: 2, floor_count: 16, rooms: 0, area: 23.72, price: 6401542.09, current_price: '5552357.94',
    price_per_meter: 234079, ceiling_height: 2.57, finish_type: 'without_finish', completion_quarter: '4', completion_year: '2026', window_views: ['courtyard'], cardinal_directions: ['east'],
    plan_png: 'https://storage.yandexcloud.net/g/p.png', floor_plan: 'https://storage.yandexcloud.net/g/f.png' }), m);
  assert.deepEqual([g.r, g.p, g.p0, g.d, g.q, g.vw, g.sec], ['st', 5552358, 6401542, 'без отделки', 'IV кв. 2026', 'во двор; стороны: восток', '1']);
  const k = cleanFlat(FLATS.akvilon.flat({ id: 3, building_number: '4', number: '240', floor: 23, max_building_floor: 24, rooms: 3, euro: true, area: '61.99', price: 19148829, original_price: 22528034,
    current_level: 100, completion_quarter: 3, completion_year: 2023, plan_display: 'https://storage.yandexcloud.net/a/p.png' }), m);
  assert.deepEqual([k.r, k.a, k.p0, k.done, k.q], ['3e', 61.99, 22528034, true, 'III кв. 2023']);
  const t = cleanFlat(FLATS.kortros.flat({ guid: 'g1', number: 'ПТ1', square: 72.9, totalCost: 48843000, costPerMeter: 670000, floorNumber: 1, sectionNumber: 2, realBuildingNum: 'Башня-Б',
    roomCount: 1, isStudio: false, ceilingHeight: null, typicalFinishingType: 'withoutfinishing', plan: 'https://feeds.kortros.ru/p.svg', readyQuarter: 4, readyYear: 2027, keyIssuance: false }), m);
  assert.deepEqual([t.id, t.r, t.d, t.q, t.ch], ['g1', '1', 'без отделки', 'IV кв. 2027', undefined]);
  assert.deepEqual(roomsOf([a, k, g, { r: '3', p: 1e7, a: 70 }]), [['st', 5552358, 1, 23.72, 23.72], ['2', 21897564, 1, 59.8, 59.8], ['3', 1e7, 2, 61.99, 70]]);
  // без цены, площади или с неизвестной комнатностью — не квартира
  assert.equal(cleanFlat({ id: 9, r: '2', a: 40 }, m), null);
  assert.equal(cleanFlat({ id: 9, r: 'x', a: 40, p: 1 }, m), null);
});

test('сборщик квартир: файл вида фида, список ЖК, фильтр flats.json; сайт без квартир вовсе — прежние не трогаются', async () => {
  const out = mkdtempSync(join(tmpdir(), 'karta-fl-'));
  let mode = 'ok';
  const get = async (url) => {
    if (url.includes('/api/flats/')) {
      if (mode === 'down') throw new Error('503');
      const slug = new URL(url).searchParams.get('project');
      const results = mode === 'empty' || slug !== 'holm' ? [] : [{ id: 1, room: 1, area: 35, price: 9e6, floor: '3', big_layout_png: 'https://cdn.a101.ru/p.png' }];
      return Buffer.from(JSON.stringify({ results, next: null }));
    }
    throw new Error('503');
  };
  await syncSitePhotos(out, () => {}, get, ['a101']);
  const f = JSON.parse(readFileSync(join(out, 'feeds/s160.json'), 'utf8'));
  assert.equal(f.source, 'site'); assert.equal(f.flats.length, 1); assert.equal(f.flats[0].r, '1');
  assert.equal(JSON.parse(readFileSync(join(out, 'feeds/media-s160.json'), 'utf8')).p[f.flats[0].pk], 'https://cdn.a101.ru/p.png');
  assert.deepEqual(JSON.parse(readFileSync(join(out, 'feeds/site-flats.json'), 'utf8')), [160]);
  assert.equal(JSON.parse(readFileSync(join(out, 'feeds/flats.json'), 'utf8'))[160][0].p, 9e6);
  for (mode of ['empty', 'down']) {
    await syncSitePhotos(out, () => {}, get, ['a101']);
    assert.equal(JSON.parse(readFileSync(join(out, 'feeds/s160.json'), 'utf8')).flats.length, 1, mode);
    assert.deepEqual(JSON.parse(readFileSync(join(out, 'feeds/site-flats.json'), 'utf8')), [160], mode);
  }
});

test('квартиры волн 1–2: Level, FORMA (спальни → евро), Основа (E2), Sminex (атрибуты строками), DOGMA, INGRAD, idalite, hydra; брони — не берём', () => {
  const m = { p: {}, i: {} }, cf = (key, x) => cleanFlat(FLATS[key].flat(x), m);
  const lv = cf('level', { pk: 1, status: 1, building_number: '5', section_title: '1', number: '155', floor: 19, floors_section_total: 20, room: 2, area: 61.5, price: 31819253, old_price: 41867439,
    ppm: 509108, ceilingheight: '3.02', renovation: 0, completion_quarter: 3, completion_year: 2028, east: true, has_dressing_room: true, url: '/vojkov/flat/2room/5-155/', plan: 'https://cdn.level.ru/p.svg' });
  assert.deepEqual([lv.r, lv.p0, lv.ch, lv.d, lv.q, lv.vw, lv.url], ['2', 41867439, 3.02, 'без отделки', 'III кв. 2028', 'восток', 'https://level.ru/vojkov/flat/2room/5-155/']);
  assert.equal(cf('level', { pk: 2, status: 2, room: 1, area: 40, price: 1e7 }), null); // бронь
  const fo = cf('forma', { id: 9, status: 'free', rooms: '1', area: 41.5, currentPrice: 2e7, base_price: 2.2e7, floor: 7, bulk: { number: '4.1', settlement_quarter: 2, settlement_year: 2028 },
    section: { number: 1, floorsCount: 44 }, finish: { name: 'whiteBox' }, plans: { dimensionPlan: 'https://cdn.forma.ru/d.svg', floorPlanPNG: 'https://cdn.forma.ru/f.png ' } });
  assert.deepEqual([fo.r, fo.p0, fo.d, fo.q, fo.fls], ['2e', 2.2e7, 'предчистовая', 'II кв. 2028', 44]);
  assert.equal(m.i[fo.pos], 'https://cdn.forma.ru/f.png'); // пробел в конце адреса убран
  const os = cf('osnova', { id: 3, status: 'available', number: '1011', cost: 33548130, discount: 11, discount_cost: 29857836, building: '4', section: '4', floor: { number: 23 },
    layout: { type: 'flat', room_count: 'E2', area: 51.7, plan_image: { source: 'https://api.gkosnova.tech/p.png' } }, properties: { with_decoration_whitebox: true } });
  assert.deepEqual([os.r, os.p, os.p0, os.d, os.feat], ['2e', 29857836, 33548130, 'предчистовая', ['скидка 11%']]);
  assert.equal(cf('osnova', { id: 4, status: 'available', layout: { type: 'storeroom', room_count: 'S', area: 5 }, cost: 1e6 }), null);
  const kv = (o) => Object.entries(o).map(([name, value]) => ({ name, value }));
  const sm = cf('sminex', { project: { attributes: kv({ Стадия: 'Строится', СтадияДата: '30.09.2027 0:00:00' }) }, building: { attributes: kv({ НомерСтроения: 'A3', Этажность: '4' }) },
    flat: { flatId: 'u1', attributes: kv({ Наименование: '35A', КоличествоКомнат: '1', ОсновнойЭтаж: '2', Площадь: '60.7', ЦенаСайт: '155800000', ЦенаЭкспонированияСоСкидкой: '155800000',
      ЦенаСайтКвМ: '2566721.58', СостояниеПродажи: 'Экспонирование', ВысотаПомещения: '3.46', СтороныСвета: 'Юго-запад', Профиль: 'Пентхаус' }),
    planes: [{ link: 'https://s3smx.example.ru/m.png', level: '1', planType: 'ПланПомещенияСМебелью' }] } });
  assert.deepEqual([sm.r, sm.a, sm.p, sm.fl, sm.fls, sm.ch, sm.q, sm.feat], ['1', 60.7, 155800000, 2, 4, 3.46, 'III кв. 2027', ['пентхаус']]);
  const dg = cf('dogma', { id: 5, room: 2, room_types: 'Евро', area: 46.44, cost: 12399480, cost_sale: 11e6, floor: 5, floor_max: 5, letter_name: '10', construction_deadline: '2026-03-31',
    finish_types: 'Черновая', views: 'Во двор', window_views: 'Восток', layout_url: 'https://bitrix.1dogma.net/l.png' });
  assert.deepEqual([dg.r, dg.p, dg.p0, dg.d, dg.q, dg.vw], ['2e', 11e6, 12399480, 'без отделки', 'I кв. 2026', 'Во двор; Восток']);
  const ig = cf('ingrad', { id: 6, status: 'free', type: 'flat', rooms: 2, category: '2', square: 63.7, price: [14800000], priceNoDiscount: 16e6, squareCost: [232340], floorNum: 2, ceilingHeight: 2.82,
    finish: 'Без отделки', houseData: { number: '11.3', settling: '0', settlement_year: 0 }, sectionData: { floorCount: 23 }, imageFloor: 'ff/x.png', link: '/projects/f/1/' });
  assert.deepEqual([ig.r, ig.p0, ig.fls, ig.d, ig.done, ig.url], ['2', 16e6, 23, 'без отделки', true, 'https://www.ingrad.ru/projects/f/1/']);
  assert.equal(m.i[ig.pos], 'https://new-api.ingrad.ru/storage/ff/x.png');
  const ia = cf('plus', { id: 'x', status: 'free', number: '15', floor_number: '3', rooms: 1, total_area: 36.7, price: 27040560, old_price: 33800700, ceiling_height: 3.25, finishing_type: 'no', plan: 'catalog/p.svg' });
  assert.deepEqual([ia.fl, ia.d, ia.p0], [3, 'без отделки', 33800700]);
  assert.match(m.p[ia.pk], /^https:\/\/cdn\.idalite\.ru\/.+s3:\/\/idalite-media\/catalog\/p\.svg@jpg$/);
  const hy = cf('october', { key: '1-1-11-89', id: '111', b: 1, s: 1, f: 11, n: 89, rc: 2, sq: 76.3, st: 1, cpm: 786417, tc: 60003617, tcd: 52203147, view: 'Вид на Moscow City', fls: 29, plan: 'https://storiesmoscow.ru/hydra/png/apt_600x600/a.png' });
  assert.deepEqual([hy.r, hy.p, hy.p0, hy.fls, hy.vw], ['2', 52203147, 60003617, 29, 'Вид на Moscow City']);
  assert.equal(cf('october', { key: 'k', b: 1, f: 2, n: 3, rc: 1, sq: 40, st: 2, tc: 1e7 }), null);
});

test('HTML-каталог «Лесной Коллекции»: карточки → квартиры, цена со скидкой и старая цена, планировки', async () => {
  const card = '<a class="catalog-card" href="/catalog/1_36"  data-sort-building="1" data-sort-floor="4" data-sort-number="36" data-sort-rooms="1" data-sort-square="30.8" data-sort-cost="12122880" building="1">'
    + '<div class="catalog-card__image " data-img_Original="/netcat_files/new_plans/1_mebel_36.svg" data-img_Furniture="/netcat_files/new_plans/1_no_mebel_36.svg"></div>'
    + '<span class="catalog-card__info">1к, II кв 2029</span><span class="catalog-card__cost-current"><span style="color:red">10 500 000 ₽</span></span><span class="catalog-card__cost-old">12 122 880 ₽</span>';
  const c = { text: async () => card };
  const [x] = await FLATS.grad.list(c, 'lesnaya');
  const f = cleanFlat(FLATS.grad.flat(x), { p: {}, i: {} });
  assert.deepEqual([f.r, f.fl, f.no, f.a, f.p, f.p0, f.q], ['1', 4, '36', 30.8, 10500000, 12122880, 'II кв. 2029']);
});
