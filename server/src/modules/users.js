// Сотрудники: создание аккаунта (пароль — свой или сгенерированный, письмо — по выбору), запрос доступа,
// список для консоли, регистрация списком, новый пароль, первый владелец.
import { randomUUID } from 'node:crypto';
import { hashPassword, generatePassword } from '../crypto.js';
import { CoreError } from '../kit.js';

export default function users(ctx) {
  const { all, run, now, cipher: c } = ctx;
  const jobs = new Map();
  const JOB_KEEP_MS = 24 * 3600 * 1000;

  const sendPassword = (email, password, first) => ctx.send(email,
    first ? 'Доступ к «Ассистенту по новостройкам»' : 'Новый пароль — «Ассистент по новостройкам»',
    `${first ? 'Для вас создан аккаунт' : 'Пароль от аккаунта сброшен'} в «Ассистенте по новостройкам».\n\nЛогин: ${email}\nПароль: ${password}\n${ctx.appUrl ? `Вход: ${ctx.appUrl}\n` : ''}\n${ctx.emailCodes ? 'При входе на эту почту придёт ещё и одноразовый код. ' : ''}Пароль можно сменить в профиле.`);

  // Роль по ключу или названию («rop», «РОП»)
  const roleFrom = async (s) => (await ctx.roles()).find((r) => r.id === s.toLowerCase() || r.title.toLowerCase() === s.toLowerCase());
  // Роль с ownerGrants выдаёт только владелец
  const mayGrant = async (actor, role) => { if ((await ctx.role(role))?.ownerGrants && !actor?.is_owner) throw new CoreError('forbidden', 403); };

  async function createUser({ email, name = '', role = 'agent', password }, actor = null, { sendMail = true } = {}) {
    const e = ctx.corporate(email);
    if (!(await ctx.role(role))) throw new CoreError('bad_role');
    if (password !== undefined && (typeof password !== 'string' || password.length < 10)) throw new CoreError('weak_password');
    const pass = password ?? generatePassword();
    const id = randomUUID();
    const hash = await hashPassword(pass);
    try {
      // Пароль знает не только сотрудник (письмо, разработчик) — при входе попросим сменить
      await run('INSERT INTO users (id, email_idx, email_enc, name, role, pass_hash, must_change, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)',
        id, c.index(e), c.encrypt(e), String(name).trim().slice(0, 80), role, hash, now());
    } catch (err) {
      if (/UNIQUE|duplicate key/.test(err.message)) throw new CoreError('exists', 409);
      throw err;
    }
    if (sendMail) {
      try { await sendPassword(e, pass, true); } catch (err) { await run('DELETE FROM users WHERE id = ?', id); throw err; }
    }
    await ctx.audit(actor, 'user.create', id, role);
    await ctx.notify(id, { kind: 'account', title: 'Добро пожаловать в ассистент', body: 'Здесь, в личном кабинете, — ваши клиенты, сроки и уведомления. Задайте свой пароль в профиле.', link: '/cabinet' });
    // Пароль возвращаем, только если он не ушёл письмом — разработчик передаст его сам
    return { id, password: sendMail ? undefined : pass };
  }

  const api = {
    createUser,

    // Самостоятельный запрос доступа по корпоративной почте. Ответ одинаковый и сразу, есть аккаунт или нет:
    // создание и письмо идут после ответа, поэтому ни текст, ни время ответа не выдают, зарегистрирован ли человек.
    async requestAccess({ email, name }) {
      const e = ctx.corporate(email);
      if (!(await ctx.byEmail(e))) createUser({ email: e, name }).catch((err) => ctx.log('access:', err.code || err.message));
      return { ok: true };
    },

    async users(u) {
      await ctx.need(u, 'dev-console');
      return Promise.all((await all('SELECT * FROM users ORDER BY created_at DESC')).map(ctx.publicUser));
    },

    // Один сотрудник из консоли разработчика
    async addUser(u, { email, name, role = 'agent', password, sendMail = true }) {
      await ctx.need(u, 'dev-console');
      await mayGrant(u, role);
      return createUser({ email, name, role, password: password || undefined }, u, { sendMail: !!sendMail });
    },

    // Регистрация списком: строки «почта; имя; роль». Ответ сразу, аккаунты и письма — в фоне (500 писем — минуты,
    // дольше, чем живёт запрос). Ход виден через bulkStatus. Ошибка в строке не останавливает остальные.
    // Роли, которые выдаёт только владелец, списком не выдаются никому.
    // shortcut: ход задания в памяти процесса — после перезапуска сервера пропадает (аккаунты остаются); при нескольких процессах — в базу
    async bulkRegister(u, { lines }) {
      await ctx.need(u, 'dev-console');
      const rows = String(lines || '').split('\n').map((l) => l.trim()).filter(Boolean);
      if (rows.length > 500) throw new CoreError('too_many');
      const id = randomUUID();
      const job = { total: rows.length, results: [], done: false, at: now() };
      for (const [k, j] of jobs) if (now() - j.at > JOB_KEEP_MS) jobs.delete(k);
      jobs.set(id, job);
      (async () => {
        for (const line of rows) {
          const [email, name = '', role = 'agent'] = line.split(/[;,\t]/).map((s) => s.trim());
          try {
            const r = await roleFrom(role);
            if (!r || r.ownerGrants) throw new CoreError('bad_role');
            await createUser({ email, name, role: r.id }, u);
            job.results.push({ email, ok: true });
          } catch (e) {
            if (!(e instanceof CoreError)) ctx.log('bulk:', e.message);
            job.results.push({ email, ok: false, error: e instanceof CoreError ? e.code : 'bad_request' });
          }
        }
        job.done = true;
      })();
      return { job: id, total: rows.length };
    },

    async bulkStatus(u, id) {
      await ctx.need(u, 'dev-console');
      const j = jobs.get(id);
      if (!j) throw new CoreError('not_found', 404);
      return { total: j.total, done: j.done, results: j.results };
    },

    // Новый пароль сотруднику и снятие блокировки за перебор. Сначала письмо — не ушло, пароль не меняется.
    async resetUserPassword(u, id) {
      await ctx.need(u, 'dev-console');
      const t = await ctx.byId(id);
      // Владельцу пароль сбрасывает только владелец — иначе доступ к консоли позволял бы выключать владельцев
      if (t.is_owner && !u.is_owner) throw new CoreError('forbidden', 403);
      const password = generatePassword();
      const hash = await hashPassword(password);
      await sendPassword(ctx.emailOf(t), password, false);
      await run('UPDATE users SET pass_hash = ?, must_change = 1 WHERE id = ?', hash, t.id);
      await run('DELETE FROM login_locks WHERE user_id = ?', t.id);
      await run('DELETE FROM sessions WHERE user_id = ?', t.id);
      await ctx.audit(u, 'user.reset', t.id);
      return { ok: true };
    },

    // Первый владелец — только из командной строки на сервере (server/src/admin.js)
    async makeOwner(email, name = '') {
      const e = ctx.corporate(email);
      const id = (await ctx.byEmail(e))?.id || (await createUser({ email: e, name, role: 'developer' })).id;
      await run('UPDATE users SET is_owner = 1, blocked = 0 WHERE id = ?', id);
      await ctx.audit(null, 'owner.grant', id, 'cli');
      return id;
    }
  };

  const routes = [
    { method: 'POST', path: '/api/auth/access', limit: 'email', ipLimit: true, run: (r) => api.requestAccess(r.body) },
    { method: 'GET', path: '/api/dev/users', run: async (r) => api.users(await r.user()) },
    { method: 'POST', path: '/api/dev/users', run: async (r) => api.addUser(await r.user(), r.body) },
    { method: 'POST', path: '/api/dev/users/bulk', run: async (r) => api.bulkRegister(await r.user(), r.body) },
    { method: 'GET', path: '/api/dev/bulk/:id', run: async (r) => api.bulkStatus(await r.user(), r.params.id) },
    { method: 'POST', path: '/api/dev/users/:id/reset', run: async (r) => api.resetUserPassword(await r.user(), r.params.id) }
  ];
  return { api, routes };
}
