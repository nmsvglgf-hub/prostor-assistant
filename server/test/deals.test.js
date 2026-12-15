// Свежие сделки для главной: без срывов и закреплений, новые первыми; наружу — только ЖК, площадь, стоимость.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createCore } from '../src/core.js';
import { testDb } from '../src/db/for-tests.js';
import { freshDeals } from '../src/modules/deals.js';

const STATUSES = [{ id: 182, alias: 'deal_pinning' }, { id: 186, alias: 'deal_calculated' }, { id: 187, alias: 'deal_fail' }, { id: 188, alias: 'deal_completed' }];
const deal = (id, statusId, dateFact, extra = {}) => ({ id, statusId, zk: 'ЖК ' + id, square: 40, price: 10e6, dateFact, agents: ['Агент'], fee: 300000, consultant: 'К', ...extra });

test('свежие: по дате факта, без срывов, закреплений и сделок без даты', () => {
  const list = freshDeals([deal(1, 186, '2026-11-01'), deal(2, 187, '2026-12-01'), deal(3, 182, '2026-12-02'), deal(4, 188, '2026-12-03'), deal(5, 186, null)], STATUSES);
  assert.deepEqual(list.map((d) => d.zk), ['ЖК 4', 'ЖК 1']);
  assert.deepEqual(Object.keys(list[0]).sort(), ['date', 'price', 'square', 'zk']);
});

test('ответ главной: только ЖК, площадь и стоимость; без доступа к сделкам — отказ', async () => {
  const core = await createCore({ db: await testDb(), dataKey: randomBytes(32).toString('base64'), log: () => {}, mail: async () => {} });
  const who = async (email, role) => {
    await core.createUser({ email, name: email, role, password: 'pass-' + email }, null, { sendMail: false });
    return await core.session((await core.login({ login: email, password: 'pass-' + email })).token);
  };
  const agent = await who('a@prostor.test', 'agent'), aup = await who('u@prostor.test', 'aup');
  const r = await core.recentDeals(agent);
  assert.ok(r.deals.length > 0 && r.deals.length <= 6);
  for (const d of r.deals) assert.deepEqual(Object.keys(d).sort(), ['price', 'square', 'zk']);
  assert.ok(r.month >= r.deals.length);
  await assert.rejects(core.recentDeals(aup), { code: 'forbidden' });
});
