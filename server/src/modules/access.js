// Центр управления (только владельцы): галочки «роль видит раздел», роли сотрудников, отключение, владельцы, журнал.
import { CoreError } from '../kit.js';
import { ROLES, ACCESS_ROLES, MODULE_IDS } from '../../../app/core/catalog.js';

export default function access(ctx) {
  const { one, all, run } = ctx;
  const owners = () => one('SELECT COUNT(*) AS n FROM users WHERE is_owner = 1 AND blocked = 0').n;

  const api = {
    access(u) {
      ctx.owner(u);
      return {
        access: Object.fromEntries(ACCESS_ROLES.map((r) => [r, all('SELECT module FROM role_modules WHERE role = ?', r).map((x) => x.module)])),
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
      if (!ACCESS_ROLES.includes(role) || !MODULE_IDS.includes(module)) throw new CoreError('bad_request');
      if (allowed) run('INSERT OR IGNORE INTO role_modules VALUES (?, ?)', role, module);
      else run('DELETE FROM role_modules WHERE role = ? AND module = ?', role, module);
      ctx.audit(u, allowed ? 'access.grant' : 'access.revoke', module, role);
      return { ok: true };
    },

    // Всё или ничего: ошибка «последний владелец» не оставляет наполовину применённую правку
    setUser: (u, id, patch) => ctx.tx(() => setUser(u, id, patch))
  };

  function setUser(u, id, { role, blocked, isOwner, name }) {
    ctx.owner(u);
    const t = ctx.byId(id);
    if (role !== undefined) {
      if (!ROLES[role]) throw new CoreError('bad_role');
      run('UPDATE users SET role = ? WHERE id = ?', role, t.id);
      ctx.audit(u, 'user.role', t.id, role);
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
    { method: 'PATCH', path: '/api/control/users/:id', run: (r) => api.setUser(r.user(), r.params.id, r.body) }
  ];
  return { api, routes };
}
