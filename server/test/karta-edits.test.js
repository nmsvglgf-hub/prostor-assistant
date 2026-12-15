// Правки карточек ЖК: читают все с картой, пишет только «Разработчик»; поля по белому списку, пустая правка удаляется.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createCore } from '../src/core.js';
import { testDb } from '../src/db/for-tests.js';

test('правки карточек ЖК: права, белый список, сброс', async () => {
  const core = await createCore({ db: await testDb(), dataKey: randomBytes(32).toString('base64'), log: () => {}, mail: async () => {} });
  const mk = async (email, role) => {
    await core.createUser({ email, name: email, role, password: 'pass-xxxxxxxxxxxx' }, null, { sendMail: false });
    return await core.session((await core.login({ login: email, password: 'pass-xxxxxxxxxxxx' })).token);
  };
  const dev = await mk('dev@x.test', 'developer'), ag = await mk('ag@x.test', 'agent');

  const saved = await core.saveKartaEdit(dev, '42', { hot: true, about: '  Коротко  ', fee: 'x'.repeat(500), evil: '<script>', hot2: 1 });
  assert.equal(saved._meta.by, 'dev@x.test');
  delete saved._meta;
  assert.deepEqual(saved, { hot: true, about: 'Коротко', fee: 'x'.repeat(80) });
  assert.equal((await core.kartaEdits(dev)).meta[42].by, 'dev@x.test', 'автор правки — редактору');
  assert.deepEqual(await core.kartaEdits(ag), { canEdit: false, edits: { 42: { hot: true, about: 'Коротко', fee: 'x'.repeat(80) } } });
  assert.equal((await core.kartaEdits(dev)).canEdit, true);
  await assert.rejects(() => core.saveKartaEdit(ag, '42', { hot: false }), { code: 'forbidden' });
  await assert.rejects(() => core.saveKartaEdit(dev, '../1', {}), { code: 'bad_request' });
  await core.saveKartaEdit(dev, '42', { hot: false, about: ' ' });
  assert.deepEqual((await core.kartaEdits(ag)).edits, {});
});
