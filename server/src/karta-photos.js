// Данные ЖК с сайтов застройщиков — сборщик. Адреса и правила разбора каждого сайта — в karta-sites.js.
//   node server/src/karta-photos.js            — всё
//   node server/src/karta-photos.js level a101 — только эти сайты (ключи SITES; brusnika — фото Брусники)
// 1) Брусника (ЖК с фидом): фото с сайта вместо сжатых фото фида (в фиде ~760 px, на сайте — оригиналы ~1600 px)
//    → feeds/site-photos.json: { id ЖК: [адрес, …] }.
// 2) ЖК без фида: фото, описание, характеристики, цены по комнатам → feeds/site-data.json:
//    { id ЖК: { dev, src, at, photos: [адрес], about, facts: [[название, значение]], feats: [[заголовок, текст]], rooms: [[комнаты, цена от, квартир, м² от, м² до]] } }.
// Фото сохраняются в media/<хеш>.<тип> (как в karta-sync.js): одинаковое фото — один файл, уже сохранённое не переписывается.
// Если сайт не ответил или поменялся (разбор ничего не нашёл) — у ЖК остаются прежние данные.
import { mkdir, writeFile, rename, readFile, access } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { BRUSNIKA, SITES, FLATS, brusnikaPhotos } from './karta-sites.js';
import { writeFlatIndex } from './karta-sync.js';

export { BRUSNIKA, SITES, pageIds, pickPhotos, pickFromHtml } from './karta-sites.js';

const OUT = fileURLToPath(new URL('../../app/modules/karta/', import.meta.url));
const MEDIA_URL = '/modules/karta/media/';
const MAX_BYTES = 3 * 1024 * 1024; // тяжелее 3 МБ (бывают PNG по 17 МБ) — не берём, страница ЖК грузилась бы долго
const SITE_PHOTOS = 20; // фото ЖК без фида: больше в карточке не нужно, а место на диске не бесконечно

// Тип по первым байтам: принимаем только растровые картинки (SVG и прочее с чужого сайта на свой адрес не кладём)
export function imageExt(b) {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  return null;
}

