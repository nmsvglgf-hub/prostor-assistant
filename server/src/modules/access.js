// Центр управления (только владельцы): роли (добавить, переименовать, закрепить, удалить), галочки «роль видит раздел»,
// роли сотрудников, отключение, владельцы, журнал.
import { randomUUID } from 'node:crypto';
import { CoreError } from '../kit.js';
import { MODULES, MODULE_IDS, OWNER_ONLY } from '../../../app/core/catalog.js';

// Роль, которую получает каждый новый сотрудник (запрос доступа, регистрация без роли)
const DEFAULT_ROLE = 'agent';

export default function access(ctx) {
  const { one, all, run } = ctx;
  const owners = async () => (await one('SELECT COUNT(*) AS n FROM users WHERE is_owner = 1 AND blocked = 0')).n;
  const accessRoles = async () => (await ctx.roles()).filter((r) => !r.seesAll).map((r) => r.id);
  // Роль из базы (не «Разработчик» — его не правят)
  const own = async (id) => (await one('SELECT * FROM roles WHERE id = ?', String(id))) || (() => { throw new CoreError('bad_role'); })();
  const cleanTitle = async (t, id = '') => {
    const title = String(t ?? '').trim().replace(/\s+/g, ' ').slice(0, 60);
    if (!title) throw new CoreError('bad_request');
    if ((await ctx.roles()).some((r) => r.id !== id && r.title.toLowerCase() === title.toLowerCase())) throw new CoreError('role_exists', 409);
    return title;
  };

  const api = {
    async access(u) {
      ctx.owner(u);
      const roles = [], access = {};
      for (const r of await ctx.roles()) roles.push({ ...r, users: (await one('SELECT COUNT(*) AS n FROM users WHERE role = ?', r.id)).n, isDefault: r.id === DEFAULT_ROLE });
      for (const r of await accessRoles()) access[r] = (await all('SELECT module FROM role_modules WHERE role = ?', r)).map((x) => x.module);
      return { roles, access, log: await all(`SELECT actor_id AS actor, action, target, detail, at FROM audit ORDER BY id DESC ${ctx.limit(100)}`) };
    },

    // Свой список сотрудников центра — не зависит от прав на консоль разработчика
    async people(u) {
      ctx.owner(u);
      return Promise.all((await all('SELECT * FROM users ORDER BY created_at DESC')).map(ctx.publicUser));
    },

    // Галочка «роль видит раздел». Роли, которые видят всё (seesAll), не настраиваются.
    async setAccess(u, { role, module, allowed }) {
      ctx.owner(u);
      if (!(await accessRoles()).includes(role) || !MODULE_IDS.includes(module) || OWNER_ONLY.includes(module)) throw new CoreError('bad_request');
      // Галочка уже стоит — ничего не добавлено и не рассылается (как INSERT OR IGNORE, но одинаково в SQLite и MS SQL)
      const added = allowed && (await run('INSERT INTO role_modules (role, module) SELECT ?, ? WHERE NOT EXISTS (SELECT 1 FROM role_modules WHERE role = ? AND module = ?)',
        role, module, role, module)).changes;
      if (!allowed) await run('DELETE FROM role_modules WHERE role = ? AND module = ?', role, module);
      await ctx.audit(u, allowed ? 'access.grant' : 'access.revoke', module, role);
      if (added) await ctx.notify((await all('SELECT id FROM users WHERE role = ? AND blocked = 0', role)).map((x) => x.id),
        { kind: 'access', title: `Вам открыт раздел «${MODULES.find((m) => m.id === module).title}»`, body: 'Он уже в меню слева.', link: '/' + module });
      return { ok: true };
    },

    async addRole(u, { title }) {
      ctx.owner(u);
      const t = await cleanTitle(title), id = 'r-' + randomUUID().slice(0, 8);
      await run('INSERT INTO roles (id, title, pinned, created_at) VALUES (?, ?, 0, ?)', id, t, ctx.now());
      await ctx.audit(u, 'role.create', id, t);
      return { id };
    },

    // Переименовать или закрепить (закреплённую роль нельзя удалить)
    async setRole(u, id, { title, pinned }) {
      ctx.owner(u);
      const r = await own(id);
      if (title !== undefined) { const t = await cleanTitle(title, r.id); await run('UPDATE roles SET title = ? WHERE id = ?', t, r.id); await ctx.audit(u, 'role.rename', r.id, t); }
      if (pinned !== undefined) { await run('UPDATE roles SET pinned = ? WHERE id = ?', pinned ? 1 : 0, r.id); await ctx.audit(u, pinned ? 'role.pin' : 'role.unpin', r.id, r.title); }
      return { ok: true };
    },

    // Удаляется только незакреплённая роль без сотрудников; роль новых сотрудников (агент) — никогда
    deleteRole: (u, id) => ctx.tx(async () => {
      ctx.owner(u);
      const r = await own(id);
      if (r.id === DEFAULT_ROLE) throw new CoreError('role_default');
      if (r.pinned) throw new CoreError('role_pinned');
      if ((await one('SELECT COUNT(*) AS n FROM users WHERE role = ?', r.id)).n) throw new CoreError('role_in_use');
      await run('DELETE FROM role_modules WHERE role = ?', r.id);
      await run('DELETE FROM roles WHERE id = ?', r.id);
      await ctx.audit(u, 'role.delete', r.id, r.title);
      return { ok: true };
    }),

    // Всё или ничего: ошибка «последний владелец» не оставляет наполовину применённую правку
    setUser: (u, id, patch) => ctx.tx(() => setUser(u, id, patch))
  };

  async function setUser(u, id, { role, blocked, isOwner, name }) {
    ctx.owner(u);
    const t = await ctx.byId(id);
    if (role !== undefined) {
      const r = await ctx.role(role);
      if (!r) throw new CoreError('bad_role');
      await run('UPDATE users SET role = ? WHERE id = ?', role, t.id);
      await ctx.audit(u, 'user.role', t.id, role);
      if (role !== t.role) await ctx.notify(t.id, { kind: 'account', title: `Ваша роль теперь — ${r.title}`, body: 'Разделы в меню поменялись под новую роль.' });
    }
    if (name !== undefined) await run('UPDATE users SET name = ? WHERE id = ?', String(name).trim().slice(0, 80), t.id);
    // Последнего действующего владельца нельзя ни заблокировать, ни разжаловать — иначе центр управления закроется навсегда
    const lastOwner = t.is_owner && !t.blocked && await owners() <= 1;
    if (blocked !== undefined) {
      if (blocked && lastOwner) throw new CoreError('last_owner');
      await run('UPDATE users SET blocked = ? WHERE id = ?', blocked ? 1 : 0, t.id);
      if (blocked) await run('DELETE FROM sessions WHERE user_id = ?', t.id);
      await ctx.audit(u, blocked ? 'user.block' : 'user.unblock', t.id);
    }
    if (isOwner !== undefined) {
      if (!isOwner && lastOwner) throw new CoreError('last_owner');
      await run('UPDATE users SET is_owner = ? WHERE id = ?', isOwner ? 1 : 0, t.id);
      await ctx.audit(u, isOwner ? 'owner.grant' : 'owner.revoke', t.id);
    }
    return ctx.publicUser(await ctx.byId(t.id));
  }

  const routes = [
    { method: 'GET', path: '/api/control', run: async (r) => api.access(await r.user()) },
    { method: 'GET', path: '/api/control/users', run: async (r) => api.people(await r.user()) },
    { method: 'PUT', path: '/api/control/access', run: async (r) => api.setAccess(await r.user(), r.body) },
    { method: 'PATCH', path: '/api/control/users/:id', run: async (r) => api.setUser(await r.user(), r.params.id, r.body) },
    { method: 'POST', path: '/api/control/roles', run: async (r) => api.addRole(await r.user(), r.body) },
    { method: 'PATCH', path: '/api/control/roles/:id', run: async (r) => api.setRole(await r.user(), r.params.id, r.body) },
    { method: 'DELETE', path: '/api/control/roles/:id', run: async (r) => api.deleteRole(await r.user(), r.params.id) }
  ];
  return { api, routes };
}
