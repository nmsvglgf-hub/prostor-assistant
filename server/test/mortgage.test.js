// Ипотечный расчёт ядра сверяется с calcus.ru (снято 08.12.2026): 20 млн, взнос 4 млн, 30 лет, 18,7 %, платежи с декабря 2026.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { annuity, requiredIncome, calc } from '../../app/core/mortgage.js';

const near = (a, b, eps = 0.011) => assert.ok(Math.abs(a - b) <= eps, `${a} ≠ ${b}`);
const BASE = { price: 20e6, down: 4e6, years: 30, rate: 18.7, start: '2026-12' };

test('аннуитет: платёж, график и проценты как у calcus', () => {
  const r = calc(BASE);
  assert.equal(r.loan, 16e6);
  assert.equal(r.payment, 250290.18);
  assert.deepEqual(r.rows[0], { n: 1, month: '2026-12', payment: 250290.18, interest: 249333.33, principal: 956.85, extra: 0, issued: 0, rate: 18.7, balance: 15999043.15 });
  assert.equal(r.rows[1].interest, 249318.42);
  assert.equal(r.rows[1].month, '2027-01');
  assert.equal(r.rows.length, 360);
  assert.equal(r.rows.at(-1).month, '2056-11');
  assert.equal(r.rows.at(-1).payment, 250216.64);
  assert.equal(r.rows.at(-1).interest, 3839.38);
  assert.equal(r.interest, 74104391.26);
  assert.equal(r.total, 90104391.26);
  near(r.share * 100, 463.15, 0.005);
});

test('дифференцированный: первый платёж и проценты как у calcus', () => {
  const r = calc({ ...BASE, type: 'diff' });
  assert.equal(r.payment, 293777.77);
  assert.equal(r.rows[1].payment, 293085.18);
  assert.equal(r.interest, 45004671.18);
  assert.equal(r.rows.at(-1).balance, 0); // calcus оставляет 1,60 ₽ недоплаты — у нас последний платёж закрывает долг
});

test('досрочные погашения: сокращение срока и платежа как у calcus', () => {
  const term = calc({ ...BASE, extra: { amount: 1e5, step: 1, mode: 'term' } });
  assert.equal(term.interest, 12182819.08);
  assert.equal(term.paidMonths, 81);
  assert.equal(term.rows.at(-1).payment, 159604.68);
  assert.equal(term.rows[1].interest, 247760.09);

  const pay = calc({ ...BASE, extra: { amount: 1e5, step: 1, mode: 'payment' } });
  assert.equal(pay.rows[1].payment, 248725.77);
  assert.equal(pay.interest, 19807630.23);
  assert.equal(pay.paidMonths, 158);
  assert.equal(pay.lastPayment, 1521.87);

  const yearly = calc({ ...BASE, extra: { amount: 1e6, step: 12, mode: 'term' } });
  assert.equal(yearly.interest, 15080870.49);
  assert.equal(yearly.paidMonths, 96);
  assert.ok(yearly.saved > 59e6);
});

test('необходимый доход и вычет: ступени Домклика', () => {
  near(requiredIncome(annuity(5e5, 18.5, 180)), 25000);
  near(requiredIncome(annuity(1.25e6, 18.5, 180)), 35000);
  near(requiredIncome(annuity(1.75e6, 18.5, 180)), 45900);
  near(requiredIncome(annuity(3e6, 18.5, 180)), 68600);
  near(requiredIncome(annuity(4e6, 18.5, 180)), 85619.21);
  const r = calc(BASE);
  assert.deepEqual(r.deduction, { property: 260000, interest: 390000 });
  near(r.income, 250290.18 * 1.3);
});

test('семейная: льготная ставка 15 лет, потом рыночная на остаток срока', () => {
  const r = calc({ ...BASE, rate: 6, rates: [{ from: 181, rate: 18.7 }] });
  near(r.payment, annuity(16e6, 6, 360));
  assert.equal(r.rows[179].rate, 6);
  assert.equal(r.rows[180].rate, 18.7);
  near(r.rows[180].payment, annuity(r.rows[179].balance, 18.7, 180), 0.006);
  assert.equal(r.rows.length, 360);
  assert.equal(r.rows.at(-1).balance, 0);
  assert.ok(r.interest > calc({ ...BASE, rate: 6 }).interest);
  // Срок до 15 лет — вся ипотека по льготной ставке
  assert.equal(calc({ ...BASE, years: 15, rate: 6, rates: [{ from: 181, rate: 18.7 }] }).rows.at(-1).rate, 6);
});

test('траншевая ипотека: проценты на выданное, после транша платёж пересчитывается', () => {
  const r = calc({ ...BASE, tranches: [{ amount: 8e6, after: 12 }] });
  assert.equal(r.first, 8e6);
  near(r.payment, annuity(8e6, 18.7, 360));
  assert.equal(r.rows[0].interest, Math.round(8e6 * 18.7 / 12) / 100);
  assert.equal(r.rows[11].issued, 8e6);
  near(r.rows[12].payment, annuity(r.rows[11].balance, 18.7, 348), 0.006);
  near(r.income, requiredIncome(r.rows[12].payment));
  assert.equal(r.rows.length, 360);
  assert.equal(r.rows.at(-1).balance, 0);
  assert.ok(r.interest < calc(BASE).interest);
  // Транши больше кредита урезаются: первый транш остаётся
  const cut = calc({ ...BASE, tranches: [{ amount: 10e6, after: 6 }, { amount: 10e6, after: 18 }] });
  assert.equal(cut.tranches.reduce((s, t) => s + t.amount, 0) + cut.first, 16e6);
  assert.ok(cut.first >= 1);
});

test('маткапитал, нулевая ставка, кредит не нужен', () => {
  assert.equal(calc({ ...BASE, matcap: 1e6 }).loan, 15e6);
  assert.equal(calc({ price: 1.2e6, down: 0, years: 1, rate: 0, start: '2026-01' }).payment, 1e5);
  assert.equal(calc({ price: 5e6, down: 6e6, years: 10, rate: 10 }).loan, 0);
});
