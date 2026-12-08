// Брокер-туры: АУП, консультант и разработчик создают, правят и отменяют туры; каждый сотрудник с доступом к разделу
// сам записывается и отменяет запись. Одна запись на сотрудника (ключ в базе), лимит мест, лист ожидания, отметка явки.
// Кто едет, а кто ждёт — считается по порядку записи (см. tour_signups в schema.sql), поэтому отмена сама поднимает следующего.
import { randomUUID } from 'node:crypto';
import { CoreError, mskDay } from '../kit.js';

// Роли, которые создают туры и видят телефоны записавшихся (решение владельца 2026-12-08)
export const TOUR_MANAGERS = ['aup', 'consultant', 'developer'];
const MAX_SEATS = 500;
const STAGES = ['', 'tbd', 'agreed', 'done'];
// План в Google-таблице: сервер сам забирает его при запуске и раз в час (main.js) и добавляет только новые строки
export const TOUR_SHEET_CSV = 'https://docs.google.com/spreadsheets/d/1L9WhfNccurYFQLSk2pkwr8vkIKsmjNGZ-HaJ8LFbrkY/export?format=csv&gid=1095435533';

// CSV: поля в кавычках могут содержать запятые и переносы строк
export function csv(s) {
  const rows = [[]];
  let f = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c !== '"') f += c; else if (s[i + 1] === '"') { f += '"'; i++; } else q = false; }
    else if (c === '"') q = true;
    else if (c === ',') { rows.at(-1).push(f); f = ''; }
    else if (c === '\n') { rows.at(-1).push(f); f = ''; rows.push([]); }
    else if (c !== '\r') f += c;
  }
  rows.at(-1).push(f);
  return rows;
}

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

const str = (v, max) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
const isDate = (d) => d === '' || /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d + 'T00:00:00Z')) && new Date(d + 'T00:00:00Z').toISOString().startsWith(d);

export default function tours(ctx) {
  const { one, all, run } = ctx;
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
    if (partial && b.status !== undefined) { if (!['open', 'cancelled'].includes(b.status)) throw new CoreError('bad_request'); f.status = b.status; }
    return f;
  }

  const api = {
    // Все туры (их десятки в год — отдаём целиком) с записями. Телефоны и явку видят только организаторы.
    tours(u) {
      ctx.need(u, 'tours');
      const boss = canManage(u);
      const signups = all(`SELECT s.tour_id, s.user_id, s.attended, u.name, u.phone_enc FROM tour_signups s JOIN users u ON u.id = s.user_id
        ORDER BY s.at, s.rowid`);
      const list = all('SELECT t.*, c.name AS author FROM tours t LEFT JOIN users c ON c.id = t.created_by ORDER BY t.date, t.time, t.created_at').map((t) => {
        const people = signups.filter((s) => s.tour_id === t.id).map((s) => ({
          id: s.user_id, name: s.name || 'Без имени', mine: s.user_id === u.id,
          ...(boss ? { phone: ctx.cipher.decrypt(s.phone_enc) || '', attended: s.attended === null ? null : !!s.attended } : {})
        }));
        const limit = t.seats || people.length; // лимит не задан — едут все
        const going = people.slice(0, limit), waiting = people.slice(limit);
        return {
          id: t.id, date: t.date, time: t.time, project: t.project, developer: t.developer, address: t.address, notes: t.notes,
          seats: t.seats, responsible: t.responsible, status: t.status, stage: t.stage, fromSheet: !!t.sheet_key, createdBy: t.author || '',
          going, waiting, free: t.seats ? Math.max(0, t.seats - going.length) : null,
          mine: going.some((p) => p.mine) ? 'going' : waiting.some((p) => p.mine) ? 'wait' : null
        };
      });
      return { today: today(), canManage: boss, tours: list };
    },

    createTour(u, body) {
      manager(u);
      const f = fields(body);
      if (f.date && f.date < today()) throw new CoreError('tour_past');
      const id = 't-' + randomUUID().slice(0, 8), at = ctx.now();
      run(`INSERT INTO tours (id, date, time, project, developer, address, notes, seats, responsible, status, stage, created_by, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?)`, id, f.date, f.time, f.project, f.developer, f.address, f.notes, f.seats, f.responsible, f.stage, u.id, at, at);
      ctx.audit(u, 'tour.create', id, `${f.date} ${f.project}`);
      return { id };
    },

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
