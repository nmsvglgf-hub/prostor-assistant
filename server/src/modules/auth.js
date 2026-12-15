// Вход и сессия: пароль, (если включено) код на корпоративную почту, блокировка за перебор,
// выход, смена пароля, телефон.
import { hashPassword, verifyPassword, generateCode, newToken, sha256, normalizeEmail, normalizePhone } from '../crypto.js';
import { CoreError, MAX_FAILED, SESSION_MS, CODE_MS, lockDuration } from '../kit.js';

const SEEN_STEP_MS = 60 * 1000;
// Фиктивный хеш: вход с несуществующей почтой проверяется так же долго — по времени ответа не узнать, есть ли аккаунт
const DUMMY_HASH = await hashPassword('dummy-password-for-timing');

export default function auth(ctx) {
  const { one, run, now, cipher: c, emailCodes } = ctx;

  // Неверный пароль или код: считаем подряд для пары «сотрудник + адрес», на пятом — блокировка с растущим штрафом.
  // Чужой перебор с другого адреса не запирает сотрудника: он входит со своего (решение после аудита 2026-12-11).
  // shortcut: злоумышленник с множеством адресов получает по 5 попыток на адрес; при выданных паролях (12 знаков) это не подбор
  // Счётчик растёт в самой базе: параллельные неверные пароли не перезаписывают друг друга
  const lockOf = async (u, ip) => (await one('SELECT locked_until FROM login_locks WHERE user_id = ? AND ip = ?', u.id, ip))?.locked_until > now();
  const BUMP = ctx.mssql
    ? `MERGE login_locks WITH (HOLDLOCK) AS l USING (SELECT ? AS user_id, ? AS ip, ? AS at) AS s ON l.user_id = s.user_id AND l.ip = s.ip
      WHEN MATCHED THEN UPDATE SET failed = l.failed + 1, at = s.at
      WHEN NOT MATCHED THEN INSERT (user_id, ip, failed, at) VALUES (s.user_id, s.ip, 1, s.at) OUTPUT inserted.failed;`
    : `INSERT INTO login_locks (user_id, ip, failed, at) VALUES (?, ?, 1, ?)
      ON CONFLICT (user_id, ip) DO UPDATE SET failed = failed + 1, at = excluded.at RETURNING failed`;
  const LOCKOUT = ctx.mssql
    ? 'UPDATE login_locks SET failed = 0, lockouts = lockouts + 1 OUTPUT inserted.lockouts WHERE user_id = ? AND ip = ?'
    : 'UPDATE login_locks SET failed = 0, lockouts = lockouts + 1 WHERE user_id = ? AND ip = ? RETURNING lockouts';
  async function failAttempt(u, ip, code) {
    const { failed } = await one(BUMP, u.id, ip, now());
    if (failed >= MAX_FAILED) {
      const { lockouts } = await one(LOCKOUT, u.id, ip);
      await run('UPDATE login_locks SET locked_until = ? WHERE user_id = ? AND ip = ?', now() + lockDuration(lockouts), u.id, ip);
      await ctx.audit(null, 'user.locked', u.id, `${lockouts} · ${ip}`);
      throw new CoreError('locked', 429);
    }
    throw new CoreError(code, 401);
  }

  // Одноразовый код на почту. Возвращает токен, по которому код потом проверяется.
  async function issueCode(u, kind, subject, text, payload = null) {
    const token = newToken();
    const code = generateCode();
    await run('DELETE FROM codes WHERE user_id = ? AND kind = ?', u.id, kind);
    await run('INSERT INTO codes (token_hash, user_id, kind, code_hash, payload, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
      sha256(token), u.id, kind, c.index(`${kind}:${token}:${code}`), payload, now() + CODE_MS);
    try { await ctx.send(ctx.emailOf(u), subject, text(code)); } catch (e) { await run('DELETE FROM codes WHERE token_hash = ?', sha256(token)); throw e; }
    return token;
  }
  // Проверка кода: 5 попыток на код, просроченный или исчерпанный код удаляется
  async function takeCode(token, kind, code, onWrong) {
    const row = await one('SELECT * FROM codes WHERE token_hash = ? AND kind = ?', sha256(String(token || '')), kind);
    if (!row || row.expires_at < now()) throw new CoreError('code_expired', 400);
    if (row.code_hash !== c.index(`${kind}:${token}:${String(code || '').trim()}`)) {
      if (row.attempts + 1 >= MAX_FAILED) await run('DELETE FROM codes WHERE token_hash = ?', row.token_hash);
      else await run('UPDATE codes SET attempts = attempts + 1 WHERE token_hash = ?', row.token_hash);
      await onWrong?.(row);
      throw new CoreError('bad_code', 401);
    }
    await run('DELETE FROM codes WHERE token_hash = ?', row.token_hash);
    return row;
  }

  async function startSession(u, ip) {
    await ctx.cleanup();
    await run('DELETE FROM login_locks WHERE user_id = ? AND ip = ?', u.id, ip);
    await run('UPDATE users SET last_login = ?, last_seen = ? WHERE id = ?', now(), now(), u.id);
    const token = newToken();
    await run('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', sha256(token), u.id, now() + SESSION_MS);
    return { token };
  }

  const api = {
    // Шаг 1: пароль. При emailCodes верный пароль даёт код на корпоративную почту (без почты — уволен — не войти),
    // без него — сразу сессию.
    // ip — адрес запроса (http.js); для блокировки за перебор
    async login({ login, password }, ip = '') {
      const e = normalizeEmail(login);
      const u = e && await ctx.byEmail(e);
      const pass = String(password || '');
      if (!u) { await verifyPassword(pass, DUMMY_HASH); throw new CoreError('bad_credentials', 401); }
      // Заблокирован — та же задержка, что у проверки пароля: по времени ответа не отличить от обычной попытки
      if (await lockOf(u, ip)) { await verifyPassword(pass, DUMMY_HASH); throw new CoreError('locked', 429); }
      if (!(await verifyPassword(pass, u.pass_hash))) await failAttempt(u, ip, 'bad_credentials');
      // Блокировку показываем только после верного пароля — иначе по ответу можно перебирать почты
      if (u.blocked) throw new CoreError('blocked', 403);
      if (!emailCodes) return startSession(u, ip);
      const challenge = await issueCode(u, 'login', 'Код входа — «Ассистент по новостройкам»',
        (code) => `Код для входа: ${code}\nДействует 10 минут.\n\nЕсли вы не входили — смените пароль в профиле и сообщите руководителю.`);
      return { challenge };
    },

    // Шаг 2: код с почты. Неверный код считается как неверный пароль.
    async verifyLogin({ challenge, code }, ip = '') {
      const row = await takeCode(challenge, 'login', code, async (r) => failAttempt(await ctx.byId(r.user_id), ip, 'bad_code'));
      const u = await ctx.byId(row.user_id);
      if (await lockOf(u, ip)) throw new CoreError('locked', 429);
      if (u.blocked) throw new CoreError('blocked', 403);
      return startSession(u, ip);
    },

    // Сотрудник по токену сессии (внутренний объект со строкой базы)
    async session(token) {
      const s = token && await one('SELECT * FROM sessions WHERE token_hash = ?', sha256(String(token)));
      if (!s || s.expires_at < now()) throw new CoreError('unauthorized', 401);
      const u = await one('SELECT * FROM users WHERE id = ?', s.user_id);
      if (!u || u.blocked) throw new CoreError('unauthorized', 401);
      if (!u.last_seen || now() - u.last_seen > SEEN_STEP_MS) await run('UPDATE users SET last_seen = ? WHERE id = ?', now(), u.id);
      // Разработчик в режиме «смотреть как»: всё ядро видит его с выбранной ролью и без прав владельца.
      // view_from — настоящая роль, по ней доступен только сам переключатель (viewAs)
      const as = s.view_as && (await ctx.role(u.role))?.seesAll && await ctx.role(s.view_as);
      return as && !as.seesAll ? { ...u, role: as.id, is_owner: 0, view_from: u.role } : u;
    },

    me: async (u) => ({ ...(await ctx.publicUser(u)), mustChange: !!u.must_change, phone: c.decrypt(u.phone_enc), modules: await ctx.modulesOf(u), roles: (await ctx.roles()).map(({ id, title, ownerGrants }) => ({ id, title, ownerGrants })),
      realRole: u.view_from || u.role }),

    // Переключатель «смотреть как»: только для роли, которая видит всё. role '' или своя — вернуться к своему виду
    async viewAs(token, { role } = {}) {
      const u = await api.session(token);
      if (!(await ctx.role(u.view_from || u.role))?.seesAll) throw new CoreError('forbidden', 403);
      const r = role ? await ctx.role(String(role)) : null;
      if (role && !r) throw new CoreError('bad_role');
      await run('UPDATE sessions SET view_as = ? WHERE token_hash = ?', r && !r.seesAll ? r.id : null, sha256(String(token)));
      await ctx.audit(u, 'user.view_as', u.id, r && !r.seesAll ? r.id : '');
      return api.me(await api.session(token));
    },

    async logout(token) { await run('DELETE FROM sessions WHERE token_hash = ?', sha256(String(token))); },

    async changePassword(u, { oldPassword, newPassword }) {
      if (typeof newPassword !== 'string' || newPassword.length < 10) throw new CoreError('weak_password');
      if (!(await verifyPassword(String(oldPassword || ''), u.pass_hash))) throw new CoreError('bad_credentials', 401);
      if (newPassword === oldPassword) throw new CoreError('same_password');
      await run('UPDATE users SET pass_hash = ?, must_change = 0 WHERE id = ?', await hashPassword(newPassword), u.id);
      await run('DELETE FROM sessions WHERE user_id = ?', u.id);
      await ctx.notify(u.id, { kind: 'account', title: 'Пароль изменён', body: 'Если это были не вы — сразу напишите владельцу ассистента.', link: '/profile' });
      return { ok: true };
    },

    // Телефон: при emailCodes меняется только по коду с корпоративной почты. Сама почта не меняется никогда.
    async requestPhone(u, { phone }) {
      const p = normalizePhone(phone);
      if (!p) throw new CoreError('bad_phone');
      if (!emailCodes) {
        await run('UPDATE users SET phone_enc = ? WHERE id = ?', c.encrypt(p), u.id);
        await ctx.audit(u, 'user.phone', u.id);
        return { phone: p };
      }
      const challenge = await issueCode(u, 'phone', 'Смена телефона — «Ассистент по новостройкам»',
        (code) => `Код для смены телефона на +${p}: ${code}\nДействует 10 минут.\n\nЕсли это не вы — не сообщайте код никому и смените пароль.`, c.encrypt(p));
      return { challenge };
    },

    async confirmPhone(u, { challenge, code }) {
      const row = await takeCode(challenge, 'phone', code);
      if (row.user_id !== u.id) throw new CoreError('code_expired', 400);
      await run('UPDATE users SET phone_enc = ? WHERE id = ?', row.payload, u.id);
      await ctx.audit(u, 'user.phone', u.id);
      return { phone: c.decrypt(row.payload) };
    }
  };

  // limit — поле тела запроса для ограничения частоты (вместе с адресом); session — поставить или снять cookie
  const routes = [
    { method: 'POST', path: '/api/auth/login', limit: 'login', session: 'set', run: (r) => api.login(r.body, r.ip) },
    { method: 'POST', path: '/api/auth/code', limit: 'challenge', session: 'set', run: (r) => api.verifyLogin(r.body, r.ip) },
    { method: 'POST', path: '/api/auth/logout', session: 'clear', run: async (r) => (await api.logout(r.token), { ok: true }) },
    { method: 'POST', path: '/api/auth/password', session: 'clear', run: async (r) => api.changePassword(await r.user(), r.body) },
    { method: 'GET', path: '/api/me', run: async (r) => api.me(await r.user()) },
    { method: 'POST', path: '/api/me/view-as', run: (r) => api.viewAs(r.token, r.body) },
    { method: 'POST', path: '/api/me/phone', run: async (r) => api.requestPhone(await r.user(), r.body) },
    { method: 'POST', path: '/api/me/phone/confirm', run: async (r) => api.confirmPhone(await r.user(), r.body) }
  ];
  return { api, routes };
}
