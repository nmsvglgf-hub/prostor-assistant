// Общее для всех модулей ядра: ошибка с кодом, сроки, московский день.

export class CoreError extends Error {
  constructor(code, status = 400) { super(code); this.code = code; this.status = status; }
}

export const MAX_FAILED = 5;                       // неверных попыток подряд (пароль или код) до блокировки
export const LOCK_MS = 15 * 60 * 1000;             // первая блокировка; каждая следующая вдвое дольше
export const MAX_LOCK_MS = 24 * 60 * 60 * 1000;
export const SESSION_MS = 12 * 60 * 60 * 1000;     // рабочий день: потом вход заново
export const CODE_MS = 10 * 60 * 1000;
export const EVENTS_KEEP_MS = 90 * 24 * 60 * 60 * 1000;

export const lockDuration = (lockouts) => Math.min(LOCK_MS * 2 ** Math.max(0, lockouts - 1), MAX_LOCK_MS);

// День по Москве (UTC+3, без перехода на летнее время) — для всех отчётов
export const MSK_OFFSET_MS = 3 * 60 * 60 * 1000;
export const mskDay = (ts) => new Date(ts + MSK_OFFSET_MS).toISOString().slice(0, 10);

// CSV: поля в кавычках могут содержать запятые и переносы строк
export function csv(s) {
  const rows = [[]];
  let f = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c !== '"') f += c; else if (s[i + 1] === '"') { f += '"'; i++; } else q = false; }
    else if (c === '"') q = true;
    else if (c === ',') { rows.at(-1).push(f); f = ''; }
    else if (c === '\n') { rows.at(-1).push(f); f = ''; rows.push([]); }
    else if (c !== '\r') f += c;
  }
  rows.at(-1).push(f);
  return rows;
}
