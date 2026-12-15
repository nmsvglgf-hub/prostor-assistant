// Уведомления сотрудника: колокольчик в шапке и лента в личном кабинете. Пишут их модули через ctx.notify (core.js),
// здесь — только чтение, отметка «прочитано» и свои настройки (какие виды не присылать). Видит каждый только свои.
import { CoreError } from '../kit.js';
import { NOTIFY_KINDS } from '../../../app/core/catalog.js';

const PAGE = 50; // в ленте — последние 50; старше 90 дней убирает уборка

export default function notifications(ctx) {
  const { one, all, run, cipher: c } = ctx;
  const unread = async (u) => (await one('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL', u.id)).n;

  const api = {
    async notifications(u) {
      const items = (await all(`SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC ${ctx.limit(PAGE)}`, u.id)).map((n) => ({
        id: n.id, kind: n.kind, title: c.decrypt(n.title_enc), body: c.decrypt(n.body_enc) || '', link: n.link, at: n.created_at, read: !!n.read_at
      }));
      return { unread: await unread(u), items, off: u.notify_off ? u.notify_off.split(',') : [] };
    },
    // Колокольчик спрашивает раз в минуту — только число
    unreadNotifications: async (u) => ({ unread: await unread(u) }),

    // ids — какие отметить; без ids — все
    async readNotifications(u, { ids } = {}) {
      if (ids === undefined) await run('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL', ctx.now(), u.id);
      else {
        if (!Array.isArray(ids) || ids.length > PAGE || !ids.every(Number.isInteger)) throw new CoreError('bad_request');
        for (const id of ids) await run('UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ? AND read_at IS NULL', ctx.now(), id, u.id);
      }
      return { unread: await unread(u) };
    },

    // off — виды, которые не присылать (из NOTIFY_KINDS)
    async notificationSettings(u, { off } = {}) {
      if (!Array.isArray(off) || !off.every((k) => NOTIFY_KINDS.some((x) => x.id === k))) throw new CoreError('bad_request');
      await run('UPDATE users SET notify_off = ? WHERE id = ?', [...new Set(off)].join(','), u.id);
      return { off: [...new Set(off)] };
    }
  };

  const routes = [
    { method: 'GET', path: '/api/notifications', run: async (r) => api.notifications(await r.user()) },
    { method: 'GET', path: '/api/notifications/unread', run: async (r) => api.unreadNotifications(await r.user()) },
    { method: 'POST', path: '/api/notifications/read', run: async (r) => api.readNotifications(await r.user(), r.body) },
    { method: 'PUT', path: '/api/notifications/settings', run: async (r) => api.notificationSettings(await r.user(), r.body) }
  ];
  return { api, routes };
}
