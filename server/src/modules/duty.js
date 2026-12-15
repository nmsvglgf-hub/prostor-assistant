// Дежурства по субботам — для главной: кто дежурит сейчас и чья смена следующая.
// Источник истины — Google-таблица «График дежурств» (её же показывает раздел сборки): main.js забирает её
// при запуске и раз в 15 минут (syncDuty), здесь только разбор и выдача. В базу не пишем — таблицу правят руками.
import { csv, mskDay, MSK_OFFSET_MS } from '../kit.js';
import { normalizePhone } from '../crypto.js';

export const DUTY_SHEET = 'https://docs.google.com/spreadsheets/d/1fO9oYjMDoZGR5u5162Ry_w6ONnXjyuB3yCN89_TRl10/edit#gid=1088614494';
export const DUTY_SHEET_CSV = 'https://docs.google.com/spreadsheets/d/1fO9oYjMDoZGR5u5162Ry_w6ONnXjyuB3yCN89_TRl10/export?format=csv&gid=1088614494';

const pad = (n) => String(n).padStart(2, '0');
const minutes = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };

// Блок «Текущий график» — первые четыре столбца (Дата, ФИО, Контакт, Время); справа «Архив» — его не берём.
// Строки без даты или имени (шапка, пустые, «не назначен» без ФИО) пропускаются.
export function dutyRows(text) {
  return csv(text).flatMap(([date = '', name = '', phone = '', time = '']) => {
    const d = date.trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
    name = name.trim().replace(/\s+/g, ' ');
    if (!d || !name) return [];
    const t = time.match(/(\d{1,2})[:.](\d{2})\s*[-–—]\s*(\d{1,2})[:.](\d{2})/);
    return [{
      date: `${d[3]}-${pad(d[2])}-${pad(d[1])}`, name,
      phone: normalizePhone(phone) || '',
      from: t ? `${pad(t[1])}:${t[2]}` : '', to: t ? `${pad(t[3])}:${t[4]}` : ''
    }];
  }).sort((a, b) => (a.date + a.from).localeCompare(b.date + b.from));
}

export default (ctx) => {
  let rows = [], syncedAt = 0;
  const api = {
    syncDuty(text) {
      const next = dutyRows(text);
      if (next.length) { rows = next; syncedAt = ctx.now(); } // пустой ответ таблицы не стирает известный график
      return next.length;
    },
    // now — смена идёт прямо сейчас (по Москве); next — ближайшая следующая. Без времени смена — весь день.
    async duty(u) {
      await ctx.need(u, 'duty');
      const t = ctx.now(), today = mskDay(t), d = new Date(t + MSK_OFFSET_MS), mins = d.getUTCHours() * 60 + d.getUTCMinutes();
      const yesterday = mskDay(t - 86400000);
      // Ночная смена (конец раньше начала, «20:00–08:00») идёт с вечера своей даты до утра следующего дня
      const live = (r) => {
        if (!r.from) return r.date === today;
        const a = minutes(r.from), b = minutes(r.to);
        if (b > a) return r.date === today && a <= mins && mins < b;
        return (r.date === today && mins >= a) || (r.date === yesterday && mins < b);
      };
      const ahead = (r) => r.date > today || (r.date === today && r.from && mins < minutes(r.from));
      return { now: rows.find(live) || null, next: rows.find(ahead) || null, syncedAt, sheet: DUTY_SHEET };
    }
  };
  return { api, routes: [{ method: 'GET', path: '/api/duty', run: async (r) => api.duty(await r.user()) }] };
};
