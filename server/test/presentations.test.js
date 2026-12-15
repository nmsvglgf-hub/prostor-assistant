// Презентации карты: создаёт только сотрудник с доступом к карте; по ссылке без входа — только белый список полей и срок.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createCore } from '../src/core.js';
import { testDb } from '../src/db/for-tests.js';
import { KEEP_MS, MAX_LOTS, MAX_PER_DAY } from '../src/modules/presentations.js';

test('подборка: права, белый список полей, ссылка без входа и срок', async () => {
  let t = Date.UTC(2026, 11, 9, 9, 0);
  const core = await createCore({ db: await testDb(), dataKey: randomBytes(32).toString('base64'), log: () => {}, mail: async () => {}, now: () => t });
  await core.createUser({ email: 'ag@x.test', name: 'Агент', role: 'developer', password: 'pass-agent-xxxxxxx' }, null, { sendMail: false });
  const { token } = await core.login({ login: 'ag@x.test', password: 'pass-agent-xxxxxxx' });
  const u = await core.session(token);
  const lot = { zk: 'Квартал МОНС', dev: 'Брусника', type: '1-к.кв', a: 40.9, p: 28_600_000, p0: 30_000_000, fee: '3.2%', tag: 'Равная комиссия',
    url: 'https://dev.example/flat', plan: 'data:image/svg+xml;base64,PHN2Zz4=', feat: ['Видовая'] };
  const { id } = await core.createPresentation(u, { title: 'Для Ивана', lots: [lot, { ...lot, plan: 'https://cdn.example/p.png' }] });
  const p = await core.presentation(id);
  assert.equal(p.title, 'Для Ивана');
  assert.equal(p.agent.name, 'Агент');
  assert.deepEqual(Object.keys(p.lots[0]).filter((k) => ['fee', 'tag', 'url'].includes(k)), []);
  assert.equal(p.lots[0].plan, '', 'SVG data-URL не сохраняется');
  assert.equal(p.lots[1].plan, 'https://cdn.example/p.png');
  assert.equal((await core.createPresentation(u, { lots: [lot], contacts: false })).id.length, 16);
  await assert.rejects(() => core.createPresentation(u, { lots: [] }), { code: 'bad_request' });
  await assert.rejects(() => core.createPresentation(u, { lots: Array(MAX_LOTS + 1).fill(lot) }), { code: 'bad_request' });
  await assert.rejects(() => core.createPresentation(u, { lots: [{ zk: 'X' }] }), { code: 'bad_request' });
  await assert.rejects(() => core.presentation('../../etc'), { code: 'not_found' });
  t += KEEP_MS + 1;
  await assert.rejects(() => core.presentation(id), { code: 'not_found' });
  // Не больше MAX_PER_DAY подборок за сутки от одного сотрудника; через сутки — снова можно
  for (let i = 0; i < MAX_PER_DAY; i++) await core.createPresentation(u, { lots: [lot] });
  await assert.rejects(() => core.createPresentation(u, { lots: [lot] }), { code: 'too_many_requests' });
  t += 86400001;
  assert.equal((await core.createPresentation(u, { lots: [lot] })).id.length, 16);
});
