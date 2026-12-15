import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createCore, MAX_FAILED, LOCK_MS, lockDuration, mskDay } from '../src/core.js';
import { createApi, rateLimiter } from '../src/http.js';
import { sqliteDb } from '../src/db/sqlite.js';
import { testDb } from '../src/db/for-tests.js';
import { legacyRole } from '../../app/core/catalog.js';

async function setup({ failMail = () => false, emailCodes = true, db } = {}) {
  let t = Date.UTC(2026, 11, 3, 9, 0);
  const sent = [];
  const core = await createCore({
    db: db || await testDb(), dataKey: randomBytes(32).toString('base64'), log: () => {},
    mail: async (m) => { if (failMail(m)) throw new Error('smtp down'); sent.push(m); }, corpDomains: ['prostor.test'], emailCodes, now: () => t
  });
  const last = (email, re) => sent.findLast((m) => m.to === email && re.test(m.text)).text;
  const passwordFor = (email) => last(email, /Пароль: /).match(/Пароль: (\S+)/)[1];
  const codeFor = (email) => last(email, /Код /).match(/: (\d{6})/)[1];
  // Полный вход: пароль → код с почты → сессия
  const signIn = async (email, password = passwordFor(email)) => {
    const { challenge, token } = await core.login({ login: email, password });
    return await core.session(token ?? (await core.verifyLogin({ challenge, code: codeFor(email) })).token);
  };
  const owner = async () => { await core.makeOwner('own@prostor.test'); return signIn('own@prostor.test'); };
  return { core, sent, passwordFor, codeFor, signIn, owner, tick: (ms) => (t += ms) };
}
// Подождать фоновую работу (создание аккаунта после ответа)
const settle = async (cond) => { for (let i = 0; i < 100 && !(await cond()); i++) await new Promise((r) => setTimeout(r, 10)); };

test('доступ только с корпоративной почты; ответ не выдаёт, есть ли аккаунт', async () => {
  const { core, sent } = await setup();
  await assert.rejects(core.requestAccess({ email: 'a@gmail.com' }), { code: 'not_corporate' });
  assert.deepEqual(await core.requestAccess({ email: 'Anna@Prostor.test', name: 'Анна' }), { ok: true });
  await settle(() => sent.length);
  assert.equal(sent.length, 1);
  assert.match(sent[0].text, /Логин: anna@prostor.test/);
  assert.deepEqual(await core.requestAccess({ email: 'anna@prostor.test' }), { ok: true });
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(sent.length, 1);
});

test('вход в два шага: без кода с почты сессии нет', async () => {
  const { core, passwordFor, codeFor, signIn } = await setup();
  await core.createUser({ email: 'b@prostor.test' });
  const { challenge } = await core.login({ login: 'b@prostor.test', password: passwordFor('b@prostor.test') });
  await assert.rejects(() => core.session(challenge), { code: 'unauthorized' });
  await assert.rejects(() => core.verifyLogin({ challenge, code: '000000' === codeFor('b@prostor.test') ? '111111' : '000000' }), { code: 'bad_code' });
  const u = await signIn('b@prostor.test');
  assert.equal((await core.me(u)).role, 'agent');
  assert.ok((await core.me(u)).lastLogin);
});

test('коды с почты выключены: вход сразу по паролю, телефон меняется без кода', async () => {
  const { core, passwordFor, sent } = await setup({ emailCodes: false });
  await core.createUser({ email: 'n@prostor.test' });
  const { token } = await core.login({ login: 'n@prostor.test', password: passwordFor('n@prostor.test') });
  assert.equal((await core.me(await core.session(token))).email, 'n@prostor.test');
  assert.equal(sent.length, 1);
  assert.doesNotMatch(sent[0].text, /одноразовый код/);
  assert.deepEqual(await core.requestPhone(await core.session(token), { phone: '89001112233' }), { phone: '79001112233' });
});

