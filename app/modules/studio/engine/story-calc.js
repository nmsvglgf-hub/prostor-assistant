// Расчёты для слайдов-калькуляторов. Чистые функции, без DOM.

export const rub = (n) => `${Math.round(n).toLocaleString('ru-RU')} ₽`;

export function plural(n, one, few, many) {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b === 1) return one;
  return b >= 2 && b <= 4 ? few : many;
}

// Аннуитетный платёж: P·r / (1 − (1 + r)^−n), r — месячная ставка.
// Значения из полей ввода приводим к допустимым: срок ≥ 1, проценты 0…100 — иначе на слайде «∞ ₽» или минус.
const clamp = (v, lo, hi = Infinity) => Math.min(hi, Math.max(lo, Number(v) || 0));

export function mortgage(input) {
  const price = clamp(input.price, 0);
  const down = clamp(input.down, 0, 100);
  const rate = clamp(input.rate, 0, 100);
  const years = clamp(input.years, 1, 50);
  const downAmt = (price * down) / 100;
  const loan = price - downAmt;
  const n = years * 12;
  const r = rate / 100 / 12;
  const payment = r ? (loan * r) / (1 - (1 + r) ** -n) : loan / n;
  return { downAmt, loan, payment, overpay: payment * n - loan };
}

// Рассрочка от застройщика: удорожание на всю сумму, взнос считается от итоговой цены.
export function installment(input) {
  const price = clamp(input.price, 0);
  const down = clamp(input.down, 0, 100);
  const months = clamp(input.months, 1, 600);
  const markup = clamp(input.markup ?? 0, 0, 100);
  const total = price * (1 + markup / 100);
  const downAmt = (total * down) / 100;
  return { total, downAmt, payment: (total - downAmt) / months };
}

export function discount(input) {
  const price = clamp(input.price, 0);
  const pct = clamp(input.discount, 0, 100);
  const saving = (price * pct) / 100;
  return { saving, newPrice: price - saving };
}

// «1-к.кв — 18 500 000 ₽», «2-к.кв от 26,9 млн», «Студия 9500000» → { type, price }.
// Возвращает и то, что не удалось разобрать, — чтобы показать агенту, а не терять молча.
export function parseApartments(raw) {
  const ok = [];
  const bad = [];
  for (const line of String(raw).split('\n').map((x) => x.trim()).filter(Boolean)) {
    const m = line.replace(/\s*(₽|руб\.?|рублей)\s*$/i, '').match(/^(.*?)[\s—–-]+(?:от\s+)?([\d\s]+(?:[.,]\d+)?)\s*(млн)?$/i);
    const num = m && Number(m[2].replace(/\s/g, '').replace(',', '.'));
    if (!m || !m[1].trim() || !num) { bad.push(line); continue; }
    ok.push({ type: m[1].replace(/[\s—–-]+$/, '').trim(), price: Math.round(m[3] ? num * 1e6 : num) });
  }
  return { ok, bad };
}
