// Фиксация клиентов у застройщиков. Сотрудник с разделом fixation отправляет заявку (клиент, телефон, застройщик, ЖК…)
// и видит только свои заявки — за всё время. Сотрудник с разделом fixation-desk (роль «Фиксатор») видит все заявки,
// фиксирует клиента у застройщика и отвечает: «в работе», «уникален до …» или «не уникален», с комментарием и файлом.
// Ответ пишет одна функция settle — через неё же пойдут ответы застройщиков по API, когда их подключат (source = 'api').
import { randomUUID } from 'node:crypto';
import { CoreError, mskDay } from '../kit.js';
import { normalizePhone } from '../crypto.js';
import { KARTA_DIR, kartaDevelopers } from '../dev-feeds.js';

export const KINDS = ['Квартира', 'Апартаменты', 'Таунхаус', 'Дом', 'Коммерция', 'Кладовая', 'Машино-место'];
const STATUSES = ['work', 'unique', 'not_unique'];
const FILE_TYPES = /^(image\/(png|jpeg|webp|heic)|application\/pdf)$/;
const MAX_FILE = 3 * 1024 * 1024; // подтверждение застройщика — скриншот или PDF
const MAX_BODY = 4.5 * 1024 * 1024; // файл в base64 + поля

const text = (v, max, required = false) => {
  const s = typeof v === 'string' ? v.trim().replace(/[ \t]+/g, ' ').slice(0, max) : '';
  if (required && !s) throw new CoreError('bad_request');
  return s;
};

export default function fixations(ctx) {
  const { one, all, run, cipher: c } = ctx;
  const dir = ctx.karta?.dir || KARTA_DIR;
  const nameOf = (id) => { const u = id && one('SELECT name, email_enc FROM users WHERE id = ?', id); return u ? u.name || c.decrypt(u.email_enc) : ''; };

  const view = (r, desk) => ({
    id: r.id, client: c.decrypt(r.client_enc), phone: c.decrypt(r.phone_enc), developer: r.developer, zk: r.zk,
    kind: r.kind, budget: r.budget, notes: c.decrypt(r.notes_enc) || '', status: r.status, until: r.until,
    answer: c.decrypt(r.answer_enc) || '', fileName: r.file_enc ? JSON.parse(c.decrypt(r.file_enc)).name : '',
    source: r.source, fixer: nameOf(r.fixer_id), createdAt: r.created_at, answeredAt: r.answered_at,
    ...(desk ? { agent: agentOf(r.agent_id) } : {})
  });
  // Фиксатору — как связаться с агентом
  const agentOf = (id) => {
    const u = one('SELECT name, email_enc, phone_enc FROM users WHERE id = ?', id);
    return u ? { name: u.name, email: c.decrypt(u.email_enc), phone: c.decrypt(u.phone_enc) || '' } : { name: '', email: '', phone: '' };
  };
  const row = (id) => one('SELECT * FROM fixations WHERE id = ?', String(id)) || (() => { throw new CoreError('not_found', 404); })();

  // Ответ по заявке: фиксатор (by) или застройщик по API (by = null, source = 'api')
  function settle(id, { status, until, answer, file }, by, source = 'manual') {
    const r = row(id);
    if (!STATUSES.includes(status)) throw new CoreError('bad_request');
    let day = null;
    if (status === 'unique') {
      day = typeof until === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(until) && !isNaN(Date.parse(until + 'T00:00:00Z')) ? until : '';
      if (!day || day < mskDay(ctx.now())) throw new CoreError('fixation_until');
    }
    let fileEnc = r.file_enc; // undefined — файл не меняется, null — убрать
    if (file === null) fileEnc = null;
    else if (file !== undefined) {
      const name = text(file?.name, 120, true), type = String(file?.type || ''), data = String(file?.data || '');
      if (!FILE_TYPES.test(type) || !/^[A-Za-z0-9+/]+=*$/.test(data) || data.length * 0.75 > MAX_FILE) throw new CoreError('bad_file');
      fileEnc = c.encrypt(JSON.stringify({ name, type, data }));
    }
    const final = status !== 'work';
    run(`UPDATE fixations SET status = ?, until = ?, answer_enc = ?, file_enc = ?, source = ?, fixer_id = ?, answered_at = ? WHERE id = ?`,
      status, day, c.encrypt(text(answer, 2000)), fileEnc, source, by?.id || r.fixer_id, final ? ctx.now() : r.answered_at, r.id);
    ctx.audit(by, 'fixation.' + status, r.id, r.zk);
    return view(row(r.id), true);
  }

  const api = {
    // Застройщики и их ЖК — из карты новостроек; поле в форме свободное, список только подсказывает
    async fixationOptions(user) {
      ctx.need(user, 'fixation');
      const devs = await kartaDevelopers(dir);
      return {
        kinds: KINDS,
        developers: Object.entries(devs).sort(([a], [b]) => a.localeCompare(b, 'ru'))
          .map(([name, zks]) => ({ name, zk: [...new Set(zks.map((z) => z.n).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ru')) }))
      };
    },

    myFixations(user) {
      ctx.need(user, 'fixation');
      return all('SELECT * FROM fixations WHERE agent_id = ? ORDER BY created_at DESC', user.id).map((r) => view(r, false));
    },

    createFixation(user, b = {}) {
      ctx.need(user, 'fixation');
      const phone = normalizePhone(b.phone);
      if (!phone) throw new CoreError('bad_phone');
      const kind = text(b.kind, 40);
      if (kind && !KINDS.includes(kind)) throw new CoreError('bad_request');
      const id = randomUUID();
      run(`INSERT INTO fixations (id, agent_id, client_enc, phone_enc, developer, zk, kind, budget, notes_enc, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, id, user.id, c.encrypt(text(b.client, 120, true)), c.encrypt(phone),
      text(b.developer, 200, true), text(b.zk, 200, true), kind, text(b.budget, 60), c.encrypt(text(b.notes, 2000)), ctx.now());
      return view(row(id), false);
    },

    // shortcut: все заявки одним списком без постраничной выдачи — хватит на тысячи; больше — добавить фильтр по датам на сервере
    fixationDesk(user) {
      ctx.need(user, 'fixation-desk');
      return all('SELECT * FROM fixations ORDER BY created_at DESC').map((r) => view(r, true));
    },

    answerFixation(user, id, body = {}) {
      ctx.need(user, 'fixation-desk');
      return settle(id, body, user);
    },

    // Файл ответа: агенту — только по своей заявке, фиксатору — по любой
    fixationFile(user, id) {
      const r = row(id);
      if (!ctx.modulesOf(user).includes('fixation-desk')) {
        ctx.need(user, 'fixation');
        if (r.agent_id !== user.id) throw new CoreError('not_found', 404);
      }
      if (!r.file_enc) throw new CoreError('not_found', 404);
      return JSON.parse(c.decrypt(r.file_enc));
    }
  };

  const routes = [
    { method: 'GET', path: '/api/fixations', run: (r) => api.myFixations(r.user()) },
    { method: 'POST', path: '/api/fixations', run: (r) => api.createFixation(r.user(), r.body) },
    { method: 'GET', path: '/api/fixations/options', run: (r) => api.fixationOptions(r.user()) },
    { method: 'GET', path: '/api/fixations/desk', run: (r) => api.fixationDesk(r.user()) },
    { method: 'PATCH', path: '/api/fixations/:id', maxBody: MAX_BODY, run: (r) => api.answerFixation(r.user(), r.params.id, r.body) },
    { method: 'GET', path: '/api/fixations/:id/file', run: (r) => api.fixationFile(r.user(), r.params.id) }
  ];
  return { api, routes };
}
