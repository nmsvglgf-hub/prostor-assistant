// Фиды от застройщиков: XML-фид по ссылке (формат Яндекс Недвижимости — его отдают почти все застройщики
// для Яндекса, ЦИАНа и ДомКлика) → файлы карты feeds/<id ЖК>.json, тот же вид, что у выгрузки karta-sync.js.
// Карта ничего не знает об источнике: читает feeds/index.json, feeds/<id>.json и feeds/flats.json как раньше.
// ЖК, собранные отсюда, записаны в feeds/own.json ({ id ЖК: застройщик }) — karta-sync.js их не перезаписывает.
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { writeFlatIndex } from './karta-sync.js';

export const KARTA_DIR = fileURLToPath(new URL('../../app/modules/karta/', import.meta.url));
const MAX_BYTES = 60 * 1024 * 1024; // крупные застройщики отдают десятки МБ

const readJson = (file, empty) => readFile(file, 'utf8').then(JSON.parse, () => empty);
async function put(file, v) {
  await mkdir(join(file, '..'), { recursive: true });
  await writeFile(file + '.tmp', JSON.stringify(v));
  await rename(file + '.tmp', file); // карта не увидит файл наполовину
}

// Застройщики карты: { имя: [{ i, n }] } из data/karta.json (it.d — застройщик, it.i — номер ЖК, it.n — название)
export async function kartaDevelopers(dir = KARTA_DIR) {
  const items = (await readJson(join(dir, 'data/karta.json'), null))?.DATA?.items || [];
  const out = {};
  for (const it of items) if (it.d && /^\d+$/.test(String(it.i))) (out[it.d] ||= []).push({ i: +it.i, n: String(it.n || '') });
  return out;
}

export async function feedState(dir = KARTA_DIR) {
  const [index, own] = await Promise.all([readJson(join(dir, 'feeds/index.json'), []), readJson(join(dir, 'feeds/own.json'), {})]);
  return { index, own, has: (id) => index.some((x) => String(x) === String(id)) };
}

// ——— Разбор XML (без библиотек: фид — плоский список <offer>) ———
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const text = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '')
  .replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e] ?? m).trim();
const tag = (xml, name) => { const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(xml); return m ? text(m[1]) : ''; };
const val = (xml, name) => { const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(xml); return m ? (tag(m[1], 'value') || text(m[1])) : ''; };
const num = (s) => { const n = parseFloat(String(s).replace(/\s/g, '').replace(',', '.')); return Number.isFinite(n) ? n : null; };
const yes = (s) => /^(1|true|да|yes)$/i.test(s);
const ROMAN = ['I', 'II', 'III', 'IV'];
const FIN = [[/под ключ|дизайн|евро|с мебел/i, 'под ключ'], [/предчистов|white ?box/i, 'предчистовая'], [/чистов/i, 'чистовая'], [/без отдел|черн|нет/i, 'без отделки']];

// Квартиры на продажу → { ЖК из фида: [лот в формате карты] }
export function parseYandexFeed(xml) {
  const byZk = {};
  for (const [, attrs, o] of xml.matchAll(/<offer\b([^>]*)>([\s\S]*?)<\/offer>/gi)) {
    if (!/квартир|flat|апартамент/i.test(tag(o, 'category'))) continue;
    if (tag(o, 'type') && !/продажа|sale/i.test(tag(o, 'type'))) continue;
    const id = (/internal-id\s*=\s*"([^"]+)"/i.exec(attrs) || [])[1];
    if (!id) continue;
    const a = num(val(o, 'area')), p = num(val(o, 'price')), rooms = num(tag(o, 'rooms'));
    const r = yes(tag(o, 'studio')) || rooms === 0 ? 'st' : yes(tag(o, 'open-plan')) ? 'sp' : rooms ? String(Math.min(rooms, 5)) : null;
    const state = tag(o, 'building-state'), year = tag(o, 'built-year'), qn = num(tag(o, 'ready-quarter'));
    const plan = (/<image[^>]*tag\s*=\s*"plan"[^>]*>([\s\S]*?)<\/image>/i.exec(o) || [])[1];
    const fin = tag(o, 'renovation');
    const f = {
      id, r, a, la: num(val(o, 'living-space')), ka: num(val(o, 'kitchen-space')),
      fl: num(tag(o, 'floor')), fls: num(tag(o, 'floors-total')), p, ppm: p && a ? Math.round(p / a) : null,
      b: tag(o, 'building-section').replace(/^корпус\s*/i, '') || '', no: tag(o, 'apartment-number') || tag(o, 'flat-number') || tag(o, 'number') || '',
      done: /hand-over|built|сдан/i.test(state), q: qn >= 1 && qn <= 4 && /^\d{4}$/.test(year) ? `${ROMAN[qn - 1]} кв. ${year}` : '',
      d: fin ? (FIN.find(([re]) => re.test(fin)) || [, fin.toLowerCase()])[1] : '',
      bal: tag(o, 'balcony'), ch: num(tag(o, 'ceiling-height')), url: tag(o, 'url'), pk: plan ? id : ''
    };
    if (plan) f.plan = text(plan);
    for (const k of Object.keys(f)) if (f[k] == null || f[k] === '') delete f[k];
    (byZk[tag(o, 'building-name') || ''] ||= []).push(f);
  }
  return byZk;
}

