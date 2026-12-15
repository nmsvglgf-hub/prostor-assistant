// Брокер-туры: кто создаёт, запись без дублей, лимит и лист ожидания, отмена, явка, права.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCore } from '../src/core.js';
import { testDb } from '../src/db/for-tests.js';
import { managerRows, stars } from '../src/modules/tours.js';

async function setup(karta) {
  let t = Date.UTC(2026, 11, 8, 9, 0); // 8 декабря 2026, 12:00 МСК
  const core = await createCore({ db: await testDb(), dataKey: randomBytes(32).toString('base64'), log: () => {}, mail: async () => {}, now: () => t, karta });
  const person = async (email, role, phone = '+7 900 111-22-33', owner = false, name = email.split('@')[0]) => {
    await core.createUser({ email, name, role, password: 'pass-' + email.padEnd(12, 'x') }, null, { sendMail: false });
    const { token } = await core.login({ login: email, password: 'pass-' + email.padEnd(12, 'x') });
    if (owner) await core.makeOwner(email);
    if (phone) await core.requestPhone(await core.session(token), { phone });
    const row = await core.session(token); // строка сотрудника; сессия живёт 12 часов, а тесты листают дни
    return () => row;
  };
  return { core, person, tick: (ms) => (t += ms) };
}
const DAY = 24 * 60 * 60 * 1000;
const tour = async (core, u, id) => (await core.tours(u)).tours.find((t) => t.id === id);

test('время сбора «9:00» дополняется нулём, неверное — отказ', async () => {
  const { core, person } = await setup();
  const aup = await person('aup@x.test', 'aup');
  assert.equal((await tour(core, aup(), (await core.createTour(aup(), { date: '2026-12-12', time: '9:00 / 11:30', project: 'Утро', seats: 1 })).id)).time, '09:00/11:30');
  await assert.rejects(() => core.createTour(aup(), { date: '2026-12-12', time: '25:00', project: 'X', seats: 1 }), { code: 'bad_request' });
});

test('тур создают АУП и консультант, агент — нет; агент видит туры без телефонов', async () => {
  const { core, person } = await setup();
  const aup = await person('aup@x.test', 'aup'), cons = await person('cons@x.test', 'consultant'), agent = await person('ag@x.test', 'agent');
  const { id } = await core.createTour(aup(), { date: '2026-12-10', time: '10:00', project: 'ЖК Тест', seats: 2 });
  await core.createTour(cons(), { date: '2026-12-11', project: 'ЖК Два', seats: 5 });
  await assert.rejects(() => core.createTour(agent(), { date: '2026-12-10', project: 'X', seats: 1 }), { code: 'forbidden' });
  await assert.rejects(() => core.createTour(aup(), { date: '2026-12-01', project: 'X', seats: 1 }), { code: 'tour_past' });
  await assert.rejects(() => core.createTour(aup(), { date: '2026-02-30', project: 'X', seats: 1 }), { code: 'bad_request' });
  await assert.rejects(() => core.updateTour(aup(), id, { date: '2026-12-01' }), { code: 'tour_past' }); // перенести в прошлое нельзя
  await assert.rejects(() => core.createTour(aup(), { date: '2026-12-10', project: ' ', seats: 1 }), { code: 'bad_request' });
  await assert.rejects(() => core.createTour(aup(), { date: '2026-12-10', project: 'X', seats: -1 }), { code: 'bad_request' });
  const list = await core.tours(agent());
  assert.equal(list.canManage, false);
  assert.equal(list.tours.length, 2);
  await core.signUp(agent(), id);
  assert.equal((await tour(core, agent(), id)).going[0].phone, undefined);
  assert.equal((await tour(core, aup(), id)).going[0].phone, '79001112233');
  assert.equal((await tour(core, aup(), id)).createdBy, 'aup');
});