test('5 неверных попыток (пароль или код) — блокировка, каждая следующая вдвое дольше', async () => {
  const { core, passwordFor, tick } = await setup();
  await core.createUser({ email: 'c@prostor.test' });
  const bad = () => core.login({ login: 'c@prostor.test', password: 'wrong' });
  for (let i = 1; i < MAX_FAILED; i++) await assert.rejects(bad(), { code: 'bad_credentials' });
  await assert.rejects(bad(), { code: 'locked' });
  await assert.rejects(core.login({ login: 'c@prostor.test', password: passwordFor('c@prostor.test') }), { code: 'locked' });
  tick(LOCK_MS + 1);
  // Неверные коды тоже считаются
  const { challenge } = await core.login({ login: 'c@prostor.test', password: passwordFor('c@prostor.test') });
  for (let i = 0; i < 4; i++) await assert.rejects(() => core.verifyLogin({ challenge, code: 'x' }), { code: 'bad_code' });
  await assert.rejects(bad(), { code: 'locked' }); // 4 + 1 = 5
  tick(LOCK_MS + 1);
  await assert.rejects(core.login({ login: 'c@prostor.test', password: passwordFor('c@prostor.test') }), { code: 'locked' });
  assert.equal(lockDuration(20), 24 * 3600 * 1000);
});

test('блокировка за перебор — только для адреса, с которого перебирали; сброс пароля снимает её', async () => {
  const { core, passwordFor, owner } = await setup({ emailCodes: false });
  const own = await owner();
  const { id } = await core.createUser({ email: 'v@prostor.test' });
  for (let i = 1; i < MAX_FAILED; i++) await assert.rejects(core.login({ login: 'v@prostor.test', password: 'wrong' }, '6.6.6.6'), { code: 'bad_credentials' });
  await assert.rejects(core.login({ login: 'v@prostor.test', password: 'wrong' }, '6.6.6.6'), { code: 'locked' });
  await assert.rejects(core.login({ login: 'v@prostor.test', password: passwordFor('v@prostor.test') }, '6.6.6.6'), { code: 'locked' });
  assert.ok((await core.users(own)).find((u) => u.id === id).locked);
  assert.ok((await core.login({ login: 'v@prostor.test', password: passwordFor('v@prostor.test') }, '10.0.0.5')).token); // сотрудник со своего адреса входит
  await core.resetUserPassword(own, id);
  assert.ok(!(await core.users(own)).find((u) => u.id === id).locked);
  assert.ok((await core.login({ login: 'v@prostor.test', password: passwordFor('v@prostor.test') }, '6.6.6.6')).token);
});

test('выданный пароль просим сменить при входе; новый пароль не может совпасть со старым', async () => {
  const { core, passwordFor } = await setup({ emailCodes: false });
  await core.createUser({ email: 'w@prostor.test' });
  const old = passwordFor('w@prostor.test');
  const u = await core.session((await core.login({ login: 'w@prostor.test', password: old })).token);
  assert.equal((await core.me(u)).mustChange, true);
  await assert.rejects(core.changePassword(u, { oldPassword: old, newPassword: old }), { code: 'same_password' });
  await core.changePassword(u, { oldPassword: old, newPassword: 'свой-пароль-123' });
  assert.equal((await core.me(await core.session((await core.login({ login: 'w@prostor.test', password: 'свой-пароль-123' })).token))).mustChange, false);
});

test('20 неверных паролей одновременно — блокировка, а не одна ошибка на всех', async () => {
  const { core } = await setup({ emailCodes: false });
  await core.createUser({ email: 'p@prostor.test' });
  const r = await Promise.allSettled(Array.from({ length: 20 }, () => core.login({ login: 'p@prostor.test', password: 'wrong' })));
  assert.ok(r.some((x) => x.reason?.code === 'locked'));
});

test('сбой почты: аккаунт не создаётся, код не выдаётся, пароль не меняется', async () => {
  let down = false;
  const { core, signIn, owner, passwordFor } = await setup({ failMail: () => down });
  const own = await owner();
  down = true;
  await assert.rejects(core.createUser({ email: 'd@prostor.test' }), { code: 'mail_failed' });
  assert.ok(!(await core.users(own)).some((u) => u.email === 'd@prostor.test'));
  const { job } = await core.bulkRegister(own, { lines: 'e@prostor.test\nf@prostor.test\ng@prostor.test; Г; Разработчик' });
  await settle(async () => (await core.bulkStatus(own, job)).done);
  assert.deepEqual((await core.bulkStatus(own, job)).results.map((r) => r.error), ['mail_failed', 'mail_failed', 'bad_role']);
  await assert.rejects(core.resetUserPassword(own, own.id), { code: 'mail_failed' });
  await assert.rejects(core.login({ login: 'own@prostor.test', password: passwordFor('own@prostor.test') }), { code: 'mail_failed' });
  down = false;
  assert.ok(await signIn('own@prostor.test')); // старый пароль работает
});

