// Брокер-туры: кто создаёт, запись без дублей, лимит и лист ожидания, отмена, явка, права.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import { createCore } from '../src/core.js';

async function setup() {
  let t = Date.UTC(2026, 11, 8, 9, 0); // 8 декабря 2026, 12:00 МСК
  const core = createCore({ db: new DatabaseSync(':memory:'), dataKey: randomBytes(32).toString('base64'), log: () => {}, mail: async () => {}, now: () => t });
  const person = async (email, role, phone = '+7 900 111-22-33', owner = false) => {
    await core.createUser({ email, name: email.split('@')[0], role, password: 'pass-' + email.padEnd(12, 'x') }, null, { sendMail: false });
    const { token } = await core.login({ login: email, password: 'pass-' + email.padEnd(12, 'x') });
    if (owner) await core.makeOwner(email);
    if (phone) await core.requestPhone(core.session(token), { phone });
    const row = core.session(token); // строка сотрудника; сессия живёт 12 часов, а тесты листают дни
    return () => row;
  };
  return { core, person, tick: (ms) => (t += ms) };
}
const DAY = 24 * 60 * 60 * 1000;
const tour = (core, u, id) => core.tours(u).tours.find((t) => t.id === id);

test('тур создают АУП и консультант, агент — нет; агент видит туры без телефонов', async () => {
  const { core, person } = await setup();
  const aup = await person('aup@x.test', 'aup'), cons = await person('cons@x.test', 'consultant'), agent = await person('ag@x.test', 'agent');
  const { id } = core.createTour(aup(), { date: '2026-12-10', time: '10:00', project: 'ЖК Тест', seats: 2 });
  core.createTour(cons(), { date: '2026-12-11', project: 'ЖК Два', seats: 5 });
  assert.throws(() => core.createTour(agent(), { date: '2026-12-10', project: 'X', seats: 1 }), { code: 'forbidden' });
  assert.throws(() => core.createTour(aup(), { date: '2026-12-01', project: 'X', seats: 1 }), { code: 'tour_past' });
  assert.throws(() => core.createTour(aup(), { date: '2026-02-30', project: 'X', seats: 1 }), { code: 'bad_request' });
  assert.throws(() => core.createTour(aup(), { date: '2026-12-10', project: ' ', seats: 1 }), { code: 'bad_request' });
  assert.throws(() => core.createTour(aup(), { date: '2026-12-10', project: 'X', seats: 0 }), { code: 'bad_request' });
  const list = core.tours(agent());
  assert.equal(list.canManage, false);
  assert.equal(list.tours.length, 2);
  core.signUp(agent(), id);
  assert.equal(tour(core, agent(), id).going[0].phone, undefined);
  assert.equal(tour(core, aup(), id).going[0].phone, '79001112233');
  assert.equal(tour(core, aup(), id).createdBy, 'aup');
});

test('запись без дублей, лимит мест, лист ожидания поднимается при отмене и прибавке мест', async () => {
  const { core, person, tick } = await setup();
  const aup = await person('aup@x.test', 'aup');
  const [a, b, c] = [await person('a@x.test', 'agent'), await person('b@x.test', 'agent'), await person('c@x.test', 'agent')];
  const { id } = core.createTour(aup(), { date: '2026-12-10', project: 'ЖК Тест', seats: 2 });
  assert.deepEqual(core.signUp(a(), id), { status: 'going' });
  assert.deepEqual(core.signUp(a(), id), { status: 'going' }); // повтор — без дубля
  tick(1000); core.signUp(b(), id);
  tick(1000); assert.deepEqual(core.signUp(c(), id), { status: 'wait' });
  let t = tour(core, c(), id);
  assert.deepEqual([t.going.length, t.waiting.length, t.free, t.mine], [2, 1, 0, 'wait']);
  core.leave(a(), id);
  t = tour(core, c(), id);
  assert.deepEqual([t.going.map((p) => p.name), t.waiting.length, t.mine], [['b', 'c'], 0, 'going']);
  assert.throws(() => core.leave(a(), id), { code: 'not_found' });
  core.signUp(a(), id); // вернулся — встаёт в конец очереди
  assert.equal(tour(core, a(), id).mine, 'wait');
  core.updateTour(aup(), id, { seats: 3 });
  assert.equal(tour(core, a(), id).mine, 'going');
});

