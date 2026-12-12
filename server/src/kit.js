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

// Ограничение частоты входа: ключ — адрес + почта. Весь офис за одним адресом не мешает друг другу,
// а перебор паролей к одной почте упирается в лимит (вдобавок к блокировке аккаунта).
// shortcut: счётчик в памяти одного процесса; за балансировщиком брать адрес из X-Forwarded-For и общий счётчик
export function rateLimiter(limit, windowMs, now = Date.now) {
  const hits = new Map();
  return (key) => {
    const t = now();
    const h = hits.get(key)?.filter((x) => t - x < windowMs) || [];
    hits.set(key, h);
    // Сверх лимита попытки не копим — иначе список растёт и каждый запрос перебирает его целиком
    if (h.length >= limit) throw new CoreError('too_many_requests', 429);
    h.push(t);
    // Переполнение: убираем только записи без свежих попыток — живые счётчики не обнуляются
    if (hits.size > 50000) for (const [k, v] of hits) if (t - v.at(-1) >= windowMs) hits.delete(k);
  };
}