test('кто что видит — галочки по ролям; разработчик видит всё; меняет только владелец', async () => {
  const { core, signIn, owner } = await setup();
  const own = await owner();
  for (const [e, role] of [['ag@prostor.test', 'agent'], ['co@prostor.test', 'consultant'], ['rp@prostor.test', 'rop'], ['dv@prostor.test', 'developer']]) await core.addUser(own, { email: e, role });
  const [ag, co, rp, dv] = await Promise.all(['ag', 'co', 'rp', 'dv'].map((n) => signIn(`${n}@prostor.test`)));
  const sees = async (u, m) => (await core.me(u)).modules.includes(m);
  // Раздел только для РОП и консультанта
  await core.setAccess(own, { role: 'agent', module: 'deals', allowed: false });
  await core.setAccess(own, { role: 'consultant', module: 'brief', allowed: true });
  assert.ok(!(await sees(ag, 'deals')) && await sees(co, 'deals') && await sees(rp, 'deals'));
  assert.ok(!(await sees(ag, 'brief')) && await sees(co, 'brief') && await sees(rp, 'brief'));
  // Разработчик видит всё, даже то, что ни одной роли не открыто
  await core.setAccess(own, { role: 'rop', module: 'karta', allowed: false });
  // …кроме вкладок центра управления: источники данных, фиды застройщиков, фиксация и сам центр — только владельцу
  assert.deepEqual((await core.me(dv)).modules.length, (await core.me(own)).modules.length - 4);
  assert.ok(!(await sees(dv, 'dev-feeds')) && (await core.me(own)).modules.includes('dev-feeds'));
  assert.ok(!(await sees(dv, 'sources')) && (await core.me(own)).modules.includes('sources'));
  await assert.rejects(() => core.setAccess(own, { role: 'rop', module: 'sources', allowed: true }), { code: 'bad_request' });
  await assert.rejects(() => core.setAccess(own, { role: 'developer', module: 'karta', allowed: false }), { code: 'bad_request' });
  await assert.rejects(() => core.setAccess(rp, { role: 'agent', module: 'stats', allowed: true }), { code: 'forbidden' });
  await assert.rejects(() => core.users(rp), { code: 'forbidden' });
  assert.ok((await core.access(own)).log.some((l) => l.action === 'access.revoke' && l.target === 'deals'));
  // Вид сборки не выше роли сотрудника
  assert.equal(legacyRole('deals', 'agent'), 'agent');
  assert.equal(legacyRole('stats', 'consultant'), 'agent');
  assert.equal(legacyRole('consult-dash', 'agent'), 'consultant'); // ниже нет — ближайшая выше
});

test('переход со старых «уровней» на галочки сохраняет настройки', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE module_levels (module TEXT PRIMARY KEY, role TEXT NOT NULL); INSERT INTO module_levels VALUES ('stats', 'rop'), ('brief', 'consultant'), ('karta', 'developer')");
  await createCore({ db: sqliteDb(db), dataKey: randomBytes(32).toString('base64'), mail: async () => {} });
  const rows = db.prepare("SELECT role, module FROM role_modules WHERE module IN ('stats', 'brief', 'karta') ORDER BY module, role").all().map((r) => `${r.module}:${r.role}`);
  // karta:agent — шаг 9: карту агентам открыли позже (решение владельца 2026-12-09)
  assert.deepEqual(rows, ['brief:consultant', 'brief:rop', 'karta:agent', 'stats:rop']);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'module_levels'").get().n, 0);
  // Повторный запуск ничего не перезаписывает, даже если владелец снял все галочки
  db.exec('DELETE FROM role_modules');
  await createCore({ db: sqliteDb(db), dataKey: randomBytes(32).toString('base64'), mail: async () => {} });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM role_modules').get().n, 0);
});