// «ЖК Скандинавия», «Скандинавия (Москва)» и «СКАНДИНАВИЯ» — один ЖК
const norm = (s) => ` ${String(s).toLowerCase().replace(/ё/g, 'е').replace(/\(.*?\)/g, ' ').replace(/[^a-zа-я0-9]+/g, ' ')} `
  .replace(/ (жк|жилой комплекс|квартал|мфк) /g, ' ').replace(/\s+/g, ' ').trim();

// Лоты фида → ЖК застройщика. Один ЖК у застройщика — всё ему; иначе по названию. Не узнанные названия — в ответ.
export function matchComplexes(byZk, zks) {
  const out = {}, unmatched = [];
  for (const [name, flats] of Object.entries(byZk)) {
    const n = norm(name);
    const zk = zks.length === 1 ? zks[0] : zks.find((z) => norm(z.n) === n) || (n && zks.find((z) => { const m = norm(z.n); return m && (n.includes(m) || m.includes(n)); }));
    if (zk) (out[zk.i] ||= []).push(...flats); else unmatched.push(name || 'без названия');
  }
  return { out, unmatched };
}

export async function fetchFeed(url, fetchImpl = fetch) {
  const r = await fetchImpl(url, { signal: AbortSignal.timeout(120000), headers: { accept: 'application/xml,text/xml,*/*' } });
  if (!r.ok) throw new Error('ответ ' + r.status);
  if (+r.headers?.get?.('content-length') > MAX_BYTES) throw new Error('фид больше 60 МБ');
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > MAX_BYTES) throw new Error('фид больше 60 МБ');
  return buf.toString('utf8');
}

// Записать фиды застройщика в карту. ЖК, которые раньше шли из его фида, а теперь пропали, — убираются из списка карты.
export async function applyDeveloperFeed(developer, xml, zks, dir = KARTA_DIR, now = Date.now()) {
  const { out, unmatched } = matchComplexes(parseYandexFeed(xml), zks);
  const ids = Object.keys(out).map(Number);
  if (!ids.length) throw new Error(unmatched.length ? 'ЖК в фиде не совпали с картой: ' + unmatched.slice(0, 5).join(', ') : 'в фиде нет квартир на продажу');
  const fdir = join(dir, 'feeds');
  let { index, own } = await feedState(dir);
  for (const [id, dev] of Object.entries(own)) if (dev === developer && !out[id]) { delete own[id]; index = index.filter((x) => String(x) !== id); }
  for (const id of ids) {
    const flats = out[id], zk = zks.find((z) => z.i === id);
    const old = await readJson(join(fdir, `${id}.json`), {});
    const plans = Object.fromEntries(flats.filter((f) => f.plan).map((f) => [f.pk, f.plan]));
    for (const f of flats) delete f.plan;
    // Обложку, сайт и фото ЖК (meta) сохраняем от прежней выгрузки — в XML их нет
    await put(join(fdir, `${id}.json`), { zk: id, name: old.name || zk.n, source: 'url', at: now, meta: old.meta || {}, flats, plans: Object.keys(plans).length > 0 });
    if (Object.keys(plans).length) { const m = await readJson(join(fdir, `media-${id}.json`), {}); await put(join(fdir, `media-${id}.json`), { ...m, p: plans }); }
    own[id] = developer;
    if (!index.some((x) => String(x) === String(id))) index.push(id);
  }
  await put(join(fdir, 'own.json'), own);
  await put(join(fdir, 'index.json'), index);
  await writeFlatIndex(dir);
  return { zk: ids, flats: ids.reduce((s, id) => s + out[id].length, 0), unmatched };
}

// Фид отключили: его ЖК уходят из списка карты (файлы остаются — их перезапишет следующая выгрузка или ссылка)
export async function dropDeveloperFeed(developer, dir = KARTA_DIR) {
  const fdir = join(dir, 'feeds');
  const { index, own } = await feedState(dir);
  const gone = Object.keys(own).filter((id) => own[id] === developer);
  if (!gone.length) return;
  for (const id of gone) delete own[id];
  await put(join(fdir, 'own.json'), own);
  await put(join(fdir, 'index.json'), index.filter((x) => !gone.includes(String(x))));
  await writeFlatIndex(dir);
}