test('запись без дублей, лимит мест, лист ожидания поднимается при отмене и прибавке мест', async () => {
  const { core, person, tick } = await setup();
  const aup = await person('aup@x.test', 'aup');
  const [a, b, c] = [await person('a@x.test', 'agent'), await person('b@x.test', 'agent'), await person('c@x.test', 'agent')];
  const { id } = await core.createTour(aup(), { date: '2026-12-10', project: 'ЖК Тест', seats: 2 });
  assert.deepEqual(await core.signUp(a(), id), { status: 'going' });
  assert.deepEqual(await core.signUp(a(), id), { status: 'going' }); // повтор — без дубля
  tick(1000); await core.signUp(b(), id);
  tick(1000); assert.deepEqual(await core.signUp(c(), id), { status: 'wait' });
  let t = await tour(core, c(), id);
  assert.deepEqual([t.going.length, t.waiting.length, t.free, t.mine], [2, 1, 0, 'wait']);
  await core.leave(a(), id);
  t = await tour(core, c(), id);
  assert.deepEqual([t.going.map((p) => p.name), t.waiting.length, t.mine], [['b', 'c'], 0, 'going']);
  await assert.rejects(() => core.leave(a(), id), { code: 'not_found' });
  await core.signUp(a(), id); // вернулся — встаёт в конец очереди
  assert.equal((await tour(core, a(), id)).mine, 'wait');
  await core.updateTour(aup(), id, { seats: 3 });
  assert.equal((await tour(core, a(), id)).mine, 'going');  // Лимит не задан (пустая ячейка в Google-плане) — едут все, и ответ записи это говорит
  const { id: free } = await core.createTour(aup(), { date: '2026-12-10', project: 'ЖК Без лимита', seats: 0 });
  assert.deepEqual(await core.signUp(a(), free), { status: 'going' });
  assert.equal((await tour(core, a(), free)).mine, 'going');
});

test('отменённый или прошедший тур закрыт для записи; без телефона записаться нельзя', async () => {
  const { core, person, tick } = await setup();
  const aup = await person('aup@x.test', 'aup'), a = await person('a@x.test', 'agent'), nophone = await person('n@x.test', 'agent', null);
  const { id } = await core.createTour(aup(), { date: '2026-12-09', project: 'ЖК Тест', seats: 2 });
  await assert.rejects(() => core.signUp(nophone(), id), { code: 'phone_required' });
  await core.updateTour(aup(), id, { status: 'cancelled' });
  await assert.rejects(() => core.signUp(a(), id), { code: 'tour_closed' });
  await core.updateTour(aup(), id, { status: 'open' });
  await core.signUp(a(), id);
  tick(2 * DAY);
  await assert.rejects(() => core.leave(a(), id), { code: 'tour_closed' });
  await assert.rejects(() => core.signUp(a(), id), { code: 'tour_closed' });
});

test('явку отмечает организатор и только с дня тура; всё пишется в журнал', async () => {
  const { core, person, tick } = await setup();
  const aup = await person('aup@x.test', 'aup'), a = await person('a@x.test', 'agent');
  const { id } = await core.createTour(aup(), { date: '2026-12-09', project: 'ЖК Тест', seats: 2 });
  await core.signUp(a(), id);
  const aid = a().id;
  await assert.rejects(() => core.attend(aup(), id, aid, { attended: true }), { code: 'tour_not_started' });
  tick(DAY);
  await assert.rejects(() => core.attend(a(), id, aid, { attended: true }), { code: 'forbidden' });
  await core.attend(aup(), id, aid, { attended: false });
  assert.equal((await tour(core, aup(), id)).going[0].attended, false);
  await core.attend(aup(), id, aid, { attended: null });
  assert.equal((await tour(core, aup(), id)).going[0].attended, null);
  const own = await person('own@x.test', 'developer', null, true);
  const actions = (await core.access(own())).log.map((l) => l.action);
  for (const x of ['tour.create', 'tour.signup', 'tour.attend']) assert.ok(actions.includes(x), x);
});

test('без доступа к разделу туры не видны и запись невозможна', async () => {
  const { core, person } = await setup();
  const aup = await person('aup@x.test', 'aup'), rop = await person('r@x.test', 'rop');
  const { id } = await core.createTour(aup(), { date: '2026-12-10', project: 'ЖК Тест', seats: 2 });
  const own = await person('own@x.test', 'developer', null, true);
  await core.setAccess(own(), { role: 'rop', module: 'tours', allowed: false });
  await assert.rejects(() => core.tours(rop()), { code: 'forbidden' });
  await assert.rejects(() => core.signUp(rop(), id), { code: 'forbidden' });
});

