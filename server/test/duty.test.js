// Дежурства: разбор «Текущего графика» из Google-таблицы и выбор смены «сейчас» / «следующая» по Москве.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createCore } from '../src/core.js';
import { testDb } from '../src/db/for-tests.js';
import { dutyRows } from '../src/modules/duty.js';

const SHEET = `График дежурств менеджеров по новостройкам в выходные дни,,,,,,,,
,,,,,,,,
Текущий график,,,,,Архив,,,
Дата,ФИО,Контакт,Время,,Дата,ФИО,Контакт,Время
05.12.2026,Андронова  Евгения,8-993-353-34-29,11:00 -14:00,,31.10.2026,Жукаева Карина ,8-937-513-00-01,11:00 -14:00
12.12.2026,Мищенков Никита,8-999-606-10-17,11:00 -14:00,  ,07.11.2026,Мищенков Никита,8-999-606-10-17,11:00 -14:00
09.01.2027,,,11:00 -14:00,,,,,
`;

test('разбор графика: даты, имя, телефон, время; архив и пустые смены не попадают', () => {
  assert.deepEqual(dutyRows(SHEET), [
    { date: '2026-12-05', name: 'Андронова Евгения', phone: '79933533429', from: '11:00', to: '14:00' },
    { date: '2026-12-12', name: 'Мищенков Никита', phone: '79996061017', from: '11:00', to: '14:00' }
  ]);
});

test('сейчас дежурит / следующая смена — по московскому времени, только с доступом к дежурствам', async () => {
  let t = Date.UTC(2026, 11, 12, 9, 30); // суббота 12 декабря, 12:30 МСК
  const core = await createCore({ db: await testDb(), dataKey: randomBytes(32).toString('base64'), log: () => {}, mail: async () => {}, now: () => t });
  await core.createUser({ email: 'a@prostor.test', name: 'А', role: 'agent', password: 'pass-a@prostor.test' }, null, { sendMail: false });
  await core.createUser({ email: 'u@prostor.test', name: 'У', role: 'aup', password: 'pass-u@prostor.test' }, null, { sendMail: false });
  const agent = await core.session((await core.login({ login: 'a@prostor.test', password: 'pass-a@prostor.test' })).token);
  const aup = await core.session((await core.login({ login: 'u@prostor.test', password: 'pass-u@prostor.test' })).token);
  assert.equal(await core.syncDuty(SHEET), 2);
  assert.equal((await core.duty(agent)).now.name, 'Мищенков Никита');
  assert.equal((await core.duty(agent)).next, null);
  t = Date.UTC(2026, 11, 12, 11, 0); // 14:00 — смена закончилась
  assert.equal((await core.duty(agent)).now, null);
  t = Date.UTC(2026, 11, 9, 9, 0); // среда — ближайшая суббота
  assert.deepEqual([(await core.duty(agent)).now, (await core.duty(agent)).next.date], [null, '2026-12-12']);
  assert.equal(await core.syncDuty('пусто'), 0);
  assert.equal((await core.duty(agent)).next.name, 'Мищенков Никита'); // пустой ответ таблицы не стёр график
  await assert.rejects(() => core.duty(aup), { code: 'forbidden' });
});

test('ночная смена (конец раньше начала) — «сейчас» и вечером своей даты, и утром следующего дня', async () => {
  let t = Date.UTC(2026, 11, 12, 18, 0); // 12 декабря, 21:00 МСК
  const core = await createCore({ db: await testDb(), dataKey: randomBytes(32).toString('base64'), log: () => {}, mail: async () => {}, now: () => t });
  await core.createUser({ email: 'a@prostor.test', name: 'А', role: 'agent', password: 'pass-a@prostor.test' }, null, { sendMail: false });
  const agent = await core.session((await core.login({ login: 'a@prostor.test', password: 'pass-a@prostor.test' })).token);
  await core.syncDuty('12.12.2026,Ночной Дежурный,,20:00-08:00\n');
  assert.equal((await core.duty(agent)).now?.name, 'Ночной Дежурный');
  t = Date.UTC(2026, 11, 13, 4, 0); // 13 декабря, 07:00 МСК
  assert.equal((await core.duty(agent)).now?.name, 'Ночной Дежурный');
  t = Date.UTC(2026, 11, 13, 6, 0); // 09:00 — смена кончилась
  assert.equal((await core.duty(agent)).now, null);
});
