// Уведомления и личный кабинет: фиксация (ответ, новая заявка, продление, спор, напоминания о сроке), дубли, этапы сделки,
// брокер-туры (новый тур, отмена, место из листа ожидания), открытый раздел, свои настройки, только свои уведомления.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createCore } from '../src/core.js';
import { testDb } from '../src/db/for-tests.js';

const DAY = 24 * 60 * 60 * 1000;
async function setup() {
  let t = Date.UTC(2026, 11, 11, 9, 0); // 11 декабря 2026, 12:00 МСК
  const db = await testDb();
  const core = await createCore({ db, dataKey: randomBytes(32).toString('base64'), log: () => {}, mail: async () => {}, now: () => t });
  const person = async (email, role, owner = false) => {
    await core.createUser({ email, name: email.split('@')[0], role, password: 'pass-' + email.padEnd(12, 'x') }, null, { sendMail: false });
    const { token } = await core.login({ login: email, password: 'pass-' + email.padEnd(12, 'x') });
    if (owner) await core.makeOwner(email);
    await core.requestPhone(await core.session(token), { phone: '+7 900 000-00-0' + (email.length % 10) });
    const id = (await core.session(token)).id;
    return () => db.one('SELECT * FROM users WHERE id = ?', id); // свежая строка: тесты листают дни дольше сессии
  };
  const titles = async (u) => (await core.notifications(await u())).items.map((n) => n.title);
  return { core, db, person, titles, tick: (ms) => (t += ms) };
}
const req = { client: 'Иван Петров', phone: '89001112233', developer: 'Застройщик', zk: 'ЖК А' };

test('фиксация: уведомления фиксатору и агенту, дубли, продление, спор, этап сделки', async () => {
  const { core, db, person, titles } = await setup();
  const a = await person('a@x.test', 'agent'), b = await person('b@x.test', 'agent'), fx = await person('fx@x.test', 'fixer');
  assert.deepEqual(await titles(a), ['Добро пожаловать в ассистент']);
  await core.readNotifications(await a());

  const f = (await core.createFixation(await a(), req)).fixations[0];
  assert.equal((await titles(fx))[0], 'Новая заявка на фиксацию');
  assert.match((await core.notifications(await fx())).items[0].body, /Иван Петров · ЖК А · от a/);
  assert.equal((await core.unreadNotifications(await a())).unread, 0); // себе о своей заявке — нет

  // Повтор того же клиента в тот же ЖК — отказ (и «жк а» другим регистром); другой ЖК и другой агент — можно
  await assert.rejects(async () => core.createFixation(await a(), { ...req, zk: 'жк а' }), { code: 'fixation_duplicate' });
  await assert.rejects(async () => core.createFixation(await a(), { ...req, objects: [{ developer: 'Д', zk: 'ЖК Б' }, { developer: 'Д', zk: 'ЖК Б' }] }), { code: 'fixation_duplicate' });
  await core.createFixation(await a(), { ...req, zk: 'ЖК Б' });
  await core.createFixation(await b(), req);

  await core.answerFixation(await fx(), f.id, { status: 'unique', until: '2027-01-20' });
  assert.equal((await titles(a))[0], 'Клиент уникален до 20.01.2027');
  assert.equal((await core.unreadNotifications(await a())).unread, 1);
  await assert.rejects(async () => core.createFixation(await a(), req), { code: 'fixation_duplicate' }); // уникален, срок не вышел

  // Продление: только своя и только уникальная; спор — только по «не уникален» и с объяснением
  await assert.rejects(async () => core.requestFixation(await b(), f.id, { action: 'extend' }), { code: 'not_found' });
  await assert.rejects(async () => core.requestFixation(await a(), f.id, { action: 'dispute', comment: 'x' }), { code: 'fixation_state' });
  const ext = await core.requestFixation(await a(), f.id, { action: 'extend', comment: 'Клиент выбирает планировку' });
  assert.deepEqual([ext.status, ext.request], ['extend', 'Клиент выбирает планировку']);
  assert.equal((await titles(fx))[0], 'Агент просит продлить уникальность');
  await core.answerFixation(await fx(), f.id, { status: 'not_unique' });
  await assert.rejects(async () => core.requestFixation(await a(), f.id, { action: 'dispute', comment: ' ' }), { code: 'bad_request' });
  assert.equal((await core.requestFixation(await a(), f.id, { action: 'dispute', comment: 'Есть акт показа' })).status, 'dispute');
  assert.equal((await titles(fx))[0], 'Агент оспаривает «не уникален»');

  // Этап сделки — только своя фиксация и только из списка
  assert.equal((await core.setFixationStage(await a(), f.id, { stage: 'booking' })).stage, 'booking');
  await assert.rejects(async () => core.setFixationStage(await a(), f.id, { stage: 'x' }), { code: 'bad_request' });
  await assert.rejects(async () => core.setFixationStage(await b(), f.id, { stage: 'show' }), { code: 'not_found' });

  // Текст уведомлений в базе зашифрован; чужие уведомления не отметить
  assert.ok(!JSON.stringify(await db.all('SELECT * FROM notifications')).includes('Иван'));
  const mine = (await core.notifications(await a())).items[0].id;
  await core.readNotifications(await b(), { ids: [mine] });
  assert.equal((await core.notifications(await a())).items[0].read, false);
  await assert.rejects(async () => core.readNotifications(await a(), { ids: ['1'] }), { code: 'bad_request' });
  assert.equal((await core.readNotifications(await a(), { ids: [mine] })).unread, (await core.notifications(await a())).items.filter((n) => !n.read).length);
});

