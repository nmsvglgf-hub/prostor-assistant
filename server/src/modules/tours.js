// Брокер-туры: АУП, консультант и разработчик создают, правят и отменяют туры; каждый сотрудник с доступом к разделу
// сам записывается и отменяет запись. Одна запись на сотрудника (ключ в базе), лимит мест, лист ожидания, отметка явки.
// Кто едет, а кто ждёт — считается по порядку записи (см. tour_signups в schema.sql), поэтому отмена сама поднимает следующего.
import { randomUUID } from 'node:crypto';
import { CoreError, mskDay, csv } from '../kit.js';
import { normalizePhone } from '../crypto.js';
import { KARTA_DIR } from '../dev-feeds.js';
import { words, kartaZks, zkByName as findZk, managersOf } from '../developers.js';
// Лист менеджеров застройщиков разбирается в общем слое (его читает и раздел КВ); имена — для main.js и тестов
export { MANAGERS_CSV, managerRows, stars, byRank } from '../developers.js';

// Роли, которые создают туры и видят телефоны записавшихся (решение владельца 2026-12-08)
export const TOUR_MANAGERS = ['aup', 'consultant', 'developer'];
const MAX_SEATS = 500;
const MAX_ZK = 5; // ЖК в одной поездке
// Ответственный за тур — консультант или один из этих сотрудников (решение владельца 2026-12-11). Ищутся по имени в users:
// все слова имени должны быть в имени сотрудника. Позже список заменит график ответственных из режима АУП.
export const TOUR_RESPONSIBLE = ['Саяпина Александрина', 'Степанов Евгений', 'Мищенков Никита'];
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

// Телефон из листа «9375130001» / «8 937…» → «79375130001», как у сотрудников; не похоже на номер — как написано
const tel = (v) => normalizePhone(v) || str(v, 30); // не похоже на телефон — оставляем как написано в листе
const str = (v, max) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
const isDate = (d) => d === '' || /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d + 'T00:00:00Z')) && new Date(d + 'T00:00:00Z').toISOString().startsWith(d);

