// Ипотечный расчёт по формулам calcus.ru (сверено 08.12.2026, см. server/test/mortgage.test.js).
// Чистые функции без DOM: их импортируют экран калькулятора и тесты сервера.
//
// Месячная ставка r = годовая / 12 / 100. Аннуитет A = P·r·(1+r)^n / ((1+r)^n − 1), до копеек.
// Каждый месяц: проценты = остаток × r (до копеек), долг = платёж − проценты; последний платёж закрывает остаток.
// Смена ставки и выдача транша пересчитывают аннуитет на остаток долга и оставшийся срок.

const kop = (x) => Math.round(x * 100) / 100;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, Number(v) || 0));

export function annuity(loan, rate, months) {
  const r = rate / 1200;
  return r ? (loan * r * (1 + r) ** months) / ((1 + r) ** months - 1) : loan / months;
}

// График. tranches: [{ amount, after }] — траншевая выдача: сначала выдаётся loan − Σ траншей, транш добавляется
// к долгу после платежа № after, и платёж пересчитывается на оставшийся срок (проценты — только на выданное).
// rates: [{ from, rate }] — с платежа № from действует другая ставка (семейная: льгота 15 лет, потом рыночная).
export function schedule({ loan, rate, months, tranches = [], rates = [] }) {
  const rows = [];
  const later = tranches.filter((t) => t.amount > 0 && t.after >= 1 && t.after < months);
  let bal = kop(loan - later.reduce((s, t) => s + t.amount, 0)), cur = rate, pay;
  const replan = (left) => { pay = kop(annuity(bal, cur, left)); };
  replan(months);
  for (let k = 1; k <= months && (bal > 0 || later.some((t) => t.after >= k)); k++) {
    const step = rates.find((x) => x.from === k);
    if (step && k > 1) { cur = step.rate; replan(months - k + 1); }
    const interest = kop((bal * cur) / 1200);
    let principal = kop(pay - interest);
    if (k === months || principal >= bal) principal = bal;
    bal = kop(bal - principal);
    const row = { n: k, payment: kop(principal + interest), interest, principal, issued: 0, rate: cur, balance: bal };
    const add = later.filter((t) => t.after === k).reduce((s, t) => s + t.amount, 0);
    if (add) { row.issued = add; bal = kop(bal + add); replan(months - k); }
    row.balance = bal;
    rows.push(row);
  }
  return rows;
}

// Семейная ипотека (Москва, МО, СПб, ЛО): [ставка %, лимит кредита] для 1, 2, 3, 4, 5+ детей.
// При пересмотре программы правятся только эти константы.
export const FAMILY = [[12, 12e6], [10, 15e6], [8, 18e6], [6, 18e6], [4, 18e6]];
export const FAMILY_YEARS = 15; // льготная ставка действует 15 лет, дальше — рыночная FAMILY_MARKET
export const FAMILY_MARKET = 18.6;
// kids — число детей; disabled — есть (был) ребёнок-инвалид, гражданин РФ: 6 %, при 5+ детях 4 %;
// half — взнос от 50 % или погашение 50 % кредита в первый год: не выше 6 % при любом числе детей.
export function family({ kids = 1, disabled = false, half = false } = {}) {
  const i = Math.min(5, Math.max(1, Math.round(kids) || 1)) - 1;
  let [rate, maxLoan] = FAMILY[i];
  if (disabled) rate = i === 4 ? 4 : 6;
  if (half) rate = Math.min(rate, 6);
  return { rate, maxLoan };
}

// Минимальный взнос по семейной: 20 % цены, пока кредит укладывается в лимит по числу детей;
// дороже — кредит остаётся на лимите, растёт только взнос (до 1000 ₽).
export const FAMILY_MIN_DOWN = 0.2;
export function familyDown(price, kids) {
  const p = Math.max(0, Number(price) || 0);
  return Math.min(p, Math.max(Math.round((p * FAMILY_MIN_DOWN) / 1000) * 1000, p - family({ kids }).maxLoan));
}

// Полный расчёт. Вход: price, down (₽), years, rate (% годовых), tranches, rates (см. schedule).
export function calc(input) {
  const price = clamp(input.price, 0, 1e12), down = clamp(input.down, 0, price);
  const months = Math.round(clamp(input.years, 1, 50) * 12), rate = clamp(input.rate, 0, 100);
  const loan = kop(price - down);
  if (loan <= 0) return { loan: 0, price, down, months, rate, rows: [], tranches: [] };
  // Транши не больше кредита: первый (сразу) остаётся хотя бы 1 ₽
  let room = loan - 1;
  const tranches = (input.tranches || []).map((t) => ({ after: Math.round(t.after), amount: Math.min(Math.max(0, Number(t.amount) || 0), Math.max(0, room)) }))
    .filter((t) => t.amount > 0 && t.after >= 1 && t.after < months && (room -= t.amount) >= 0);
  const rates = (input.rates || []).filter((x) => x.from > 1 && x.from <= months).map((x) => ({ from: x.from, rate: clamp(x.rate, 0, 100) }));
  const rows = schedule({ loan, rate, months, tranches, rates });
  const interest = kop(rows.reduce((s, r) => s + r.interest, 0));
  const lastT = Math.max(0, ...tranches.map((t) => t.after));
  return {
    price, down, loan, months, rate, rows, tranches,
    first: kop(loan - tranches.reduce((s, t) => s + t.amount, 0)),
    payment: rows[0].payment,
    // Полный платёж — после выдачи последнего транша
    fullPayment: (rows[lastT] || rows[0]).payment, lastT,
    interest, total: kop(loan + interest)
  };
}
