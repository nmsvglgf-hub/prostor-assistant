// Ядро «Ассистента по новостройкам»: собирает общие инструменты (ctx) и подключает модули из server/src/modules/.
// Каждый модуль — одна область: свои методы и свои адреса API. Модули не вызывают друг друга — общее только в ctx.
// Новый модуль: файл в modules/ по образцу (export default (ctx) => ({ api, routes })) и строка в MODULES ниже.
// База — слой server/src/db/ (SQLite или MS SQL, один асинхронный интерфейс): все методы ядра асинхронные. HTTP — отдельно, в http.js.
import { readFileSync } from 'node:fs';
import { makeCipher, normalizeEmail } from './crypto.js';
import { ROLES, MODULE_IDS, CONTROL_ID, OWNER_ONLY, NOTIFY_KINDS } from '../../app/core/catalog.js';
import { CoreError, EVENTS_KEEP_MS, MAX_LOCK_MS } from './kit.js';
import { migrate, MIGRATIONS } from './migrations.js';
import { managerRows } from './developers.js';
import auth from './modules/auth.js';
import users from './modules/users.js';
import access from './modules/access.js';
import activity from './modules/activity.js';
import tours from './modules/tours.js';
import presentations from './modules/presentations.js';
import kartaEdits from './modules/karta-edits.js';
import duty from './modules/duty.js';
import deals from './modules/deals.js';
import erz from './modules/erz.js';
import consult from './modules/consult.js';
import devFeeds from './modules/dev-feeds.js';
import fixations from './modules/fixations.js';
import commission from './modules/commission.js';
import devContacts from './modules/dev-contacts.js';
import notifications from './modules/notifications.js';
import cabinet from './modules/cabinet.js';

export * from './kit.js';

const MODULES = [auth, users, access, activity, tours, presentations, kartaEdits, duty, deals, erz, devFeeds, fixations, commission, devContacts, consult, notifications, cabinet];
const CLEAN_STEP_MS = 60 * 60 * 1000;