export default function tours(ctx) {
  const { one, all, run } = ctx;
  const zks = () => kartaZks(ctx.karta?.dir || KARTA_DIR);
  // Туры из Google-плана без привязки — ЖК карты ищется по названию («ЖК Скай Гарден» ↔ «Скай Гарден»),
  // каждый из нескольких: «Скай Гарден + Сити Бэй», «Северный порт/Мангазея», «О30, Грэйн, Татум»
  const zkByName = (project) => [...new Set(String(project).split(/\s*[+/,]\s*|\s+и\s+/).flatMap((part) => {
    const z = findZk(zks(), part);
    return z ? [z.i] : [];
  }))].slice(0, MAX_ZK);
  // ЖК тура для ответа: номер и название с карты (по названию подписываются фото в каруселях)
  const zkOf = (t) => (t.zks ? t.zks.split(',').map(Number) : zkByName(t.project))
    .map((i) => ({ i, n: zks().find((z) => z.i === i)?.n || '' }));
  // Менеджер застройщика для каждого ЖК тура: сначала менеджеры этого ЖК, нет — этого застройщика; из них лучший (byRank)
  const managerOf = (z) => {
    const m = managersOf(ctx.managers, { n: z.n, d: zks().find((k) => k.i === z.i)?.d || '' })[0];
    return m ? { zk: z.i, developer: m.developer, project: m.project, name: m.name, phone: m.phone, rating: m.rating, stars: m.stars, actual: m.actual } : null;
  };
  const staff = async () => (await all("SELECT id, name, role, phone_enc FROM users WHERE blocked = 0 AND name != '' ORDER BY name"))
    .filter((u) => u.role === 'consultant' || TOUR_RESPONSIBLE.some((n) => named(words(n), u.name)));
  const today = () => mskDay(ctx.now());
  const canManage = (u) => TOUR_MANAGERS.includes(u.role);
  const manager = async (u) => { await ctx.need(u, 'tours'); if (!canManage(u)) throw new CoreError('forbidden', 403); };
  const tourOf = async (id) => (await one('SELECT * FROM tours WHERE id = ?', String(id))) || (() => { throw new CoreError('not_found', 404); })();
  // Уведомления: кто записан и кто из них едет (первые seats по времени записи; лимит не задан — едут все)
  const signed = async (t) => (await all(`SELECT user_id FROM tour_signups WHERE tour_id = ? ORDER BY at, ${ctx.seq}`, t.id)).map((s) => s.user_id);
  const going = async (t) => new Set((await signed(t)).slice(0, t.seats || undefined));
  const label = (t) => `${t.project}${t.date ? ', ' + t.date.split('-').reverse().join('.') : ''}${t.time ? ' в ' + t.time : ''}`;
  const tell = (ids, title, t) => ctx.notify(ids, { kind: 'tours', title, body: label(t), link: '/tours' });
  // Сдвиг списка (кто-то ушёл, мест стало больше или меньше): каждому, у кого поменялось «едет / ожидание»
  const moved = async (before, t) => {
    const now = await going(t), list = await signed(t);
    await tell([...now].filter((id) => !before.has(id)), 'Место освободилось — вы едете на брокер-тур', t);
    await tell([...before].filter((id) => !now.has(id) && list.includes(id)), 'Мест стало меньше — вы в листе ожидания', t);
  };

  // Поля тура из формы. partial — правка: проверяются только присланные поля.
  async function fields(b = {}, partial = false) {
    const f = {};
    const has = (k) => !partial || b[k] !== undefined;
    if (has('date')) { f.date = str(b.date, 10); if (!isDate(f.date)) throw new CoreError('bad_request'); }
    // Время сбора: «10:00» или несколько точек сбора «10:00/12:00», как в Google-плане
    // «9:00» → «09:00», как время из плана
    if (has('time')) { f.time = str(b.time, 17).replace(/\s*\/\s*/g, '/').replace(/(^|\/)(\d):/g, (_, a, h) => `${a}0${h}:`); if (f.time && !/^(([01]\d|2[0-3]):[0-5]\d)(\/([01]\d|2[0-3]):[0-5]\d){0,2}$/.test(f.time)) throw new CoreError('bad_request'); }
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
      const r = b.responsibleId ? (await staff()).find((u) => u.id === String(b.responsibleId)) : null;
      if (b.responsibleId && !r) throw new CoreError('bad_request');
      f.responsible_id = r?.id ?? null; f.responsible = r?.name ?? '';
    }
    if (partial && b.status !== undefined) { if (!['open', 'cancelled'].includes(b.status)) throw new CoreError('bad_request'); f.status = b.status; }
    return f;
  }

  const api = {
    // Все туры (их десятки в год — отдаём целиком) с записями. Телефоны и явку видят только организаторы.
    async tours(u) {
      await ctx.need(u, 'tours');
      const boss = canManage(u);
      // Ответственный: по привязке, а у туров из плана — по имени из графы «Сопровождающий». Телефон видят все — чтобы связаться
      const team = await staff();
      const respOf = (t) => {
        const r = (t.responsible_id && team.find((p) => p.id === t.responsible_id)) || (t.responsible && team.find((p) => named(words(t.responsible), p.name)));
        return r ? { id: r.id, name: r.name, phone: ctx.cipher.decrypt(r.phone_enc) || '' } : null;
      };
      const signups = await all(`SELECT s.tour_id, s.user_id, s.attended, u.name, u.phone_enc FROM tour_signups s JOIN users u ON u.id = s.user_id
        ORDER BY s.at, s.${ctx.seq}`);
      // Список с листа тура: имена и явку видят все, телефоны, офис и «кто записал» — организаторы
      const sheet = await all('SELECT * FROM tour_people ORDER BY sheet, n');
      const list = (await all('SELECT t.*, c.name AS author FROM tours t LEFT JOIN users c ON c.id = t.created_by ORDER BY t.date, t.time, t.created_at')).map((t) => {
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

    async createTour(u, body) {
      await manager(u);
      const f = await fields(body);
      if (f.date && f.date < today()) throw new CoreError('tour_past');
      const id = 't-' + randomUUID().slice(0, 8), at = ctx.now();
      await run(`INSERT INTO tours (id, date, time, project, developer, address, notes, seats, responsible, responsible_id, zks, status, stage, created_by, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?)`, id, f.date, f.time, f.project, f.developer, f.address, f.notes, f.seats, f.responsible ?? '', f.responsible_id ?? null, f.zks ?? '', f.stage, u.id, at, at);
      await ctx.audit(u, 'tour.create', id, `${f.date} ${f.project}`);
      await tell((await ctx.usersWith('tours')).filter((x) => x !== u.id), 'Новый брокер-тур — можно записаться', await tourOf(id));
      return { id };
    },

    // Лист менеджеров застройщиков (вызывает main.js): пустой ответ таблицы известный список не стирает

    // Синхронизация с Google-таблицей (вызывает main.js, не сотрудник): добавляются только строки, которых ещё не было.
    // Тур, уже пришедший из таблицы (тот же ключ) или заведённый вручную (та же дата и ЖК), не трогаем — правки в ассистенте главнее.
    syncTours: (text) => ctx.tx(async () => {
      let added = 0;
      for (const row of sheetTours(text)) {
        let f;
        try { f = await fields(row); } catch (e) { if (e instanceof CoreError) continue; throw e; }
        if (await one('SELECT 1 AS x FROM tours WHERE sheet_key = ?', row.key)) continue;
        const same = await one('SELECT id, time, stage FROM tours WHERE date = ? AND project = ? AND sheet_key IS NULL', f.date, f.project);
        if (same) {
          // Тот же тур уже заведён (ручным переносом): привязываем к строке таблицы и дозаполняем только пустой статус и точки сбора
          await run('UPDATE tours SET sheet_key = ?, stage = ?, time = ? WHERE id = ?', row.key, same.stage || f.stage,
            f.time.startsWith(same.time) ? f.time : same.time, same.id);
          continue;
        }
        const at = ctx.now();
        await run(`INSERT INTO tours (id, date, time, project, developer, address, notes, seats, responsible, status, stage, sheet_key, created_by, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`, 't-' + randomUUID().slice(0, 8), f.date, f.time, f.project, f.developer, f.address, f.notes,
          f.seats, f.responsible, row.status, f.stage, row.key, at, at);
        added++;
      }
      if (added) await ctx.audit(null, 'tour.import', '', `${added} из Google-таблицы`);
      return { added };
    }),

    // Списки участников с листов туров (вызывает main.js): sheets — [{ gid, text }]. Лист привязывается к туру один раз:
    // по дате и слову из названия ЖК; нет такого тура в плане — тур заводится из листа (прошедший — со статусом «состоялся»).
    syncTourLists: (sheets) => ctx.tx(async () => {
      let people = 0, added = 0;
      for (const { gid, name, text } of sheets) {
        const l = tourList(text, name, today());
        if (!l || !isDate(l.date) || !l.people.length) continue; // пустой лист архив не стирает
        let id = (await one('SELECT MAX(tour_id) AS tour_id FROM tour_people WHERE sheet = ?', gid))?.tour_id || (await one('SELECT id FROM tours WHERE sheet_key = ?', 'list:' + gid))?.id;
        if (!id) {
          // «Пэйв» в листе и «Пейв» в плане — одно и то же: сравниваем без регистра и с е вместо э/ё, по началу слова
          const norm = (s) => s.toLowerCase().replace(/[эё]/g, 'е');
          const words = (norm(l.title).match(/[a-zа-я0-9]{3,}/g) || []).filter((w) => !['брокер', 'групп', 'тур', 'автобусный'].includes(w)).map((w) => w.slice(0, 5));
          id = (await all('SELECT id, project FROM tours WHERE date = ?', l.date)).find((t) => words.some((w) => norm(t.project).includes(w)))?.id;
        }
        if (!id) {
          id = 't-' + randomUUID().slice(0, 8);
          const at = ctx.now();
          await run(`INSERT INTO tours (id, date, time, project, seats, status, stage, sheet_key, created_by, created_at, updated_at)
            VALUES (?, ?, '', ?, 0, 'open', ?, ?, NULL, ?, ?)`, id, l.date, l.title.replace(/^ЖК\s+/i, '') || 'Брокер-тур', l.date < today() ? 'done' : '', 'list:' + gid, at, at);
          added++;
        }
        await run('DELETE FROM tour_people WHERE sheet = ?', gid);
        for (const p of l.people) {
          await run(`INSERT INTO tour_people (tour_id, sheet, n, name, phone_enc, office, added_by, tg, came, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            id, gid, p.n, p.name, ctx.cipher.encrypt(p.phone), p.office, p.by, p.tg, p.came, p.note);
          people++;
        }
      }
      if (added) await ctx.audit(null, 'tour.import', '', `${added} из листов туров`);
      return { added, people };
    }),

    // Правка, отмена (status: 'cancelled') и возврат тура. Меньше мест, чем записано, — лишние уходят в лист ожидания.
    async updateTour(u, id, body) {
      await manager(u);
      const t = await tourOf(id), f = await fields(body, true);
      if (f.date && f.date !== t.date && f.date < today()) throw new CoreError('tour_past'); // прошедший тур поправить можно, перенести в прошлое — нет
      const keys = Object.keys(f);
      if (!keys.length) return { ok: true };
      const before = await going(t);
      await run(`UPDATE tours SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, ...keys.map((k) => f[k]), ctx.now(), t.id);
      const action = f.status === 'cancelled' ? 'tour.cancel' : f.status === 'open' && t.status !== 'open' ? 'tour.reopen' : 'tour.update';
      await ctx.audit(u, action, t.id, `${f.date || t.date} ${f.project || t.project}`);
      // Записавшимся — об отмене, возврате и переносе; о сдвиге списка — тем, кого он задел
      const t2 = await tourOf(t.id), who = await signed(t2);
      if (t2.status !== t.status) await tell(who, t2.status === 'cancelled' ? 'Брокер-тур отменён' : 'Брокер-тур снова в плане', t2);
      else if (t2.status === 'open' && (t2.date !== t.date || t2.time !== t.time)) await tell(who, 'Брокер-тур перенесён', t2);
      if (t2.seats !== t.seats) await moved(before, t2);
      return { ok: true };
    },

    // Запись: повторная ничего не меняет (дубля быть не может). Мест нет — сотрудник встаёт в лист ожидания.
    signUp: (u, id) => ctx.tx(async () => {
      await ctx.need(u, 'tours');
      const t = await tourOf(id);
      if (t.status !== 'open' || !t.date || t.date < today()) throw new CoreError('tour_closed');
      if (!ctx.cipher.decrypt(u.phone_enc)) throw new CoreError('phone_required');
      // Повторная запись ничего не добавляет (как INSERT OR IGNORE, но одинаково в SQLite и MS SQL)
      const added = (await run('INSERT INTO tour_signups (tour_id, user_id, at) SELECT ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM tour_signups WHERE tour_id = ? AND user_id = ?)',
        t.id, u.id, ctx.now(), t.id, u.id)).changes;
      const place = (await signed(t)).indexOf(u.id);
      const status = !t.seats || place < t.seats ? 'going' : 'wait'; // лимит не задан — едут все, как в списке туров
      if (added) await ctx.audit(u, status === 'going' ? 'tour.signup' : 'tour.wait', t.id, `${t.date} ${t.project}`);
      return { status };
    }),

    async leave(u, id) {
      await ctx.need(u, 'tours');
      const t = await tourOf(id);
      if (t.date && t.date < today()) throw new CoreError('tour_closed');
      const before = await going(t);
      if (!(await run('DELETE FROM tour_signups WHERE tour_id = ? AND user_id = ?', t.id, u.id)).changes) throw new CoreError('not_found', 404);
      await ctx.audit(u, 'tour.leave', t.id, `${t.date} ${t.project}`);
      before.delete(u.id);
      await moved(before, t);
      return { ok: true };
    },

    // Явка: отмечает организатор в день тура или позже. attended: true / false / null (снять отметку)
    async attend(u, id, userId, { attended }) {
      await manager(u);
      const t = await tourOf(id);
      if (!t.date || t.date > today()) throw new CoreError('tour_not_started');
      if (![true, false, null].includes(attended)) throw new CoreError('bad_request');
      const v = attended === null ? null : attended ? 1 : 0;
      if (!(await run('UPDATE tour_signups SET attended = ? WHERE tour_id = ? AND user_id = ?', v, t.id, String(userId))).changes) throw new CoreError('not_found', 404);
      await ctx.audit(u, 'tour.attend', t.id, `${t.date} ${t.project}: ${(await one('SELECT name FROM users WHERE id = ?', String(userId)))?.name || userId} ${attended === null ? '—' : attended ? 'был' : 'не был'}`);
      return { ok: true };
    }
  };

  const routes = [
    { method: 'GET', path: '/api/tours', run: async (r) => api.tours(await r.user()) },
    { method: 'POST', path: '/api/tours', run: async (r) => api.createTour(await r.user(), r.body) },
    { method: 'PATCH', path: '/api/tours/:id', run: async (r) => api.updateTour(await r.user(), r.params.id, r.body) },
    { method: 'POST', path: '/api/tours/:id/signup', run: async (r) => api.signUp(await r.user(), r.params.id) },
    { method: 'DELETE', path: '/api/tours/:id/signup', run: async (r) => api.leave(await r.user(), r.params.id) },
    { method: 'PUT', path: '/api/tours/:id/attendance/:user', run: async (r) => api.attend(await r.user(), r.params.id, r.params.user, r.body) }
  ];
  return { api, routes };
}
