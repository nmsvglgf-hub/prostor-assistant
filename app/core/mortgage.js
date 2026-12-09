// Ипотечный расчёт по формулам calcus.ru (сверено 08.12.2026, см. server/test/mortgage.test.js).
// Чистые функции без DOM: их импортируют экран калькулятора и тесты сервера.
//
// Месячная ставка r = годовая / 12 / 100. Аннуитет A = P·r·(1+r)^n / ((1+r)^n − 1), до копеек.
// Каждый месяц: проценты = остаток × r (до копеек), долг = платёж − проценты; последний платёж закрывает остаток.
// Дифференцированный: долг равными частями P / n, проценты на остаток.
// Досрочное погашение вносится после очередного платежа раз в step месяцев (или один раз в месяце once):
// «срок» — платёж прежний, кредит гасится раньше; «платёж» — платёж пересчитывается на оставшийся срок.
// Смена ставки и выдача транша тоже пересчитывают аннуитет на остаток долга и оставшийся срок.
// Необходимый доход и налоговый вычет — по правилам Домклика (у calcus их нет).

const kop = (x) => Math.round(x * 100) / 100;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, Number(v) || 0));

export function annuity(loan, rate, months) {
  const r = rate / 1200;
  return r ? (loan * r * (1 + r) ** months) / ((1 + r) ** months - 1) : loan / months;
}

// Доход, при котором платёж посилен (ступени Домклика, Москва): до 25 000 ₽ — платёж × 5, до 35 000 — × 2,
// до 45 900 — × 1,7, до 68 600 — × 1,4, выше — × 1,3; не ниже нижней границы своей ступени.
const BANDS = [[0, 5], [25000, 2], [35000, 1.7], [45900, 1.4], [68600, 1.3]];
export function requiredIncome(payment) {
  for (let i = 0; i < BANDS.length; i++) {
    const [from, k] = BANDS[i], to = BANDS[i + 1]?.[0] ?? Infinity;
    const need = Math.max(from, payment * k);
    if (need < to) return kop(need);
  }
}

// График. start — месяц первого платежа 'ГГГГ-ММ'.
// extra: { amount, step (мес.) | once (номер платежа), mode: 'term' | 'payment' } — досрочные погашения.
// rates: [{ from, rate }] — со платежа № from действует другая ставка (семейная: льгота 15 лет, потом рыночная);
//   платёж пересчитывается на остаток долга и оставшийся срок.
// tranches: [{ amount, after }] — траншевая выдача: сначала выдаётся loan − Σ траншей, транш добавляется к долгу
//   после платежа № after, и платёж пересчитывается на оставшийся срок (проценты — только на выданное).
export function schedule({ loan, rate, months, start, type = 'annuity', extra = null, rates = [], tranches = [] }) {
  const rows = [];
  const [y0, m0] = (start || '2026-01').split('-').map(Number);
  const due = (k) => extra?.amount > 0 && (extra.once ? k === extra.once : k % (extra.step || 1) === 0);
  const later = tranches.filter((t) => t.amount > 0 && t.after >= 1 && t.after < months);
  let bal = kop(loan - later.reduce((s, t) => s + t.amount, 0)), cur = rate, pay, part;
  const replan = (left) => { pay = kop(annuity(bal, cur, left)); part = kop(bal / left); };
  replan(months);
  for (let k = 1; k <= months && (bal > 0 || later.some((t) => t.after >= k)); k++) {
    const step = rates.find((x) => x.from === k);
    if (step && k > 1) { cur = step.rate; replan(months - k + 1); }
    const interest = kop((bal * cur) / 1200);
    let principal = type === 'diff' ? part : kop(pay - interest);
    if (k === months || principal >= bal) principal = bal;
    bal = kop(bal - principal);
    const row = { n: k, month: `${y0 + Math.floor((m0 - 1 + k - 1) / 12)}-${String(((m0 - 1 + k - 1) % 12) + 1).padStart(2, '0')}`, payment: kop(principal + interest), interest, principal, extra: 0, issued: 0, rate: cur, balance: bal };
    if (bal > 0 && due(k)) {
      row.extra = Math.min(extra.amount, bal);
      bal = kop(bal - row.extra);
      if (extra.mode === 'payment' && bal > 0) replan(months - k);
    }
    const add = later.filter((t) => t.after === k).reduce((s, t) => s + t.amount, 0);
    if (add) { row.issued = add; bal = kop(bal + add); replan(months - k); }
    row.balance = bal;
    rows.push(row);
  }
  return rows;
}

const sum = (rows, f) => kop(rows.reduce((s, r) => s + r[f], 0));

// Полный расчёт. Вход: price, down (₽), matcap (₽, уменьшает кредит), years, rate (% годовых),
// type ('annuity' | 'diff'), start ('ГГГГ-ММ' — месяц первого платежа), extra, rates, tranches (см. schedule).
export function calc(input) {
  const price = clamp(input.price, 0, 1e12), down = clamp(input.down, 0, price), matcap = clamp(input.matcap, 0, price - down);
  const months = Math.round(clamp(input.years, 1, 50) * 12), rate = clamp(input.rate, 0, 100);
  const loan = kop(price - down - matcap);
  if (loan <= 0) return { loan: 0, price, down, matcap, months, rate, rows: [] };
  const type = input.type === 'diff' ? 'diff' : 'annuity';
  const extra = input.extra?.amount > 0 ? input.extra : null;
  const rates = (input.rates || []).filter((x) => x.from > 1 && x.from <= months).map((x) => ({ from: x.from, rate: clamp(x.rate, 0, 100) }));
  // Транши не больше кредита: первый (сразу) остаётся хотя бы 1 ₽
  let room = loan - 1;
  const tranches = (input.tranches || []).map((t) => ({ after: Math.round(t.after), amount: Math.min(Math.max(0, Number(t.amount) || 0), Math.max(0, room)) }))
    .filter((t) => t.amount > 0 && t.after >= 1 && t.after < months && (room -= t.amount) >= 0);
  const plan = { loan, rate, months, start: input.start, type, rates, tranches };
  const rows = schedule({ ...plan, extra });
  const interest = sum(rows, 'interest');
  const base = extra ? sum(schedule(plan), 'interest') : interest;
  return {
    price, down, matcap, loan, months, rate, type, rows, tranches,
    first: kop(loan - tranches.reduce((s, t) => s + t.amount, 0)),
    payment: rows[0].payment,
    minPayment: Math.min(...rows.map((r) => r.payment)), maxPayment: Math.max(...rows.map((r) => r.payment)), lastPayment: rows.at(-1).payment,
    interest, total: kop(loan + interest), share: interest / loan,
    paidMonths: rows.length, saved: kop(base - interest),
    // Доход банк оценивает по полному платежу: при траншах — после выдачи последнего
    income: requiredIncome((rows[Math.max(0, ...tranches.map((t) => t.after))] || rows[0]).payment),
    deduction: { property: Math.floor(0.13 * Math.min(price, 2e6)), interest: Math.floor(0.13 * Math.min(interest, 3e6)) }
  };
}
