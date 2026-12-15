// «Контакты застройщиков», верхние блоки: менеджеры ЖК с пометкой «Выгодно» на карте (karta_edits.hot), свои открытые
// заявки на фиксацию с менеджером застройщика и топ ЖК по КВ — по умолчанию 5 ЖК с самой высокой КВ, свой список
// и порядок выставляют разработчик и владелец (kv_top).
// Менеджеры — лист «Контакты менеджеров» (ctx.managers, обновляется раз в час), КВ — ctx.kvByZk из commission.js:
// всё подтягивается само, руками правится только топ.
import { CoreError, mskDay } from '../kit.js';
import { KARTA_DIR } from '../dev-feeds.js';
import { kartaZks, managersOf } from '../developers.js';

export const TOP_MAX = 10;
export const TOP_AUTO = 5; // топ не выставлен — столько ЖК с самой высокой КВ из «КВ застройщиков»
// КВ для сравнения — верх диапазона: «6–8%» → 8
export const kvNum = (s) => Math.max(0, ...(String(s).replace(/,/g, '.').match(/\d+(?:\.\d+)?/g) || []).map(Number));
const MANAGERS_PER_ZK = 2;

export default function devContacts(ctx) {
  const zks = () => kartaZks(ctx.karta?.dir || KARTA_DIR);
  const canEditTop = async (u) => !!u.is_owner || !!(await ctx.role(u.role))?.seesAll;
  const contact = (m) => ({ name: m.name, phone: m.phone, rating: m.rating, stars: m.stars, actual: m.actual });
  const managers = (n, d) => managersOf(ctx.managers, { n, d }).slice(0, MANAGERS_PER_ZK).map(contact);

  const api = {
    async devContacts(u) {
      await ctx.need(u, 'dev-contacts');
      const all = zks(), byId = new Map(all.map((z) => [z.i, z])), kv = ctx.kvByZk();
      const zk = (z) => ({ i: z.i, n: z.n, d: z.d, kv: kv[z.i] || '', managers: managers(z.n, z.d) });

      const hot = (await ctx.all('SELECT zk, data FROM karta_edits ORDER BY updated_at DESC'))
        .filter((r) => { try { return JSON.parse(r.data).hot === true; } catch { return false; } })
        .map((r) => byId.get(r.zk)).filter(Boolean).map(zk);

      // Открытые свои заявки: ждут ответа, в работе или клиент ещё уникален
      const today = mskDay(ctx.now());
      const fixations = (await ctx.all("SELECT id, developer, zk, status, until, created_at FROM fixations WHERE agent_id = ? AND (status IN ('new', 'work', 'extend', 'dispute') OR (status = 'unique' AND until >= ?)) ORDER BY created_at DESC", u.id, today))
        .map((f) => ({ id: f.id, developer: f.developer, zk: f.zk, status: f.status, until: f.until, createdAt: f.created_at, managers: managers(f.zk, f.developer) }));

      // ЖК карты с КВ — по убыванию КВ: из них топ по умолчанию и выбор в «Настроить»
      const byKv = all.filter((z) => kv[z.i]).sort((a, b) => kvNum(kv[b.i]) - kvNum(kv[a.i]) || a.n.localeCompare(b.n, 'ru'));
      const set = (await ctx.all('SELECT zk FROM kv_top ORDER BY pos')).map((r) => byId.get(r.zk)).filter(Boolean);
      const topAuto = !set.length;
      const out = { hot, fixations, top: (topAuto ? byKv.slice(0, TOP_AUTO) : set).map(zk), topAuto, canEditTop: await canEditTop(u) };
      if (out.canEditTop) out.kvOptions = byKv.map((z) => ({ i: z.i, n: z.n, d: z.d, kv: kv[z.i] }));
      return out;
    },

    // Топ КВ целиком: номера ЖК карты по порядку; пустой — снова 5 ЖК с самой высокой КВ
    async saveKvTop(u, body = {}) {
      await ctx.need(u, 'dev-contacts');
      if (!(await canEditTop(u))) throw new CoreError('forbidden', 403);
      const ids = Array.isArray(body.zks) ? body.zks : null;
      if (!ids || ids.length > TOP_MAX || ids.some((i) => !Number.isInteger(i) || i < 1)) throw new CoreError('bad_request');
      const known = new Set(zks().map((z) => z.i)), list = [...new Set(ids)].filter((i) => known.has(i));
      await ctx.tx(async () => {
        await ctx.run('DELETE FROM kv_top');
        for (const [pos, i] of list.entries()) await ctx.run('INSERT INTO kv_top (zk, pos, updated_by, updated_at) VALUES (?, ?, ?, ?)', i, pos, u.id, ctx.now());
      });
      await ctx.audit(u, 'kv.top', list.join(','));
      return api.devContacts(u);
    }
  };
  const routes = [
    { method: 'GET', path: '/api/dev-contacts', run: async (r) => api.devContacts(await r.user()) },
    { method: 'PUT', path: '/api/dev-contacts/top', run: async (r) => api.saveKvTop(await r.user(), r.body) }
  ];
  return { api, routes };
}
