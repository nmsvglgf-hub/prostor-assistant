// Уведомления и личный кабинет: фиксация (ответ, новая заявка, продление, спор, напоминания о сроке), дубли, этапы сделки,
// брокер-туры (новый тур, отмена, место из листа ожидания), открытый раздел, свои настройки, только свои уведомления.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import { createCore } from '../src/core.js';

const DAY = 24 * 60 * 60 * 1000;
async function setup() {
  let t = Date.UTC(2026, 11, 11, 9, 0); // 11 декабря 2026, 12:00 МСК
  const db = new DatabaseSync(':memory:');
  const core = createCore({ db, dataKey: randomBytes(32).toString('base64'), log: () => {}, mail: async () => {}, now: () => t });
  const person = async (email, role, owner = false) => {
    await core.createUser({ email, name: email.split('@')[0], role, password: 'pass-' + email.padEnd(12, 'x') }, null, { sendMail: false });
    const { token } = await core.login({ login: email, password: 'pass-' + email.padEnd(12, 'x') });
    if (owner) await core.makeOwner(email);
    await core.requestPhone(core.session(token), { phone: '+7 900 000-00-0' + (email.length % 10) });
    const id = core.session(token).id;
    return () => db.prepare('SELECT * FROM users WHERE id = ?').get(id); // свежая строка: тесты листают дни дольше сессии
  };
  const titles = (u) => core.notifications(u()).items.map((n) => n.title);
  return { core, db, person, titles, tick: (ms) => (t += ms) };
}
const req = { client: 'Иван Петров', phone: '89001112233', developer: 'Застройщик', zk: 'ЖК А' };

test('фиксация: уведомления фиксатору и агенту, дубли, продление, спор, этап сделки', async () => {
  const { core, db, person, titles } = await setup();
  const a = await person('a@x.test', 'agent'), b = await person('b@x.test', 'agent'), fx = await person('fx@x.test', 'fixer');
  assert.deepEqual(titles(a), ['Добро пожаловать в ассистент']);
  core.readNotifications(a());

  const f = core.createFixation(a(), req).fixations[0];
  assert.equal(titles(fx)[0], 'Новая заявка на фиксацию');
  assert.match(core.notifications(fx()).items[0].body, /Иван Петров · ЖК А · от a/);
  assert.equal(core.unreadNotifications(a()).unread, 0); // себе о своей заявке — нет

  // Повтор того же клиента в тот же ЖК — отказ (и «жк а» другим регистром); другой ЖК и другой агент — можно
  assert.throws(() => core.createFixation(a(), { ...req, zk: 'жк а' }), { code: 'fixation_duplicate' });
  assert.throws(() => core.createFixation(a(), { ...req, objects: [{ developer: 'Д', zk: 'ЖК Б' }, { developer: 'Д', zk: 'ЖК Б' }] }), { code: 'fixation_duplicate' });
  core.createFixation(a(), { ...req, zk: 'ЖК Б' });
  core.createFixation(b(), req);

  core.answerFixation(fx(), f.id, { status: 'unique', until: '2027-01-20' });
  assert.equal(titles(a)[0], 'Клиент уникален до 20.01.2027');
  assert.equal(core.unreadNotifications(a()).unread, 1);
  assert.throws(() => core.createFixation(a(), req), { code: 'fixation_duplicate' }); // уникален, срок не вышел

  // Продление: только своя и только уникальная; спор — только по «не уникален» и с объяснением
  assert.throws(() => core.requestFixation(b(), f.id, { action: 'extend' }), { code: 'not_found' });
  assert.throws(() => core.requestFixation(a(), f.id, { action: 'dispute', comment: 'x' }), { code: 'fixation_state' });
  const ext = core.requestFixation(a(), f.id, { action: 'extend', comment: 'Клиент выбирает планировку' });
  assert.deepEqual([ext.status, ext.request], ['extend', 'Клиент выбирает планировку']);
  assert.equal(titles(fx)[0], 'Агент просит продлить уникальность');
  core.answerFixation(fx(), f.id, { status: 'not_unique' });
  assert.throws(() => core.requestFixation(a(), f.id, { action: 'dispute', comment: ' ' }), { code: 'bad_request' });
  assert.equal(core.requestFixation(a(), f.id, { action: 'dispute', comment: 'Есть акт показа' }).status, 'dispute');
  assert.equal(titles(fx)[0], 'Агент оспаривает «не уникален»');

  // Этап сделки — только своя фиксация и только из списка
  assert.equal(core.setFixationStage(a(), f.id, { stage: 'booking' }).stage, 'booking');
  assert.throws(() => core.setFixationStage(a(), f.id, { stage: 'x' }), { code: 'bad_request' });
  assert.throws(() => core.setFixationStage(b(), f.id, { stage: 'show' }), { code: 'not_found' });

  // Текст уведомлений в базе зашифрован; чужие уведомления не отметить
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM notifications').all()).includes('Иван'));
  const mine = core.notifications(a()).items[0].id;
  core.readNotifications(b(), { ids: [mine] });
  assert.equal(core.notifications(a()).items[0].read, false);
  assert.throws(() => core.readNotifications(a(), { ids: ['1'] }), { code: 'bad_request' });
  assert.equal(core.readNotifications(a(), { ids: [mine] }).unread, core.notifications(a()).items.filter((n) => !n.read).length);
});

