// Фиксация клиентов: агент отправляет и видит только свои, фиксатор видит все и отвечает, права, данные зашифрованы.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCore } from '../src/core.js';

async function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'fix-'));
  mkdirSync(join(dir, 'data'));
  writeFileSync(join(dir, 'data/karta.json'), JSON.stringify({ DATA: { items: [{ i: 1, n: 'ЖК Б', d: 'Застройщик' }, { i: 2, n: 'ЖК А', d: 'Застройщик' }] } }));
  const db = new DatabaseSync(':memory:');
  const t = Date.UTC(2026, 11, 11, 9, 0);
  const core = createCore({ db, dataKey: randomBytes(32).toString('base64'), log: () => {}, mail: async () => {}, now: () => t, karta: { dir } });
  const person = async (email, role) => {
    await core.createUser({ email, name: email.split('@')[0], role, password: 'pass-' + email.padEnd(12, 'x') }, null, { sendMail: false });
    const { token } = await core.login({ login: email, password: 'pass-' + email.padEnd(12, 'x') });
    return core.session(token);
  };
  return { core, db, person };
}
const req = { client: 'Иван Петров', phone: '8 (900) 111-22-33', developer: 'Застройщик', zk: 'ЖК А', kind: 'Квартира', budget: '15 млн', notes: 'Двушка' };

test('агент отправляет заявку и видит только свои; фиксатор видит все и отвечает', async () => {
  const { core, db, person } = await setup();
  const a1 = await person('a1@x.test', 'agent'), a2 = await person('a2@x.test', 'agent'), fx = await person('fx@x.test', 'fixer');

  assert.deepEqual((await core.fixationOptions(a1)).developers, [{ name: 'Застройщик', zk: ['ЖК А', 'ЖК Б'] }]);
  const f = core.createFixation(a1, req);
  assert.equal(f.status, 'new');
  assert.equal(f.phone, '79001112233');
  core.createFixation(a2, { ...req, client: 'Другой' });
  assert.deepEqual(core.myFixations(a1).map((x) => x.client), ['Иван Петров']);
  assert.equal(core.myFixations(a1)[0].agent, undefined);

  // Личные данные клиента в базе не открытым текстом
  const raw = JSON.stringify(db.prepare('SELECT * FROM fixations').all());
  assert.ok(!raw.includes('79001112233') && !raw.includes('Иван'));

  const desk = core.fixationDesk(fx);
  assert.equal(desk.length, 2);
  assert.equal(desk.find((x) => x.id === f.id).agent.email, 'a1@x.test');

  core.answerFixation(fx, f.id, { status: 'work' });
  assert.equal(core.myFixations(a1)[0].status, 'work');
  const file = { name: 'ok.png', type: 'image/png', data: Buffer.from('png').toString('base64') };
  core.answerFixation(fx, f.id, { status: 'unique', until: '2027-01-10', answer: 'Зафиксирован у застройщика', file });
  const mine = core.myFixations(a1)[0];
  assert.equal(mine.status, 'unique');
  assert.equal(mine.until, '2027-01-10');
  assert.equal(mine.answer, 'Зафиксирован у застройщика');
  assert.equal(mine.fileName, 'ok.png');
  assert.equal(mine.fixer, 'fx');
  assert.deepEqual(core.fixationFile(a1, f.id), file);
  assert.deepEqual(core.fixationFile(fx, f.id), file);
  assert.throws(() => core.fixationFile(a2, f.id), { code: 'not_found' });
  // Ответ без файла файл не стирает; null — убирает
  core.answerFixation(fx, f.id, { status: 'unique', until: '2027-02-01' });
  assert.equal(core.myFixations(a1)[0].fileName, 'ok.png');
  core.answerFixation(fx, f.id, { status: 'not_unique', file: null });
  assert.equal(core.myFixations(a1)[0].fileName, '');
});

test('проверки: права, телефон, срок уникальности, файл', async () => {
  const { core, person } = await setup();
  const a = await person('a@x.test', 'agent'), fx = await person('fx@x.test', 'fixer'), aup = await person('u@x.test', 'aup');
  assert.throws(() => core.createFixation(aup, req), { code: 'forbidden' });
  assert.throws(() => core.createFixation(fx, req), { code: 'forbidden' }); // фиксатору отправка не открыта
  assert.throws(() => core.fixationDesk(a), { code: 'forbidden' });
  assert.throws(() => core.createFixation(a, { ...req, phone: '123' }), { code: 'bad_phone' });
  assert.throws(() => core.createFixation(a, { ...req, client: ' ' }), { code: 'bad_request' });
  assert.throws(() => core.createFixation(a, { ...req, kind: 'Замок' }), { code: 'bad_request' });
  const { id } = core.createFixation(a, req);
  assert.throws(() => core.answerFixation(a, id, { status: 'unique', until: '2027-01-01' }), { code: 'forbidden' });
  assert.throws(() => core.answerFixation(fx, id, { status: 'unique' }), { code: 'fixation_until' });
  assert.throws(() => core.answerFixation(fx, id, { status: 'unique', until: '2026-12-10' }), { code: 'fixation_until' });
  assert.throws(() => core.answerFixation(fx, id, { status: 'new' }), { code: 'bad_request' });
  assert.throws(() => core.answerFixation(fx, id, { status: 'work', file: { name: 'x.exe', type: 'application/x-msdownload', data: 'AAAA' } }), { code: 'bad_file' });
  assert.throws(() => core.answerFixation(fx, 'нет', { status: 'work' }), { code: 'not_found' });
});
