// Фиксация клиентов у застройщиков. Сотрудник с разделом fixation отправляет заявку (клиент, телефон, застройщик, ЖК…)
// и видит только свои заявки — за всё время. Сотрудник с разделом fixation-desk (роль «Фиксатор») видит все заявки,
// фиксирует клиента у застройщика и отвечает: «в работе», «уникален до …» или «не уникален», с комментарием и файлом.
// Ответ пишет одна функция settle — через неё же пойдут ответы застройщиков по API, когда их подключат (source = 'api').
// Карточка клиента — все заявки с одним телефоном (phone_idx — слепой индекс): новая заявка с тем же номером попадает
// в ту же карточку, из карточки добавляют ещё фиксации. Агент видит карточки из своих заявок, фиксатор — из всех.
// Агент может попросить продлить уникальность (extend) или оспорить «не уникален» (dispute) — заявка снова ждёт фиксатора;
// отмечает этап сделки (stage) — из этого считается, сколько фиксаций дошло до сделки. Об ответах, новых заявках
// и о конце срока уникальности приходят уведомления (ctx.notify; напоминания — fixationReminders из main.js раз в час).
import { randomUUID } from 'node:crypto';
import { CoreError, mskDay, rateLimiter } from '../kit.js';
import { normalizePhone } from '../crypto.js';
import { KARTA_DIR, kartaDevelopers } from '../dev-feeds.js';
import { DEAL_STAGES } from '../../../app/core/catalog.js';

export const KINDS = ['Квартира', 'Апартаменты', 'Таунхаус', 'Дом', 'Коммерция', 'Кладовая', 'Машино-место'];
const STATUSES = ['work', 'unique', 'not_unique']; // ответы фиксатора
// Заявка ещё в силе: повторная по тому же клиенту и ЖК не нужна (уникальность с неистёкшим сроком проверяется отдельно)
const OPEN = ['new', 'work', 'extend', 'dispute'];
const STAGES = DEAL_STAGES.map((s) => s.id);
const ANSWER_TITLE = { work: 'Фиксатор взял заявку в работу', unique: 'Клиент уникален', not_unique: 'Клиент не уникален' };
const ruDay = (d) => d.split('-').reverse().join('.');
const FILE_TYPES = /^(image\/(png|jpeg|webp|heic)|application\/pdf)$/;
const MAX_FILE = 3 * 1024 * 1024; // подтверждение застройщика — скриншот или PDF
const MAX_BODY = 4.5 * 1024 * 1024; // файл в base64 + поля
const MAX_OBJECTS = 10; // ЖК в одной отправке

const text = (v, max, required = false) => {
  const s = typeof v === 'string' ? v.trim().replace(/[ \t]+/g, ' ').slice(0, max) : '';
  if (required && !s) throw new CoreError('bad_request');
  return s;
};

