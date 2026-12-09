// Рейтинг застройщиков: ТОП ЕРЗ по объёму текущего строительства (Москва, МО, РФ) с публичного JSON сайта erzrf.ru.
//   node server/src/erz-sync.js            — один запуск сейчас (после 429 — не раньше, чем разрешил сайт)
//   node server/src/erz-sync.js --status   — статус последнего запуска
// Данные — в PA_ERZ_DIR (по умолчанию server/.data/erz/, вне публичной статики): срез на дату публикации
// <территория>/<ГГГГ-ММ-ДД>.json и status.json. Каждый запуск обновляет текущий срез (правки внутри месяца),
// а оставшимся бюджетом докачивает недостающие ежемесячные срезы архива с января 2024 — по несколько за запуск.
// Срез записывается только после проверки (строк = count, id уникальны, поля разобраны) — через временный файл
// и rename; при ошибке прежний срез остаётся, а в status.json — время попытки и ошибка.
// Нагрузка на ЕРЗ: один запрос за раз (файл-замок на папку — и для сервера, и для этой команды), между началами
// запросов ≥ 10 с (robots.txt: Crawl-delay 5), на территорию не больше 25 запросов и 15 минут, включая повторы.
import { mkdir, readFile, writeFile, rename, open, unlink, stat, readdir, access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

export const ERZ_DIR = process.env.PA_ERZ_DIR || fileURLToPath(new URL('../.data/erz/', import.meta.url));
const BASE = 'https://erzrf.ru/erz-rest-oa/top-developers';
export const ARCHIVE_FROM = '2024-01-01';
// Ключи регионов — из справочника сайта (/erz-rest-oa/global/dictionary?type=buildings_regions), РФ — 0.
// topType=0 — объём текущего строительства (в ответе он же приходит как 'p1d').
// shortcut: у РФ ~3000 застройщиков (60 страниц на срез) — храним первые 100; полный список — только с отдельным бюджетом.
export const TERRITORIES = {
  msk: { title: 'Москва', query: { region: 'moskva', regionKey: 143443001 }, page: 'https://erzrf.ru/top-zastroyshchikov/moskva?regionKey=143443001&topType=0' },
  mo: { title: 'Московская область', query: { region: 'moskovskaya-oblast', regionKey: 143449001 }, page: 'https://erzrf.ru/top-zastroyshchikov/moskovskaya-oblast?regionKey=143449001&topType=0' },
  rf: { title: 'Россия', query: { regionKey: 0 }, limit: 100, page: 'https://erzrf.ru/top-zastroyshchikov?regionKey=0&topType=0' }
};
export const LIMITS = {
  gapMs: 10_000, timeoutMs: 30_000, maxRequests: 25, maxRunMs: 15 * 60_000,
  retries: 2, pageSize: 50, maxRetryAfterMs: 2 * 60_000, maxBytes: 2_000_000,
  shrink: 0.5 // меньше половины строк прежнего среза — подозрительно: не публикуем
};
export const DAY_MS = 24 * 60 * 60 * 1000;

class SyncError extends Error {
  constructor(code, message, extra = {}) { super(message); this.code = code; Object.assign(this, extra); }
}
// Эти ошибки касаются всего сайта: остальные территории в этом запуске не трогаем
const STOP_ALL = ['rate_limited', 'forbidden'];

// Числа ЕРЗ приходят то числом, то строкой («+1» у изменения места). null/пусто — «нет данных», а не 0;
// «12 %», «1 000 м²» — ошибка схемы.
export function num(v, what) {
  if (v == null || v === '') return null;
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^[+-]?\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : NaN;
  if (!Number.isFinite(n)) throw new SyncError('bad_schema', `${what}: не число (${JSON.stringify(v).slice(0, 40)})`);
  return n;
}

// «01.12.2026» → «2026-12-01» с проверкой, что такая дата есть
export function pubDate(text) {
  const m = /^(\d\d)\.(\d\d)\.(\d{4})$/.exec(String(text || '').trim());
  if (!m) return null;
  const iso = `${m[3]}-${m[2]}-${m[1]}`;
  return new Date(iso + 'T00:00:00Z').toISOString().slice(0, 10) === iso ? iso : null;
}

// Строка ТОПа → показатели раздела. Сырая строка хранится рядом: всё неподтверждённое остаётся только там.
export function rowOf(r, regionKey) {
  if (!r || typeof r !== 'object') throw new SyncError('bad_schema', 'строка не объект');
  if (!Number.isSafeInteger(r.id) || r.id <= 0) throw new SyncError('bad_schema', 'id: ' + JSON.stringify(r.id));
  if (typeof r.name !== 'string' || !r.name.trim()) throw new SyncError('bad_schema', `${r.id}: нет названия`);
  if (r.region?.id != null && +r.region.id !== regionKey) throw new SyncError('bad_schema', `${r.id}: чужой регион ${r.region.id}`);
  const place = num(r.place, 'place'), m2 = num(r.square, 'square'), share = num(r.regionPercent, 'regionPercent');
  if (!Number.isInteger(place) || place < 1) throw new SyncError('bad_schema', `${r.id}: место ${r.place}`);
  if (m2 == null || m2 < 0) throw new SyncError('bad_schema', `${r.id}: площадь ${r.square}`);
  if (share != null && (share < 0 || share > 100)) throw new SyncError('bad_schema', `${r.id}: доля ${r.regionPercent}`);
  const d = r.delay || {};
  return {
    id: r.id, name: r.name.trim(), place, rf: num(r.rfPlace, 'rfPlace'), change: r.upDown === 'new' ? null : num(r.upDown, 'upDown'), // «new» — новичок рейтинга
    m2, share, rating: num(r.rating, 'rating'),
    delayM2: num(d.deadlineSquare, 'deadlineSquare'), delayPct: num(d.deadlinePercent, 'deadlinePercent'), delayMon: num(d.months, 'months'),
    zk: num(r.counts?.gk, 'counts.gk'), type: typeof r.orgType === 'string' ? r.orgType : null, url: typeof r.urlId === 'string' ? r.urlId : null
  };
}

const readJson = (file) => readFile(file, 'utf8').then(JSON.parse, (e) => (e.code === 'ENOENT' ? null : Promise.reject(e)));
async function putJson(file, data) {
  await mkdir(join(file, '..'), { recursive: true });
  await writeFile(file + '.tmp', JSON.stringify(data));
  await rename(file + '.tmp', file);
}
export const readStatus = (dir = ERZ_DIR) => readJson(join(dir, 'status.json')).then((s) => s || {});
const sliceFile = (dir, territory, date) => join(dir, territory, date + '.json');

// Сохранённые срезы территории по возрастанию даты публикации
export async function snapshots(dir = ERZ_DIR, territory = 'msk') {
  const days = (await readdir(join(dir, territory)).catch(() => [])).filter((f) => /^\d{4}-\d\d-\d\d\.json$/.test(f)).sort();
  const out = [];
  for (const f of days) { const s = await readJson(join(dir, territory, f)); if (s?.rows?.length) out.push(s); }
  return out;
}

// Межпроцессный замок: файл создаётся атомарно (wx). Повисший замок (процесс умер) старше предела запуска — снимается.
async function lock(dir, now, staleMs) {
  const file = join(dir, 'sync.lock');
  await mkdir(dir, { recursive: true });
  for (let i = 0; i < 2; i++) {
    try { const h = await open(file, 'wx'); await h.writeFile(JSON.stringify({ pid: process.pid, at: now() })); await h.close(); return () => unlink(file).catch(() => {}); }
    catch (e) {
      if (e.code !== 'EEXIST') throw e;
      const s = await stat(file).catch(() => null);
      if (s && Date.now() - s.mtimeMs < staleMs) return null;
      await unlink(file).catch(() => {});
    }
  }
  return null;
}

/**
 * Один запуск по всем территориям по очереди: даты → текущий срез → недостающий архив, пока хватает бюджета.
 * fetch/sleep/now подменяются в тестах. Возвращает статус; бросает только при сбое файловой системы.
 */
export async function syncErz({ dir = ERZ_DIR, territories = Object.keys(TERRITORIES), archive = true, fetch = globalThis.fetch,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now, log = console.log, limits = {} } = {}) {
  const L = { ...LIMITS, ...limits };
  const release = await lock(dir, now, (L.maxRunMs + 60_000) * Object.keys(TERRITORIES).length);
  if (!release) { log('ЕРЗ: уже идёт другой запуск'); return { status: 'busy' }; }
  const status = await readStatus(dir);
  try {
    if (status.nextRetryAt > now()) {
      log('ЕРЗ: сайт просил подождать до ' + new Date(status.nextRetryAt).toISOString());
      return { ...status, status: 'waiting' };
    }
    status.lastRunAt = now(); status.nextRetryAt = null;
    let lastStart = 0, budget;
    // Один GET к ЕРЗ: пауза, бюджет территории, таймаут, повторы только на сеть/5xx, 429 — по Retry-After
    const get = async (path, params) => {
      for (let attempt = 0; ; attempt++) {
        const wait = Math.max(0, lastStart + L.gapMs - now()) + (attempt ? L.gapMs * 2 ** (attempt - 1) : 0);
        if (budget.requests >= L.maxRequests) throw new SyncError('budget', `больше ${L.maxRequests} запросов на территорию`);
        if (now() + wait - budget.started > L.maxRunMs) throw new SyncError('budget', 'территория дольше 15 минут');
        if (wait) await sleep(wait);
        lastStart = now(); budget.requests++;
        let res;
        try {
          res = await fetch(`${BASE}${path}?${new URLSearchParams(params)}`, { headers: { 'content-type': 'application/json', accept: 'application/json' }, signal: AbortSignal.timeout(L.timeoutMs) });
        } catch (e) {
          if (attempt < L.retries) { log(`ЕРЗ: сеть (${e.name === 'TimeoutError' ? 'таймаут' : e.message}), повтор`); continue; }
          throw new SyncError('network', e.name === 'TimeoutError' ? 'ЕРЗ не ответил вовремя' : 'ЕРЗ недоступен');
        }
        if (res.status === 429) {
          const ra = res.headers.get('retry-after') || '';
          const ms = /^\d+$/.test(ra.trim()) ? +ra * 1000 : Date.parse(ra) - now();
          const delay = Number.isFinite(ms) && ms > 0 ? ms : 60 * 60_000; // без Retry-After — час
          if (delay <= L.maxRetryAfterMs && attempt < L.retries && now() + delay - budget.started < L.maxRunMs) {
            log(`ЕРЗ: 429, ждём ${Math.ceil(delay / 1000)} с`); lastStart = now() + delay - L.gapMs; continue;
          }
          throw new SyncError('rate_limited', 'ЕРЗ попросил реже обращаться (429)', { nextRetryAt: now() + delay });
        }
        if (res.status === 401 || res.status === 403) throw new SyncError('forbidden', `ЕРЗ закрыл доступ (${res.status})`);
        if (res.status >= 500) {
          if (attempt < L.retries) { log(`ЕРЗ: ${res.status}, повтор`); continue; }
          throw new SyncError('server', `ЕРЗ отвечает ошибкой ${res.status}`);
        }
        if (!res.ok) throw new SyncError('http', `ЕРЗ: ответ ${res.status}`);
        const text = await res.text();
        if (text.length > L.maxBytes) throw new SyncError('bad_schema', 'ответ ЕРЗ слишком большой');
        try { return JSON.parse(text); } catch { throw new SyncError('bad_schema', 'ответ ЕРЗ — не JSON'); }
      }
    };

    // Срез на одну дату публикации: count → страницы min..max (включительно, с 1) → count ещё раз
    const slice = async (id, T, pub) => {
      const params = { topType: 0, ...T.query, datePublication: pub.id };
      const count = async () => {
        const n = await get('/count', { ...params, sort: 'NONE' });
        if (!Number.isSafeInteger(n) || n < 0) throw new SyncError('bad_schema', 'count: ' + JSON.stringify(n).slice(0, 40));
        return n;
      };
      const total = await count();
      if (!total) throw new SyncError('empty', 'ЕРЗ вернул 0 строк');
      const want = Math.min(total, T.limit || Infinity);
      const rows = [], raw = [], seen = new Set();
      for (let min = 1; min <= want; min += L.pageSize) {
        const max = Math.min(min + L.pageSize - 1, want);
        const page = await get('', { ...params, min, max });
        if (!Array.isArray(page)) throw new SyncError('bad_schema', 'страница: не массив');
        if (!page.length) throw new SyncError('incomplete', `пустая страница ${min}–${max} из ${want}`);
        if (page.length > max - min + 1) throw new SyncError('incomplete', `страница ${min}–${max}: ${page.length} строк`);
        let fresh = 0;
        for (const r of page) {
          const row = rowOf(r, T.query.regionKey);
          if (seen.has(row.id)) throw new SyncError('duplicate', `застройщик ${row.id} повторяется`);
          seen.add(row.id); rows.push(row); raw.push(r); fresh++;
        }
        if (!fresh) throw new SyncError('incomplete', 'страница повторилась');
      }
      if (rows.length !== want) throw new SyncError('incomplete', `получено ${rows.length} из ${want}`);
      const again = await count();
      if (again !== total) throw new SyncError('incomplete', `count изменился во время обхода: ${total} → ${again}`);
      return { v: 1, territory: id, source: T.page, sourceUrl: BASE, params, publicationId: pub.id, publicationDate: pub.date,
        fetchedAt: new Date(now()).toISOString(), totalCount: total, loadedCount: rows.length, rows, raw };
    };
    const cost = (T, n) => Math.ceil(Math.min(n, T.limit || Infinity) / L.pageSize) + 2;

    for (const id of territories) {
      const T = TERRITORIES[id], st = { ...status[id] };
      budget = { requests: 0, started: now() };
      st.lastAttemptAt = now();
      try {
        const dates = await get('/dates', { topType: 0, regionKey: T.query.regionKey });
        if (!Array.isArray(dates)) throw new SyncError('bad_schema', 'даты: не массив');
        const pubs = dates.map((d) => ({ id: d?.id, date: pubDate(d?.text) })).filter((d) => Number.isSafeInteger(d.id) && d.date >= ARCHIVE_FROM)
          .sort((a, b) => (a.date < b.date ? 1 : -1));
        if (!pubs.length) throw new SyncError('bad_schema', 'даты: нет ни одной разборчивой');
        // Текущий срез — каждый запуск
        const snap = await slice(id, T, pubs[0]);
        const prev = (await snapshots(dir, id)).at(-1);
        if (prev && snap.loadedCount < prev.loadedCount * L.shrink) {
          await putJson(join(dir, id, 'suspect.json'), snap);
          throw new SyncError('suspect', `строк ${snap.loadedCount} против ${prev.loadedCount} в прошлом срезе — сохранено для проверки`);
        }
        await putJson(sliceFile(dir, id, snap.publicationDate), snap);
        Object.assign(st, { status: 'ok', lastSuccessAt: now(), lastError: null, errorCode: null, publicationDate: snap.publicationDate,
          totalCount: snap.totalCount, loadedCount: snap.loadedCount });
        status[id] = st; await putJson(join(dir, 'status.json'), status); // успех виден сразу, ещё до архива
        log(`ЕРЗ ${T.title}: срез ${snap.publicationDate}, ${snap.loadedCount} строк`);
        // Архив: недостающие прошлые срезы, от новых к старым, пока хватает бюджета; прошлые срезы не меняются
        let missing = 0;
        for (const pub of archive ? pubs.slice(1) : []) {
          if (await access(sliceFile(dir, id, pub.date)).then(() => true, () => false)) continue;
          missing++;
          if (budget.requests + cost(T, snap.totalCount) > L.maxRequests) continue;
          try { await putJson(sliceFile(dir, id, pub.date), await slice(id, T, pub)); missing--; log(`ЕРЗ ${T.title}: архив ${pub.date}`); }
          catch (e) { if (STOP_ALL.includes(e.code)) throw e; log(`ЕРЗ ${T.title}: архив ${pub.date} не получен — ${e.message}`); break; }
        }
        st.archiveMissing = archive ? missing : st.archiveMissing;
      } catch (e) {
        if (!(e instanceof SyncError)) e = new SyncError('bad_schema', e.message);
        Object.assign(st, { status: 'error', lastError: e.message, errorCode: e.code });
        if (e.nextRetryAt) status.nextRetryAt = e.nextRetryAt;
        log(`ЕРЗ ${T.title}: не обновлено — ${e.message}`);
      }
      st.requests = budget.requests;
      status[id] = st;
      await putJson(join(dir, 'status.json'), status);
      if (STOP_ALL.includes(st.errorCode)) break;
    }
    const failed = territories.filter((id) => status[id]?.status !== 'ok' || status[id].lastAttemptAt < status.lastRunAt);
    return { ...status, status: failed.length ? 'error' : 'ok' };
  } finally { await release(); }
}

// Ежедневно, пока работает сервер: первый запуск — через сутки после прошлого (или через минуту, если его не было),
// не раньше, чем разрешил сайт после 429. Выключить: PA_ERZ_SYNC=0 — срезы остаются, раздел показывает последние.
export const nextRunIn = (s, now, every = DAY_MS) => Math.max(60_000, Math.max(s.lastRunAt ? s.lastRunAt + every : 0, s.nextRetryAt || 0) - now);
export function scheduleErz({ dir = ERZ_DIR, run = () => syncErz({ dir }), now = Date.now, every = DAY_MS } = {}) {
  let timer;
  const next = async () => {
    const s = await readStatus(dir).catch(() => ({}));
    timer = setTimeout(async () => { await run().catch((e) => console.error('ЕРЗ:', e.message)); next(); }, nextRunIn(s, now(), every));
    timer.unref?.();
  };
  next();
  return () => clearTimeout(timer);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === '--status') console.log(JSON.stringify(await readStatus(), null, 2));
  else { const s = await syncErz(); process.exit(s.status === 'ok' ? 0 : 1); }
}
