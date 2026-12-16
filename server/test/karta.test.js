// Синхронизация фидов карты: фото из JSON — отдельными файлами, галереи и фото по ЖК, дополнительные пачки фото слиты
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { syncKarta } from '../src/karta-sync.js';

test('karta-sync: фото из data:image — в media/, в JSON — ссылки; повторный запуск фото не дублирует', async () => {
  const src = mkdtempSync(join(tmpdir(), 'karta-src-')), out = mkdtempSync(join(tmpdir(), 'karta-out-'));
  const png = 'data:image/png;base64,' + Buffer.from('фото-1').toString('base64');
  const webp = 'data:image/webp;base64,' + Buffer.from('план-2').toString('base64');
  const w = (rel, v) => { mkdirSync(join(src, rel, '..'), { recursive: true }); writeFileSync(join(src, rel), typeof v === 'string' ? v : JSON.stringify(v)); };
  w('feeds/index.json', [7, 8]);
  w('feeds/7.json', { zk: 7, meta: { cover: png }, flats: [{ n: 1, r: '1', a: 38.5, fl: 3, bal: '', ch: null, p: 9e6 }] });
  w('feeds/media-7.json', { z: { a: png }, i: { x: webp }, ix: { y: 0 } });
  w('feeds/media-7-i0.json', { y: png });
  w('gal/p0.json', { 7: [png, webp] });
  w('img/7.jpg', 'обложка');
  mkdirSync(join(out, 'data'));
  writeFileSync(join(out, 'data/karta.json'), JSON.stringify({ DATA: { items: [{ i: 7 }, { i: 9 }] } }));

  const r = await syncKarta(src, out, () => {});
  assert.deepEqual(r, { feeds: 2, galleries: 1, photos: 2, covers: 1 });
  const read = (rel) => JSON.parse(readFileSync(join(out, rel), 'utf8'));
  const url = read('feeds/7.json').meta.cover;
  assert.match(url, /^\/modules\/karta\/media\/[0-9a-f]{32}\.png$/);
  assert.equal(readFileSync(join(out, url.replace('/modules/karta/', ''))).toString(), 'фото-1');
  assert.deepEqual(read('feeds/covers.json'), { 7: url });
  // Лоты для фильтров карты — только поля фильтров, пустые выброшены
  assert.deepEqual(read('feeds/flats.json'), { 7: [{ r: '1', a: 38.5, fl: 3, p: 9e6 }] });
  const media = read('feeds/media-7.json');
  assert.equal(media.ix, undefined);
  assert.equal(media.i.y, url); // пачка media-7-i0 слита в i
  assert.equal(read('gal/7.json').length, 2);
  assert.ok(!existsSync(join(out, 'feeds/8.json'))); // нет фида у источника — пропуск, не ошибка
  assert.equal(readdirSync(join(out, 'media')).length, 2);
  assert.deepEqual(await syncKarta(src, out, () => {}), { feeds: 2, galleries: 1, photos: 0, covers: 0 });
});

test('karta-sync: id с «../» из источника не пишет файлы вне папки карты', async () => {
  const base = mkdtempSync(join(tmpdir(), 'karta-trav-')), src = join(base, 'src'), out = join(base, 'a', 'b', 'c', 'karta');
  const w = (rel, v) => { mkdirSync(join(src, rel, '..'), { recursive: true }); writeFileSync(join(src, rel), JSON.stringify(v)); };
  w('feeds/index.json', ['../../../../evil', 5]);
  w('feeds/../../../../evil.json', { x: 1 });
  w('feeds/5.json', { flats: [] });
  w('gal/p0.json', { '../../../../evil-gal': [], 5: [] });
  mkdirSync(join(out, 'data'), { recursive: true });
  writeFileSync(join(out, 'data/karta.json'), JSON.stringify({ DATA: { items: [{ i: '../../../../evil-img' }] } }));
  const r = await syncKarta(src, out, () => {});
  assert.deepEqual(r, { feeds: 1, galleries: 1, photos: 0, covers: 0 });
  assert.deepEqual(readdirSync(base).sort(), ['a', 'src']);
  assert.deepEqual(JSON.parse(readFileSync(join(out, 'feeds/index.json'), 'utf8')), [5]);
});

test('линейка и площадь карты: расстояние, время пешком, гектары', async () => {
  const { runInNewContext } = await import('node:vm');
  const code = readFileSync(new URL('../../app/modules/karta/measure.js', import.meta.url), 'utf8');
  const m = runInNewContext(code + ';({ geoDist, pathLens, geoArea, fmtDist, fmtWalk, fmtHa })');
  // Красная площадь → Пушкинская площадь ≈ 1,57 км
  const d = m.geoDist([37.6208, 55.7539], [37.6064, 55.7655]);
  assert.ok(d > 1550 && d < 1600, String(d));
  assert.deepEqual(m.pathLens([[37, 55], [37, 55], [37, 55]]), [0, 0, 0]);
  // Квадрат 0,01° × 0,01° на широте Москвы ≈ 1113 м × 627 м ≈ 69,8 га
  const ha = m.geoArea([[37.6, 55.75], [37.61, 55.75], [37.61, 55.76], [37.6, 55.76]]) / 1e4;
  assert.ok(Math.abs(ha - 69.8) < 0.5, String(ha));
  assert.equal(m.geoArea([[37, 55], [38, 55]]), 0);
  assert.equal(m.fmtDist(850.4), '850 м');
  assert.equal(m.fmtDist(1234), '1,23 км');
  assert.equal(m.fmtWalk(1000), '12 мин');
  assert.equal(m.fmtWalk(7500), '1 ч 30 мин');
  assert.equal(m.fmtWalk(10000), '2 ч');
  assert.equal(m.fmtHa(698000), '69,8 га');
});

