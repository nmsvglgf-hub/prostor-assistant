// Активность: учёт открытий разделов и кликов, отчёты консоли разработчика.
// Сырые события — 90 дней (последние действия, частые клики); сводка по дням по Москве — без срока, на ней отчёты.
import { CoreError, mskDay, rateLimiter } from '../kit.js';

export default function activity(ctx) {
  const { one, all, run, now } = ctx;
  // Интерфейс шлёт пачку раз в 10 с или по 20 событий — 60 в минуту хватает с запасом, журнал не раздуть скриптом
  const limit = rateLimiter(60, 60 * 1000, now);
  const DAILY = ctx.mssql
    ? `MERGE events_daily WITH (HOLDLOCK) AS d USING (SELECT ? AS day, ? AS user_id, ? AS module, ? AS opens, ? AS clicks, ? AS last_at) AS s
      ON d.day = s.day AND d.user_id = s.user_id AND d.module = s.module
      WHEN MATCHED THEN UPDATE SET opens = d.opens + s.opens, clicks = d.clicks + s.clicks, last_at = s.last_at
      WHEN NOT MATCHED THEN INSERT (day, user_id, module, opens, clicks, last_at) VALUES (s.day, s.user_id, s.module, s.opens, s.clicks, s.last_at);`
    : `INSERT INTO events_daily (day, user_id, module, opens, clicks, last_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (day, user_id, module) DO UPDATE SET opens = opens + excluded.opens, clicks = clicks + excluded.clicks, last_at = excluded.last_at`;

  const api = {
    // Пачка событий из интерфейса. Раздел должен быть доступен сотруднику.
    async track(u, { events }) {
      if (!Array.isArray(events) || events.length > 100) throw new CoreError('bad_events');
      limit(u.id);
      const allowed = await ctx.modulesOf(u);
      const t = now();
      const day = mskDay(t);
      await ctx.cleanup();
      await ctx.tx(async () => {
        for (const ev of events) {
          if (!allowed.includes(ev?.module) || !['open', 'click'].includes(ev.action)) continue;
          await run('INSERT INTO events (user_id, module, action, label, at) VALUES (?, ?, ?, ?, ?)', u.id, ev.module, ev.action, String(ev.label || '').slice(0, 80), t);
          await run(DAILY, day, u.id, ev.module, +(ev.action === 'open'), +(ev.action === 'click'), t);
        }
      });
      return { ok: true };
    },

    // Отчёты — по сводке за дни по Москве: быстро и при сотнях сотрудников и миллионах кликов
    async stats(u, { days = 30 } = {}) {
      await ctx.need(u, 'dev-console');
      const d = Math.min(Math.max(+days || 30, 1), 365);
      const from = mskDay(now() - (d - 1) * 86400000);
      return {
        from, now: now(),
        modules: await all(`SELECT module, SUM(opens) AS opens, SUM(clicks) AS clicks, COUNT(DISTINCT user_id) AS users
          FROM events_daily WHERE day >= ? GROUP BY module ORDER BY SUM(opens + clicks) DESC`, from),
        users: await all(`SELECT user_id AS id, SUM(opens) AS opens, SUM(clicks) AS clicks, MAX(last_at) AS lastAction
          FROM events_daily WHERE day >= ? GROUP BY user_id`, from),
        daily: await all(`SELECT day, SUM(opens + clicks) AS events, COUNT(DISTINCT user_id) AS users
          FROM events_daily WHERE day >= ? GROUP BY day ORDER BY day`, from),
        active: (await one('SELECT COUNT(*) AS n FROM users WHERE last_seen >= ?', now() - 15 * 60000)).n
      };
    },

    async userActivity(u, id) {
      await ctx.need(u, 'dev-console');
      const t = await ctx.byId(id);
      return {
        user: await ctx.publicUser(t),
        modules: await all(`SELECT module, SUM(opens) AS opens, SUM(clicks) AS clicks, MAX(last_at) AS lastAction
          FROM events_daily WHERE user_id = ? GROUP BY module ORDER BY SUM(opens + clicks) DESC`, t.id),
        top: await all(`SELECT module, label, COUNT(*) AS n FROM events WHERE user_id = ? AND action = 'click' AND label != ''
          GROUP BY module, label ORDER BY n DESC ${ctx.limit(20)}`, t.id),
        recent: await all(`SELECT module, action, label, at FROM events WHERE user_id = ? ORDER BY at DESC ${ctx.limit(50)}`, t.id)
      };
    }
  };

  const routes = [
    { method: 'POST', path: '/api/track', run: async (r) => api.track(await r.user(), r.body) },
    { method: 'GET', path: '/api/dev/stats', run: async (r) => api.stats(await r.user(), { days: r.query.get('days') }) },
    { method: 'GET', path: '/api/dev/users/:id', run: async (r) => api.userActivity(await r.user(), r.params.id) }
  ];
  return { api, routes };
}