test('разработчик добавляет сотрудника: свой пароль или сгенерированный, с письмом или без', async () => {
  const { core, signIn, owner, sent } = await setup();
  const own = await owner();
  const before = sent.length;
  const r = await core.addUser(own, { email: 'g@prostor.test', name: 'Глеб', role: 'rop', sendMail: false });
  assert.equal(sent.length, before);
  assert.equal(r.password.length, 12);
  assert.ok(await signIn('g@prostor.test', r.password));
  await assert.rejects(core.addUser(own, { email: 'h@prostor.test', password: 'short' }), { code: 'weak_password' });
  await core.addUser(own, { email: 'h@prostor.test', password: 'MyOwnPass123' });
  assert.match(sent.at(-1).text, /Пароль: MyOwnPass123/);
  const rop = await signIn('g@prostor.test', r.password);
  await core.setAccess(own, { role: 'rop', module: 'dev-console', allowed: true });
  await assert.rejects(core.addUser(rop, { email: 'i@prostor.test', role: 'developer' }), { code: 'forbidden' });
  // Сбросить пароль владельцу может только владелец
  await assert.rejects(core.resetUserPassword(rop, own.id), { code: 'forbidden' });
  assert.ok(await core.resetUserPassword(own, rop.id));
});

test('телефон меняется только по коду с почты', async () => {
  const { core, signIn, codeFor } = await setup();
  await core.createUser({ email: 'p@prostor.test' });
  const u = await signIn('p@prostor.test');
  await assert.rejects(core.requestPhone(u, { phone: '123' }), { code: 'bad_phone' });
  const { challenge } = await core.requestPhone(u, { phone: '8 (900) 111-22-33' });
  await assert.rejects(() => core.confirmPhone(u, { challenge, code: 'x' }), { code: 'bad_code' });
  assert.equal((await core.me(u)).phone, null);
  assert.deepEqual(await core.confirmPhone(u, { challenge, code: codeFor('p@prostor.test') }), { phone: '79001112233' });
});

test('клики считаются по дням по Москве; старые события чистятся', async () => {
  const { core, signIn, owner, tick } = await setup();
  const own = await owner();
  await core.createUser({ email: 'ag@prostor.test' });
  const ag = await signIn('ag@prostor.test');
  tick(Date.UTC(2026, 11, 3, 22, 30) - Date.UTC(2026, 11, 3, 9, 0)); // 01:30 по Москве 4 декабря
  await core.track(ag, { events: [
    { module: 'promo', action: 'open' }, { module: 'promo', action: 'click', label: 'Создать промо' },
    { module: 'dev-console', action: 'open' }, { module: 'promo', action: 'hack' }
  ] });
  const s = await core.stats(own, { days: 7 });
  assert.deepEqual(s.modules.map((m) => ({ ...m })), [{ module: 'promo', opens: 1, clicks: 1, users: 1 }]);
  assert.deepEqual(s.daily.map((d) => d.day), ['2026-12-04']);
  assert.equal(mskDay(Date.UTC(2026, 11, 3, 20, 59)), '2026-12-03');
  assert.equal((await core.userActivity(own, ag.id)).top[0].label, 'Создать промо');
  tick(91 * 86400000);
  await core.track(ag, { events: [] });
  assert.equal((await core.userActivity(own, ag.id)).recent.length, 0);
  assert.equal((await core.userActivity(own, ag.id)).modules[0].clicks, 1); // сводка по дням остаётся
});

test('центр управления: только владельцы, последнего владельца не убрать', async () => {
  const { core, signIn, owner } = await setup();
  const own = await owner();
  await core.createUser({ email: 'ag@prostor.test' });
  const ag = await signIn('ag@prostor.test');
  await assert.rejects(() => core.access(ag), { code: 'forbidden' });
  await assert.rejects(() => core.setUser(ag, ag.id, { isOwner: true }), { code: 'forbidden' });
  await assert.rejects(() => core.setUser(own, own.id, { isOwner: false }), { code: 'last_owner' });
  // Ошибка — правка не применена целиком: роль не сменилась
  await assert.rejects(() => core.setUser(own, own.id, { role: 'agent', blocked: true }), { code: 'last_owner' });
  assert.equal((await core.me(own)).role, 'developer');
  await core.setUser(own, ag.id, { blocked: true });
  await assert.rejects(() => core.session('anything'), { code: 'unauthorized' });
  assert.ok((await core.access(own)).log.some((l) => l.action === 'user.block'));
});

test('лимит запросов — по связке «адрес + почта»', () => {
  const limit = rateLimiter(2, 1000, () => 0);
  limit('1.1.1.1|a@x'); limit('1.1.1.1|a@x');
  assert.throws(() => limit('1.1.1.1|a@x'), { code: 'too_many_requests' });
  limit('1.1.1.1|b@x'); // коллега из того же офиса не заблокирован
  // Поток запросов сверх лимита не копится: 100 000 отказов — быстро, а не минуты
  const t0 = performance.now();
  for (let i = 0; i < 100000; i++) assert.throws(() => limit('1.1.1.1|a@x'));
  assert.ok(performance.now() - t0 < 3000);
});

