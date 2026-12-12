// «Контакты застройщиков», верхние блоки: менеджеры ЖК «Выгодно», свои открытые фиксации с менеджером, топ КВ
// (выставляют только владелец и разработчик), доступ только с разделом.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCore } from '../src/core.js';

const MANAGERS = 'Застройщик,ЖК,Имя менеджера,Номер телефона,Актуальность контакта на,Оценка\n'
  + 'ГК Альфа,Скай Гарден,Анна,8 900 111-22-33,01.12.2026,5\nБета,Северный,Борис,8 900 444-55-66,01.11.2026,\n';

test('Контакты застройщиков: «Выгодно», мои фиксации, топ КВ', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dc-'));
  mkdirSync(join(dir, 'data'));
  writeFileSync(join(dir, 'data/karta.json'), JSON.stringify({ DATA: { items: [{ i: 1, n: 'ЖК Скай Гарден', d: 'ГК Альфа' }, { i: 2, n: 'Северный', d: 'Бета' }] } }));
  const file = join(dir, 'kv.csv');
  writeFileSync(file, 'Застройщик,ЖК,КВ\nГК Альфа,Скай Гарден,5%\nБета,Северный,7%\n');
  const db = new DatabaseSync(':memory:');
  const core = createCore({ db, dataKey: randomBytes(32).toString('base64'), log: () => {}, mail: async () => {}, karta: { dir }, kv: { file } });
  const pass = (e) => 'pass-' + e.padEnd(12, 'x');
  const person = async (email, role) => {
    await core.createUser({ email, name: email.split('@')[0], role, password: pass(email) }, null, { sendMail: false });
    return (await core.login({ login: email, password: pass(email) })).token;
  };
  const agent = core.session(await person('a@x.test', 'agent'));
  const other = core.session(await person('o@x.test', 'agent'));
  const fixer = core.session(await person('f@x.test', 'fixer'));
  const bossToken = await person('b@x.test', 'agent');
  await core.makeOwner('b@x.test');
  const boss = core.session(bossToken);
  core.syncManagers(MANAGERS);

  assert.throws(() => core.devContacts(fixer), { code: 'forbidden' });
  let v = core.devContacts(agent);
  assert.deepEqual([v.hot, v.fixations, v.top, v.canEditTop, v.kvOptions], [[], [], [], false, undefined]);

  // «Выгодно» на карте → менеджеры этого ЖК сразу в блоке
  const edit = db.prepare('INSERT INTO karta_edits (zk, data, updated_at) VALUES (?, ?, 1)'); // пишет только «Разработчик» в карте
  edit.run(2, '{"hot":true}');
  edit.run(1, '{"about":"без пометки"}');
  v = core.devContacts(agent);
  assert.deepEqual(v.hot.map((z) => [z.n, z.kv, z.managers.map((m) => m.name)]), [['Северный', '7%', ['Борис']]]);

  // Только свои открытые заявки, менеджер — по ЖК заявки
  const req = { client: 'Клиент', phone: '+7 900 000-00-00', developer: 'ГК Альфа', zk: 'Скай Гарден' };
  const mine = core.createFixation(agent, req);
  const closed = core.createFixation(agent, { ...req, zk: 'Северный', developer: 'Бета' });
  core.createFixation(other, req);
  core.answerFixation(fixer, closed.id, { status: 'not_unique' });
  v = core.devContacts(agent);
  assert.deepEqual(v.fixations.map((f) => [f.id, f.status, f.managers[0]?.phone]), [[mine.id, 'new', '79001112233']]);

  // Топ КВ: агенту нельзя; владельцу — порядок как задан, чужие и повторные номера отбрасываются
  assert.throws(() => core.saveKvTop(agent, { zks: [1] }), { code: 'forbidden' });
  assert.throws(() => core.saveKvTop(boss, { zks: ['1'] }), { code: 'bad_request' });
  assert.deepEqual(core.devContacts(boss).kvOptions.map((z) => z.i), [2, 1]);
  core.saveKvTop(boss, { zks: [1, 99, 2, 1] });
  assert.deepEqual(core.devContacts(agent).top.map((z) => [z.i, z.kv, z.managers[0]?.name]), [[1, '5%', 'Анна'], [2, '7%', 'Борис']]);
  core.saveKvTop(boss, { zks: [] });
  assert.deepEqual(core.devContacts(agent).top, []);
});
