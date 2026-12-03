// Фото ЖК с сайтов застройщиков — вместо сжатых фото фида (в фиде ~760 px, на сайте — оригиналы ~1600 px).
//   node server/src/karta-photos.js
// Сейчас — Брусника, у сайта открытое API. Путь как у самой страницы ЖК (moskva.brusnika.ru/projects/<slug>/):
//   в странице — номер верхнего блока (#comp-d-tile, главные виды) и номер галереи (.js-scroll-section-new);
//   /api/blocks/<номер>/ — виды, /api/scroll-lists/<номер>/ → /api/blocks/?ids=… — разделы галереи со слайдами.
// Фильтр /api/blocks/?complex= сайт молча не применяет (отдаёт блоки всех ЖК) — им не пользуемся.
// Берём проект, двор, лобби, общественные пространства; район, инфраструктуру, коммерцию, управление — нет.
// ЛСР закрыт защитой от ботов (проверка в браузере) — его не обходим, фото ЛСР остаются из фида.
// Фото сохраняются в media/<хеш>.<тип> (как в karta-sync.js), список — feeds/site-photos.json: { id ЖК: [адрес, …] }.
// Если сайт не ответил — у ЖК остаётся прежний список.
import { mkdir, writeFile, rename, readFile, access } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const OUT = fileURLToPath(new URL('../../app/modules/karta/', import.meta.url));
const MEDIA_URL = '/modules/karta/media/';
const SITE = 'https://moskva.brusnika.ru/', CDN = 'https://cdn.brusnika.ru/media/';
// id ЖК на карте → адрес ЖК на сайте Брусники (те же, что в brusnika/tools/update.py)
export const BRUSNIKA = { 23: 'mons', 26: 'gertzena', 42: 'dom-a', 99: 'metronom', 126: 'izdanie', 347: 'perviy', 360: 'belata', 403: 'rublevskie-dvory' };
const MAX = 30, MAX_BYTES = 3 * 1024 * 1024; // тяжелее 3 МБ (бывают PNG по 17 МБ) — не берём, страница ЖК грузилась бы долго
const SKIP = /район|инфраструкт|коммерч|управлен|образоват|школ|детск|сад/i;

/** Номера блоков из страницы ЖК: главные виды и галерея. */
export function pageIds(html) {
  const tile = /id="comp-d-tile"[^>]*data-block-id="(\d+)"/.exec(html), list = /js-scroll-section-new"[^>]*data-id="(\d+)"/.exec(html);
  return { tile: tile && +tile[1], list: list && +list[1] };
}

/** Фото ЖК по порядку: главные виды, затем слайды разделов галереи (кроме района и сервисов); без повторов и миниатюр. */
export function pickPhotos(tile, blocks) {
  const out = [], add = (u) => { if (typeof u === 'string' && u.startsWith(CDN) && !u.startsWith(CDN + 'CACHE/') && /\.(jpe?g|png|webp)$/i.test(u) && !out.includes(u)) out.push(u); };
  if (tile) for (const u of JSON.stringify(tile).match(/https:\/\/cdn\.brusnika\.ru\/media\/[^"]+/g) || []) add(u);
  for (const b of blocks) if (!SKIP.test(String(b.name || b.title || ''))) for (const s of b.sliderelement_set || []) if (!s.video_link) add(s.image);
  return out.slice(0, MAX);
}

/** Страница ЖК новой вёрстки (фото прямо в HTML): главное фото и слайды галереи по порядку; превью других ЖК из меню — нет. */
export function pickFromHtml(html) {
  const s = String(html).replace(/&amp;/g, '&').replace(/\\u002F|\\\//g, '/');
  const out = [];
  for (const u of s.match(/https:\/\/cdn\.brusnika\.ru\/media\/(?:custom_complex_page\/hat_image|blocks\/gallery_block_slide)\/[^"'\s<>),]+?\.(?:jpe?g|png|webp)/gi) || []) if (!out.includes(u)) out.push(u);
  out.sort((a, b) => /hat_image/.test(b) - /hat_image/.test(a)); // главное фото — первым
  return out.slice(0, MAX);
}

// Тип по первым байтам: принимаем только растровые картинки (SVG и прочее с чужого сайта на свой адрес не кладём)
export function imageExt(b) {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  return null;
}

const UA = 'Mozilla/5.0 (compatible; prostor-assistant)';
async function fetchBuf(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

export async function syncSitePhotos(out = OUT, log = console.log, get = fetchBuf) {
  const put = async (rel, data) => { const f = join(out, rel); await mkdir(join(f, '..'), { recursive: true }); await writeFile(f + '.tmp', data); await rename(f + '.tmp', f); };
  const exists = (rel) => access(join(out, rel)).then(() => true, () => false);
  const json = async (url) => JSON.parse((await get(url)).toString('utf8'));
  const prev = JSON.parse(await readFile(join(out, 'feeds/site-photos.json'), 'utf8').catch(() => '{}'));
  const res = { ...prev };
  let saved = 0;
  for (const [zk, slug] of Object.entries(BRUSNIKA)) {
    try {
      const html = (await get(SITE + 'projects/' + slug + '/')).toString('utf8');
      const ids = pageIds(html);
      let srcs;
      if (ids.list) {
        const tile = ids.tile ? await json(SITE + 'api/blocks/' + ids.tile + '/').catch(() => null) : null;
        const sl = (await json(SITE + 'api/scroll-lists/' + ids.list + '/')).blocks || [];
        const bid = sl.map((b) => b.id).filter(Number.isInteger);
        const blocks = bid.length ? ((await json(SITE + 'api/blocks/?' + bid.map((i) => 'ids=' + i).join('&') + '&limit=' + bid.length)).results || []) : [];
        srcs = pickPhotos(tile, blocks);
      } else srcs = pickFromHtml(html); // новая вёрстка страницы
      const files = [];
      for (const src of srcs) {
        const bin = await get(src).catch(() => null); const ext = bin && bin.length <= MAX_BYTES && imageExt(bin); if (!ext) continue;
        const name = createHash('sha256').update(bin).digest('hex').slice(0, 32) + '.' + ext;
        if (!(await exists('media/' + name))) { await put('media/' + name, bin); saved++; }
        files.push(MEDIA_URL + name);
      }
      if (!files.length) throw new Error('на сайте нет фото');
      res[zk] = files;
      log(`ЖК ${zk} (${slug}): фото с сайта Брусники — ${files.length}`);
    } catch (e) { log(`ЖК ${zk} (${slug}): фото с сайта не обновлены (${e.message})`); }
  }
  await put('feeds/site-photos.json', JSON.stringify(res));
  log(`Готово: ЖК с фото с сайта — ${Object.keys(res).length}, новых файлов — ${saved}.`);
  return { zk: Object.keys(res).length, saved };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  syncSitePhotos().catch((e) => { console.error('Не получилось:', e.message); process.exit(1); });
}
