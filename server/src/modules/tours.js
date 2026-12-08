// Брокер-туры: АУП, консультант и разработчик создают, правят и отменяют туры; каждый сотрудник с доступом к разделу
// сам записывается и отменяет запись. Одна запись на сотрудника (ключ в базе), лимит мест, лист ожидания, отметка явки.
// Кто едет, а кто ждёт — считается по порядку записи (см. tour_signups в schema.sql), поэтому отмена сама поднимает следующего.
import { randomUUID } from 'node:crypto';
import { CoreError, mskDay } from '../kit.js';

// Роли, которые создают туры и видят телефоны записавшихся (решение владельца 2026-12-08)
export const TOUR_MANAGERS = ['aup', 'consultant', 'developer'];
const MAX_SEATS = 500;

const str = (v, max) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d + 'T00:00:00Z')) && new Date(d + 'T00:00:00Z').toISOString().startsWith(d);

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
    if (has('time')) { f.time = str(b.time, 5); if (f.time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(f.time)) throw new CoreError('bad_request'); }
    if (has('project')) { f.project = str(b.project, 200); if (!f.project) throw new CoreError('bad_request'); }
    if (has('seats')) { f.seats = Number(b.seats); if (!Number.isInteger(f.seats) || f.seats < 1 || f.seats > MAX_SEATS) throw new CoreError('bad_request'); }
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
        const going = people.slice(0, t.seats), waiting = people.slice(t.seats);
        return {
          id: t.id, date: t.date, time: t.time, project: t.project, developer: t.developer, address: t.address, notes: t.notes,
          seats: t.seats, responsible: t.responsible, status: t.status, createdBy: t.author || '',
          going, waiting, free: Math.max(0, t.seats - going.length),
          mine: going.some((p) => p.mine) ? 'going' : waiting.some((p) => p.mine) ? 'wait' : null
        };
      });
      return { today: today(), canManage: boss, tours: list };
    },

    createTour(u, body) {
      manager(u);
      const f = fields(body);
      if (f.date < today()) throw new CoreError('tour_past');
      const id = 't-' + randomUUID().slice(0, 8), at = ctx.now();
      run(`INSERT INTO tours (id, date, time, project, developer, address, notes, seats, responsible, status, created_by, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?)`, id, f.date, f.time, f.project, f.developer, f.address, f.notes, f.seats, f.responsible, u.id, at, at);
      ctx.audit(u, 'tour.create', id, `${f.date} ${f.project}`);
      return { id };
    },

    // Перенос плана из Google-таблицы: прошедшие туры тоже (это история). Тур с той же датой и ЖК уже есть или строка
    // неполная — пропускается, поэтому повторный перенос ничего не дублирует.
    importTours: (u, { tours: rows } = {}) => ctx.tx(() => {
      manager(u);
      if (!Array.isArray(rows) || rows.length > MAX_SEATS) throw new CoreError('bad_request');
      let added = 0;
      for (const row of rows) {
        let f;
        try { f = fields(row); } catch { continue; }
        if (one('SELECT 1 FROM tours WHERE date = ? AND project = ?', f.date, f.project)) continue;
        const at = ctx.now();
        run(`INSERT INTO tours (id, date, time, project, developer, address, notes, seats, responsible, status, created_by, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, 't-' + randomUUID().slice(0, 8), f.date, f.time, f.project, f.developer, f.address, f.notes,
          f.seats, f.responsible, row.status === 'cancelled' ? 'cancelled' : 'open', u.id, at, at);
        added++;
      }
      if (added) ctx.audit(u, 'tour.import', '', `${added} из Google-таблицы`);
      return { added, skipped: rows.length - added };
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
      if (t.status !== 'open' || t.date < today()) throw new CoreError('tour_closed');
      if (!ctx.cipher.decrypt(u.phone_enc)) throw new CoreError('phone_required');
      const added = run('INSERT OR IGNORE INTO tour_signups (tour_id, user_id, at) VALUES (?, ?, ?)', t.id, u.id, ctx.now()).changes;
      const place = all('SELECT user_id FROM tour_signups WHERE tour_id = ? ORDER BY at, rowid', t.id).findIndex((s) => s.user_id === u.id);
      const status = place < t.seats ? 'going' : 'wait';
      if (added) ctx.audit(u, status === 'going' ? 'tour.signup' : 'tour.wait', t.id, `${t.date} ${t.project}`);
      return { status };
    }),

    leave(u, id) {
      ctx.need(u, 'tours');
      const t = tourOf(id);
      if (t.date < today()) throw new CoreError('tour_closed');
      if (!run('DELETE FROM tour_signups WHERE tour_id = ? AND user_id = ?', t.id, u.id).changes) throw new CoreError('not_found', 404);
      ctx.audit(u, 'tour.leave', t.id, `${t.date} ${t.project}`);
      return { ok: true };
    },

    // Явка: отмечает организатор в день тура или позже. attended: true / false / null (снять отметку)
    attend(u, id, userId, { attended }) {
      manager(u);
      const t = tourOf(id);
      if (t.date > today()) throw new CoreError('tour_not_started');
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
    { method: 'POST', path: '/api/tours/import', run: (r) => api.importTours(r.user(), r.body) },
    { method: 'PATCH', path: '/api/tours/:id', run: (r) => api.updateTour(r.user(), r.params.id, r.body) },
    { method: 'POST', path: '/api/tours/:id/signup', run: (r) => api.signUp(r.user(), r.params.id) },
    { method: 'DELETE', path: '/api/tours/:id/signup', run: (r) => api.leave(r.user(), r.params.id) },
    { method: 'PUT', path: '/api/tours/:id/attendance/:user', run: (r) => api.attend(r.user(), r.params.id, r.params.user, r.body) }
  ];
  return { api, routes };
}
