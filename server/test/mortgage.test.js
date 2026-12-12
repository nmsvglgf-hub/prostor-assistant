// Ипотечный расчёт ядра сверяется с calcus.ru (снято 08.12.2026): 20 млн, взнос 4 млн, 30 лет, 18,7 %.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { annuity, calc, family, familyDown } from '../../app/core/mortgage.js';

const near = (a, b, eps = 0.011) => assert.ok(Math.abs(a - b) <= eps, `${a} ≠ ${b}`);
const BASE = { price: 20e6, down: 4e6, years: 30, rate: 18.7 };

test('аннуитет: платёж, график и проценты как у calcus', () => {
  const r = calc(BASE);
  assert.equal(r.loan, 16e6);
  assert.equal(r.payment, 250290.18);
  assert.equal(r.fullPayment, r.payment);
  assert.deepEqual(r.rows[0], { n: 1, payment: 250290.18, interest: 249333.33, principal: 956.85, issued: 0, rate: 18.7, balance: 15999043.15 });
  assert.equal(r.rows[1].interest, 249318.42);
  assert.equal(r.rows.length, 360);
  assert.equal(r.rows.at(-1).payment, 250216.64);
  assert.equal(r.rows.at(-1).interest, 3839.38);
  assert.equal(r.interest, 74104391.26);
  assert.equal(r.total, 90104391.26);
});

test('траншевая ипотека: проценты на выданное, после транша платёж пересчитывается', () => {
  const r = calc({ ...BASE, tranches: [{ amount: 8e6, after: 12 }] });
  assert.equal(r.first, 8e6);
  near(r.payment, annuity(8e6, 18.7, 360));
  assert.equal(r.rows[0].interest, Math.round(8e6 * 18.7 / 12) / 100);
  assert.equal(r.rows[11].issued, 8e6);
  near(r.rows[12].payment, annuity(r.rows[11].balance, 18.7, 348), 0.006);
  assert.equal(r.fullPayment, r.rows[12].payment);
  assert.equal(r.rows.length, 360);
  assert.equal(r.rows.at(-1).balance, 0);
  assert.ok(r.interest < calc(BASE).interest);
  // Первый транш задан, дальше транш 2 и остаток — каждый со своим сроком
  const three = calc({ ...BASE, tranches: [{ amount: 3e6, after: 6 }, { amount: 7e6, after: 18 }] });
  assert.equal(three.first, 6e6);
  assert.equal(three.rows[5].issued, 3e6);
  assert.equal(three.rows[17].issued, 7e6);
  assert.equal(three.lastT, 18);
  // Транши больше кредита урезаются: первый транш остаётся
  const cut = calc({ ...BASE, tranches: [{ amount: 10e6, after: 6 }, { amount: 10e6, after: 18 }] });
  assert.equal(cut.tranches.reduce((s, t) => s + t.amount, 0) + cut.first, 16e6);
  assert.ok(cut.first >= 1);
});

test('семейная: ставка и лимит по числу детей, 6 % при половине, ребёнок-инвалид', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 7].map((kids) => family({ kids })), [
    { rate: 12, maxLoan: 12e6 }, { rate: 10, maxLoan: 15e6 }, { rate: 8, maxLoan: 18e6 },
    { rate: 6, maxLoan: 18e6 }, { rate: 4, maxLoan: 18e6 }, { rate: 4, maxLoan: 18e6 }]);
  assert.deepEqual(family({ kids: 1, half: true }), { rate: 6, maxLoan: 12e6 });
  assert.deepEqual(family({ kids: 5, half: true }), { rate: 4, maxLoan: 18e6 });
  assert.deepEqual([1, 2, 3, 4, 5].map((kids) => family({ kids, disabled: true }).rate), [6, 6, 6, 6, 4]);
  assert.deepEqual([1, 2, 3, 4, 5].map((kids) => family({ kids, disabled: true }).maxLoan), [12e6, 15e6, 18e6, 18e6, 18e6]);
});

test('семейная: взнос 20 %, а сверх лимита по числу детей растёт только взнос', () => {
  assert.equal(familyDown(10e6, 1), 2e6); // 80/20, кредит 8 млн
  assert.equal(familyDown(15e6, 1), 3e6); // ровно на лимите 12 млн
  assert.equal(familyDown(20e6, 1), 8e6); // кредит остаётся 12 млн
  assert.equal(familyDown(20e6, 2), 5e6); // лимит 15 млн
  assert.equal(familyDown(30e6, 3), 12e6); // лимит 18 млн
  assert.equal(familyDown(30e6, 5), 12e6);
  assert.equal(familyDown(0, 1), 0);
});

test('семейная: льготная ставка 15 лет, потом рыночная на остаток срока', () => {
  const r = calc({ ...BASE, rate: 6, rates: [{ from: 181, rate: 18.6 }] });
  near(r.payment, annuity(16e6, 6, 360));
  assert.equal(r.rows[179].rate, 6);
  assert.equal(r.rows[180].rate, 18.6);
  near(r.rows[180].payment, annuity(r.rows[179].balance, 18.6, 180), 0.006);
  assert.equal(r.rows.length, 360);
  assert.equal(r.rows.at(-1).balance, 0);
  assert.ok(r.interest > calc({ ...BASE, rate: 6 }).interest);
  // Срок до 15 лет — вся ипотека по льготной ставке
  assert.equal(calc({ ...BASE, years: 15, rate: 6, rates: [{ from: 181, rate: 18.6 }] }).rows.at(-1).rate, 6);
});

test('нулевая ставка, кредит не нужен', () => {
  assert.equal(calc({ price: 1.2e6, down: 0, years: 1, rate: 0 }).payment, 1e5);
  assert.equal(calc({ price: 5e6, down: 6e6, years: 10, rate: 10 }).loan, 0);
});
