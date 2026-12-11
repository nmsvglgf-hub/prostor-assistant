// Брокер-туры: АУП, консультант и разработчик создают, правят и отменяют туры; каждый сотрудник с доступом к разделу
// сам записывается и отменяет запись. Одна запись на сотрудника (ключ в базе), лимит мест, лист ожидания, отметка явки.
// Кто едет, а кто ждёт — считается по порядку записи (см. tour_signups в schema.sql), поэтому отмена сама поднимает следующего.
import { randomUUID } from 'node:crypto';
import { CoreError, mskDay, csv } from '../kit.js';
import { normalizePhone } from '../crypto.js';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { KARTA_DIR } from '../dev-feeds.js';

// Роли, которые создают туры и видят телефоны записавшихся (решение владельца 2026-12-08)
export const TOUR_MANAGERS = ['aup', 'consultant', 'developer'];
const MAX_SEATS = 500;
const MAX_ZK = 5; // ЖК в одной поездке
// Ответственный за тур — консультант или один из этих сотрудников (решение владельца 2026-12-11). Ищутся по имени в users:
// все слова имени должны быть в имени сотрудника. Позже список заменит график ответственных из режима АУП.
export const TOUR_RESPONSIBLE = ['Саяпина Александрина', 'Степанов Евгений', 'Мищенков Никита'];
const words = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').match(/[a-zа-я0-9]+/g) || [];
const named = (want, name) => { const have = words(name); return want.length > 0 && want.every((w) => have.includes(w)); };
const STAGES = ['', 'tbd', 'agreed', 'done'];
// План в Google-таблице: сервер сам забирает его при запуске и раз в час (main.js) и добавляет только новые строки
export const TOUR_SHEET_CSV = 'https://docs.google.com/spreadsheets/d/1L9WhfNccurYFQLSk2pkwr8vkIKsmjNGZ-HaJ8LFbrkY/export?format=csv&gid=1095435533';

// Строки плана (Дата, Время, Статус, ЖК, Застройщик, Лимит, Контакт организатора, Сопровождающий) → туры.
// Без даты — «в проработке». Опечатка в годе («0202») — год предыдущей строки: план идёт по порядку. Шапка и пустые строки пропускаются.
export function sheetTours(text) {
  let year = '';
  return csv(text).flatMap(([date = '', time = '', stage = '', project = '', developer = '', seats = '', contact = '', responsible = '']) => {
    date = date.trim(); project = project.trim();
    if (!project) return [];
    const d = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(date);
    if (date && !d) return [];
    if (d) { if (/^20\d\d$/.test(d[3])) year = d[3]; else if (year) d[3] = year; else return []; }
    const times = [...time.matchAll(/(\d{1,2}):(\d\d)/g)].map((m) => `${m[1].padStart(2, '0')}:${m[2]}`), st = stage.trim().toLowerCase();
    return [{
      key: `${date}|${project}`, date: d ? `${d[3]}-${d[2].padStart(2, '0')}-${d[1].padStart(2, '0')}` : '',
      time: times.slice(0, 3).join('/'), project, developer, responsible, seats: parseInt(seats, 10) || 0,
      notes: contact.trim() && 'Контакт организатора: ' + contact.trim(),
      stage: st.startsWith('состоял') ? 'done' : st.startsWith('соглас') ? 'agreed' : st.startsWith('уточн') ? 'tbd' : '',
      status: st.startsWith('отмен') ? 'cancelled' : 'open'
    }];
  });
}

// Листы туров: список листов таблицы (страница htmlview) → те, что начинаются с даты («03.12.26 Скай Гарден…»)
export const TOUR_SHEET_INDEX = 'https://docs.google.com/spreadsheets/d/1L9WhfNccurYFQLSk2pkwr8vkIKsmjNGZ-HaJ8LFbrkY/htmlview';
export const tourSheetCsv = (gid) => TOUR_SHEET_CSV.replace(/gid=\d+$/, 'gid=' + gid);
export const sheetIndex = (html) => [...html.matchAll(/items\.push\(\{name: "((?:[^"\\]|\\.)*)", pageUrl: "[^"]*", gid: "(\d+)"/g)]
  .map((m) => ({ name: JSON.parse(`"${m[1]}"`), gid: m[2] })).filter((s) => /^\d{2}\.\d{2}/.test(s.name));