test('синхронизация с Google-таблицей: все строки, статусы, без дублей, правки в ассистенте не перезаписываются', async () => {
  const { core, person } = await setup();
  const aup = await person('aup@x.test', 'aup'), agent = await person('ag@x.test', 'agent');
  const sheet = [
    '"ПРОСТОР, план брокер-туров на 2026 г.",,,,,,,,,',
    'Дата,Время,Статус,ЖК,Застройщик, Лимит агентов,Контакт организатора,Сопровождающий,,',
    '15.01.2026,13:00,состоялся,Публицист,Dogma,10,Оксана Иванова,,,',
    '19.11.2026,10:00,отменён,Старый,ЛСР,15,,,,',
    '26.11.0202,10:00/12:00,состоялся,Сидней Сити,ФСК,15,"з, Кирилл",Синило Александр,,',
    '10.12.2026,10:00/12:00,согласован,"Монс + Апсайд",Брусника,12,,Мищенков Никита,,',
    ',,,Сезар,,,,,,',
    ',,,,,,,,,'
  ].join('\r\n');
  assert.deepEqual(await core.syncTours(sheet), { added: 5 });
  assert.deepEqual(await core.syncTours(sheet), { added: 0 });
  const list = (await core.tours(agent())).tours, by = (p) => list.find((t) => t.project === p);
  assert.equal(list.length, 5);
  assert.equal(by('Старый').status, 'cancelled');
  assert.equal(by('Сидней Сити').date, '2026-11-26');
  assert.deepEqual([by('Монс + Апсайд').stage, by('Монс + Апсайд').time, by('Монс + Апсайд').notes], ['agreed', '10:00/12:00', '']);
  assert.deepEqual([by('Сезар').date, by('Сезар').seats, by('Сезар').free], ['', 0, null]);
  await assert.rejects(() => core.signUp(agent(), by('Сезар').id), { code: 'tour_closed' });
  // переименование в ассистенте не порождает дубль при следующей синхронизации
  await core.updateTour(aup(), by('Монс + Апсайд').id, { project: 'Монс' });
  assert.deepEqual(await core.syncTours(sheet), { added: 0 });
  // тур, заведённый раньше вручную с той же датой и ЖК, не дублируется, а получает статус и точки сбора из таблицы
  const { id: manual } = await core.createTour(aup(), { date: '2026-12-17', time: '11:00', project: 'Ручной', seats: 5 });
  assert.deepEqual(await core.syncTours(sheet + '\r\n17.12.2026,11:00/13:00,согласован,Ручной,X,5,,,,'), { added: 0 });
  assert.deepEqual([(await tour(core, aup(), manual)).stage, (await tour(core, aup(), manual)).time], ['agreed', '11:00/13:00']);
  // тур без даты и без лимита организатор заводит сам
  await core.createTour(aup(), { date: '', project: 'Идея', stage: 'tbd' });
  await assert.rejects(() => core.createTour(aup(), { date: '2026-12-20', project: 'X', stage: 'nope' }), { code: 'bad_request' });
});

