// Фиксация клиентов: агент отправляет и видит только свои, фиксатор видит все и отвечает, права, данные зашифрованы.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCore } from '../src/core.js';
import { testDb } from '../src/db/for-tests.js';

async function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'fix-'));
  mkdirSync(join(dir, 'data'));
  writeFileSync(join(dir, 'data/karta.json'), JSON.stringify({ DATA: { items: [{ i: 1, n: 'ЖК Б', d: 'Застройщик' }, { i: 2, n: 'ЖК А', d: 'Застройщик' }] } }));
  const db = await testDb();
  const t = Date.UTC(2026, 11, 11, 9, 0);
  const dataKey = randomBytes(32).toString('base64');
  const core = await createCore({ db, dataKey, log: () => {}, mail: async () => {}, now: () => t, karta: { dir } });
  const person = async (email, role) => {
    await core.createUser({ email, name: email.split('@')[0], role, password: 'pass-' + email.padEnd(12, 'x') }, null, { sendMail: false });
    const { token } = await core.login({ login: email, password: 'pass-' + email.padEnd(12, 'x') });
    return await core.session(token);
  };
  return { core, db, person, dataKey, t, dir };
}
const req = { client: 'Иван Петров', phone: '8 (900) 111-22-33', developer: 'Застройщик', zk: 'ЖК А', kind: 'Квартира', budget: '15 млн', notes: 'Двушка' };

test('агент отправляет заявку и видит только свои; фиксатор видит все и отвечает', async () => {
  const { core, db, person } = await setup();
  const a1 = await person('a1@x.test', 'agent'), a2 = await person('a2@x.test', 'agent'), fx = await person('fx@x.test', 'fixer');

  assert.deepEqual((await core.fixationOptions(a1)).developers, [{ name: 'Застройщик', zk: ['ЖК А', 'ЖК Б'] }]);
  const f = (await core.createFixation(a1, req)).fixations[0];
  assert.equal(f.status, 'new');
  assert.equal(f.phone, '79001112233');
  await core.createFixation(a2, { ...req, client: 'Другой' });
  assert.deepEqual((await core.myFixations(a1)).map((x) => x.client), ['Иван Петров']);
  assert.equal((await core.myFixations(a1))[0].fixations[0].agent, undefined);

  // Личные данные клиента в базе не открытым текстом
  const raw = JSON.stringify(await db.all('SELECT * FROM fixations'));
  assert.ok(!raw.includes('79001112233') && !raw.includes('Иван'));

  // Фиксатору — одна карточка клиента на телефон, в ней заявки обоих агентов
  const desk = await core.fixationDesk(fx);
  assert.equal(desk.length, 1);
  assert.deepEqual(desk[0].fixations.map((x) => x.agent.email), ['a2@x.test', 'a1@x.test']);

  await core.answerFixation(fx, f.id, { status: 'work' });
  assert.equal((await core.myFixations(a1))[0].fixations[0].status, 'work');
  const file = { name: 'ok.png', type: 'image/png', data: Buffer.from('png').toString('base64') };
  await core.answerFixation(fx, f.id, { status: 'unique', until: '2027-01-10', answer: 'Зафиксирован у застройщика', file });
  const mine = (await core.myFixations(a1))[0].fixations[0];
  assert.equal(mine.status, 'unique');
  assert.equal(mine.until, '2027-01-10');
  assert.equal(mine.answer, 'Зафиксирован у застройщика');
  assert.equal(mine.fileName, 'ok.png');
  assert.equal(mine.fixer, 'fx');
  assert.deepEqual(await core.fixationFile(a1, f.id), file);
  assert.deepEqual(await core.fixationFile(fx, f.id), file);
  await assert.rejects(() => core.fixationFile(a2, f.id), { code: 'not_found' });
  // Ответ без файла файл не стирает; null — убирает
  await core.answerFixation(fx, f.id, { status: 'unique', until: '2027-02-01' });
  assert.equal((await core.myFixations(a1))[0].fixations[0].fileName, 'ok.png');
  await core.answerFixation(fx, f.id, { status: 'not_unique', file: null });
  assert.equal((await core.myFixations(a1))[0].fixations[0].fileName, '');
});

