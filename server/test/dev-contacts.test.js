// «Контакты застройщиков», верхние блоки: менеджеры ЖК «Выгодно», свои открытые фиксации с менеджером, топ КВ
// (выставляют только владелец и разработчик), доступ только с разделом.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCore } from '../src/core.js';
import { testDb } from '../src/db/for-tests.js';
import { devQuery } from '../../app/core/legacy-dev-contacts.js';

const MANAGERS = 'Застройщик,ЖК,Имя менеджера,Номер телефона,Актуальность контакта на,Оценка\n'
  + 'КОЛДИ,Дом А,Заев,8 900 777-77-77,,\n' + 'ГК Альфа,Скай Гарден,Анна,8 900 111-22-33,01.12.2026,5\nБета,Северный,Борис,8 900 444-55-66,01.11.2026,\n';

test('Контакты застройщиков: «Выгодно», мои фиксации, топ КВ', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dc-'));
  mkdirSync(join(dir, 'data'));
  writeFileSync(join(dir, 'data/karta.json'), JSON.stringify({ DATA: { items: [{ i: 1, n: 'ЖК Скай Гарден', d: 'ГК Альфа' }, { i: 2, n: 'Северный', d: 'Бета' }, { i: 3, n: 'Дом Чкалов', d: 'Ikon' }] } }));
  const file = join(dir, 'kv.csv');
  writeFileSync(file, 'Застройщик,ЖК,КВ\nГК Альфа,Скай Гарден,5–9%\nБета,Северный,7%\n');
  const db = await testDb();
  const core = await createCore({ db, dataKey: randomBytes(32).toString('base64'), log: () => {}, mail: async () => {}, karta: { dir }, kv: { file } });
  const pass = (e) => 'pass-' + e.padEnd(12, 'x');
  const person = async (email, role) => {
    await core.createUser({ email, name: email.split('@')[0], role, password: pass(email) }, null, { sendMail: false });
    return (await core.login({ login: email, password: pass(email) })).token;
  };
  const agent = await core.session(await person('a@x.test', 'agent'));
  const other = await core.session(await person('o@x.test', 'agent'));
  const fixer = await core.session(await person('f@x.test', 'fixer'));
  const bossToken = await person('b@x.test', 'agent');
  await core.makeOwner('b@x.test');
  const boss = await core.session(bossToken);
  await core.syncManagers(MANAGERS);

  await assert.rejects(() => core.devContacts(fixer), { code: 'forbidden' });
  let v = await core.devContacts(agent);
  assert.deepEqual([v.hot, v.fixations, v.canEditTop, v.kvOptions], [[], [], false, undefined]);
  // Топ не выставлен — ЖК с самой высокой КВ (верх диапазона: 5–9% выше 7%)
  assert.deepEqual([v.topAuto, v.top.map((z) => [z.i, z.kv])], [true, [[1, '5–9%'], [2, '7%']]]);

  // «Выгодно» на карте → менеджеры этого ЖК сразу в блоке
  const edit = (zk, data) => db.run('INSERT INTO karta_edits (zk, data, updated_at) VALUES (?, ?, 1)', zk, data); // пишет только «Разработчик» в карте
  await edit(2, '{"hot":true}');
  await edit(1, '{"about":"без пометки"}');
  v = await core.devContacts(agent);
  assert.deepEqual(v.hot.map((z) => [z.n, z.kv, z.managers.map((m) => m.name)]), [['Северный', '7%', ['Борис']]]);

  // «Дом А» одного застройщика не цепляется к «Дом Чкалов» другого (общее слово «дом»)
  await edit(3, '{"hot":true}');
  assert.deepEqual((await core.devContacts(agent)).hot.find((z) => z.i === 3).managers, []);
  await db.run('DELETE FROM karta_edits WHERE zk = 3');

  // Только свои открытые заявки, менеджер — по ЖК заявки
  const req = { client: 'Клиент', phone: '+7 900 000-00-00', developer: 'ГК Альфа', zk: 'Скай Гарден' };
  const mine = (await core.createFixation(agent, req)).fixations[0];
  const closed = (await core.createFixation(agent, { ...req, zk: 'Северный', developer: 'Бета' })).fixations[0];
  await core.createFixation(other, req);
  await core.answerFixation(fixer, closed.id, { status: 'not_unique' });
  v = await core.devContacts(agent);
  assert.deepEqual(v.fixations.map((f) => [f.id, f.status, f.managers[0]?.phone]), [[mine.id, 'new', '79001112233']]);

  // Топ КВ: агенту нельзя; владельцу — порядок как задан, чужие и повторные номера отбрасываются
  await assert.rejects(() => core.saveKvTop(agent, { zks: [1] }), { code: 'forbidden' });
  await assert.rejects(() => core.saveKvTop(boss, { zks: ['1'] }), { code: 'bad_request' });
  assert.deepEqual((await core.devContacts(boss)).kvOptions.map((z) => z.i), [1, 2]);
  await core.saveKvTop(boss, { zks: [2, 99, 1, 2] });
  v = await core.devContacts(agent);
  assert.deepEqual([v.topAuto, v.top.map((z) => [z.i, z.kv, z.managers[0]?.name])], [false, [[2, '7%', 'Борис'], [1, '5–9%', 'Анна']]]);
  await core.saveKvTop(boss, { zks: [] }); // очистили — снова по умолчанию
  assert.deepEqual((await core.devContacts(agent)).top.map((z) => z.i), [1, 2]);
});

test('поиск контактов: запрос-застройщик совпадает только с его названием', () => {
  assert.equal(devQuery('Самолет', 'Самолет/МИЦ'), true);
  assert.equal(devQuery('самолёт', 'Самолет/МИЦ'), true);
  assert.equal(devQuery('Само', 'Самолет/МИЦ'), true);
  assert.equal(devQuery('Самолет', 'Forma / Форма'), false); // «от Самолёта» в комментарии — не застройщик
  assert.equal(devQuery('форма', 'Forma / Форма'), true);
  assert.equal(devQuery('Самолет Алхимово', 'Самолет/МИЦ'), false); // с ЖК — обычный поиск сборки
  assert.equal(devQuery('Са', 'Самолет/МИЦ'), false); // слишком коротко
  assert.equal(devQuery('олет', 'Самолет/МИЦ'), false); // середина слова
});
