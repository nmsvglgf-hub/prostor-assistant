// Центр управления (только владельцы): роли (добавить, переименовать, закрепить, удалить), галочки «роль видит раздел»,
// роли сотрудников, отключение, владельцы, журнал.
import { randomUUID } from 'node:crypto';
import { CoreError } from '../kit.js';
import { MODULES, MODULE_IDS, OWNER_ONLY } from '../../../app/core/catalog.js';

// Роль, которую получает каждый новый сотрудник (запрос доступа, регистрация без роли)
const DEFAULT_ROLE = 'agent';

export default function access(ctx) {
  const { one, all, run } = ctx;
  const owners = () => one('SELECT COUNT(*) AS n FROM users WHERE is_owner = 1 AND blocked = 0').n;
  const accessRoles = () => ctx.roles().filter((r) => !r.seesAll).map((r) => r.id);
  // Роль из базы (не «Разработчик» — его не правят)
  const own = (id) => one('SELECT * FROM roles WHERE id = ?', String(id)) || (() => { throw new CoreError('bad_role'); })();
  const cleanTitle = (t, id = '') => {
    const title = String(t ?? '').trim().replace(/\s+/g, ' ').slice(0, 60);
    if (!title) throw new CoreError('bad_request');
    if (ctx.roles().some((r) => r.id !== id && r.title.toLowerCase() === title.toLowerCase())) throw new CoreError('role_exists', 409);
    return title;
  };

  const api = {
    access(u) {
      ctx.owner(u);
      return {
        roles: ctx.roles().map((r) => ({ ...r, users: one('SELECT COUNT(*) AS n FROM users WHERE role = ?', r.id).n, isDefault: r.id === DEFAULT_ROLE })),
        access: Object.fromEntries(accessRoles().map((r) => [r, all('SELECT module FROM role_modules WHERE role = ?', r).map((x) => x.module)])),
        log: all('SELECT actor_id AS actor, action, target, detail, at FROM audit ORDER BY id DESC LIMIT 100')
      };
    },

    // Свой список сотрудников центра — не зависит от прав на консоль разработчика
    people(u) {
      ctx.owner(u);
      return all('SELECT * FROM users ORDER BY created_at DESC').map(ctx.publicUser);
    },

    // Галочка «роль видит раздел». Роли, которые видят всё (seesAll), не настраиваются.
    setAccess(u, { role, module, allowed }) {
      ctx.owner(u);
      if (!accessRoles().includes(role) || !MODULE_IDS.includes(module) || OWNER_ONLY.includes(module)) throw new CoreError('bad_request');
      const added = allowed && run('INSERT OR IGNORE INTO role_modules VALUES (?, ?)', role, module).changes;
      if (!allowed) run('DELETE FROM role_modules WHERE role = ? AND module = ?', role, module);
      ctx.audit(u, allowed ? 'access.grant' : 'access.revoke', module, role);
      if (added) ctx.notify(all('SELECT id FROM users WHERE role = ? AND blocked = 0', role).map((x) => x.id),
        { kind: 'access', title: `Вам открыт раздел «${MODULES.find((m) => m.id === module).title}»`, body: 'Он уже в меню слева.', link: '/' + module });
      return { ok: true };
    },

    addRole(u, { title }) {
      ctx.owner(u);
      const t = cleanTitle(title), id = 'r-' + randomUUID().slice(0, 8);
      run('INSERT INTO roles (id, title, pinned, created_at) VALUES (?, ?, 0, ?)', id, t, ctx.now());
      ctx.audit(u, 'role.create', id, t);
      return { id };
    },

    // Переименовать или закрепить (закреплённую роль нельзя удалить)
    setRole(u, id, { title, pinned }) {
      ctx.owner(u);
      const r = own(id);
      if (title !== undefined) { const t = cleanTitle(title, r.id); run('UPDATE roles SET title = ? WHERE id = ?', t, r.id); ctx.audit(u, 'role.rename', r.id, t); }
      if (pinned !== undefined) { run('UPDATE roles SET pinned = ? WHERE id = ?', pinned ? 1 : 0, r.id); ctx.audit(u, pinned ? 'role.pin' : 'role.unpin', r.id, r.title); }
      return { ok: true };
    },

    // Удаляется только незакреплённая роль без сотрудников; роль новых сотрудников (агент) — никогда
    deleteRole: (u, id) => ctx.tx(() => {
      ctx.owner(u);
      const r = own(id);
      if (r.id === DEFAULT_ROLE) throw new CoreError('role_default');
      if (r.pinned) throw new CoreError('role_pinned');
      if (one('SELECT COUNT(*) AS n FROM users WHERE role = ?', r.id).n) throw new CoreError('role_in_use');
      run('DELETE FROM role_modules WHERE role = ?', r.id);
      run('DELETE FROM roles WHERE id = ?', r.id);
      ctx.audit(u, 'role.delete', r.id, r.title);
      return { ok: true };
    }),

    // Всё или ничего: ошибка «последний владелец» не оставляет наполовину применённую правку
    setUser: (u, id, patch) => ctx.tx(() => setUser(u, id, patch))
  };

  function setUser(u, id, { role, blocked, isOwner, name }) {
    ctx.owner(u);
    const t = ctx.byId(id);
    if (role !== undefined) {
      if (!ctx.role(role)) throw new CoreError('bad_role');
      run('UPDATE users SET role = ? WHERE id = ?', role, t.id);
      ctx.audit(u, 'user.role', t.id, role);
      if (role !== t.role) ctx.notify(t.id, { kind: 'account', title: `Ваша роль теперь — ${ctx.role(role).title}`, body: 'Разделы в меню поменялись под новую роль.' });
    }
    if (name !== undefined) run('UPDATE users SET name = ? WHERE id = ?', String(name).trim().slice(0, 80), t.id);
    // Последнего действующего владельца нельзя ни заблокировать, ни разжаловать — иначе центр управления закроется навсегда
    const lastOwner = t.is_owner && !t.blocked && owners() <= 1;
    if (blocked !== undefined) {
      if (blocked && lastOwner) throw new CoreError('last_owner');
      run('UPDATE users SET blocked = ? WHERE id = ?', blocked ? 1 : 0, t.id);
      if (blocked) run('DELETE FROM sessions WHERE user_id = ?', t.id);
      ctx.audit(u, blocked ? 'user.block' : 'user.unblock', t.id);
    }
    if (isOwner !== undefined) {
      if (!isOwner && lastOwner) throw new CoreError('last_owner');
      run('UPDATE users SET is_owner = ? WHERE id = ?', isOwner ? 1 : 0, t.id);
      ctx.audit(u, isOwner ? 'owner.grant' : 'owner.revoke', t.id);
    }
    return ctx.publicUser(ctx.byId(t.id));
  }

  const routes = [
    { method: 'GET', path: '/api/control', run: (r) => api.access(r.user()) },
    { method: 'GET', path: '/api/control/users', run: (r) => api.people(r.user()) },
    { method: 'PUT', path: '/api/control/access', run: (r) => api.setAccess(r.user(), r.body) },
    { method: 'PATCH', path: '/api/control/users/:id', run: (r) => api.setUser(r.user(), r.params.id, r.body) },
    { method: 'POST', path: '/api/control/roles', run: (r) => api.addRole(r.user(), r.body) },
    { method: 'PATCH', path: '/api/control/roles/:id', run: (r) => api.setRole(r.user(), r.params.id, r.body) },
    { method: 'DELETE', path: '/api/control/roles/:id', run: (r) => api.deleteRole(r.user(), r.params.id) }
  ];
  return { api, routes };
}