test('фото ЖК с сайта Брусники: виды и галерея ЖК, без района и сервисов, только картинки, при сбое — прежний список', async () => {
  const { pickPhotos, pageIds, imageExt, syncSitePhotos, BRUSNIKA } = await import('../src/karta-photos.js');
  const cdn = (n) => 'https://cdn.brusnika.ru/media/blocks/slider_image/image/' + n + '.jpg';
  const html = '<div id="comp-d-tile" data-block-id="1934"></div><div class="js-scroll-section-new" data-id="122" data-title=""></div>';
  assert.deepEqual(pageIds(html), { tile: 1934, list: 122 });
  const { pickFromHtml } = await import('../src/karta-photos.js');
  const page2 = '<img src="https://cdn.brusnika.ru/media/blocks/gallery_block_slide/a.jpg"><img src="https://cdn.brusnika.ru/media/complex/preview/other.jpg">'
    + '<div style="background:url(https://cdn.brusnika.ru/media/custom_complex_page/hat_image/h.png)"></div><img src="https://cdn.brusnika.ru/media/blocks/gallery_block_slide/a.jpg">';
  assert.deepEqual(pickFromHtml(page2), ['https://cdn.brusnika.ru/media/custom_complex_page/hat_image/h.png', 'https://cdn.brusnika.ru/media/blocks/gallery_block_slide/a.jpg']);
  assert.deepEqual(pageIds(page2), { tile: null, list: null });
  const tile = { tilecell_set: [{ image: cdn('v') }, { image: 'https://cdn.brusnika.ru/media/CACHE/images/x/y.jpg' }] };
  const blocks = [
    { name: 'Район', sliderelement_set: [{ image: cdn('r') }] },
    { name: 'Проект', sliderelement_set: [{ image: cdn('a') }, { image: cdn('b'), video_link: 'https://v' }] },
    { name: 'Двор', sliderelement_set: [{ image: cdn('a') }, { image: cdn('c') }, { image: 'https://evil.example/x.jpg' }] },
    { name: 'Управление домами', sliderelement_set: [{ image: cdn('u') }] },
  ];
  assert.deepEqual(pickPhotos(tile, blocks), [cdn('v'), cdn('a'), cdn('c')]);
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]);
  assert.equal(imageExt(jpg), 'jpg');
  assert.equal(imageExt(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')), null);

  const out = mkdtempSync(join(tmpdir(), 'karta-ph-'));
  mkdirSync(join(out, 'feeds'));
  writeFileSync(join(out, 'feeds/site-photos.json'), JSON.stringify({ 26: ['/old.jpg'] }));
  const J = (v) => Buffer.from(JSON.stringify(v));
  const get = async (url) => {
    if (url.endsWith('/projects/mons/')) return Buffer.from(html);
    if (url.startsWith('https://moskva.brusnika.ru/projects/')) throw new Error('503');
    if (url.endsWith('/api/blocks/1934/')) return J(tile);
    if (url.endsWith('/api/scroll-lists/122/')) return J({ blocks: [{ id: 1 }, { id: 2 }] });
    if (url.includes('/api/blocks/?ids=1&ids=2')) return J({ results: blocks });
    if (url === cdn('c')) return Buffer.from('<svg/>'); // svg вместо фото — пропускается
    return url === cdn('a') ? jpg : Buffer.concat([jpg, Buffer.from(url)]);
  };
  const r = await syncSitePhotos(out, () => {}, get, ['brusnika']);
  const res = JSON.parse(readFileSync(join(out, 'feeds/site-photos.json'), 'utf8'));
  assert.equal(BRUSNIKA[23], 'mons');
  assert.equal(res[23].length, 2); // вид и «Проект»; svg отброшен
  assert.match(res[23][0], /^\/modules\/karta\/media\/[0-9a-f]{32}\.jpg$/);
  assert.deepEqual(res[26], ['/old.jpg']); // сайт не ответил — прежний список
  assert.equal(r.saved, 2);
  assert.equal(readdirSync(join(out, 'media')).length, 2);
  // то же фото под другим адресом (вид = слайд «Проекта») — в списке один раз, файл один
  const same = async (url) => (url.startsWith('https://cdn.brusnika.ru/') && url !== cdn('c') ? jpg : get(url));
  const out2 = mkdtempSync(join(tmpdir(), 'karta-ph-')); // чистая папка: в первой фото уже известны по адресам
  await syncSitePhotos(out2, () => {}, same, ['brusnika']);
  assert.equal(JSON.parse(readFileSync(join(out2, 'feeds/site-photos.json'), 'utf8'))[23].length, 1);
});