// Лист тура: 1-я строка «Брокер-тур ДД.ММ.ГГГГ в ЖК …», 2-я — шапка, дальше участники:
// №, ФИО, телефон, офис, кто записал, «добавлен в ТГ», затем «пришел» или примечание (в старых листах)
// Дата не в первой строке — из названия листа («19.11.26 ЗИЛАРТ», «10.09. Первый Квартал»); без года — год today, если дата не дальше полугода вперёд.
export function tourList(text, name = '', today = '') {
  const [head = [], , ...rows] = csv(text);
  let d = /(\d{2})\.(\d{2})\.(20\d\d)/.exec(head[0] || ''), title;
  if (d) title = head[0].slice(d.index + 10);
  else {
    const n = /^(\d{2})\.(\d{2})(?:\.(\d{2}))?\.?\s*(.*)$/.exec(name.trim());
    if (!n || !today) return null;
    let y = n[3] ? '20' + n[3] : today.slice(0, 4);
    if (!n[3] && `${y}-${n[2]}-${n[1]}` > mskDay(Date.parse(today) + 183 * 864e5)) y = String(y - 1);
    d = [, n[1], n[2], y];
    title = /\d|ЖК/.test(head[0] || '') ? head[0].replace(/^брокер-тур\s*/i, '') : n[4];
  }
  const yes = (v) => (/^да/i.test(v.trim()) ? 1 : /^нет/i.test(v.trim()) ? 0 : null);
  const came = /пришел|пришёл/i.test(head[6] || '');
  return {
    date: `${d[3]}-${d[2]}-${d[1]}`,
    title: str(title.replace(/^\s*(в\s+)?/i, ''), 200),
    // n — номер строки листа, а не графа «№»: она бывает пустой или с повторами, а n — ключ в базе
    people: rows.flatMap(([, name = '', phone = '', office = '', by = '', tg = '', g = ''], i) => (str(name, 120) ? [{
      n: i + 1, name: str(name, 120), phone: tel(phone), office: str(office, 80), by: str(by, 120),
      tg: yes(tg), came: came ? yes(g) : null, note: came ? '' : str(g, 300)
    }] : []))
  };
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

// Телефон из листа «9375130001» / «8 937…» → «79375130001», как у сотрудников; не похоже на номер — как написано
const tel = (v) => normalizePhone(v) || str(v, 30); // не похоже на телефон — оставляем как написано в листе
const str = (v, max) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
const isDate = (d) => d === '' || /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d + 'T00:00:00Z')) && new Date(d + 'T00:00:00Z').toISOString().startsWith(d);