test('напоминания о сроке: за 7 дней, за 1 день и об истечении — по одному разу; выключенный вид не приходит', async () => {
  const { core, person, titles, tick } = await setup();
  const a = await person('a@x.test', 'agent'), fx = await person('fx@x.test', 'fixer');
  const f = core.createFixation(a(), req).fixations[0];
  core.answerFixation(fx(), f.id, { status: 'unique', until: '2026-12-20' });
  assert.equal(core.fixationReminders().sent, 0); // 9 дней — рано
  tick(2 * DAY); // 13 декабря: осталось 7
  assert.equal(core.fixationReminders().sent, 1);
  assert.equal(core.fixationReminders().sent, 0);
  assert.equal(titles(a)[0], 'Уникальность заканчивается 20.12.2026');
  tick(6 * DAY); // 19-е
  assert.equal(core.fixationReminders().sent, 1);
  tick(2 * DAY); // 21-е — истекла
  assert.equal(core.fixationReminders().sent, 1);
  assert.equal(titles(a)[0], 'Уникальность истекла 20.12.2026');
  // Новый срок — напоминания заново; выключил «Фиксацию» — не приходят, но «аккаунт» не выключается
  core.answerFixation(fx(), f.id, { status: 'unique', until: '2026-12-25' });
  core.notificationSettings(a(), { off: ['fixation'] });
  assert.deepEqual(core.notifications(a()).off, ['fixation']);
  const n = core.notifications(a()).items.length;
  assert.equal(core.fixationReminders().sent, 1); // отметка ставится, но уведомление не пишется
  assert.equal(core.notifications(a()).items.length, n);
  assert.throws(() => core.notificationSettings(a(), { off: ['account'] }), { code: 'bad_request' });
});

test('брокер-туры и доступ: новый тур, отмена, место из листа ожидания, открытый раздел, смена роли', async () => {
  const { core, person, titles } = await setup();
  const aup = await person('aup@x.test', 'aup'), a = await person('a@x.test', 'agent'), b = await person('b@x.test', 'agent'), own = await person('own@x.test', 'aup', true);
  const { id } = core.createTour(aup(), { date: '2026-12-15', time: '10:00', project: 'ЖК Тест', seats: 1 });
  assert.equal(titles(a)[0], 'Новый брокер-тур — можно записаться');
  assert.notEqual(titles(aup)[0], 'Новый брокер-тур — можно записаться'); // себе — нет
  core.signUp(a(), id);
  core.signUp(b(), id); // лист ожидания
  core.leave(a(), id);
  assert.equal(titles(b)[0], 'Место освободилось — вы едете на брокер-тур');
  core.updateTour(aup(), id, { date: '2026-12-16' });
  assert.equal(titles(b)[0], 'Брокер-тур перенесён');
  assert.match(core.notifications(b()).items[0].body, /ЖК Тест, 16\.12\.2026 в 10:00/);
  core.updateTour(aup(), id, { status: 'cancelled' });
  assert.equal(titles(b)[0], 'Брокер-тур отменён');
  assert.notEqual(titles(a)[0], 'Брокер-тур отменён'); // уже не записан

  core.setAccess(own(), { role: 'agent', module: 'calculator', allowed: true });
  assert.equal(titles(a)[0], 'Вам открыт раздел «Ипотечный калькулятор»');
  core.setUser(own(), a().id, { role: 'rop' });
  assert.equal(titles(a)[0], 'Ваша роль теперь — РОП');
});

test('личный кабинет: свои клиенты, сроки, воронка сделок и туры', async () => {
  const { core, person } = await setup();
  const a = await person('a@x.test', 'agent'), fx = await person('fx@x.test', 'fixer'), aup = await person('aup@x.test', 'aup');
  const two = core.createFixation(a(), { ...req, objects: [{ developer: 'Д', zk: 'ЖК А' }, { developer: 'Д', zk: 'ЖК Б' }] }).fixations;
  const [f1, f2] = ['ЖК А', 'ЖК Б'].map((z) => two.find((x) => x.zk === z));
  const f3 = core.createFixation(a(), { ...req, phone: '89005556677', zk: 'ЖК В' }).fixations[0];
  core.answerFixation(fx(), f1.id, { status: 'unique', until: '2026-12-15' });
  core.answerFixation(fx(), f2.id, { status: 'unique', until: '2027-03-01' });
  core.answerFixation(fx(), f3.id, { status: 'not_unique' });
  core.setFixationStage(a(), f1.id, { stage: 'contract' });
  core.setFixationStage(a(), f2.id, { stage: 'lost' });
  const { id } = core.createTour(aup(), { date: '2026-12-20', project: 'ЖК Тест', seats: 5 });
  core.signUp(a(), id);

  const c = core.cabinet(a());
  assert.deepEqual([c.name, c.roleTitle], ['a', 'Агент']);
  assert.deepEqual([c.fixation.clients, c.fixation.total, c.fixation.unique, c.fixation.notUnique, c.fixation.waiting], [2, 3, 2, 1, 0]);
  assert.deepEqual(c.fixation.expiring.map((x) => [x.zk, x.until]), [['ЖК А', '2026-12-15']]);
  assert.deepEqual(c.fixation.funnel, { fixed: 2, show: 1, booking: 1, contract: 1, registered: 0, paid: 0, lost: 1 });
  assert.deepEqual(c.tours.map((t) => [t.project, t.going]), [['ЖК Тест', true]]);
  // Фиксатору блоков фиксации и туров нет — у него нет этих разделов
  assert.deepEqual(Object.keys(core.cabinet(fx())).sort(), ['name', 'roleTitle', 'since']);
});