test('листы туров: участники в архиве на сервере, привязка к туру плана, тур из листа, телефоны только организаторам', async () => {
  const { core, person } = await setup();
  const { sheetIndex, tourList } = await import('../src/modules/tours.js');
  const aup = await person('aup@x.test', 'aup'), agent = await person('ag@x.test', 'agent');
  // Список листов со страницы htmlview: берём только листы с датой в начале названия
  const html = 'items.push({name: "График брокер-туров", pageUrl: "u", gid: "1"});items.push({name: "03.12.26 Скай \\"Гарден\\"", pageUrl: "u", gid: "22"});';
  assert.deepEqual(sheetIndex(html), [{ name: '03.12.26 Скай "Гарден"', gid: '22' }]);
  const head = (title, last) => `${title},,,,,добавлен в группу в ТГ,${last}\n№ п/п,"агент, полные ФИО",телефон агента,офис агента,кто записал,,\n`;
  const pejv = head('Брокер-тур 06.08.2026 в ЖК Пэйв от Формы', 'пришел') + '1,Иванов Иван,9161112233,Таганский,сам,да,Да\n2,,,,,,\n3,Петров Пётр,8 916 000-11-22,Павелецкий,Иванов,нет,нет\n';
  const old = head('Д', 'примечание') + '1,Сидорова Анна,9160001122,Новослободский,сама,да,опоздала\n';
  // Дата из первой строки; без неё — из названия листа, год — по today
  assert.equal(tourList(pejv).date, '2026-08-06');
  assert.deepEqual(tourList(pejv).people.map((p) => [p.n, p.phone, p.came]), [[1, '79161112233', 1], [3, '79160001122', 0]]);
  assert.equal(tourList(old, '19.11 ЗИЛАРТ', '2026-12-09').date, '2026-11-19');
  assert.equal(tourList(old, '19.11 ЗИЛАРТ', '2026-12-09').people[0].note, 'опоздала');
  assert.equal(tourList(old, '20.12 Х', '2026-01-05').date, '2025-12-20'); // дальше полугода вперёд — прошлый год
  assert.equal(tourList(old, 'без даты', '2026-12-09'), null);

  await core.syncTours('Дата,Время,Статус,ЖК\n06.08.2026,10:00,состоялся,Пейв,Форма\n');
  const sheets = [{ gid: '5', name: '06.08. Пэйв', text: pejv }, { gid: '6', name: '19.11 ЗИЛАРТ', text: old }];
  assert.deepEqual(await core.syncTourLists(sheets), { added: 1, people: 3 });
  assert.deepEqual(await core.syncTourLists(sheets), { added: 0, people: 3 }); // повторно — без дублей
  const byDate = async (u, d) => (await core.tours(u())).tours.filter((t) => t.date === d);
  assert.equal((await byDate(aup, '2026-08-06')).length, 1); // «Пэйв» в листе = «Пейв» в плане
  const [p] = await byDate(aup, '2026-08-06');
  assert.deepEqual(p.sheet.map((x) => [x.name, x.phone, x.came]), [['Иванов Иван', '79161112233', true], ['Петров Пётр', '79160001122', false]]);
  assert.equal((await byDate(agent, '2026-08-06'))[0].sheet[0].phone, undefined);
  assert.deepEqual(Object.keys((await byDate(agent, '2026-08-06'))[0].sheet[0]).sort(), ['came', 'name']);
  const [z] = await byDate(aup, '2026-11-19'); // в плане тура нет — заведён из листа, прошёл — «состоялся»
  assert.deepEqual([z.project, z.stage, z.sheet.length], ['ЗИЛАРТ', 'done', 1]);
  // Лист опустел — архив остаётся
  await core.syncTourLists([{ gid: '5', name: '06.08. Пэйв', text: head('Брокер-тур 06.08.2026 в ЖК Пэйв', 'пришел') }]);
  assert.equal((await byDate(aup, '2026-08-06'))[0].sheet.length, 2);
});