export default function tours(ctx) {
  const { one, all, run } = ctx;
  // ЖК карты [{ i, n, d }] из data/karta.json; файл перечитывается, только когда его обновил karta-sync
  const kartaFile = join(ctx.karta?.dir || KARTA_DIR, 'data/karta.json');
  let karta = { at: -1, list: [] };
  const zks = () => {
    let at = 0;
    try { at = statSync(kartaFile).mtimeMs; } catch { return []; }
    if (at !== karta.at) {
      let items = [];
      try { items = JSON.parse(readFileSync(kartaFile, 'utf8'))?.DATA?.items || []; } catch {}
      karta = { at, list: items.filter((it) => /^\d+$/.test(String(it.i)) && it.n).map((it) => ({ i: +it.i, n: String(it.n), d: String(it.d || '') })) };
    }
    return karta.list;
  };
  // Туры из Google-плана без привязки — ЖК карты ищется по названию («ЖК Скай Гарден» ↔ «Скай Гарден»),
  // каждый из нескольких: «Скай Гарден + Сити Бэй», «Северный порт/Мангазея», «О30, Грэйн, Татум»
  const zkByName = (project) => [...new Set(String(project).split(/\s*[+/,]\s*|\s+и\s+/).flatMap((part) => {
    const want = words(part).filter((w) => w !== 'жк');
    const z = zks().find((z) => { const n = words(z.n).filter((w) => w !== 'жк'); return n.length && n.every((w) => want.includes(w)); });
    return z ? [z.i] : [];
  }))].slice(0, MAX_ZK);
  // ЖК тура для ответа: номер и название с карты (по названию подписываются фото в каруселях)
  const zkOf = (t) => (t.zks ? t.zks.split(',').map(Number) : zkByName(t.project))
    .map((i) => ({ i, n: zks().find((z) => z.i === i)?.n || '' }));
  // Менеджер застройщика для каждого ЖК тура: сначала менеджеры этого ЖК, нет — этого застройщика; из них лучший (byRank)
  let managers = [];
  const GENERIC = new Set(['гк', 'жк', 'москва', 'group', 'груп', 'групп', 'девелопмент', 'development', 'ооо', 'ао', 'пао', 'компания', 'застройщик']);
  const key = (s) => words(s).filter((w) => w.length > 2 && !GENERIC.has(w));
  const overlap = (a, b) => { const x = key(a), y = key(b); return x.length > 0 && y.length > 0 && (x.every((w) => y.includes(w)) || y.every((w) => x.includes(w))); };
  const managerOf = (z) => {
    const kz = zks().find((k) => k.i === z.i);
    const pool = managers.filter((m) => m.name && overlap(m.project, z.n));
    const list = pool.length ? pool : managers.filter((m) => m.name && kz?.d && words(m.developer).some((w) => key(kz.d).includes(w)));
    const m = [...list].sort(byRank)[0];
    return m ? { zk: z.i, developer: m.developer, project: m.project, name: m.name, phone: m.phone, rating: m.rating, stars: m.stars, actual: m.actual } : null;
  };
  const staff = () => all("SELECT id, name, role, phone_enc FROM users WHERE blocked = 0 AND name != '' ORDER BY name")
    .filter((u) => u.role === 'consultant' || TOUR_RESPONSIBLE.some((n) => named(words(n), u.name)));
  const today = () => mskDay(ctx.now());
  const canManage = (u) => TOUR_MANAGERS.includes(u.role);
  const manager = (u) => { ctx.need(u, 'tours'); if (!canManage(u)) throw new CoreError('forbidden', 403); };
  const tourOf = (id) => one('SELECT * FROM tours WHERE id = ?', String(id)) || (() => { throw new CoreError('not_found', 404); })();

  // Поля тура из формы. partial — правка: проверяются только присланные поля.
  function fields(b = {}, partial = false) {
    const f = {};
    const has = (k) => !partial || b[k] !== undefined;
    if (has('date')) { f.date = str(b.date, 10); if (!isDate(f.date)) throw new CoreError('bad_request'); }
    // Время сбора: «10:00» или несколько точек сбора «10:00/12:00», как в Google-плане
    if (has('time')) { f.time = str(b.time, 17).replace(/\s*\/\s*/g, '/'); if (f.time && !/^(([01]\d|2[0-3]):[0-5]\d)(\/([01]\d|2[0-3]):[0-5]\d){0,2}$/.test(f.time)) throw new CoreError('bad_request'); }
    if (has('project')) { f.project = str(b.project, 200); if (!f.project) throw new CoreError('bad_request'); }
    if (has('seats')) { f.seats = Number(b.seats ?? 0); if (!Number.isInteger(f.seats) || f.seats < 0 || f.seats > MAX_SEATS) throw new CoreError('bad_request'); }
    if (has('stage')) { f.stage = str(b.stage, 10); if (!STAGES.includes(f.stage)) throw new CoreError('bad_request'); }
    for (const [k, max] of [['developer', 120], ['address', 300], ['notes', 2000], ['responsible', 120]]) if (has(k)) f[k] = str(b[k], max);
    if (has('zk')) {
      // Номер ЖК или список номеров; пусто — без привязки
      const ids = [...new Set((Array.isArray(b.zk) ? b.zk : b.zk === '' || b.zk == null ? [] : [b.zk]).map(Number))];
      if (ids.length > MAX_ZK || !ids.every((i) => Number.isInteger(i) && i > 0)) throw new CoreError('bad_request');
      f.zks = ids.join(',');
    }
    if (b.responsibleId !== undefined) {
      // Ответственный — только из списка; имя записывается и в responsible, чтобы его видели и там, где читают текст
      const r = b.responsibleId ? staff().find((u) => u.id === String(b.responsibleId)) : null;
      if (b.responsibleId && !r) throw new CoreError('bad_request');
      f.responsible_id = r?.id ?? null; f.responsible = r?.name ?? '';
    }
    if (partial && b.status !== undefined) { if (!['open', 'cancelled'].includes(b.status)) throw new CoreError('bad_request'); f.status = b.status; }
    return f;
  }

  const api = {
    // Все туры (их десятки в год — отдаём целиком) с записями. Телефоны и явку видят только организаторы.
    tours(u) {
      ctx.need(u, 'tours');
      const boss = canManage(u);
      // Ответственный: по привязке, а у туров из плана — по имени из графы «Сопровождающий». Телефон видят все — чтобы связаться
      const team = staff();
      const respOf = (t) => {
        const r = (t.responsible_id && team.find((p) => p.id === t.responsible_id)) || (t.responsible && team.find((p) => named(words(t.responsible), p.name)));
        return r ? { id: r.id, name: r.name, phone: ctx.cipher.decrypt(r.phone_enc) || '' } : null;
      };
      const signups = all(`SELECT s.tour_id, s.user_id, s.attended, u.name, u.phone_enc FROM tour_signups s JOIN users u ON u.id = s.user_id
        ORDER BY s.at, s.rowid`);
      // Список с листа тура: имена и явку видят все, телефоны, офис и «кто записал» — организаторы
      const sheet = all('SELECT * FROM tour_people ORDER BY sheet, n');
      const list = all('SELECT t.*, c.name AS author FROM tours t LEFT JOIN users c ON c.id = t.created_by ORDER BY t.date, t.time, t.created_at').map((t) => {
        const zk = zkOf(t);
        const people = signups.filter((s) => s.tour_id === t.id).map((s) => ({
          id: s.user_id, name: s.name || 'Без имени', mine: s.user_id === u.id,
          ...(boss ? { phone: ctx.cipher.decrypt(s.phone_enc) || '', attended: s.attended === null ? null : !!s.attended } : {})
        }));
        const limit = t.seats || people.length; // лимит не задан — едут все
        const going = people.slice(0, limit), waiting = people.slice(limit);
        return {
          id: t.id, date: t.date, time: t.time, project: t.project, developer: t.developer, address: t.address, notes: t.notes,
          seats: t.seats, responsible: t.responsible, resp: respOf(t), zk, managers: [...new Map(zk.map(managerOf).filter(Boolean).map((m) => [m.name + m.phone, m])).values()], status: t.status, stage: t.stage, fromSheet: !!t.sheet_key, createdBy: t.author || '',
          going, waiting,
          sheet: sheet.filter((p) => p.tour_id === t.id).map((p) => ({ name: p.name, came: p.came === null ? null : !!p.came,
            ...(boss ? { phone: ctx.cipher.decrypt(p.phone_enc) || '', office: p.office, by: p.added_by, tg: p.tg === null ? null : !!p.tg, note: p.note } : {}) })),
          free: t.seats ? Math.max(0, t.seats - going.length) : null,
          mine: going.some((p) => p.mine) ? 'going' : waiting.some((p) => p.mine) ? 'wait' : null
        };
      });
      // Организаторам — для формы: ЖК карты и кого можно назначить ответственным
      return { today: today(), canManage: boss, tours: list, ...(boss ? { zks: zks(), staff: team.map((p) => ({ id: p.id, name: p.name })) } : {}) };
    },

    createTour(u, body) {
      manager(u);
      const f = fields(body);
      if (f.date && f.date < today()) throw new CoreError('tour_past');
      const id = 't-' + randomUUID().slice(0, 8), at = ctx.now();
      run(`INSERT INTO tours (id, date, time, project, developer, address, notes, seats, responsible, responsible_id, zks, status, stage, created_by, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?)`, id, f.date, f.time, f.project, f.developer, f.address, f.notes, f.seats, f.responsible ?? '', f.responsible_id ?? null, f.zks ?? '', f.stage, u.id, at, at);
      ctx.audit(u, 'tour.create', id, `${f.date} ${f.project}`);
      return { id };
    },

    // Лист менеджеров застройщиков (вызывает main.js): пустой ответ таблицы известный список не стирает
    syncManagers(text) { const next = managerRows(text); if (next.length) managers = next; return next.length; },

    // Синхронизация с Google-таблицей (вызывает main.js, не сотрудник): добавляются только строки, которых ещё не было.
    // Тур, уже пришедший из таблицы (тот же ключ) или заведённый вручную (та же дата и ЖК), не трогаем — правки в ассистенте главнее.
    syncTours: (text) => ctx.tx(() => {
      let added = 0;
      for (const row of sheetTours(text)) {
        let f;
        try { f = fields(row); } catch { continue; }
        if (one('SELECT 1 FROM tours WHERE sheet_key = ?', row.key)) continue;
        const same = one('SELECT id, time, stage FROM tours WHERE date = ? AND project = ? AND sheet_key IS NULL', f.date, f.project);
        if (same) {
          // Тот же тур уже заведён (ручным переносом): привязываем к строке таблицы и дозаполняем только пустой статус и точки сбора
          run('UPDATE tours SET sheet_key = ?, stage = ?, time = ? WHERE id = ?', row.key, same.stage || f.stage,
            f.time.startsWith(same.time) ? f.time : same.time, same.id);
          continue;
        }
        const at = ctx.now();
        run(`INSERT INTO tours (id, date, time, project, developer, address, notes, seats, responsible, status, stage, sheet_key, created_by, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`, 't-' + randomUUID().slice(0, 8), f.date, f.time, f.project, f.developer, f.address, f.notes,
          f.seats, f.responsible, row.status, f.stage, row.key, at, at);
        added++;
      }
      if (added) ctx.audit(null, 'tour.import', '', `${added} из Google-таблицы`);
      return { added };
    }),

    // Списки участников с листов туров (вызывает main.js): sheets — [{ gid, text }]. Лист привязывается к туру один раз:
    // по дате и слову из названия ЖК; нет такого тура в плане — тур заводится из листа (прошедший — со статусом «состоялся»).
    syncTourLists: (sheets) => ctx.tx(() => {
      let people = 0, added = 0;
      for (const { gid, name, text } of sheets) {
        const l = tourList(text, name, today());
        if (!l || !isDate(l.date) || !l.people.length) continue; // пустой лист архив не стирает
        let id = one('SELECT tour_id FROM tour_people WHERE sheet = ? LIMIT 1', gid)?.tour_id || one('SELECT id FROM tours WHERE sheet_key = ?', 'list:' + gid)?.id;
        if (!id) {
          // «Пэйв» в листе и «Пейв» в плане — одно и то же: сравниваем без регистра и с е вместо э/ё, по началу слова
          const norm = (s) => s.toLowerCase().replace(/[эё]/g, 'е');
          const words = (norm(l.title).match(/[a-zа-я0-9]{3,}/g) || []).filter((w) => !['брокер', 'групп', 'тур', 'автобусный'].includes(w)).map((w) => w.slice(0, 5));
          id = all('SELECT id, project FROM tours WHERE date = ?', l.date).find((t) => words.some((w) => norm(t.project).includes(w)))?.id;
        }
        if (!id) {
          id = 't-' + randomUUID().slice(0, 8);
          const at = ctx.now();
          run(`INSERT INTO tours (id, date, time, project, seats, status, stage, sheet_key, created_by, created_at, updated_at)
            VALUES (?, ?, '', ?, 0, 'open', ?, ?, NULL, ?, ?)`, id, l.date, l.title.replace(/^ЖК\s+/i, '') || 'Брокер-тур', l.date < today() ? 'done' : '', 'list:' + gid, at, at);
          added++;
        }
        run('DELETE FROM tour_people WHERE sheet = ?', gid);
        for (const p of l.people) {
          run(`INSERT INTO tour_people (tour_id, sheet, n, name, phone_enc, office, added_by, tg, came, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            id, gid, p.n, p.name, ctx.cipher.encrypt(p.phone), p.office, p.by, p.tg, p.came, p.note);
          people++;
        }
      }
      if (added) ctx.audit(null, 'tour.import', '', `${added} из листов туров`);
      return { added, people };
    }),

    // Правка, отмена (status: 'cancelled') и возврат тура. Меньше мест, чем записано, — лишние уходят в лист ожидания.
    updateTour(u, id, body) {
      manager(u);
      const t = tourOf(id), f = fields(body, true);
      const keys = Object.keys(f);
      if (!keys.length) return { ok: true };
      run(`UPDATE tours SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, ...keys.map((k) => f[k]), ctx.now(), t.id);
      const action = f.status === 'cancelled' ? 'tour.cancel' : f.status === 'open' && t.status !== 'open' ? 'tour.reopen' : 'tour.update';
      ctx.audit(u, action, t.id, `${f.date || t.date} ${f.project || t.project}`);
      return { ok: true };
    },

    // Запись: повторная ничего не меняет (дубля быть не может). Мест нет — сотрудник встаёт в лист ожидания.
    signUp: (u, id) => ctx.tx(() => {
      ctx.need(u, 'tours');
      const t = tourOf(id);
      if (t.status !== 'open' || !t.date || t.date < today()) throw new CoreError('tour_closed');
      if (!ctx.cipher.decrypt(u.phone_enc)) throw new CoreError('phone_required');
      const added = run('INSERT OR IGNORE INTO tour_signups (tour_id, user_id, at) VALUES (?, ?, ?)', t.id, u.id, ctx.now()).changes;
      const place = all('SELECT user_id FROM tour_signups WHERE tour_id = ? ORDER BY at, rowid', t.id).findIndex((s) => s.user_id === u.id);
      const status = !t.seats || place < t.seats ? 'going' : 'wait'; // лимит не задан — едут все, как в списке туров
      if (added) ctx.audit(u, status === 'going' ? 'tour.signup' : 'tour.wait', t.id, `${t.date} ${t.project}`);
      return { status };
    }),

    leave(u, id) {
      ctx.need(u, 'tours');
      const t = tourOf(id);
      if (t.date && t.date < today()) throw new CoreError('tour_closed');
      if (!run('DELETE FROM tour_signups WHERE tour_id = ? AND user_id = ?', t.id, u.id).changes) throw new CoreError('not_found', 404);
      ctx.audit(u, 'tour.leave', t.id, `${t.date} ${t.project}`);
      return { ok: true };
    },

    // Явка: отмечает организатор в день тура или позже. attended: true / false / null (снять отметку)
    attend(u, id, userId, { attended }) {
      manager(u);
      const t = tourOf(id);
      if (!t.date || t.date > today()) throw new CoreError('tour_not_started');
      if (![true, false, null].includes(attended)) throw new CoreError('bad_request');
      const v = attended === null ? null : attended ? 1 : 0;
      if (!run('UPDATE tour_signups SET attended = ? WHERE tour_id = ? AND user_id = ?', v, t.id, String(userId)).changes) throw new CoreError('not_found', 404);
      ctx.audit(u, 'tour.attend', t.id, `${t.date} ${t.project}: ${one('SELECT name FROM users WHERE id = ?', String(userId))?.name || userId} ${attended === null ? '—' : attended ? 'был' : 'не был'}`);
      return { ok: true };
    }
  };

  const routes = [
    { method: 'GET', path: '/api/tours', run: (r) => api.tours(r.user()) },
    { method: 'POST', path: '/api/tours', run: (r) => api.createTour(r.user(), r.body) },
    { method: 'PATCH', path: '/api/tours/:id', run: (r) => api.updateTour(r.user(), r.params.id, r.body) },
    { method: 'POST', path: '/api/tours/:id/signup', run: (r) => api.signUp(r.user(), r.params.id) },
    { method: 'DELETE', path: '/api/tours/:id/signup', run: (r) => api.leave(r.user(), r.params.id) },
    { method: 'PUT', path: '/api/tours/:id/attendance/:user', run: (r) => api.attend(r.user(), r.params.id, r.params.user, r.body) }
  ];
  return { api, routes };
}
