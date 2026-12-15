// Свежие сделки для главной: только ЖК, площадь и стоимость — без агентов, консультанта, комиссии и клиента
// (решение владельца 2026-12-09). Источник — файл данных сборки ПРОСТОРа legacy/assets/deals-*.js (его же читает
// раздел «Подтверждённые сделки»); сервер берёт из него три поля, остальное в ответ и в память не попадает.
import { readdirSync, statSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';

const ASSETS = fileURLToPath(new URL('../../../app/legacy/assets/', import.meta.url));
// Не сделка, а закрепление клиента, и сорвавшиеся — в «свежие» не идут (id статусов — справочник statuses в файле)
const SKIP = new Set(['deal_pinning', 'deal_fail']);
const DAY = 86400000;

// deals, statuses — как в файле сборки. → [{ zk, square, price, date }] по дате факта, новые первыми
export function freshDeals(deals, statuses) {
  const skip = new Set(statuses.filter((s) => SKIP.has(s.alias)).map((s) => s.id));
  return deals
    .filter((d) => d.dateFact && !skip.has(d.statusId) && d.zk && d.price > 0)
    .map((d) => ({ zk: String(d.zk), square: +d.square || null, price: +d.price, date: String(d.dateFact).slice(0, 10) }))
    .sort((a, b) => b.date.localeCompare(a.date));
}

export default (ctx, { dir = ASSETS } = {}) => {
  let cache = null; // { key, list, fetchedAt } — файл перечитывается, только когда сборку обновили
  async function load() {
    const name = readdirSync(dir).find((n) => /^deals-[\w-]+\.js$/.test(n));
    if (!name) return { list: [], fetchedAt: null };
    const key = name + ':' + statSync(dir + name).mtimeMs;
    if (cache?.key !== key) {
      // shortcut: каждая новая версия файла остаётся в памяти процесса (модули не выгружаются); сборку обновляют редко —
      // если начнут чаще раза в неделю, читать файл через readFile и разбирать данные, а не импортировать
      const m = await import(pathToFileURL(dir + name).href + '?v=' + encodeURIComponent(key));
      cache = { key, list: freshDeals(m.deals || [], m.statuses || []), fetchedAt: m.fetchedAt || null };
    }
    return cache;
  }
  const api = {
    // Последние limit сделок и число за 30 дней до самой свежей даты в файле (файл — снимок, обновляется со сборкой)
    async recentDeals(u, limit = 6) {
      await ctx.need(u, 'deals');
      const { list, fetchedAt } = await load();
      const last = list[0]?.date;
      const from = last ? new Date(Date.parse(last) - 30 * DAY).toISOString().slice(0, 10) : '';
      // Наружу — только ЖК, площадь и стоимость; дата нужна лишь для порядка и счёта за месяц
      return { deals: list.slice(0, limit).map(({ zk, square, price }) => ({ zk, square, price })), month: last ? list.filter((d) => d.date > from).length : 0, fetchedAt };
    }
  };
  return { api, routes: [{ method: 'GET', path: '/api/deals/recent', run: async (r) => api.recentDeals(await r.user()) }] };
};