test('HTTP: страницы по адресам, вход в два шага, разделы ПРОСТОРа только после входа и без учёта регистра', async () => {
  const { core, passwordFor, codeFor } = await setup();
  await core.createUser({ email: 'h@prostor.test' });
  const server = createApi(core, { staticDir: fileURLToPath(new URL('../../app/', import.meta.url)) }).listen(0);
  const base = `http://localhost:${server.address().port}`;
  const post = (path, body, cookie) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(cookie && { cookie }) }, body: JSON.stringify(body) });
  try {
    assert.equal((await fetch(base + '/legacy/index.html')).status, 401);
    assert.equal((await fetch(base + '/LEGACY/index.html')).status, 401);
    assert.equal((await fetch(base + '/legacy/assets/index-II-ftO6O.css')).status, 200);
    assert.equal((await fetch(base + '/stats')).status, 200);
    assert.equal((await fetch(base + '/%E0%A4%A')).status, 404);
    assert.equal((await fetch(base + '/api/karta/p/%ZZ')).status, 404); // битая кодировка в параметре — 404, а не 500
    assert.equal((await fetch(base + '/api/auth/login', { method: 'POST', body: 'login=h@prostor.test' })).status, 415);
    // Защитные заголовки и понятный ответ на слишком большое тело (а не оборванное соединение)
    assert.match((await fetch(base + '/')).headers.get('content-security-policy'), /object-src 'none'; base-uri 'self'; frame-ancestors 'self'/);
    const big = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ login: 'x'.repeat(70000) }) });
    assert.equal(big.status, 413);
    const step1 = await post('/api/auth/login', { login: 'h@prostor.test', password: passwordFor('h@prostor.test') });
    assert.equal(step1.headers.get('set-cookie'), null);
    const { challenge } = await step1.json();
    const step2 = await post('/api/auth/code', { challenge, code: codeFor('h@prostor.test') });
    const cookie = step2.headers.get('set-cookie');
    assert.match(cookie, /HttpOnly; SameSite=Strict/);
    const legacy = await fetch(base + '/legacy/index.html', { headers: { cookie: cookie.split(';')[0], 'accept-encoding': 'gzip' } });
    assert.equal(legacy.status, 200);
    assert.equal(legacy.headers.get('content-encoding'), 'gzip');
    const again = await fetch(base + '/legacy/index.html', { headers: { cookie: cookie.split(';')[0], 'if-none-match': legacy.headers.get('etag') } });
    assert.equal(again.status, 304);
  } finally { server.close(); }
});

test('HTTP: файлы данных сборки — только тем, у кого открыт читающий их раздел; сборка — только во встроенном окне', async () => {
  const { core, owner, passwordFor } = await setup({ emailCodes: false });
  const own = await owner();
  await core.createUser({ email: 'ag@prostor.test' });
  for (const m of ['deals', 'rental', 'karta', 'erz']) await core.setAccess(own, { role: 'agent', module: m, allowed: false });
  const server = createApi(core, { staticDir: fileURLToPath(new URL('../../app/', import.meta.url)) }).listen(0);
  const base = `http://localhost:${server.address().port}`;
  try {
    const login = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ login: 'ag@prostor.test', password: passwordFor('ag@prostor.test') }) });
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const get = (p, h = {}) => fetch(base + p, { headers: { cookie, ...h } }).then((r) => r.status);
    // Имена файлов сборки меняются при каждом обновлении app/legacy — берём текущие из папки
    const { readdirSync } = await import('node:fs');
    const assets = readdirSync(new URL('../../app/legacy/assets/', import.meta.url));
    const file = (prefix) => '/legacy/assets/' + assets.find((f) => f.startsWith(prefix + '-') && f.endsWith('.js'));
    assert.equal(await get(file('deals')), 403);
    assert.equal(await get(file('deals').replace('assets', 'a%C5%BF%C5%BFets')), 404); // ſ = s на диске macOS: обход проверки
    assert.equal(await get(file('erz')), 403);
    assert.equal(await get(file('rewards')), 403); // КВ застройщиков у агента нет
    assert.equal(await get(file('index')), 200);
    await core.setAccess(own, { role: 'agent', module: 'commission', allowed: true });
    assert.equal(await get(file('rewards')), 200);
    await core.setAccess(own, { role: 'agent', module: 'rental', allowed: true }); // аренда читает сделки
    assert.equal(await get(file('deals')), 200);
    assert.equal(await get('/legacy/index.html', { 'sec-fetch-dest': 'document' }), 403);
    assert.equal(await get('/legacy/index.html', { 'sec-fetch-dest': 'iframe' }), 200);
  } finally { server.close(); }
});