const UA = 'Mozilla/5.0 (compatible; prostor-assistant)';
async function fetchBuf(url, init = {}) {
  const r = await fetch(url, { ...init, headers: { 'User-Agent': UA, ...init.headers }, signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

// ——— Чистка того, что вернул разбор: текст без разметки, разумные длины, только числа там, где числа ———
const ENT = { nbsp: ' ', laquo: '«', raquo: '»', mdash: '—', ndash: '–', amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', sup2: '²', hellip: '…', shy: '' };
export function plain(s, max = 300) {
  let t = String(s ?? '').replace(/<br\s*\/?>|<\/p>|<\/li>/gi, '\n').replace(/<[^>]*>/g, ' ')
    .replace(/&(#\d+|#x[\da-f]+|[a-z]+\d?);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e.toLowerCase()] ?? m))
    .replace(/[ \t\r\f\v ]+/g, ' ').replace(/ *\n[\n ]*/g, '\n').trim();
  if (t.length > max) t = t.slice(0, max - 1).replace(/\s+\S*$/, '') + '…';
  return t;
}
const ROOM_KEYS = ['st', '1', '2', '3', '4', '5', '6', '7'];
const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
export function clean(raw) {
  const facts = [], seen = new Set();
  for (const [k, v] of raw.facts || []) {
    const kk = plain(k, 60), vv = plain(v, 160);
    if (kk && vv && !seen.has(kk)) { seen.add(kk); facts.push([kk, vv]); }
  }
  const feats = (raw.feats || []).map(([t, x]) => [plain(t, 100).replace(/\n/g, ' '), plain(x, 300).replace(/\n/g, ' ')]).filter(([t]) => t).slice(0, 10);
  const rooms = (raw.rooms || []).filter((r) => ROOM_KEYS.includes(r[0]) && Number.isInteger(r[2]) && r[2] > 0)
    .map(([k, p, n, a0, a1]) => [k, num(p), n, num(a0), num(a1)]).sort((a, b) => ROOM_KEYS.indexOf(a[0]) - ROOM_KEYS.indexOf(b[0]));
  const out = { about: plain(raw.about, 1200), facts: facts.slice(0, 12), feats, rooms };
  if (/^https:\/\//.test(raw.src || '')) out.src = raw.src;
  return out;
}

const MAX_FLATS = 5000;
const s0 = (key) => SITES[key]?.name || key;
const https = (u) => (typeof u === 'string' && /^https:\/\/[^\s"'<>]+$/.test(u) ? u : '');
const imgKey = (u) => createHash('sha1').update(u).digest('hex').slice(0, 16);
const str = (v) => (v == null ? '' : String(v).trim().slice(0, 60));
const FLAT_R = new Set(['st', '1e', '1', '2e', '2', '3e', '3', '4e', '4', '5']);
// Квартира с сайта → лот фида (см. karta-sync.js). Без id, комнатности, площади или цены — не берём. Картинки — только https;
// в лоте ключ, адрес — в m.p (планировка) или m.i (остальные), как в media-<id>.json фидов.
// Квартиры → цены по комнатам (как rooms в site-data.json): [комнаты, цена от, квартир, м² от, м² до]; евро-N считаются N
export function roomsOf(flats) {
  const g = {};
  for (const f of flats) {
    const k = f.r === 'st' ? 'st' : f.r.replace('e', ''), x = (g[k] ||= [k, f.p, 0, f.a, f.a]);
    x[1] = Math.min(x[1], f.p); x[2]++; x[3] = Math.min(x[3], f.a); x[4] = Math.max(x[4], f.a);
  }
  return ROOM_KEYS.filter((k) => g[k]).map((k) => g[k]);
}
export function cleanFlat(f, m) {
  const a = num(+f?.a), p = num(+f?.p);
  if (!f || f.id == null || !FLAT_R.has(f.r) || !a || !p) return null;
  const o = { id: str(f.id), b: str(f.b), sec: str(f.sec), no: str(f.no), r: f.r, a: Math.round(a * 100) / 100, p: Math.round(p) };
  const fl = Number.isInteger(+f.fl) && f.fl !== '' && f.fl != null ? +f.fl : null; if (fl != null) o.fl = fl;
  const fls = Number.isInteger(+f.fls) && +f.fls > 0 ? +f.fls : null; if (fls) o.fls = fls;
  if (num(+f.p0) && f.p0 > p) o.p0 = Math.round(f.p0);
  o.ppm = Math.round(num(+f.ppm) || p / a);
  const ch = num(+f.ch); if (ch && ch < 10) o.ch = ch;
  for (const k of ['d', 'q', 'bal', 'lot', 'vw']) if (f[k]) o[k] = String(f[k]).trim().slice(0, 120);
  if (https(f.url)) o.url = f.url;
  o.done = !!f.done;
  if (Array.isArray(f.feat) && f.feat.length) o.feat = f.feat.filter((x) => typeof x === 'string').map((x) => x.slice(0, 80)).slice(0, 6);
  const pl = https(f.plan); if (pl) { o.pk = imgKey(pl); m.p[o.pk] = pl; }
  for (const k of ['plan2', 'pos', 'view']) { const u = https(f[k]); if (u) { o[k] = imgKey(u); m.i[o[k]] = u; } }
  return o;
}

export async function syncSitePhotos(out = OUT, log = console.log, get = fetchBuf, only = null) {
  const put = async (rel, data) => { const f = join(out, rel); await mkdir(join(f, '..'), { recursive: true }); await writeFile(f + '.tmp', data); await rename(f + '.tmp', f); };
  const exists = (rel) => access(join(out, rel)).then(() => true, () => false);
  const pages = new Map(); // одна страница на несколько ЖК (портфолио Sminex, апарт-отель в том же ЖК) — грузится один раз
  const c = {
    text: async (url, init) => (await get(url, init)).toString('utf8'),
    json: async (url) => JSON.parse((await get(url)).toString('utf8')),
    page: (url) => { if (!pages.has(url)) pages.set(url, c.text(url)); return pages.get(url); },
    memo: (k, f) => { if (!pages.has(k)) pages.set(k, f()); return pages.get(k); },
  };
  let saved = 0;
  const savedBy = new Map();
  // Адрес фото на сайте → наш файл: при следующих запусках (раз в час) уже сохранённое фото не качается снова.
  // shortcut: если сайт заменит картинку, не меняя адрес, останется старая; у всех сайтов списка адрес меняется вместе с файлом
  const known = JSON.parse(await readFile(join(out, 'feeds/site-media.json'), 'utf8').catch(() => '{}'));
  async function photo(src) {
    if (savedBy.has(src)) return savedBy.get(src);
    if (typeof known[src] === 'string' && (await exists('media/' + known[src]))) { savedBy.set(src, MEDIA_URL + known[src]); return MEDIA_URL + known[src]; }
    const bin = await get(src).catch(() => null); const ext = bin && bin.length <= MAX_BYTES && imageExt(bin);
    let file = null;
    if (ext) {
      const name = createHash('sha256').update(bin).digest('hex').slice(0, 32) + '.' + ext;
      if (!(await exists('media/' + name))) { await put('media/' + name, bin); saved++; }
      file = MEDIA_URL + name;
      known[src] = name;
    }
    savedBy.set(src, file);
    return file;
  }
  async function photos(srcs, max) {
    const files = [];
    for (const src of [...new Set(srcs.filter((u) => typeof u === 'string' && /^https:\/\//.test(u)))]) {
      if (files.length >= max) break;
      const f = await photo(src); if (f && !files.includes(f)) files.push(f);
    }
    return files;
  }
  const want = (k) => !only || !only.length || only.includes(k);

  // 1) Брусника: только фото, для ЖК с фидом
  if (want('brusnika')) {
    const prev = JSON.parse(await readFile(join(out, 'feeds/site-photos.json'), 'utf8').catch(() => '{}'));
    const res = { ...prev };
    for (const [zk, slug] of Object.entries(BRUSNIKA)) {
      try {
        const files = await photos(await brusnikaPhotos(slug, c), 30);
        if (!files.length) throw new Error('на сайте нет фото');
        res[zk] = files;
        log(`ЖК ${zk} (${slug}): фото с сайта Брусники — ${files.length}`);
      } catch (e) { log(`ЖК ${zk} (${slug}): фото с сайта не обновлены (${e.message})`); }
    }
    await put('feeds/site-photos.json', JSON.stringify(res));
  }

  // 2) ЖК без фида: данные с сайтов застройщиков
  const prev = JSON.parse(await readFile(join(out, 'feeds/site-data.json'), 'utf8').catch(() => '{}'));
  const res = { ...prev }, at = new Date().toISOString().slice(0, 10), report = [];
  for (const [key, s] of Object.entries(SITES).filter(([k]) => want(k))) {
    for (const [zk, slug] of Object.entries(s.ids)) {
      const url = s.url(slug);
      try {
        const body = s.body ? await c.text(url, { method: 'POST', body: s.body(slug), headers: { 'Content-Type': 'application/json' } }) : await c.page(url);
        const raw = s.parse(body, slug);
        if (!raw) throw new Error('в ответе нет данных ЖК — сайт поменялся?');
        const d = clean(raw);
        if (!d.src && !s.body) d.src = url;
        const files = await photos(raw.photos || [], SITE_PHOTOS);
        if (!files.length && !d.about && !d.facts.length) throw new Error('ни фото, ни описания');
        res[zk] = { dev: s.name, ...d, photos: files.length ? files : prev[zk]?.photos || [], at };
        report.push([zk, s.name, 'ok', `фото ${files.length}, описание ${d.about ? 'есть' : 'нет'}, характеристик ${d.facts.length}, особенностей ${d.feats.length}, комнатностей ${d.rooms.length}`]);
        log(`ЖК ${zk} (${s.name}, ${slug}): ${report.at(-1)[3]}`);
      } catch (e) {
        report.push([zk, s.name, 'ошибка', e.message + (prev[zk] ? ' — оставлены данные от ' + prev[zk].at : '')]);
        log(`ЖК ${zk} (${s.name}, ${slug}): не обновлено (${e.message})`);
      }
    }
  }
  await put('feeds/site-media.json', JSON.stringify(known));

  // 3) Квартиры ЖК без фида → feeds/s<id>.json (вид фида) и feeds/media-s<id>.json (адреса планировок на сайте);
  //    список таких ЖК — feeds/site-flats.json. Сайт не ответил — файлы ЖК не трогаются (остаются прежние квартиры).
  const flatIds = new Set(JSON.parse(await readFile(join(out, 'feeds/site-flats.json'), 'utf8').catch(() => '[]')));
  const now = new Date().toISOString();
  for (const [key, F] of Object.entries(FLATS).filter(([k]) => want(k))) {
    const got = [];
    for (const [zk, slug] of Object.entries(F.ids || SITES[key].ids)) {
      try {
        const m = { p: {}, i: {} };
        const flats = (await F.list(c, slug)).map((x) => cleanFlat(F.flat(x), m)).filter(Boolean).slice(0, MAX_FLATS);
        got.push([zk, flats, m]);
      } catch (e) { report.push([zk, s0(key), 'ошибка', 'квартиры: ' + e.message + (flatIds.has(+zk) ? ' — оставлены прежние' : '')]); log(`ЖК ${zk} (${slug}): квартиры не обновлены (${e.message})`); }
    }
    // ни одной квартиры по всем ЖК сайта — скорее сломался разбор, чем всё распродано: прежние данные не трогаем
    if (got.length && !got.some(([, f]) => f.length)) { log(`${s0(key)}: ни одной квартиры — квартиры не обновлены`); continue; }
    for (const [zk, flats, m] of got) {
      const src = res[zk]?.src || '';
      await put(`feeds/media-s${zk}.json`, JSON.stringify(m));
      await put(`feeds/s${zk}.json`, JSON.stringify({ zk: 's' + zk, name: '', source: 'site', fetchedAt: now, count: flats.length, plans: true, meta: { site: src }, flats }));
      if (flats.length) flatIds.add(+zk); else flatIds.delete(+zk);
      if (flats.length && res[zk]) res[zk].rooms = roomsOf(flats); // цены и число квартир в карточке — по самим квартирам
      report.push([zk, s0(key), 'ok', 'квартир ' + flats.length]);
      log(`ЖК ${zk} (${s0(key)}): квартир с сайта — ${flats.length}`);
    }
  }
  await put('feeds/site-data.json', JSON.stringify(res));
  await put('feeds/site-flats.json', JSON.stringify([...flatIds].sort((a, b) => a - b)));
  await writeFlatIndex(out).catch((e) => log('Фильтр квартир (flats.json) не обновлён: ' + e.message));
  await put('feeds/site-report.json', JSON.stringify({ at: new Date().toISOString(), report }));
  log(`Готово: ЖК с данными сайтов — ${Object.keys(res).length}, новых файлов фото — ${saved}.`);
  return { zk: Object.keys(res).length, saved, report };
}

// Обновление внутри сервера (main.js): первый запуск через минуту после старта, дальше — через час после конца предыдущего,
// поэтому запуски не накладываются. В журнал сервера — только сбои и итог. PA_KARTA_SITES=0 — выключить, данные остаются.
export const SITES_EVERY = 60 * 60 * 1000;
export function scheduleSitePhotos({ run = () => syncSitePhotos(OUT, (m) => { if (/не обновлен|Готово/.test(m)) console.log('Сайты застройщиков:', m); }), first = 60 * 1000, every = SITES_EVERY } = {}) {
  let timer, stopped = false;
  const tick = async () => {
    await Promise.resolve().then(run).catch((e) => console.error('Сайты застройщиков:', e.message));
    if (!stopped) { timer = setTimeout(tick, every); timer.unref?.(); }
  };
  timer = setTimeout(tick, first); timer.unref?.();
  return () => { stopped = true; clearTimeout(timer); };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  syncSitePhotos(OUT, console.log, fetchBuf, process.argv.slice(2)).catch((e) => { console.error('Не получилось:', e.message); process.exit(1); });
}
