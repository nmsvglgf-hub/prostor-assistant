// Активность: учёт открытий разделов и кликов, отчёты консоли разработчика.
// Сырые события — 90 дней (последние действия, частые клики); сводка по дням по Москве — без срока, на ней отчёты.
import { CoreError, mskDay, rateLimiter } from '../kit.js';

export default function activity(ctx) {
  const { one, all, run, now } = ctx;
  // Интерфейс шлёт пачку раз в 10 с или по 20 событий — 60 в минуту хватает с запасом, журнал не раздуть скриптом
  const limit = rateLimiter(60, 60 * 1000, now);

  const api = {
    // Пачка событий из интерфейса. Раздел должен быть доступен сотруднику.
    track(u, { events }) {
      if (!Array.isArray(events) || events.length > 100) throw new CoreError('bad_events');
      limit(u.id);
      const allowed = ctx.modulesOf(u);
      const t = now();
      const day = mskDay(t);
      ctx.cleanup();
      ctx.tx(() => {
        for (const ev of events) {
          if (!allowed.includes(ev?.module) || !['open', 'click'].includes(ev.action)) continue;
          run('INSERT INTO events (user_id, module, action, label, at) VALUES (?, ?, ?, ?, ?)', u.id, ev.module, ev.action, String(ev.label || '').slice(0, 80), t);
          run(`INSERT INTO events_daily (day, user_id, module, opens, clicks, last_at) VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT (day, user_id, module) DO UPDATE SET opens = opens + excluded.opens, clicks = clicks + excluded.clicks, last_at = excluded.last_at`,
            day, u.id, ev.module, +(ev.action === 'open'), +(ev.action === 'click'), t);
        }
      });
      return { ok: true };
    },

    // Отчёты — по сводке за дни по Москве: быстро и при сотнях сотрудников и миллионах кликов
    stats(u, { days = 30 } = {}) {
      ctx.need(u, 'dev-console');
      const d = Math.min(Math.max(+days || 30, 1), 365);
      const from = mskDay(now() - (d - 1) * 86400000);
      return {
        from, now: now(),
        modules: all(`SELECT module, SUM(opens) AS opens, SUM(clicks) AS clicks, COUNT(DISTINCT user_id) AS users
          FROM events_daily WHERE day >= ? GROUP BY module ORDER BY SUM(opens + clicks) DESC`, from),
        users: all(`SELECT user_id AS id, SUM(opens) AS opens, SUM(clicks) AS clicks, MAX(last_at) AS lastAction
          FROM events_daily WHERE day >= ? GROUP BY user_id`, from),
        daily: all(`SELECT day, SUM(opens + clicks) AS events, COUNT(DISTINCT user_id) AS users
          FROM events_daily WHERE day >= ? GROUP BY day ORDER BY day`, from),
        active: one('SELECT COUNT(*) AS n FROM users WHERE last_seen >= ?', now() - 15 * 60000).n
      };
    },

    userActivity(u, id) {
      ctx.need(u, 'dev-console');
      const t = ctx.byId(id);
      return {
        user: ctx.publicUser(t),
        modules: all(`SELECT module, SUM(opens) AS opens, SUM(clicks) AS clicks, MAX(last_at) AS lastAction
          FROM events_daily WHERE user_id = ? GROUP BY module ORDER BY SUM(opens + clicks) DESC`, t.id),
        top: all(`SELECT module, label, COUNT(*) AS n FROM events WHERE user_id = ? AND action = 'click' AND label != ''
          GROUP BY module, label ORDER BY n DESC LIMIT 20`, t.id),
        recent: all('SELECT module, action, label, at FROM events WHERE user_id = ? ORDER BY at DESC LIMIT 50', t.id)
      };
    }
  };

  const routes = [
    { method: 'POST', path: '/api/track', run: (r) => api.track(r.user(), r.body) },
    { method: 'GET', path: '/api/dev/stats', run: (r) => api.stats(r.user(), { days: r.query.get('days') }) },
    { method: 'GET', path: '/api/dev/users/:id', run: (r) => api.userActivity(r.user(), r.params.id) }
  ];
  return { api, routes };
}
