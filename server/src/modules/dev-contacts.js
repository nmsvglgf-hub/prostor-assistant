// «Контакты застройщиков», верхние блоки: менеджеры ЖК с пометкой «Выгодно» на карте (karta_edits.hot), свои открытые
// заявки на фиксацию с менеджером застройщика и топ ЖК по КВ — его порядок выставляют разработчик и владелец (kv_top).
// Менеджеры — лист «Контакты менеджеров» (ctx.managers, обновляется раз в час), КВ — ctx.kvByZk из commission.js:
// всё подтягивается само, руками правится только топ.
import { CoreError, mskDay } from '../kit.js';
import { KARTA_DIR } from '../dev-feeds.js';
import { kartaZks, managersOf } from '../developers.js';

export const TOP_MAX = 10;
const MANAGERS_PER_ZK = 2;

export default function devContacts(ctx) {
  const zks = () => kartaZks(ctx.karta?.dir || KARTA_DIR);
  const canEditTop = (u) => !!u.is_owner || !!ctx.role(u.role)?.seesAll;
  const contact = (m) => ({ name: m.name, phone: m.phone, rating: m.rating, stars: m.stars, actual: m.actual });
  const managers = (n, d) => managersOf(ctx.managers, { n, d }).slice(0, MANAGERS_PER_ZK).map(contact);

  const api = {
    devContacts(u) {
      ctx.need(u, 'dev-contacts');
      const all = zks(), byId = new Map(all.map((z) => [z.i, z])), kv = ctx.kvByZk();
      const zk = (z) => ({ i: z.i, n: z.n, d: z.d, kv: kv[z.i] || '', managers: managers(z.n, z.d) });

      const hot = ctx.all('SELECT zk, data FROM karta_edits ORDER BY updated_at DESC')
        .filter((r) => { try { return JSON.parse(r.data).hot === true; } catch { return false; } })
        .map((r) => byId.get(r.zk)).filter(Boolean).map(zk);

      // Открытые свои заявки: ждут ответа, в работе или клиент ещё уникален
      const today = mskDay(ctx.now());
      const fixations = ctx.all("SELECT id, developer, zk, status, until, created_at FROM fixations WHERE agent_id = ? AND (status IN ('new', 'work') OR (status = 'unique' AND until >= ?)) ORDER BY created_at DESC", u.id, today)
        .map((f) => ({ id: f.id, developer: f.developer, zk: f.zk, status: f.status, until: f.until, createdAt: f.created_at, managers: managers(f.zk, f.developer) }));

      const top = ctx.all('SELECT zk FROM kv_top ORDER BY pos').map((r) => byId.get(r.zk)).filter(Boolean).map(zk);
      const out = { hot, fixations, top, canEditTop: canEditTop(u) };
      // Редактору — ЖК карты с КВ для выбора в топ, по убыванию первой цифры КВ
      if (out.canEditTop) {
        const num = (s) => parseFloat(String(s).replace(',', '.')) || 0;
        out.kvOptions = all.filter((z) => kv[z.i]).map((z) => ({ i: z.i, n: z.n, d: z.d, kv: kv[z.i] })).sort((a, b) => num(b.kv) - num(a.kv) || a.n.localeCompare(b.n, 'ru'));
      }
      return out;
    },

    // Топ КВ целиком: номера ЖК карты по порядку
    saveKvTop(u, body = {}) {
      ctx.need(u, 'dev-contacts');
      if (!canEditTop(u)) throw new CoreError('forbidden', 403);
      const ids = Array.isArray(body.zks) ? body.zks : null;
      if (!ids || ids.length > TOP_MAX || ids.some((i) => !Number.isInteger(i) || i < 1)) throw new CoreError('bad_request');
      const known = new Set(zks().map((z) => z.i)), list = [...new Set(ids)].filter((i) => known.has(i));
      ctx.tx(() => {
        ctx.run('DELETE FROM kv_top');
        list.forEach((i, pos) => ctx.run('INSERT INTO kv_top (zk, pos, updated_by, updated_at) VALUES (?, ?, ?, ?)', i, pos, u.id, ctx.now()));
      });
      ctx.audit(u, 'kv.top', list.join(','));
      return api.devContacts(u);
    }
  };
  const routes = [
    { method: 'GET', path: '/api/dev-contacts', run: (r) => api.devContacts(r.user()) },
    { method: 'PUT', path: '/api/dev-contacts/top', run: (r) => api.saveKvTop(r.user(), r.body) }
  ];
  return { api, routes };
}