export default async function fixations(ctx) {
  const { one, all, run, cipher: c } = ctx;
  const dir = ctx.karta?.dir || KARTA_DIR;
  const newLimit = rateLimiter(30, 60 * 60 * 1000, ctx.now); // заявок в час от сотрудника — от случайных повторов и скриптов
  // Имена и контакты — один запрос и одна расшифровка на сотрудника за список, а не на каждую строку
  const memo = (fn) => { const m = new Map(); return (id) => (m.has(id) ? m.get(id) : m.set(id, fn(id)).get(id)); }; // хранит обещание — запрос один
  const nameOf0 = async (id) => { const u = id && await one('SELECT name, email_enc FROM users WHERE id = ?', id); return u ? u.name || c.decrypt(u.email_enc) : ''; };
  // Имя файла хранится отдельно: в списке не расшифровываем сам файл (до 3 МБ). Старые строки дописываются при первом чтении.
  const fileName = async (r) => {
    if (!r.file_enc) return '';
    if (r.file_name_enc) return c.decrypt(r.file_name_enc);
    const name = JSON.parse(c.decrypt(r.file_enc)).name;
    await run('UPDATE fixations SET file_name_enc = ? WHERE id = ?', c.encrypt(name), r.id);
    return name;
  };

  const view = async (r, desk, nameOf = nameOf0, agentOf = agentOf0) => ({
    id: r.id, client: c.decrypt(r.client_enc), phone: c.decrypt(r.phone_enc), developer: r.developer, zk: r.zk,
    kind: r.kind, budget: r.budget, notes: c.decrypt(r.notes_enc) || '', status: r.status, until: r.until,
    answer: c.decrypt(r.answer_enc) || '', fileName: await fileName(r), request: c.decrypt(r.request_enc) || '', stage: r.stage,
    source: r.source, fixer: await nameOf(r.fixer_id), createdAt: r.created_at, answeredAt: r.answered_at,
    ...(desk ? { agent: await agentOf(r.agent_id) } : {})
  });
  // Фиксатору — как связаться с агентом
  const agentOf0 = async (id) => {
    const u = await one('SELECT name, email_enc, phone_enc FROM users WHERE id = ?', id);
    return u ? { name: u.name, email: c.decrypt(u.email_enc), phone: c.decrypt(u.phone_enc) || '' } : { name: '', email: '', phone: '' };
  };
  // Заявки до карточек (миграция 16) получают индекс телефона при запуске
  for (const r of await all('SELECT id, phone_enc FROM fixations WHERE phone_idx IS NULL')) await run('UPDATE fixations SET phone_idx = ? WHERE id = ?', c.index(c.decrypt(r.phone_enc)), r.id);

  // Заявки (свежие первыми) → карточки клиентов; имя клиента — из последней заявки, свежая активность — выше
  const cards = async (rows, toView) => {
    const m = new Map();
    for (const r of rows) {
      const f = await toView(r), k = r.phone_idx;
      if (!m.has(k)) m.set(k, { phone: f.phone, client: f.client, updatedAt: 0, fixations: [] });
      const card = m.get(k);
      card.fixations.push(f);
      card.updatedAt = Math.max(card.updatedAt, r.answered_at || 0, r.created_at);
    }
    return [...m.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  };
  const row = async (id) => (await one('SELECT * FROM fixations WHERE id = ?', String(id))) || (() => { throw new CoreError('not_found', 404); })();
  const NEWEST = `ORDER BY created_at DESC, ${ctx.seq} DESC`;

  // Ответ по заявке: фиксатор (by) или застройщик по API (by = null, source = 'api')
  async function settle(id, { status, until, answer, file }, by, source = 'manual') {
    const r = await row(id);
    if (!STATUSES.includes(status)) throw new CoreError('bad_request');
    let day = null;
    if (status === 'unique') {
      day = typeof until === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(until) && !isNaN(Date.parse(until + 'T00:00:00Z')) ? until : '';
      if (!day || day < mskDay(ctx.now())) throw new CoreError('fixation_until');
    }
    let fileEnc = r.file_enc, nameEnc = r.file_name_enc; // undefined — файл не меняется, null — убрать
    if (file === null) fileEnc = nameEnc = null;
    else if (file !== undefined) {
      const name = text(file?.name, 120, true), type = String(file?.type || ''), data = String(file?.data || '');
      if (!FILE_TYPES.test(type) || !/^[A-Za-z0-9+/]+=*$/.test(data) || data.length * 0.75 > MAX_FILE) throw new CoreError('bad_file');
      fileEnc = c.encrypt(JSON.stringify({ name, type, data }));
      nameEnc = c.encrypt(name);
    }
    const final = status !== 'work';
    // Новый срок — напоминания о нём начинаются заново
    await run(`UPDATE fixations SET status = ?, until = ?, answer_enc = ?, file_enc = ?, file_name_enc = ?, source = ?, fixer_id = ?, answered_at = ?, reminded = 0 WHERE id = ?`,
      status, day, c.encrypt(text(answer, 2000)), fileEnc, nameEnc, source, by?.id || r.fixer_id, final ? ctx.now() : r.answered_at, r.id);
    // Окончательный ответ можно поправить, но прежний остаётся в журнале
    const was = r.status === 'unique' || r.status === 'not_unique' ? ` (было: ${r.status}${r.until ? ' до ' + r.until : ''})` : '';
    await ctx.audit(by, 'fixation.' + status, r.id, r.zk + was);
    await ctx.notify(r.agent_id, { kind: 'fixation', title: ANSWER_TITLE[status] + (day ? ` до ${ruDay(day)}` : ''), body: `${c.decrypt(r.client_enc)} · ${r.zk}`, link: '/fixation' });
    return view(await row(r.id), true);
  }

  const api = {
    // Застройщики и их ЖК — из карты новостроек; поле в форме свободное, список только подсказывает
    async fixationOptions(user) {
      await ctx.need(user, 'fixation');
      const devs = await kartaDevelopers(dir);
      return {
        kinds: KINDS,
        developers: Object.entries(devs).sort(([a], [b]) => a.localeCompare(b, 'ru'))
          .map(([name, zks]) => ({ name, zk: [...new Set(zks.map((z) => z.n).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ru')) }))
      };
    },

    // Карточки клиентов из своих заявок
    async myFixations(user) {
      await ctx.need(user, 'fixation');
      const names = memo(nameOf0);
      return cards(await all(`SELECT * FROM fixations WHERE agent_id = ? ${NEWEST}`, user.id), (r) => view(r, false, names));
    },

    // Клиент (имя, телефон, примечание) и один или несколько ЖК: objects = [{ developer, zk, kind, budget }]
    // или те же поля прямо в теле. Телефон уже есть в карточке — заявки ложатся в неё. Возвращает карточку клиента.
    async createFixation(user, b = {}) {
      await ctx.need(user, 'fixation');
      const phone = normalizePhone(b.phone);
      if (!phone) throw new CoreError('bad_phone');
      const client = text(b.client, 120, true), notes = c.encrypt(text(b.notes, 2000)), idx = c.index(phone);
      const list = Array.isArray(b.objects) ? b.objects : [b];
      if (!list.length || list.length > MAX_OBJECTS) throw new CoreError('bad_request');
      const objects = list.map((o) => {
        const kind = text(o?.kind, 40);
        if (kind && !KINDS.includes(kind)) throw new CoreError('bad_request');
        return { developer: text(o?.developer, 200, true), zk: text(o?.zk, 200, true), kind, budget: text(o?.budget, 60) };
      });
      // Тот же клиент в тот же ЖК — повтор: своя заявка ещё ждёт ответа или клиент уже уникален (срок не вышел).
      // Проверка и запись — в одной транзакции: два одинаковых запроса подряд не создадут дубль
      const key = (z) => z.toLowerCase().replace(/ё/g, 'е').replace(/^жк\s+/, '');
      await ctx.tx(async () => {
        const busy = new Set((await all('SELECT zk, status, until FROM fixations WHERE agent_id = ? AND phone_idx = ?', user.id, idx))
          .filter((r) => OPEN.includes(r.status) || (r.status === 'unique' && r.until >= mskDay(ctx.now()))).map((r) => key(r.zk)));
        for (const o of objects) {
          if (busy.has(key(o.zk))) throw new CoreError('fixation_duplicate');
          busy.add(key(o.zk)); // и внутри одной отправки
        }
        try { objects.forEach(() => newLimit(user.id)); } catch { throw new CoreError('too_many_fixations', 429); }
        for (const o of objects) await run(`INSERT INTO fixations (id, agent_id, client_enc, phone_enc, phone_idx, developer, zk, kind, budget, notes_enc, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, randomUUID(), user.id, c.encrypt(client), c.encrypt(phone), idx, o.developer, o.zk, o.kind, o.budget, notes, ctx.now());
      });
      await ctx.audit(user, 'fixation.create', idx.slice(0, 12), objects.map((o) => o.zk).join(', '));
      await ctx.notify(await ctx.usersWith('fixation-desk'), { kind: 'fixation', title: objects.length > 1 ? `Новые заявки на фиксацию: ${objects.length}` : 'Новая заявка на фиксацию',
        body: `${client} · ${objects.map((o) => o.zk).join(', ')} · от ${user.name || 'агента'}`, link: '/fixation-desk' });
      return (await cards(await all(`SELECT * FROM fixations WHERE agent_id = ? AND phone_idx = ? ${NEWEST}`, user.id, idx), (r) => view(r, false)))[0];
    },

    // shortcut: все заявки одним списком без постраничной выдачи — хватит на тысячи; больше — добавить фильтр по датам на сервере
    async fixationDesk(user) {
      await ctx.need(user, 'fixation-desk');
      const names = memo(nameOf0), agents = memo(agentOf0);
      return cards(await all(`SELECT * FROM fixations ${NEWEST}`), (r) => view(r, true, names, agents));
    },

    // Агент по своей заявке: extend — продлить уникальность (статус unique), dispute — оспорить «не уникален».
    // Заявка снова ждёт фиксатора; комментарий агента виден фиксатору.
    async requestFixation(user, id, { action, comment } = {}) {
      await ctx.need(user, 'fixation');
      const r = await row(id);
      if (r.agent_id !== user.id) throw new CoreError('not_found', 404);
      const need = { extend: 'unique', dispute: 'not_unique' }[action];
      if (!need) throw new CoreError('bad_request');
      if (r.status !== need) throw new CoreError('fixation_state', 409);
      const note = text(comment, 2000, action === 'dispute'); // спор без объяснения фиксатору не разобрать
      await run('UPDATE fixations SET status = ?, request_enc = ? WHERE id = ?', action, c.encrypt(note), r.id);
      await ctx.audit(user, 'fixation.' + action, r.id, r.zk);
      await ctx.notify(await ctx.usersWith('fixation-desk'), { kind: 'fixation', title: action === 'extend' ? 'Агент просит продлить уникальность' : 'Агент оспаривает «не уникален»',
        body: `${c.decrypt(r.client_enc)} · ${r.zk} · ${user.name || 'агент'}${note ? ': ' + note : ''}`, link: '/fixation-desk' });
      return view(await row(r.id), false);
    },

    // Этап сделки по своей фиксации ('' — снять)
    async setFixationStage(user, id, { stage } = {}) {
      await ctx.need(user, 'fixation');
      const r = await row(id);
      if (r.agent_id !== user.id) throw new CoreError('not_found', 404);
      if (stage !== '' && !STAGES.includes(stage)) throw new CoreError('bad_request');
      await run('UPDATE fixations SET stage = ? WHERE id = ?', stage, r.id);
      await ctx.audit(user, 'fixation.stage', r.id, `${r.zk}: ${stage || '—'}`);
      return view(await row(r.id), false);
    },

    // Раз в час (main.js): агенту — за 7 и за 1 день до конца уникальности и когда она истекла. Каждое — один раз на срок:
    // reminded хранит последнее отправленное (7 → 1 → -1), новый срок от фиксатора его обнуляет.
    // Истёкшие давнее 3 дней не трогаем — иначе первый запуск разбудил бы весь архив.
    async fixationReminders() {
      const today = mskDay(ctx.now()), shift = (n) => mskDay(ctx.now() + n * 864e5);
      let sent = 0;
      for (const r of await all("SELECT id, agent_id, client_enc, zk, until, reminded FROM fixations WHERE status IN ('unique', 'extend') AND until BETWEEN ? AND ?", shift(-3), shift(7))) {
        const step = r.until < today ? -1 : r.until <= shift(1) ? 1 : 7;
        if (r.reminded !== 0 && r.reminded <= step) continue;
        await run('UPDATE fixations SET reminded = ? WHERE id = ?', step, r.id);
        const title = step === -1 ? `Уникальность истекла ${ruDay(r.until)}` : `Уникальность заканчивается ${ruDay(r.until)}`;
        await ctx.notify(r.agent_id, { kind: 'fixation', title, body: `${c.decrypt(r.client_enc)} · ${r.zk}. ${step === -1 ? 'Отправьте заявку заново, если клиент ещё в работе.' : 'Можно попросить продлить в карточке клиента.'}`, link: '/fixation' });
        sent++;
      }
      return { sent };
    },

    async answerFixation(user, id, body = {}) {
      await ctx.need(user, 'fixation-desk');
      return settle(id, body, user);
    },

    // Файл ответа: агенту — только по своей заявке, фиксатору — по любой
    async fixationFile(user, id) {
      const r = await row(id);
      if (!(await ctx.modulesOf(user)).includes('fixation-desk')) {
        await ctx.need(user, 'fixation');
        if (r.agent_id !== user.id) throw new CoreError('not_found', 404);
      }
      if (!r.file_enc) throw new CoreError('not_found', 404);
      return JSON.parse(c.decrypt(r.file_enc));
    }
  };

  const routes = [
    { method: 'GET', path: '/api/fixations', run: async (r) => api.myFixations(await r.user()) },
    { method: 'POST', path: '/api/fixations', run: async (r) => api.createFixation(await r.user(), r.body) },
    { method: 'GET', path: '/api/fixations/options', run: async (r) => api.fixationOptions(await r.user()) },
    { method: 'GET', path: '/api/fixations/desk', run: async (r) => api.fixationDesk(await r.user()) },
    { method: 'POST', path: '/api/fixations/:id/request', run: async (r) => api.requestFixation(await r.user(), r.params.id, r.body) },
    { method: 'PUT', path: '/api/fixations/:id/stage', run: async (r) => api.setFixationStage(await r.user(), r.params.id, r.body) },
    { method: 'PATCH', path: '/api/fixations/:id', maxBody: MAX_BODY, run: async (r) => api.answerFixation(await r.user(), r.params.id, r.body) },
    { method: 'GET', path: '/api/fixations/:id/file', run: async (r) => api.fixationFile(await r.user(), r.params.id) }
  ];
  return { api, routes };
}