test('проверки: права, телефон, срок уникальности, файл', async () => {
  const { core, person } = await setup();
  const a = await person('a@x.test', 'agent'), fx = await person('fx@x.test', 'fixer'), aup = await person('u@x.test', 'aup');
  await assert.rejects(() => core.createFixation(aup, req), { code: 'forbidden' });
  await assert.rejects(() => core.createFixation(fx, req), { code: 'forbidden' }); // фиксатору отправка не открыта
  await assert.rejects(() => core.fixationDesk(a), { code: 'forbidden' });
  await assert.rejects(() => core.createFixation(a, { ...req, phone: '123' }), { code: 'bad_phone' });
  await assert.rejects(() => core.createFixation(a, { ...req, client: ' ' }), { code: 'bad_request' });
  await assert.rejects(() => core.createFixation(a, { ...req, kind: 'Замок' }), { code: 'bad_request' });
  await assert.rejects(() => core.createFixation(a, { ...req, objects: [] }), { code: 'bad_request' });
  await assert.rejects(() => core.createFixation(a, { ...req, objects: [{ developer: 'Д', zk: '' }] }), { code: 'bad_request' });
  await assert.rejects(() => core.createFixation(a, { ...req, objects: Array(11).fill({ developer: 'Д', zk: 'Ж' }) }), { code: 'bad_request' });
  assert.equal((await core.myFixations(a)).length, 0); // отказ ничего не записал
  const { id } = (await core.createFixation(a, req)).fixations[0];
  await assert.rejects(() => core.answerFixation(a, id, { status: 'unique', until: '2027-01-01' }), { code: 'forbidden' });
  await assert.rejects(() => core.answerFixation(fx, id, { status: 'unique' }), { code: 'fixation_until' });
  await assert.rejects(() => core.answerFixation(fx, id, { status: 'unique', until: '2026-12-10' }), { code: 'fixation_until' });
  await assert.rejects(() => core.answerFixation(fx, id, { status: 'new' }), { code: 'bad_request' });
  await assert.rejects(() => core.answerFixation(fx, id, { status: 'work', file: { name: 'x.exe', type: 'application/x-msdownload', data: 'AAAA' } }), { code: 'bad_file' });
  await assert.rejects(() => core.answerFixation(fx, 'нет', { status: 'work' }), { code: 'not_found' });
});

test('карточка клиента: тот же телефон — та же карточка, несколько ЖК за раз', async () => {
  const { core, db, person } = await setup();
  const a = await person('a@x.test', 'agent'), b = await person('b@x.test', 'agent');
  await core.createFixation(a, req);
  // Тот же номер в другой записи и новое имя — заявки в ту же карточку, имя из последней
  const card = await core.createFixation(a, { client: 'Иван П.', phone: '+7 900 111 22 33', notes: '',
    objects: [{ developer: 'Застройщик', zk: 'ЖК Б', kind: 'Апартаменты' }, { developer: 'Другой', zk: 'ЖК В' }] });
  assert.equal(card.client, 'Иван П.');
  assert.deepEqual(card.fixations.map((x) => x.zk).sort(), ['ЖК А', 'ЖК Б', 'ЖК В']);
  await core.createFixation(a, { ...req, phone: '89002223344' });
  await core.createFixation(b, req); // у другого агента своя карточка
  assert.deepEqual((await core.myFixations(a)).map((x) => [x.phone, x.fixations.length]), [['79002223344', 1], ['79001112233', 3]]);
  assert.equal((await core.myFixations(b))[0].fixations.length, 1);
  assert.ok(!JSON.stringify(await db.all('SELECT phone_idx FROM fixations')).includes('79001112233'));
});

test('заявки до карточек получают индекс телефона при запуске', async () => {
  const { core, db, person, dataKey, t, dir } = await setup();
  const a = await person('a@x.test', 'agent');
  await core.createFixation(a, req);
  await core.createFixation(a, { ...req, zk: 'ЖК Б' });
  await db.run('UPDATE fixations SET phone_idx = NULL');
  const again = await createCore({ db, dataKey, log: () => {}, mail: async () => {}, now: () => t, karta: { dir } });
  assert.deepEqual((await again.myFixations(a)).map((x) => x.fixations.length), [2]);
});