test('тур привязан к ЖК карты и ответственному: консультант или сотрудник из списка, телефон ответственного видят все', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'tours-'));
  mkdirSync(join(dir, 'data'));
  writeFileSync(join(dir, 'data/karta.json'), JSON.stringify({ DATA: { items: [{ i: 7, n: 'ЖК Скай Гарден', d: 'Застройщик' }, { i: 8, n: 'Мой', d: 'Другой' }] } }));
  const { core, person } = await setup({ dir });
  const aup = await person('aup@x.test', 'aup'), agent = await person('ag@x.test', 'agent');
  const cons = await person('cons@x.test', 'consultant', '+7 900 222-33-44');
  const step = await person('st@x.test', 'rop', '+7 900 333-44-55', false, 'Евгений Стёпанов');
  const rop = await person('rop@x.test', 'rop');
  const staff = (await core.tours(aup())).staff.map((p) => p.id);
  assert.deepEqual(staff.sort(), [cons().id, step().id].sort()); // РОП без имени из списка — нет
  assert.deepEqual((await core.tours(aup())).zks.map((z) => z.i), [7, 8]);
  assert.equal((await core.tours(agent())).staff, undefined);
  assert.equal((await core.tours(agent())).zks, undefined);

  const { id } = await core.createTour(aup(), { date: '2026-12-10', project: 'Скай Гарден + Мой', zk: [7, 8, 7], responsibleId: cons().id, seats: 0 });
  await assert.rejects(() => core.createTour(aup(), { date: '2026-12-10', project: 'X', responsibleId: rop().id, seats: 0 }), { code: 'bad_request' });
  await assert.rejects(() => core.createTour(aup(), { date: '2026-12-10', project: 'X', zk: 'abc', seats: 0 }), { code: 'bad_request' });
  let t = await tour(core, agent(), id);
  assert.deepEqual(t.zk, [{ i: 7, n: 'ЖК Скай Гарден' }, { i: 8, n: 'Мой' }]);
  await assert.rejects(() => core.createTour(aup(), { date: '2026-12-10', project: 'X', zk: [1, 2, 3, 4, 5, 6], seats: 0 }), { code: 'bad_request' });
  await core.updateTour(aup(), id, { zk: 7 });
  assert.deepEqual((await tour(core, agent(), id)).zk.map((z) => z.i), [7]);
  assert.equal(t.responsible, 'cons');
  assert.deepEqual(t.resp, { id: cons().id, name: 'cons', phone: '79002223344' });
  await core.updateTour(aup(), id, { responsibleId: '' });
  t = await tour(core, agent(), id);
  assert.equal(t.resp, null);
  assert.equal(t.responsible, '');

  // Тур из плана: ЖК — по названию, ответственный — по имени в графе «Сопровождающий»
  await core.syncTours('Дата,Время,Статус,ЖК,Застройщик,Лимит,Контакт,Сопровождающий\n12.12.2026,10:00,Согласован,ЖК Скай Гарден,Застройщик,10,,Степанов Евгений\n13.12.2026,10:00,,Новый Дом,,,,\n14.12.2026,10:00,,Скай Гарден + Мой,,,,');
  const sheet = (await core.tours(agent())).tours.filter((x) => x.fromSheet);
  assert.deepEqual(sheet[0].zk.map((z) => z.i), [7]);
  assert.equal(sheet[0].resp.phone, '79003334455');
  assert.deepEqual(sheet[1].zk, []); // в карте такого ЖК нет
  assert.deepEqual(sheet[2].zk.map((z) => z.i), [7, 8]); // поездка на два ЖК
  assert.equal(sheet[1].resp, null);
});

test('менеджер застройщика: строки листа «Контакты застройщиков», лучший по звёздам — к каждому ЖК тура', async () => {
  const sheet = [',,Контакты менеджеров застройщиков', 'Застройщик,ЖК,Имя менеджера,Номер телефона,Актуальность контакта на,Оценка,Комментарии',
    'ГК ФСК,Скай Гарден,Иван,8 900 111-22-33,давно,хорошо,', ',,Пётр,9001112244,10.09.2026,4,',
    ',Сидней Сити,Анна,+7 900 111-22-55,01.10.2026,★★★★★,', 'MR Group,Сити Бэй,Ольга,,,плохо,', ',,Никто,,,,'].join('\n');
  const rows = managerRows(sheet);
  assert.equal(rows.length, 5);
  assert.deepEqual(rows[1], { developer: 'ГК ФСК', project: 'Скай Гарден', name: 'Пётр', phone: '79001112244', actual: '2026-09-10', rating: '4', stars: 4 });
  assert.equal(rows[2].developer, 'ГК ФСК'); // застройщик тянется вниз по группе строк
  assert.deepEqual([stars('хорошо'), stars('5'), stars('★★★'), stars('')], [null, 5, 3, null]);

  const dir = mkdtempSync(join(tmpdir(), 'tours-'));
  mkdirSync(join(dir, 'data'));
  writeFileSync(join(dir, 'data/karta.json'), JSON.stringify({ DATA: { items: [{ i: 7, n: 'ЖК Скай Гарден', d: 'ГК ФСК' }, { i: 9, n: 'Новый ЖК', d: 'ГК ФСК. Москва' }, { i: 5, n: 'Сити Бэй', d: 'MR Group' }] } }));
  const { core, person } = await setup({ dir });
  const aup = await person('aup@x.test', 'aup'), agent = await person('ag@x.test', 'agent');
  assert.equal(await core.syncManagers(sheet), 5);
  assert.equal(await core.syncManagers(''), 0); // пустой ответ таблицы список не стирает
  const { id } = await core.createTour(aup(), { date: '2026-12-10', project: 'Поездка', zk: [7, 9, 5], seats: 0 });
  const m = (await tour(core, agent(), id)).managers;
  assert.deepEqual(m.map((x) => [x.zk, x.name]), [[7, 'Пётр'], [9, 'Анна'], [5, 'Никто']]); // 9 — нет в листе, лучший застройщика (5 звёзд); «плохо» ниже, чем без оценки
});
