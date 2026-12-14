import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import { createCore } from '../src/core.js';

test('пароль «Аналитики консультаций» — только с доступом к разделу', async () => {
  const core = createCore({ db: new DatabaseSync(':memory:'), dataKey: randomBytes(32).toString('base64'), log: () => {}, mail: async () => {}, consultPass: 'секрет' });
  const person = async (email, role) => {
    await core.createUser({ email, name: email, role, password: 'pass-' + email }, null, { sendMail: false });
    return core.session((await core.login({ login: email, password: 'pass-' + email })).token);
  };
  const cons = await person('c@prostor.test', 'consultant'), agent = await person('a@prostor.test', 'agent');
  assert.deepEqual(core.consultKey(cons), { pass: 'секрет' });
  assert.throws(() => core.consultKey(agent), { code: 'forbidden' });
  assert.ok(core.routes.some((r) => r.method === 'GET' && r.path === '/api/consult/key'));
});
