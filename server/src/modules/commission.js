// КВ застройщиков: одна цифра вознаграждения на ЖК (без разбивки на ТрендАгент и прямые договоры), ЖК карты для фото
// и карточки на карте, контакты менеджеров застройщика (лист «Контакты менеджеров», ctx.managers — обновляется раз в час).
// Источник цифр — таблица «Застройщик, ЖК, КВ, Шкала, Условия, Повышенная КВ, Выплата, Срок выплаты»: пока это
// server/kv.csv (выгрузка из сборки ПРОСТОРа, таблица ТрендАгента на 2026-12-01); появится Google-таблица — main.js
// будет забирать её раз в час (KV_SHEET_CSV) через syncCommission. В базу не пишем — таблицу правят руками.
import { readFileSync } from 'node:fs';
import { csv } from '../kit.js';
import { KARTA_DIR } from '../dev-feeds.js';
import { words, kartaZks, zkByName, managersOf } from '../developers.js';

// shortcut: ссылки на Google-таблицу КВ пока нет — пусто, цифры из server/kv.csv; ссылку вписать сюда (export?format=csv)
export const KV_SHEET_CSV = '';
export const KV_FILE = new URL('../../kv.csv', import.meta.url);
const MANAGERS_PER_ZK = 3;

const str = (v, max) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);

// Строки таблицы КВ по шапке (порядок столбцов любой); застройщик пустой — тот же, что строкой выше
export function commissionRows(text) {
  const rows = csv(String(text || '').replace(/^﻿/, '')), h = rows.findIndex((r) => r.some((c) => /^\s*застройщик\s*$/i.test(c)));
  if (h < 0) return [];
  const col = (re) => rows[h].findIndex((c) => re.test(c.trim()));
  const c = { d: col(/^застройщик$/i), n: col(/^жк$/i), kv: col(/^кв$/i), scale: col(/^шкала/i), cond: col(/^условия/i), higher: col(/^повышен/i), pay: col(/^выплата$/i), due: col(/^срок выплаты/i) };
  if (c.n < 0 || c.kv < 0) return [];
  let d = '';
  return rows.slice(h + 1).flatMap((r) => {
    const v = (i, max = 300) => (i < 0 ? '' : str(r[i], max));
    if (v(c.d)) d = v(c.d, 200);
    const n = v(c.n, 200), kv = v(c.kv, 40);
    if (!d || !n || !kv) return [];
    return [{ d, n, kv, scale: /^(да|yes|1|шкала)$/i.test(v(c.scale)), cond: v(c.cond, 3000), higher: v(c.higher, 1000), pay: v(c.pay, 200), due: v(c.due, 300) }];
  });
}

export default function commission(ctx) {
  let rows = [];
  try { rows = commissionRows(readFileSync(ctx.kv?.file || KV_FILE, 'utf8')); } catch {}
  const zks = () => kartaZks(ctx.karta?.dir || KARTA_DIR);
  // ЖК карты для строки: сначала среди ЖК этого застройщика (одинаковые названия у разных застройщиков), потом среди всех
  // Сопоставление считается заново, только когда сменился список ЖК карты или таблица КВ
  let memo = { list: null, rows: null, map: new Map() };
  const zkOf = (r) => {
    const all = zks();
    if (memo.list !== all || memo.rows !== rows) memo = { list: all, rows, map: new Map() };
    if (!memo.map.has(r)) {
      const dev = words(r.d).filter((w) => w.length > 2);
      // у чужого застройщика — только точное название: «Лесной» карты не должен цепляться к «Посёлок Первый Лесной»
      const same = (z) => words(z.n).filter((w) => w !== 'жк').join(' ') === words(r.n).filter((w) => w !== 'жк').join(' ');
      memo.map.set(r, zkByName(all.filter((z) => words(z.d).some((w) => dev.includes(w))), r.n) || all.find(same) || null);
    }
    return memo.map.get(r);
  };
  const contact = (m) => ({ name: m.name, phone: m.phone, project: m.project, rating: m.rating, stars: m.stars, actual: m.actual });

  // { номер ЖК карты: КВ } — и для других разделов через ctx (топ КВ в «Контактах застройщиков»)
  const kvByZk = () => { const out = {}; for (const r of rows) { const z = zkOf(r); if (z && !out[z.i]) out[z.i] = r.kv; } return out; };
  ctx.kvByZk = kvByZk;

  const api = {
    // Таблица КВ (вызывает main.js): пустой или чужой ответ таблицы известные цифры не стирает
    syncCommission(text) { const next = commissionRows(text); if (next.length) rows = next; return next.length; },

    // Раздел: застройщики по алфавиту, у каждого ЖК — КВ, условия, ЖК карты (фото, переход на карту) и менеджеры
    async commission(u) {
      await ctx.need(u, 'commission');
      const by = new Map();
      for (const r of rows) {
        const z = zkOf(r);
        if (!by.has(r.d)) by.set(r.d, { name: r.d, pay: r.pay, due: r.due, zks: [] });
        by.get(r.d).zks.push({ n: r.n, kv: r.kv, scale: r.scale, cond: r.cond, higher: r.higher, zk: z ? { i: z.i, n: z.n, d: z.d } : null, // ЖК карты: фото, переход из карточки, подстановка в фиксацию
          managers: managersOf(ctx.managers, { n: r.n, d: z?.d || r.d }).slice(0, MANAGERS_PER_ZK).map(contact) });
      }
      return { developers: [...by.values()].sort((a, b) => a.name.localeCompare(b.name, 'ru')) };
    },

    // Для карточки ЖК на карте: { номер ЖК карты: КВ }
    async commissionByZk(u) {
      await ctx.need(u, 'commission');
      return kvByZk();
    }
  };
  const routes = [
    { method: 'GET', path: '/api/commission', run: async (r) => api.commission(await r.user()) },
    { method: 'GET', path: '/api/commission/zk', run: async (r) => api.commissionByZk(await r.user()) }
  ];
  return { api, routes };
}
