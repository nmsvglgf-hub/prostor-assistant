// Личный кабинет: сводка только по самому сотруднику — его фиксации и сделки, его записи на брокер-туры.
// Блоки — по разделам, открытым сотруднику (fixation, tours). Читает таблицы fixations, tours, tour_signups,
// ничего не пишет. Уведомления и их настройки — modules/notifications.js; экран — app/modules/cabinet.
import { mskDay } from '../kit.js';
import { DEAL_STAGES } from '../../../app/core/catalog.js';

const STAGES = DEAL_STAGES.map((s) => s.id);
const SOON_DAYS = 7; // «скоро истекает» — как первое напоминание в fixations.js

export default function cabinet(ctx) {
  const { all, cipher: c } = ctx;

  async function fixation(u, today) {
    const rows = await all('SELECT id, client_enc, phone_idx, zk, status, until, stage, created_at FROM fixations WHERE agent_id = ? ORDER BY created_at DESC', u.id);
    const soon = mskDay(ctx.now() + SOON_DAYS * 864e5);
    const live = (r) => ['unique', 'extend'].includes(r.status) && r.until >= today;
    // Дошла до сделки — есть этап сделки (кроме отказа); база — все, кого хоть раз признали уникальным
    const fixed = rows.filter((r) => ['unique', 'extend'].includes(r.status) || r.stage);
    const reached = (s) => fixed.filter((r) => r.stage && r.stage !== 'lost' && STAGES.indexOf(r.stage) >= STAGES.indexOf(s)).length;
    const month = mskDay(ctx.now()).slice(0, 7);
    return {
      clients: new Set(rows.map((r) => r.phone_idx)).size,
      total: rows.length,
      month: rows.filter((r) => mskDay(r.created_at).startsWith(month)).length,
      waiting: rows.filter((r) => ['new', 'work', 'extend', 'dispute'].includes(r.status)).length,
      unique: rows.filter(live).length,
      notUnique: rows.filter((r) => r.status === 'not_unique').length,
      expiring: rows.filter((r) => live(r) && r.until <= soon).sort((a, b) => a.until.localeCompare(b.until))
        .map((r) => ({ id: r.id, client: c.decrypt(r.client_enc), zk: r.zk, until: r.until, status: r.status })),
      funnel: { fixed: fixed.length, ...Object.fromEntries(STAGES.filter((s) => s !== 'lost').map((s) => [s, reached(s)])), lost: fixed.filter((r) => r.stage === 'lost').length }
    };
  }

  // Будущие туры, куда записан: место в общем списке → едет или в листе ожидания
  async function tours(u, today) {
    const out = [];
    for (const t of await all(`SELECT t.id, t.date, t.time, t.project, t.seats, t.status FROM tours t JOIN tour_signups s ON s.tour_id = t.id
      WHERE s.user_id = ? AND t.date >= ? ORDER BY t.date, t.time`, u.id, today)) {
      const place = (await all(`SELECT user_id FROM tour_signups WHERE tour_id = ? ORDER BY at, ${ctx.seq}`, t.id)).findIndex((s) => s.user_id === u.id);
      out.push({ id: t.id, date: t.date, time: t.time, project: t.project, cancelled: t.status === 'cancelled', going: !t.seats || place < t.seats });
    }
    return out;
  }

  const api = {
    async cabinet(u) {
      const today = mskDay(ctx.now()), mods = await ctx.modulesOf(u);
      return {
        name: u.name, roleTitle: (await ctx.role(u.role))?.title || u.role, since: u.created_at,
        ...(mods.includes('fixation') ? { fixation: await fixation(u, today) } : {}),
        ...(mods.includes('tours') ? { tours: await tours(u, today) } : {})
      };
    }
  };
  return { api, routes: [{ method: 'GET', path: '/api/cabinet', run: async (r) => api.cabinet(await r.user()) }] };
}
