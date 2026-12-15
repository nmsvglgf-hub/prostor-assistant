// КВ застройщиков: таблица по шапке, одна цифра на ЖК, ЖК карты по названию (сначала у своего застройщика),
// менеджеры из листа контактов подтягиваются при обновлении листа, доступ только с разделом.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCore } from '../src/core.js';
import { testDb } from '../src/db/for-tests.js';
import { commissionRows, KV_FILE } from '../src/modules/commission.js';

const KV = '﻿Застройщик,ЖК,КВ,Шкала,Условия,Повышенная КВ,Выплата,Срок выплаты\n'
  + 'ГК Альфа,Скай Гарден,5%,,"При ипотеке: от цены договора",,Быстрые выплаты,3 дня\n'
  + ',Северный,6–8%,да,,Повышенная до 31.12,,\n'
  + 'Бета Девелопмент,Северный,4%,,,,,\n'
  + 'Гамма,Посёлок Первый Лесной,3%,,,,,\n';
const MANAGERS = 'Застройщик,ЖК,Имя менеджера,Номер телефона,Актуальность контакта на,Оценка\nГК Альфа,Скай Гарден,Анна,8 900 111-22-33,01.12.2026,5\n';

async function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'kv-'));
  mkdirSync(join(dir, 'data'));
  writeFileSync(join(dir, 'data/karta.json'), JSON.stringify({ DATA: { items: [
    { i: 1, n: 'ЖК Скай Гарден', d: 'ГК Альфа' }, { i: 2, n: 'Северный', d: 'Бета Девелопмент' }, { i: 3, n: 'Северный', d: 'ГК Альфа' }, { i: 4, n: 'Лесной', d: 'Холмы' }] } }));
  const file = join(dir, 'kv.csv');
  writeFileSync(file, KV);
  const core = await createCore({ db: await testDb(), dataKey: randomBytes(32).toString('base64'), log: () => {}, mail: async () => {}, karta: { dir }, kv: { file } });
  const person = async (email, role) => {
    await core.createUser({ email, name: email.split('@')[0], role, password: 'pass-' + email.padEnd(12, 'x') }, null, { sendMail: false });
    return await core.session((await core.login({ login: email, password: 'pass-' + email.padEnd(12, 'x') })).token);
  };
  return { core, person };
}

test('КВ: застройщики с ЖК карты, условиями и менеджерами; доступ только с разделом', async () => {
  const { core, person } = await setup();
  const rop = await person('r@x.test', 'rop'), fixer = await person('f@x.test', 'fixer');
  await assert.rejects(() => core.commission(fixer), { code: 'forbidden' });
  await assert.rejects(() => core.commissionByZk(fixer), { code: 'forbidden' });

  let { developers } = await core.commission(rop);
  assert.deepEqual(developers.map((d) => d.name), ['Бета Девелопмент', 'Гамма', 'ГК Альфа']);
  assert.equal(developers[1].zks[0].zk, null); // «Лесной» чужого застройщика не подставляется
  const alfa = developers[2];
  assert.deepEqual([alfa.pay, alfa.due], ['Быстрые выплаты', '3 дня']);
  assert.deepEqual(alfa.zks.map((z) => [z.n, z.kv, z.zk?.i, z.scale]), [['Скай Гарден', '5%', 1, false], ['Северный', '6–8%', 3, true]]); // Северный — свой, не Беты
  assert.equal(developers[0].zks[0].zk.i, 2);
  assert.deepEqual(alfa.zks[0].managers, []);

  // Лист контактов обновился — менеджер появляется без перезапуска
  await core.syncManagers(MANAGERS);
  ({ developers } = await core.commission(rop));
  assert.deepEqual(developers[2].zks[0].managers.map((m) => [m.name, m.phone]), [['Анна', '79001112233']]);
  assert.deepEqual(await core.commissionByZk(rop), { 1: '5%', 2: '4%', 3: '6–8%' });

  // Новая таблица заменяет цифры; пустой ответ таблицы их не стирает
  assert.equal(await core.syncCommission('нет шапки'), 0);
  await core.syncCommission('Застройщик,ЖК,КВ\nГК Альфа,Скай Гарден,7%\n');
  assert.deepEqual(await core.commissionByZk(rop), { 1: '7%' });
});

test('выгрузка КВ в server/kv.csv разбирается целиком', () => {
  const rows = commissionRows(readFileSync(KV_FILE, 'utf8'));
  assert.ok(rows.length > 500);
  assert.ok(rows.every((r) => r.d && r.n && r.kv));
});
