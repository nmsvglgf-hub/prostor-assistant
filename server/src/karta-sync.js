// Фиды, галереи и обложки карты новостроек — на свой сервер.
//   node server/src/karta-sync.js [источник]
// Источник — адрес опубликованной карты (по умолчанию сборка ПРОСТОРа на GitHub Pages) или папка на диске
// с тем же устройством (feeds/, gal/, img/) — например, свежая выгрузка генератора фидов.
// Фото внутри JSON (data:image/…;base64) раскладываются отдельными файлами media/<хеш>.<тип>: браузер берёт
// только нужные фото и кеширует их навсегда, а JSON фида становится лёгким. Галереи — по файлу на ЖК (gal/<id>.json),
// обложки ЖК с фидом — один маленький feeds/covers.json. Запись — через временный файл: карта не увидит файл наполовину.
// Повторный запуск обновляет файлы; уже сохранённые фото не перекачиваются (имя = хеш содержимого).
import { mkdir, writeFile, rename, readFile, access } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

export const DEFAULT_SOURCE = 'https://yushkaaa1818-max.github.io/trade-in-prostor/assistant/karta/';
const OUT = fileURLToPath(new URL('../../app/modules/karta/', import.meta.url));
const MEDIA_URL = '/modules/karta/media/';
const EXT = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png' };
const safeId = (id) => /^[\w-]+$/.test(String(id));

export async function syncKarta(source = DEFAULT_SOURCE, out = OUT, log = console.log) {
  const web = /^https?:/.test(source);
  const read = async (rel) => {
    if (web) {
      const r = await fetch(new URL(rel, source));
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`${rel}: ${r.status}`);
      return Buffer.from(await r.arrayBuffer());
    }
    return readFile(join(source, rel)).catch((e) => (e.code === 'ENOENT' ? null : Promise.reject(e)));
  };
  const readJson = async (rel) => { const b = await read(rel); return b && JSON.parse(b.toString('utf8')); };
  const put = async (rel, data) => {
    const file = join(out, rel);
    await mkdir(join(file, '..'), { recursive: true });
    await writeFile(file + '.tmp', data);
    await rename(file + '.tmp', file);
  };
  const exists = (rel) => access(join(out, rel)).then(() => true, () => false);

  // Все data:image внутри значения → файлы media/, на их месте — адрес
  let saved = 0;
  async function unpack(v) {
    if (typeof v === 'string') {
      const m = /^data:(image\/[a-z+]+);base64,(.+)$/s.exec(v);
      if (!m || !EXT[m[1]]) return v;
      const bin = Buffer.from(m[2], 'base64');
      const name = createHash('sha256').update(bin).digest('hex').slice(0, 32) + '.' + EXT[m[1]];
      if (!(await exists('media/' + name))) { await put('media/' + name, bin); saved++; }
      return MEDIA_URL + name;
    }
    if (Array.isArray(v)) { const a = []; for (const x of v) a.push(await unpack(x)); return a; }
    if (v && typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) o[k] = await unpack(x); return o; }
    return v;
  }
  const json = (v) => JSON.stringify(v);

  // Фиды застройщиков: сам фид, его фото (+ дополнительные пачки фото media-<id>-i<N>, сливаются в одну)
  // id из чужого источника идёт в путь файла: «../» записал бы файл вне папки карты
  const ids = ((await readJson('feeds/index.json')) || []).filter(safeId);
  // ЖК с фидом из центра управления (dev-feeds.js) — их не перезаписываем, в списке карты оставляем
  const own = Object.keys(JSON.parse(await readFile(join(out, 'feeds/own.json'), 'utf8').catch(() => '{}')));
  const oldCovers = JSON.parse(await readFile(join(out, 'feeds/covers.json'), 'utf8').catch(() => '{}'));
  const covers = Object.fromEntries(own.filter((id) => oldCovers[id]).map((id) => [id, oldCovers[id]]));
  for (const id of ids) {
    if (own.includes(String(id))) continue;
    const feed = await readJson(`feeds/${id}.json`);
    if (!feed) { log(`ЖК ${id}: фида нет`); continue; }
    const f = await unpack(feed);
    if (f.meta?.cover) covers[id] = f.meta.cover;
    await put(`feeds/${id}.json`, json(f));
    const media = await readJson(`feeds/media-${id}.json`);
    if (media) {
      if (media.ix) {
        media.i ||= {};
        for (const n of new Set(Object.values(media.ix).filter(safeId))) Object.assign(media.i, (await readJson(`feeds/media-${id}-i${n}.json`)) || {});
        delete media.ix;
      }
      await put(`feeds/media-${id}.json`, json(await unpack(media)));
    }
    log(`ЖК ${id}: фид${media ? ' и фото' : ''}`);
  }
  await put('feeds/covers.json', json(covers));
  await put('feeds/index.json', json([...ids, ...own.map(Number).filter((id) => !ids.some((x) => String(x) === String(id)))]));
  await writeFlatIndex(out);

  // Галереи: пачки gal/p0.json, p1.json… → по файлу на ЖК
  let galleries = 0;
  for (let p = 0; ; p++) {
    const pack = await readJson(`gal/p${p}.json`);
    if (!pack) break;
    for (const [id, list] of Object.entries(pack).filter(([id]) => safeId(id))) { await put(`gal/${id}.json`, json(await unpack(list))); galleries++; }
    log(`галереи: пачка ${p}`);
  }

  // Обложки ЖК (img/<id>.jpg) — только недостающие
  const { DATA } = JSON.parse(await readFile(join(out, 'data/karta.json'), 'utf8'));
  let imgs = 0;
  for (const it of DATA.items.filter((x) => safeId(x.i))) {
    const rel = `img/${it.i}.jpg`;
    if (await exists(rel)) continue;
    const b = await read(rel);
    if (b) { await put(rel, b); imgs++; }
  }
  log(`Готово: фидов ${ids.length}, галерей ${galleries}, новых фото ${saved}, новых обложек ${imgs}.`);
  return { feeds: ids.length, galleries, photos: saved, covers: imgs };
}

// Лоты всех фидов для фильтров карты — один файл feeds/flats.json: { id ЖК: [лот, …] }, у лота только поля фильтров.
// Карта по нему отбирает ЖК («площадь до 40 м²» — ЖК, где есть такой лот); полный фид грузится только у открытого ЖК.
const FLAT_KEYS = ['r', 'a', 'ka', 'fl', 'fls', 'ch', 'p', 'd', 'bal', 'done', 'q'];
export async function writeFlatIndex(out = OUT) {
  const dir = join(out, 'feeds'), ids = JSON.parse(await readFile(join(dir, 'index.json'), 'utf8').catch(() => '[]'));
  const idx = {};
  for (const id of ids) {
    const feed = JSON.parse(await readFile(join(dir, `${id}.json`), 'utf8').catch(() => 'null'));
    if (feed?.flats?.length) idx[id] = feed.flats.map((f) => Object.fromEntries(FLAT_KEYS.filter((k) => f[k] != null && f[k] !== '').map((k) => [k, f[k]])));
  }
  await writeFile(join(dir, 'flats.json.tmp'), JSON.stringify(idx));
  await rename(join(dir, 'flats.json.tmp'), join(dir, 'flats.json'));
  return Object.keys(idx).length;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  syncKarta(process.argv[2] || DEFAULT_SOURCE).catch((e) => { console.error('Не получилось:', e.message); process.exit(1); });
}
