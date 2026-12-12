// Общее для разделов, которым нужны ЖК карты и контакты застройщиков (брокер-туры, КВ застройщиков):
// список ЖК из data/karta.json, поиск ЖК по названию и менеджеры из Google-листа «Контакты менеджеров застройщиков».
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { csv } from './kit.js';
import { normalizePhone } from './crypto.js';
import { KARTA_DIR } from './dev-feeds.js';

export const words = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').match(/[a-zа-я0-9]+/g) || [];
const str = (v, max) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);

// ЖК карты [{ i, n, d }]; файл перечитывается, только когда его обновил karta-sync (по времени изменения)
const cache = new Map();
export function kartaZks(dir = KARTA_DIR) {
  const file = join(dir, 'data/karta.json');
  let at = 0;
  try { at = statSync(file).mtimeMs; } catch { return []; }
  if (cache.get(file)?.at !== at) {
    let items = [];
    try { items = JSON.parse(readFileSync(file, 'utf8'))?.DATA?.items || []; } catch {}
    cache.set(file, { at, list: items.filter((it) => /^\d+$/.test(String(it.i)) && it.n).map((it) => ({ i: +it.i, n: String(it.n), d: String(it.d || '') })) });
  }
  return cache.get(file).list;
}

// ЖК карты по названию: все слова названия карты есть в искомом («ЖК Скай Гарден» ↔ «Скай Гарден»)
export function zkByName(list, name) {
  const want = words(name).filter((w) => w !== 'жк');
  return list.find((z) => { const n = words(z.n).filter((w) => w !== 'жк'); return n.length && n.every((w) => want.includes(w)); }) || null;
}

// Менеджеры застройщиков — та же Google-таблица, что у раздела сборки «Контакты застройщиков» (лист «Контакты менеджеров
// застройщиков»). main.js забирает её при запуске и раз в час (syncManagers), в базу не пишем — таблицу правят руками.
export const MANAGERS_CSV = 'https://docs.google.com/spreadsheets/d/1fO9oYjMDoZGR5u5162Ry_w6ONnXjyuB3yCN89_TRl10/export?format=csv&gid=718847601';

// Звёзды из графы «Оценка»: «5», «4/5», «★★★★». Пока там слова («хорошо», «плохо») — звёзд нет, null.
export const stars = (v) => { const s = String(v || ''), d = /^\s*([1-5])(?:[.,]\d)?\b/.exec(s), n = (s.match(/★/g) || []).length; return d ? +d[1] : n ? Math.min(5, n) : null; };

// Строки листа: шапка «Застройщик, ЖК, Имя менеджера, Номер телефона, Актуальность контакта на, Оценка, Комментарии»;
// застройщик и ЖК пишутся один раз на группу строк — у следующих строк они те же. Строки без имени и телефона пропускаются.
export function managerRows(text) {
  const rows = csv(text), h = rows.findIndex((r) => /^застройщик$/i.test((r[0] || '').trim()));
  if (h < 0) return [];
  const col = (re) => rows[h].findIndex((c) => re.test(c));
  const c = { project: col(/^\s*жк/i), name: col(/менеджер|^\s*имя/i), phone: col(/телефон/i), actual: col(/актуальн/i), rating: col(/оценк/i) };
  let developer = '', project = '';
  return rows.slice(h + 1).flatMap((r) => {
    const v = (i) => (i < 0 ? '' : str(r[i], 200));
    if (str(r[0], 200)) { developer = str(r[0], 200); project = ''; }
    if (v(c.project)) project = v(c.project);
    const name = v(c.name), phone = v(c.phone);
    if (!name && !phone) return [];
    const a = /(\d{2})\.(\d{2})\.(\d{4})/.exec(v(c.actual));
    return [{ developer, project, name, phone: normalizePhone(phone) || phone, actual: a ? `${a[3]}-${a[2]}-${a[1]}` : '', rating: v(c.rating), stars: stars(v(c.rating)) }];
  });
}
// Лучший менеджер: больше звёзд; без звёзд — «хорошо» выше пустой оценки, «плохо» ниже; дальше — с телефоном и свежее проверенный
const mood = (m) => (/хорош|отлич/i.test(m.rating) ? 1 : /плох/i.test(m.rating) ? -1 : 0);
export const byRank = (a, b) => (b.stars ?? 0) - (a.stars ?? 0) || mood(b) - mood(a) || !!b.phone - !!a.phone || b.actual.localeCompare(a.actual);

// Менеджеры ЖК { n — название, d — застройщик }: сначала менеджеры этого ЖК, нет — этого застройщика; лучшие первыми
const GENERIC = new Set(['гк', 'жк', 'дом', 'москва', 'group', 'груп', 'групп', 'девелопмент', 'development', 'ооо', 'ао', 'пао', 'компания', 'застройщик']);
const key = (s) => words(s).filter((w) => w.length > 2 && !GENERIC.has(w));
const overlap = (a, b) => { const x = key(a), y = key(b); return x.length > 0 && y.length > 0 && (x.every((w) => y.includes(w)) || y.every((w) => x.includes(w))); };
export function managersOf(managers, z) {
  const pool = managers.filter((m) => m.name && overlap(m.project, z.n));
  const list = pool.length ? pool : managers.filter((m) => m.name && z.d && words(m.developer).some((w) => key(z.d).includes(w)));
  return [...list].sort(byRank);
}