test('копия базы: одна в день по Москве, старые сверх лимита удаляются, копия открывается', async () => {
  const { mkdtempSync, readdirSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { backupNow } = await import('../src/backup.js');
  const { core, owner } = await setup({ db: sqliteDb() }); // копии файла — только у SQLite
  await owner();
  const dir = mkdtempSync(join(tmpdir(), 'pa-backup-'));
  for (const d of ['2026-11-01', '2026-11-02', '2026-11-03']) writeFileSync(join(dir, `assistant-${d}.db`), '');
  let t = Date.UTC(2026, 11, 3, 22, 0); // 01:00 по Москве — уже 4 декабря
  const file = await backupNow(core, dir, 2, () => t);
  assert.match(file, /assistant-2026-12-04\.db$/);
  assert.equal(await backupNow(core, dir, 2, () => t), null);
  assert.deepEqual(readdirSync(dir).sort(), ['assistant-2026-11-03.db', 'assistant-2026-12-04.db']);
  assert.equal(new DatabaseSync(file).prepare('SELECT COUNT(*) AS n FROM users').get().n, 1);
});

test('центр управления берёт сотрудников своим адресом: разработчику без владельца — нет', async () => {
  const { core, signIn, owner } = await setup();
  const own = await owner();
  await core.addUser(own, { email: 'dv@prostor.test', role: 'developer' });
  const dv = await signIn('dv@prostor.test');
  assert.equal((await core.people(own)).length, 2);
  await assert.rejects(() => core.people(dv), { code: 'forbidden' });
  assert.equal((await core.users(dv)).length, 2); // консоль разработчика при этом работает
});

test('HTTP: карта новостроек — данные, фото и фиды только с доступом к разделу', async () => {
  const { core, owner, passwordFor } = await setup({ emailCodes: false });
  const own = await owner();
  await core.createUser({ email: 'ag@prostor.test' });
  await core.setAccess(own, { role: 'agent', module: 'karta', allowed: false });
  const server = createApi(core, { staticDir: fileURLToPath(new URL('../../app/', import.meta.url)) }).listen(0);
  const base = `http://localhost:${server.address().port}`;
  try {
    const login = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ login: 'ag@prostor.test', password: passwordFor('ag@prostor.test') }) });
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const get = (p, c = cookie) => fetch(base + p, { headers: { cookie: c }, redirect: 'manual' });
    assert.equal((await get('/modules/karta/data/karta.json', '')).status, 401);
    assert.equal((await get('/modules/karta/data/karta.json')).status, 403);
    assert.equal((await get('/Modules/Karta/Data/karta.json')).status, 403);
    assert.equal((await get('/module%C5%BF/karta/data/karta.json', '')).status, 404); // ſ = s на диске macOS
    assert.equal((await get('/modules/%EF%BD%8Barta/data/karta.json', '')).status, 404); // широкая «ｋ»
    assert.notEqual((await get('/modules/karta/img/1.jpg')).status, 403); // обложки ЖК нужны и брокер-турам
    assert.notEqual((await get('/modules/karta/gal/1.json')).status, 403);
    assert.equal((await get('/modules/karta/feeds/index.json')).status, 403); // фиды — только с картой
    await core.setAccess(own, { role: 'agent', module: 'tours', allowed: false });
    assert.equal((await get('/modules/karta/img/1.jpg')).status, 403);
    assert.equal((await get('/modules/karta/gal/1.json')).status, 403);
    assert.equal((await get('/modules/karta/page.html')).status, 200); // разметка без данных
    await core.setAccess(own, { role: 'agent', module: 'karta', allowed: true });
    const data = await (await get('/modules/karta/data/karta.json')).json();
    assert.ok(data.DATA.items.length > 400 && data.DATA.items.every((it) => typeof it.la === 'number' && typeof it.lo === 'number'));
    // обложки ещё нет на сервере (karta-sync не забрал) — запасной адрес сборки ПРОСТОРа
    assert.equal((await get('/modules/karta/img/99999.jpg')).headers.get('location'), 'https://yushkaaa1818-max.github.io/trade-in-prostor/assistant/karta/img/99999.jpg');
    assert.equal((await get('/modules/karta/media/x.webp')).status, 404);
  } finally { server.close(); }
});

