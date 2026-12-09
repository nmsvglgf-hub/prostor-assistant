// Сравнение двух срезов рейтинга: изменение места, объёма и доли за выбранный период.
// Без DOM — импортирует и экран раздела, и тест server/test/erz.test.js.

// Дата среза на n месяцев раньше: «2026-12-01», 3 → «2026-09-01»
export function monthsBack(date, n) {
  const [y, m] = date.split('-').map(Number), k = y * 12 + (m - 1) - n;
  return `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}-01`;
}

// Срез для сравнения: ровно на нужную дату, иначе ближайший более ранний из сохранённых (null — раньше ничего нет)
export function baseDate(dates, target) {
  return [...dates].sort().reverse().find((d) => d <= target) || null;
}

// Строки текущего среза с изменениями относительно base (оба — массивы объектов с id, place, m2, share).
// dPlace > 0 — поднялся (место стало меньше). Нет в base — новичок (isNew), изменений нет.
export function compare(cur, base) {
  const was = new Map((base || []).map((r) => [r.id, r]));
  return cur.map((r) => {
    const b = was.get(r.id);
    if (!b) return { ...r, isNew: !!base, dPlace: null, dM2: null, dM2Pct: null, dShare: null };
    return {
      ...r, isNew: false, basePlace: b.place,
      dPlace: b.place - r.place,
      dM2: r.m2 - b.m2,
      dM2Pct: b.m2 ? ((r.m2 - b.m2) / b.m2) * 100 : null,
      dShare: r.share != null && b.share != null ? Math.round((r.share - b.share) * 100) / 100 : null
    };
  });
}

// Кто выбыл из рейтинга за период
export const dropped = (cur, base) => { const now = new Set(cur.map((r) => r.id)); return (base || []).filter((r) => !now.has(r.id)); };
