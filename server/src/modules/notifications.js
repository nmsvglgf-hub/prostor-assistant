// Уведомления сотрудника: колокольчик в шапке и лента в личном кабинете. Пишут их модули через ctx.notify (core.js),
// здесь — только чтение, отметка «прочитано» и свои настройки (какие виды не присылать). Видит каждый только свои.
import { CoreError } from '../kit.js';
import { NOTIFY_KINDS } from '../../../app/core/catalog.js';

const PAGE = 50; // в ленте — последние 50; старше 90 дней убирает уборка

export default function notifications(ctx) {
  const { one, all, run, cipher: c } = ctx;
  const unread = (u) => one('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL', u.id).n;

  const api = {
    notifications(u) {
      const items = all('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ?', u.id, PAGE).map((n) => ({
        id: n.id, kind: n.kind, title: c.decrypt(n.title_enc), body: c.decrypt(n.body_enc) || '', link: n.link, at: n.created_at, read: !!n.read_at
      }));
      return { unread: unread(u), items, off: u.notify_off ? u.notify_off.split(',') : [] };
    },
    // Колокольчик спрашивает раз в минуту — только число
    unreadNotifications: (u) => ({ unread: unread(u) }),

    // ids — какие отметить; без ids — все
    readNotifications(u, { ids } = {}) {
      if (ids === undefined) run('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL', ctx.now(), u.id);
      else {
        if (!Array.isArray(ids) || ids.length > PAGE || !ids.every(Number.isInteger)) throw new CoreError('bad_request');
        for (const id of ids) run('UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ? AND read_at IS NULL', ctx.now(), id, u.id);
      }
      return { unread: unread(u) };
    },

    // off — виды, которые не присылать (из NOTIFY_KINDS)
    notificationSettings(u, { off } = {}) {
      if (!Array.isArray(off) || !off.every((k) => NOTIFY_KINDS.some((x) => x.id === k))) throw new CoreError('bad_request');
      run('UPDATE users SET notify_off = ? WHERE id = ?', [...new Set(off)].join(','), u.id);
      return { off: [...new Set(off)] };
    }
  };

  const routes = [
    { method: 'GET', path: '/api/notifications', run: (r) => api.notifications(r.user()) },
    { method: 'GET', path: '/api/notifications/unread', run: (r) => api.unreadNotifications(r.user()) },
    { method: 'POST', path: '/api/notifications/read', run: (r) => api.readNotifications(r.user(), r.body) },
    { method: 'PUT', path: '/api/notifications/settings', run: (r) => api.notificationSettings(r.user(), r.body) }
  ];
  return { api, routes };
}
