// Рейтинг застройщиков: сохранённые срезы ТОПа ЕРЗ (собирает erz-sync.js — по расписанию в main.js или командой).
// Сотрудник с разделом erz читает срезы территории; статус с ошибкой и ручной запуск — только владельцу.
// Запросы сотрудников сбор никогда не запускают: только расписание, команда или кнопка владельца.
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { CoreError } from '../kit.js';
import { ERZ_DIR, TERRITORIES, snapshots, readStatus, syncErz } from '../erz-sync.js';

// Строки отдаются массивами в этом порядке полей — так срезы за три года весят в разы меньше
export const ERZ_FIELDS = ['id', 'name', 'place', 'rf', 'change', 'm2', 'share', 'rating', 'delayM2', 'delayPct', 'delayMon', 'zk', 'type', 'url', 'addr', 'houses', 'group'];
// Адрес и счётчики (домов, юрлиц в группе) — из сохранённого ответа ЕРЗ: строка raw[i] — та же, что rows[i]
const count = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : null);
const extra = (x) => ({ addr: typeof x?.address === 'string' ? x.address.slice(0, 200) : null, houses: count(x?.counts?.md), group: count(x?.counts?.developers) });

export default (ctx) => {
  const dir = ctx.erz?.dir || ERZ_DIR;
  const sync = ctx.erz?.sync || (() => syncErz({ dir }));
  // Ответ территории собирается из всех срезов (десятки файлов) — держим готовый, пока не изменился status.json
  // (сборщик переписывает его после каждого сохранённого среза). Нет status.json — не кешируем.
  const cache = new Map();
  let running = null; // замок между процессами — в erz-sync.js; это лишь не плодит ожидающие вызовы в одном

  const api = {
    async erzRating(user, territory) {
      await ctx.need(user, 'erz');
      const T = Object.hasOwn(TERRITORIES, territory) && TERRITORIES[territory];
      if (!T) throw new CoreError('not_found', 404);
      const key = (await stat(join(dir, 'status.json')).catch(() => null))?.mtimeMs;
      const hit = cache.get(territory);
      if (key && hit?.key === key) return hit.data;
      const [slices, status] = await Promise.all([snapshots(dir, territory), readStatus(dir)]);
      const st = status[territory] || {};
      const data = {
        territory, title: T.title, source: T.page, limit: T.limit || null, fields: ERZ_FIELDS,
        territories: Object.entries(TERRITORIES).map(([id, t]) => ({ id, title: t.title })),
        // Сотруднику — только понятное: когда обновилось и удалась ли последняя попытка, без текста ошибки
        status: { lastSuccessAt: st.lastSuccessAt || null, lastAttemptAt: st.lastAttemptAt || null, failed: st.status === 'error' },
        slices: slices.map((s) => ({ date: s.publicationDate, fetchedAt: s.fetchedAt, total: s.totalCount, rows: s.rows.map((r, i) => { const row = { ...extra(s.raw?.[i]?.id === r.id ? s.raw[i] : null), ...r }; return ERZ_FIELDS.map((f) => row[f] ?? null); }) }))
      };
      if (key) cache.set(territory, { key, data });
      return data;
    },
    async erzStatus(user) {
      ctx.owner(user);
      return { running: !!running, ...(await readStatus(dir)) };
    },
    // Долгий сбор (минуты) не держит запрос: ответ сразу, ход — в erzStatus
    async erzSync(user) {
      ctx.owner(user);
      await ctx.audit(user, 'erz.sync', 'erz');
      if (!running) running = Promise.resolve().then(sync).catch((e) => ctx.log('ЕРЗ:', e.message)).finally(() => (running = null));
      return { started: true };
    }
  };
  const routes = [
    { method: 'GET', path: '/api/erz/:territory', run: async (r) => api.erzRating(await r.user(), r.params.territory) },
    { method: 'GET', path: '/api/control/erz', run: async (r) => api.erzStatus(await r.user()) },
    { method: 'POST', path: '/api/control/erz/sync', run: async (r) => api.erzSync(await r.user()) }
  ];
  return { api, routes };
};