// emailCodes — подтверждение кодом на корпоративную почту: второй шаг входа и смена телефона.
// Пока выключено (решение владельца 2026-12-03): почта ещё не подключена. Включается PA_EMAIL_CODES=1 в server/.env,
// код и интерфейс для него на месте (modules/auth.js).
export async function createCore({ db, dataKey, mail, corpDomains = [], appUrl = '', emailCodes = false, consultPass = '', now = () => Date.now(), log = console.error, erz, karta, kv }) {
  // Структуру SQLite ядро доводит само; в MS SQL её ставит администратор (deploy/mssql/schema.sql) — у приложения нет прав DDL,
  // поэтому только сверка версии: старая схема с новым кодом не запускается
  if (db.kind === 'sqlite') {
    db.raw.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
    migrate(db.raw);
  } else {
    const v = (await db.one('SELECT version FROM schema_version'))?.version;
    if (v !== MIGRATIONS.length) throw new Error(`Схема MS SQL версии ${v ?? 'нет'}, код ждёт ${MIGRATIONS.length}: выполните изменения из deploy/mssql (README, «Миграции»)`);
  }
  const c = makeCipher(dataKey);
  const { one, all, run, tx } = db;

  const domains = corpDomains.map((d) => d.trim().toLowerCase()).filter(Boolean);
  const emailOf = (u) => c.decrypt(u.email_enc);

  // Роли: из базы + «видящие всё» из catalog.js (их в базе нет)
  const SEES_ALL = Object.entries(ROLES).filter(([, r]) => r.seesAll).map(([id, r]) => ({ id, title: r.title, pinned: true, seesAll: true, ownerGrants: !!r.ownerGrants }));
  const roles = async () => [...(await all(`SELECT id, title, pinned FROM roles ORDER BY created_at, ${db.seq}`)).map((r) => ({ ...r, pinned: !!r.pinned })), ...SEES_ALL];
  const role = async (id) => (await roles()).find((r) => r.id === id);

  // Кто что видит: галочки по ролям; роль с seesAll — все разделы; владелец — ещё и центр управления.
  const modulesOf = async (u) => {
    if (u.is_owner) return [...MODULE_IDS, CONTROL_ID];
    const open = MODULE_IDS.filter((m) => !OWNER_ONLY.includes(m)); // вкладки центра управления — только владельцам
    if ((await role(u.role))?.seesAll) return open;
    const mine = new Set((await all('SELECT module FROM role_modules WHERE role = ?', u.role)).map((x) => x.module));
    return open.filter((m) => mine.has(m));
  };

  let cleanedAt = 0;
  const ctx = {
    db, one, all, run, tx, seq: db.seq, limit: db.limit, mssql: db.kind === 'mssql', cipher: c, now, log, appUrl, emailCodes, consultPass, roles, role,
    managers: [], // менеджеры застройщиков из Google-листа (core.syncManagers ниже → developers.js); читают туры, КВ и контакты застройщиков
    karta, // фиды застройщиков: { dir, fetch } — подмена папки карты и загрузки в тестах (по умолчанию app/modules/karta)
    kv, // КВ застройщиков: { file } — подмена server/kv.csv в тестах
    kvByZk: () => ({}), // { номер ЖК карты: КВ } — ставит modules/commission.js, читает dev-contacts.js
    erz, // рейтинг застройщиков: { dir, sync } — подмена папки срезов и сборщика в тестах (по умолчанию erz-sync.js)

    // Корпоративная почта: проверка формата и домена
    corporate(raw) {
      const e = normalizeEmail(raw);
      if (!e) throw new CoreError('bad_email');
      if (domains.length && !domains.includes(e.split('@')[1])) throw new CoreError('not_corporate');
      return e;
    },
    byEmail: (e) => one('SELECT * FROM users WHERE email_idx = ?', c.index(e)),
    byId: async (id) => (await one('SELECT * FROM users WHERE id = ?', String(id))) || (() => { throw new CoreError('not_found', 404); })(),
    emailOf,
    publicUser: async (u) => ({
      id: u.id, email: emailOf(u), name: u.name, role: u.role, roleTitle: (await role(u.role))?.title || u.role,
      isOwner: !!u.is_owner, blocked: !!u.blocked, locked: !!(await one('SELECT 1 AS x FROM login_locks WHERE user_id = ? AND locked_until > ?', u.id, now())),
      createdAt: u.created_at, lastLogin: u.last_login, lastSeen: u.last_seen
    }),
    audit: (actor, action, target, detail = '') => run('INSERT INTO audit (actor_id, action, target, detail, at) VALUES (?, ?, ?, ?, ?)', actor?.id || null, action, target, detail, now()),

    modulesOf,
    async need(u, module) { if (!(await modulesOf(u)).includes(module)) throw new CoreError('forbidden', 403); },
    owner(u) { if (!u.is_owner) throw new CoreError('forbidden', 403); },

    // Уведомление сотрудникам: to — id или список id. Заблокированным и выключившим этот вид (кабинет) не приходит;
    // вид 'account' (роль, пароль) не выключается. link — раздел ассистента ('/fixation').
    async notify(to, { kind, title, body = '', link = '' }) {
      const ids = [...new Set([to].flat().filter(Boolean).map(String))];
      const mutable = NOTIFY_KINDS.some((k) => k.id === kind);
      for (const id of ids) {
        const u = await one('SELECT blocked, notify_off FROM users WHERE id = ?', id);
        if (!u || u.blocked || (mutable && u.notify_off.split(',').includes(kind))) continue;
        await run('INSERT INTO notifications (user_id, kind, title_enc, body_enc, link, created_at) VALUES (?, ?, ?, ?, ?, ?)',
          id, kind, c.encrypt(title), c.encrypt(body), link, now());
      }
    },
    // Кому раздел открыт галочкой роли. Разработчики и владельцы видят всё и сюда не попадают — им рассылки не нужны.
    usersWith: async (module) => (await all('SELECT id FROM users WHERE blocked = 0 AND role IN (SELECT role FROM role_modules WHERE module = ?)', module)).map((u) => u.id),

    // Письмо не ушло — действие отменяется, а не оставляет сотрудника без пароля или кода
    async send(to, subject, text) {
      try { await mail({ to, subject, text }); } catch (e) { log('mail:', e.message); throw new CoreError('mail_failed', 502); }
    },

    // Уборка устаревшего не чаще раза в час: сессии, коды, сырые события старше 90 дней (сводка по дням остаётся)
    async cleanup() {
      if (now() - cleanedAt < CLEAN_STEP_MS) return;
      cleanedAt = now();
      await run('DELETE FROM sessions WHERE expires_at < ?', now());
      await run('DELETE FROM codes WHERE expires_at < ?', now());
      // Счётчик перебора забывается через сутки без неверных попыток (и без действующей блокировки)
      await run('DELETE FROM login_locks WHERE at < ? AND locked_until < ?', now() - MAX_LOCK_MS, now());
      await run('DELETE FROM events WHERE at < ?', now() - EVENTS_KEEP_MS);
      await run('DELETE FROM presentations WHERE expires_at < ?', now()); // ссылки истекли — снимки лотов не храним
      await run('DELETE FROM notifications WHERE created_at < ?', now() - EVENTS_KEEP_MS); // уведомления — те же 90 дней
    }
  };

  // Сборка: методы всех модулей в одном объекте ядра, адреса — в core.routes для http.js
  // Лист менеджеров общий для туров, КВ и контактов застройщиков — его обновляет ядро, а не один из модулей.
  // Пустой или чужой ответ таблицы известных менеджеров не стирает.
  const core = { routes: [], syncManagers(text) { const next = managerRows(text); if (next.length) ctx.managers = next; return next.length; } };
  for (const make of MODULES) {
    const { api, routes = [] } = await make(ctx);
    for (const name of Object.keys(api)) {
      if (name in core) throw new Error(`Метод ${name} объявлен в двух модулях ядра`);
      core[name] = api[name];
    }
    core.routes.push(...routes);
  }
  // Копия базы в файл (backup.js) — только у SQLite; копии MS SQL делает сам SQL Server
  core.backup = db.backup;
  core.close = db.close;
  return core;
}