test('отменённый или прошедший тур закрыт для записи; без телефона записаться нельзя', async () => {
  const { core, person, tick } = await setup();
  const aup = await person('aup@x.test', 'aup'), a = await person('a@x.test', 'agent'), nophone = await person('n@x.test', 'agent', null);
  const { id } = core.createTour(aup(), { date: '2026-12-09', project: 'ЖК Тест', seats: 2 });
  assert.throws(() => core.signUp(nophone(), id), { code: 'phone_required' });
  core.updateTour(aup(), id, { status: 'cancelled' });
  assert.throws(() => core.signUp(a(), id), { code: 'tour_closed' });
  core.updateTour(aup(), id, { status: 'open' });
  core.signUp(a(), id);
  tick(2 * DAY);
  assert.throws(() => core.leave(a(), id), { code: 'tour_closed' });
  assert.throws(() => core.signUp(a(), id), { code: 'tour_closed' });
});

test('явку отмечает организатор и только с дня тура; всё пишется в журнал', async () => {
  const { core, person, tick } = await setup();
  const aup = await person('aup@x.test', 'aup'), a = await person('a@x.test', 'agent');
  const { id } = core.createTour(aup(), { date: '2026-12-09', project: 'ЖК Тест', seats: 2 });
  core.signUp(a(), id);
  const aid = a().id;
  assert.throws(() => core.attend(aup(), id, aid, { attended: true }), { code: 'tour_not_started' });
  tick(DAY);
  assert.throws(() => core.attend(a(), id, aid, { attended: true }), { code: 'forbidden' });
  core.attend(aup(), id, aid, { attended: false });
  assert.equal(tour(core, aup(), id).going[0].attended, false);
  core.attend(aup(), id, aid, { attended: null });
  assert.equal(tour(core, aup(), id).going[0].attended, null);
  const own = await person('own@x.test', 'developer', null, true);
  const actions = core.access(own()).log.map((l) => l.action);
  for (const x of ['tour.create', 'tour.signup', 'tour.attend']) assert.ok(actions.includes(x), x);
});

test('без доступа к разделу туры не видны и запись невозможна', async () => {
  const { core, person } = await setup();
  const aup = await person('aup@x.test', 'aup'), rop = await person('r@x.test', 'rop');
  const { id } = core.createTour(aup(), { date: '2026-12-10', project: 'ЖК Тест', seats: 2 });
  const own = await person('own@x.test', 'developer', null, true);
  core.setAccess(own(), { role: 'rop', module: 'tours', allowed: false });
  assert.throws(() => core.tours(rop()), { code: 'forbidden' });
  assert.throws(() => core.signUp(rop(), id), { code: 'forbidden' });
});

test('перенос из Google-таблицы: прошедшие туры тоже, без дублей и неполных строк, только организатор', async () => {
  const { core, person } = await setup();
  const aup = await person('aup@x.test', 'aup'), agent = await person('ag@x.test', 'agent');
  const rows = [
    { date: '2026-01-15', time: '13:00', project: 'Публицист', developer: 'Dogma', seats: 10 },
    { date: '2026-03-01', project: 'Старый', seats: 5, status: 'cancelled' },
    { date: '2026-12-10', time: '10:00', project: 'Монс', seats: 12 },
    { date: '', project: 'Без даты', seats: 5 }
  ];
  assert.throws(() => core.importTours(agent(), { tours: rows }), { code: 'forbidden' });
  assert.deepEqual(core.importTours(aup(), { tours: rows }), { added: 3, skipped: 1 });
  assert.deepEqual(core.importTours(aup(), { tours: rows }), { added: 0, skipped: 4 });
  const list = core.tours(aup()).tours;
  assert.equal(list.length, 3);
  assert.equal(list.find((t) => t.project === 'Старый').status, 'cancelled');
});
