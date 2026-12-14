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
  const lockOf = (u, ip) => one('SELECT locked_until FROM login_locks WHERE user_id = ? AND ip = ?', u.id, ip)?.locked_until > now();
  function failAttempt(u, ip, code) {
    const { failed } = one(`INSERT INTO login_locks (user_id, ip, failed, at) VALUES (?, ?, 1, ?)
      ON CONFLICT (user_id, ip) DO UPDATE SET failed = failed + 1, at = excluded.at RETURNING failed`, u.id, ip, now());
    if (failed >= MAX_FAILED) {
      const { lockouts } = one('UPDATE login_locks SET failed = 0, lockouts = lockouts + 1 WHERE user_id = ? AND ip = ? RETURNING lockouts', u.id, ip);
      run('UPDATE login_locks SET locked_until = ? WHERE user_id = ? AND ip = ?', now() + lockDuration(lockouts), u.id, ip);
      ctx.audit(null, 'user.locked', u.id, `${lockouts} · ${ip}`);
      throw new CoreError('locked', 429);
    }
    throw new CoreError(code, 401);
  }

  // Одноразовый код на почту. Возвращает токен, по которому код потом проверяется.
  async function issueCode(u, kind, subject, text, payload = null) {
    const token = newToken();
    const code = generateCode();
    run('DELETE FROM codes WHERE user_id = ? AND kind = ?', u.id, kind);
    run('INSERT INTO codes (token_hash, user_id, kind, code_hash, payload, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
      sha256(token), u.id, kind, c.index(`${kind}:${token}:${code}`), payload, now() + CODE_MS);
    try { await ctx.send(ctx.emailOf(u), subject, text(code)); } catch (e) { run('DELETE FROM codes WHERE token_hash = ?', sha256(token)); throw e; }
    return token;
  }
  // Проверка кода: 5 попыток на код, просроченный или исчерпанный код удаляется
  function takeCode(token, kind, code, onWrong) {
    const row = one('SELECT * FROM codes WHERE token_hash = ? AND kind = ?', sha256(String(token || '')), kind);
    if (!row || row.expires_at < now()) throw new CoreError('code_expired', 400);
    if (row.code_hash !== c.index(`${kind}:${token}:${String(code || '').trim()}`)) {
      if (row.attempts + 1 >= MAX_FAILED) run('DELETE FROM codes WHERE token_hash = ?', row.token_hash);
      else run('UPDATE codes SET attempts = attempts + 1 WHERE token_hash = ?', row.token_hash);
      onWrong?.(row);
      throw new CoreError('bad_code', 401);
    }
    run('DELETE FROM codes WHERE token_hash = ?', row.token_hash);
    return row;
  }

  function startSession(u, ip) {
    ctx.cleanup();
    run('DELETE FROM login_locks WHERE user_id = ? AND ip = ?', u.id, ip);
    run('UPDATE users SET last_login = ?, last_seen = ? WHERE id = ?', now(), now(), u.id);
    const token = newToken();
    run('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', sha256(token), u.id, now() + SESSION_MS);
    return { token };
  }

  const api = {
    // Шаг 1: пароль. При emailCodes верный пароль даёт код на корпоративную почту (без почты — уволен — не войти),
    // без него — сразу сессию.
    // ip — адрес запроса (http.js); для блокировки за перебор
    async login({ login, password }, ip = '') {
      const e = normalizeEmail(login);
      const u = e && ctx.byEmail(e);
      const pass = String(password || '');
      if (!u) { await verifyPassword(pass, DUMMY_HASH); throw new CoreError('bad_credentials', 401); }
      // Заблокирован — та же задержка, что у проверки пароля: по времени ответа не отличить от обычной попытки
      if (lockOf(u, ip)) { await verifyPassword(pass, DUMMY_HASH); throw new CoreError('locked', 429); }
      if (!(await verifyPassword(pass, u.pass_hash))) failAttempt(u, ip, 'bad_credentials');
      // Блокировку показываем только после верного пароля — иначе по ответу можно перебирать почты
      if (u.blocked) throw new CoreError('blocked', 403);
      if (!emailCodes) return startSession(u, ip);
      const challenge = await issueCode(u, 'login', 'Код входа — «Ассистент по новостройкам»',
        (code) => `Код для входа: ${code}\nДействует 10 минут.\n\nЕсли вы не входили — смените пароль в профиле и сообщите руководителю.`);
      return { challenge };
    },

    // Шаг 2: код с почты. Неверный код считается как неверный пароль.
    verifyLogin({ challenge, code }, ip = '') {
      const row = takeCode(challenge, 'login', code, (r) => failAttempt(ctx.byId(r.user_id), ip, 'bad_code'));
      const u = ctx.byId(row.user_id);
      if (lockOf(u, ip)) throw new CoreError('locked', 429);
      if (u.blocked) throw new CoreError('blocked', 403);
      return startSession(u, ip);
    },

    // Сотрудник по токену сессии (внутренний объект со строкой базы)
    session(token) {
      const s = token && one('SELECT * FROM sessions WHERE token_hash = ?', sha256(String(token)));
      if (!s || s.expires_at < now()) throw new CoreError('unauthorized', 401);
      const u = one('SELECT * FROM users WHERE id = ?', s.user_id);
      if (!u || u.blocked) throw new CoreError('unauthorized', 401);
      if (!u.last_seen || now() - u.last_seen > SEEN_STEP_MS) run('UPDATE users SET last_seen = ? WHERE id = ?', now(), u.id);
      // Разработчик в режиме «смотреть как»: всё ядро видит его с выбранной ролью и без прав владельца.
      // view_from — настоящая роль, по ней доступен только сам переключатель (viewAs)
      const as = s.view_as && ctx.role(u.role)?.seesAll && ctx.role(s.view_as);
      return as && !as.seesAll ? { ...u, role: as.id, is_owner: 0, view_from: u.role } : u;
    },

    me: (u) => ({ ...ctx.publicUser(u), mustChange: !!u.must_change, phone: c.decrypt(u.phone_enc), modules: ctx.modulesOf(u), roles: ctx.roles().map(({ id, title, ownerGrants }) => ({ id, title, ownerGrants })),
      realRole: u.view_from || u.role }),

    // Переключатель «смотреть как»: только для роли, которая видит всё. role '' или своя — вернуться к своему виду
    viewAs(token, { role } = {}) {
      const u = api.session(token);
      if (!ctx.role(u.view_from || u.role)?.seesAll) throw new CoreError('forbidden', 403);
      const r = role ? ctx.role(String(role)) : null;
      if (role && !r) throw new CoreError('bad_role');
      run('UPDATE sessions SET view_as = ? WHERE token_hash = ?', r && !r.seesAll ? r.id : null, sha256(String(token)));
      ctx.audit(u, 'user.view_as', u.id, r && !r.seesAll ? r.id : '');
      return api.me(api.session(token));
    },

    logout(token) { run('DELETE FROM sessions WHERE token_hash = ?', sha256(String(token))); },

    async changePassword(u, { oldPassword, newPassword }) {
      if (typeof newPassword !== 'string' || newPassword.length < 10) throw new CoreError('weak_password');
      if (!(await verifyPassword(String(oldPassword || ''), u.pass_hash))) throw new CoreError('bad_credentials', 401);
      if (newPassword === oldPassword) throw new CoreError('same_password');
      run('UPDATE users SET pass_hash = ?, must_change = 0 WHERE id = ?', await hashPassword(newPassword), u.id);
      run('DELETE FROM sessions WHERE user_id = ?', u.id);
      ctx.notify(u.id, { kind: 'account', title: 'Пароль изменён', body: 'Если это были не вы — сразу напишите владельцу ассистента.', link: '/profile' });
      return { ok: true };
    },

    // Телефон: при emailCodes меняется только по коду с корпоративной почты. Сама почта не меняется никогда.
    async requestPhone(u, { phone }) {
      const p = normalizePhone(phone);
      if (!p) throw new CoreError('bad_phone');
      if (!emailCodes) {
        run('UPDATE users SET phone_enc = ? WHERE id = ?', c.encrypt(p), u.id);
        ctx.audit(u, 'user.phone', u.id);
        return { phone: p };
      }
      const challenge = await issueCode(u, 'phone', 'Смена телефона — «Ассистент по новостройкам»',
        (code) => `Код для смены телефона на +${p}: ${code}\nДействует 10 минут.\n\nЕсли это не вы — не сообщайте код никому и смените пароль.`, c.encrypt(p));
      return { challenge };
    },

    confirmPhone(u, { challenge, code }) {
      const row = takeCode(challenge, 'phone', code);
      if (row.user_id !== u.id) throw new CoreError('code_expired', 400);
      run('UPDATE users SET phone_enc = ? WHERE id = ?', row.payload, u.id);
      ctx.audit(u, 'user.phone', u.id);
      return { phone: c.decrypt(row.payload) };
    }
  };

  // limit — поле тела запроса для ограничения частоты (вместе с адресом); session — поставить или снять cookie
  const routes = [
    { method: 'POST', path: '/api/auth/login', limit: 'login', session: 'set', run: (r) => api.login(r.body, r.ip) },
    { method: 'POST', path: '/api/auth/code', limit: 'challenge', session: 'set', run: (r) => api.verifyLogin(r.body, r.ip) },
    { method: 'POST', path: '/api/auth/logout', session: 'clear', run: (r) => (api.logout(r.token), { ok: true }) },
    { method: 'POST', path: '/api/auth/password', session: 'clear', run: (r) => api.changePassword(r.user(), r.body) },
    { method: 'GET', path: '/api/me', run: (r) => api.me(r.user()) },
    { method: 'POST', path: '/api/me/view-as', run: (r) => api.viewAs(r.token, r.body) },
    { method: 'POST', path: '/api/me/phone', run: (r) => api.requestPhone(r.user(), r.body) },
    { method: 'POST', path: '/api/me/phone/confirm', run: (r) => api.confirmPhone(r.user(), r.body) }
  ];
  return { api, routes };
}