test('роли: АУП есть сразу; добавить, переименовать, закрепить и удалить может только владелец', async () => {
  const { core, signIn, owner } = await setup();
  const own = await owner();
  const titles = async () => (await core.access(own)).roles.map((r) => r.title);
  assert.deepEqual(await titles(), ['Агент', 'Консультант', 'РОП', 'АУП', 'Фиксатор', 'Разработчик']);
  assert.ok((await core.access(own)).access.aup.includes('dashboard'));

  const { id } = await core.addRole(own, { title: '  Юрист ' });
  assert.ok((await titles()).includes('Юрист'));
  await assert.rejects(() => core.addRole(own, { title: 'юрист' }), { code: 'role_exists' });
  await assert.rejects(() => core.addRole(own, { title: ' ' }), { code: 'bad_request' });
  await core.setRole(own, id, { title: 'Юристы' });
  await core.setAccess(own, { role: id, module: 'stats', allowed: true });

  // Сотрудник новой роли видит отмеченное; пока он есть — роль не удалить
  await core.addUser(own, { email: 'yu@prostor.test', role: id });
  const yu = await signIn('yu@prostor.test');
  assert.deepEqual((await core.me(yu)).modules, ['stats']);
  assert.equal((await core.me(yu)).roleTitle, 'Юристы');
  await assert.rejects(() => core.deleteRole(own, id), { code: 'role_in_use' });
  await core.setUser(own, yu.id, { role: 'aup' });

  // Закреплённая не удаляется; «Агент» и «Разработчик» — никогда
  await core.setRole(own, id, { pinned: true });
  await assert.rejects(() => core.deleteRole(own, id), { code: 'role_pinned' });
  await core.setRole(own, id, { pinned: false });
  await assert.rejects(() => core.deleteRole(own, 'developer'), { code: 'bad_role' });
  await core.setRole(own, 'agent', { pinned: false });
  await assert.rejects(() => core.deleteRole(own, 'agent'), { code: 'role_default' });
  await assert.rejects(() => core.addRole(yu, { title: 'Хакер' }), { code: 'forbidden' });

  await core.deleteRole(own, id);
  assert.ok(!(await titles()).includes('Юристы'));
  assert.ok(!(id in (await core.access(own)).access));
  await assert.rejects(() => core.setUser(own, yu.id, { role: id }), { code: 'bad_role' });
  assert.ok((await core.access(own)).log.some((l) => l.action === 'role.delete' && l.detail === 'Юристы'));
});

test('разработчик смотрит платформу глазами другой роли и возвращается к своей', async () => {
  const { core, passwordFor } = await setup({ emailCodes: false });
  await core.makeOwner('dev@prostor.test');
  const { token } = await core.login({ login: 'dev@prostor.test', password: passwordFor('dev@prostor.test') });
  const own = await core.me(await core.session(token));
  assert.ok(own.modules.includes('control'));
  const asAgent = await core.viewAs(token, { role: 'agent' });
  assert.equal(asAgent.role, 'agent');
  assert.equal(asAgent.realRole, 'developer');
  assert.equal(asAgent.isOwner, false);
  assert.ok(!asAgent.modules.includes('control') && !asAgent.modules.includes('dev-console'));
  await assert.rejects(async () => core.devFeeds(await core.session(token)), { code: 'forbidden' }); // права API — тоже агента, не владельца
  assert.equal((await core.viewAs(token, { role: 'fixer' })).role, 'fixer'); // из любой роли — в другую
  await assert.rejects(() => core.viewAs(token, { role: 'nope' }), { code: 'bad_role' });
  assert.deepEqual((await core.viewAs(token, { role: '' })).modules, own.modules);
  // обычный сотрудник переключателем не пользуется
  await core.createUser({ email: 'ag@prostor.test' });
  const t2 = (await core.login({ login: 'ag@prostor.test', password: passwordFor('ag@prostor.test') })).token;
  await assert.rejects(() => core.viewAs(t2, { role: 'rop' }), { code: 'forbidden' });
});