test('напоминания о сроке: за 7 дней, за 1 день и об истечении — по одному разу; выключенный вид не приходит', async () => {
  const { core, person, titles, tick } = await setup();
  const a = await person('a@x.test', 'agent'), fx = await person('fx@x.test', 'fixer');
  const f = (await core.createFixation(await a(), req)).fixations[0];
  await core.answerFixation(await fx(), f.id, { status: 'unique', until: '2026-12-20' });
  assert.equal((await core.fixationReminders()).sent, 0); // 9 дней — рано
  tick(2 * DAY); // 13 декабря: осталось 7
  assert.equal((await core.fixationReminders()).sent, 1);
  assert.equal((await core.fixationReminders()).sent, 0);
  assert.equal((await titles(a))[0], 'Уникальность заканчивается 20.12.2026');
  tick(6 * DAY); // 19-е
  assert.equal((await core.fixationReminders()).sent, 1);
  tick(2 * DAY); // 21-е — истекла
  assert.equal((await core.fixationReminders()).sent, 1);
  assert.equal((await titles(a))[0], 'Уникальность истекла 20.12.2026');
  // Новый срок — напоминания заново; выключил «Фиксацию» — не приходят, но «аккаунт» не выключается
  await core.answerFixation(await fx(), f.id, { status: 'unique', until: '2026-12-25' });
  await core.notificationSettings(await a(), { off: ['fixation'] });
  assert.deepEqual((await core.notifications(await a())).off, ['fixation']);
  const n = (await core.notifications(await a())).items.length;
  assert.equal((await core.fixationReminders()).sent, 1); // отметка ставится, но уведомление не пишется
  assert.equal((await core.notifications(await a())).items.length, n);
  await assert.rejects(async () => core.notificationSettings(await a(), { off: ['account'] }), { code: 'bad_request' });
});

test('брокер-туры и доступ: новый тур, отмена, место из листа ожидания, открытый раздел, смена роли', async () => {
  const { core, person, titles } = await setup();
  const aup = await person('aup@x.test', 'aup'), a = await person('a@x.test', 'agent'), b = await person('b@x.test', 'agent'), own = await person('own@x.test', 'aup', true);
  const { id } = await core.createTour(await aup(), { date: '2026-12-15', time: '10:00', project: 'ЖК Тест', seats: 1 });
  assert.equal((await titles(a))[0], 'Новый брокер-тур — можно записаться');
  assert.notEqual((await titles(aup))[0], 'Новый брокер-тур — можно записаться'); // себе — нет
  await core.signUp(await a(), id);
  await core.signUp(await b(), id); // лист ожидания
  await core.leave(await a(), id);
  assert.equal((await titles(b))[0], 'Место освободилось — вы едете на брокер-тур');
  await core.updateTour(await aup(), id, { date: '2026-12-16' });
  assert.equal((await titles(b))[0], 'Брокер-тур перенесён');
  assert.match((await core.notifications(await b())).items[0].body, /ЖК Тест, 16\.12\.2026 в 10:00/);
  await core.updateTour(await aup(), id, { status: 'cancelled' });
  assert.equal((await titles(b))[0], 'Брокер-тур отменён');
  assert.notEqual((await titles(a))[0], 'Брокер-тур отменён'); // уже не записан

  await core.setAccess(await own(), { role: 'agent', module: 'calculator', allowed: true });
  assert.equal((await titles(a))[0], 'Вам открыт раздел «Ипотечный калькулятор»');
  await core.setUser(await own(), (await a()).id, { role: 'rop' });
  assert.equal((await titles(a))[0], 'Ваша роль теперь — РОП');
});

test('личный кабинет: свои клиенты, сроки, воронка сделок и туры', async () => {
  const { core, person } = await setup();
  const a = await person('a@x.test', 'agent'), fx = await person('fx@x.test', 'fixer'), aup = await person('aup@x.test', 'aup');
  const two = (await core.createFixation(await a(), { ...req, objects: [{ developer: 'Д', zk: 'ЖК А' }, { developer: 'Д', zk: 'ЖК Б' }] })).fixations;
  const [f1, f2] = ['ЖК А', 'ЖК Б'].map((z) => two.find((x) => x.zk === z));
  const f3 = (await core.createFixation(await a(), { ...req, phone: '89005556677', zk: 'ЖК В' })).fixations[0];
  await core.answerFixation(await fx(), f1.id, { status: 'unique', until: '2026-12-15' });
  await core.answerFixation(await fx(), f2.id, { status: 'unique', until: '2027-03-01' });
  await core.answerFixation(await fx(), f3.id, { status: 'not_unique' });
  await core.setFixationStage(await a(), f1.id, { stage: 'contract' });
  await core.setFixationStage(await a(), f2.id, { stage: 'lost' });
  const { id } = await core.createTour(await aup(), { date: '2026-12-20', project: 'ЖК Тест', seats: 5 });
  await core.signUp(await a(), id);

  const c = await core.cabinet(await a());
  assert.deepEqual([c.name, c.roleTitle], ['a', 'Агент']);
  assert.deepEqual([c.fixation.clients, c.fixation.total, c.fixation.unique, c.fixation.notUnique, c.fixation.waiting], [2, 3, 2, 1, 0]);
  assert.deepEqual(c.fixation.expiring.map((x) => [x.zk, x.until]), [['ЖК А', '2026-12-15']]);
  assert.deepEqual(c.fixation.funnel, { fixed: 2, show: 1, booking: 1, contract: 1, registered: 0, paid: 0, lost: 1 });
  assert.deepEqual(c.tours.map((t) => [t.project, t.going]), [['ЖК Тест', true]]);
  // Фиксатору блоков фиксации и туров нет — у него нет этих разделов
  assert.deepEqual(Object.keys(await core.cabinet(await fx())).sort(), ['name', 'roleTitle', 'since']);
});
