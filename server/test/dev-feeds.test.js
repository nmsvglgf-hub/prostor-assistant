// Фиды от застройщиков: XML → файлы карты, сопоставление ЖК, права владельца, сбой загрузки не стирает квартиры,
// karta-sync не перезаписывает ЖК с нашим фидом.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCore } from '../src/core.js';
import { testDb } from '../src/db/for-tests.js';
import { parseYandexFeed, privateHost, fetchFeed } from '../src/dev-feeds.js';
import { syncKarta } from '../src/karta-sync.js';

const offer = (id, zk, extra = '') => `<offer internal-id="${id}"><type>продажа</type><category>квартира</category>
  <price><value>12 500 000</value><currency>RUR</currency></price><area><value>41,5</value><unit>кв. м</unit></area>
  <kitchen-space><value>12</value></kitchen-space><rooms>1</rooms><floor>5</floor><floors-total>17</floors-total>
  <building-name><![CDATA[${zk}]]></building-name><building-section>Корпус 2</building-section><built-year>2027</built-year><ready-quarter>4</ready-quarter>
  <renovation>Чистовая отделка</renovation><balcony>лоджия</balcony><image tag="plan">https://cdn.x.test/p${id}.png</image>${extra}</offer>`;
const XML = `<?xml version="1.0"?><realty-feed>${offer(1, 'ЖК «Северный парк»')}${offer(2, 'Северный парк', '<studio>1</studio>')}
  ${offer(3, 'Южный &amp; квартал')}<offer internal-id="9"><type>аренда</type><category>квартира</category></offer></realty-feed>`;

test('разбор XML-фида: поля лота карты, студия, срок, отделка, аренда отброшена', () => {
  const r = parseYandexFeed(XML);
  assert.deepEqual(Object.keys(r), ['ЖК «Северный парк»', 'Северный парк', 'Южный & квартал']);
  assert.deepEqual(r['ЖК «Северный парк»'][0], { id: '1', r: '1', a: 41.5, ka: 12, fl: 5, fls: 17, p: 12500000, ppm: 301205, b: '2', done: false,
    q: 'IV кв. 2027', d: 'чистовая', bal: 'лоджия', pk: '1', plan: 'https://cdn.x.test/p1.png' });
  assert.equal(r['Северный парк'][0].r, 'st');
});

test('ссылки из фида — только http(s): «javascript:» не попадёт в кнопку карты', () => {
  const r = parseYandexFeed(`<offer internal-id="5"><type>продажа</type><category>квартира</category><building-name>X</building-name>
    <url>javascript&#58;alert(1)</url><image tag="plan">data:text/html,x</image></offer>`);
  assert.equal(r.X[0].url, undefined);
  assert.equal(r.X[0].plan, undefined);
});

test('загрузка фида: внутренняя сеть закрыта, ответ без размера обрывается на 60 МБ', async () => {
  for (const u of ['http://localhost/x', 'http://127.0.0.1/', 'http://10.1.2.3/', 'http://192.168.0.1/', 'http://169.254.169.254/latest', 'http://[::1]/', 'http://172.20.0.1/'])
    assert.equal(privateHost(u), true, u);
  assert.equal(privateHost('https://feeds.example.ru/yandex.xml'), false);
  await assert.rejects(fetchFeed('http://127.0.0.1/feed.xml', async () => assert.fail('не ходим')), /внутренней сети/);
  const chunk = new Uint8Array(16 * 1024 * 1024);
  let sent = 0;
  const endless = async () => ({ ok: true, url: 'https://feeds.example.ru/x', headers: { get: () => null },
    body: { getReader: () => ({ read: async () => (sent++, { done: false, value: chunk }), cancel: async () => {} }) } });
  await assert.rejects(fetchFeed('https://feeds.example.ru/x', endless), /60 МБ/);
  assert.ok(sent <= 4); // дальше предела не читали
});

test('фиды застройщиков: владелец вставляет ссылку — квартиры попадают в карту, сбой их не стирает', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'devfeeds-'));
  mkdirSync(join(dir, 'data')); mkdirSync(join(dir, 'feeds'));
  writeFileSync(join(dir, 'data/karta.json'), JSON.stringify({ DATA: { items: [
    { i: 10, n: 'Северный парк', d: 'Альфа' }, { i: 11, n: 'Южный квартал', d: 'Альфа' }, { i: 20, n: 'Башня', d: 'Бета' }, { i: 30, n: 'Дом', d: 'Гамма' }] } }));
  writeFileSync(join(dir, 'feeds/index.json'), JSON.stringify([30]));
  writeFileSync(join(dir, 'feeds/10.json'), JSON.stringify({ zk: 10, name: 'Северный парк', meta: { cover: '/c.jpg' }, flats: [] }));
  let body = XML, fail = false;
  const fetch = async () => (fail ? { ok: false, status: 500 } : { ok: true, headers: new Map(), arrayBuffer: async () => new TextEncoder().encode(body) });
  const sent = [];
  const core = await createCore({ db: await testDb(), dataKey: randomBytes(32).toString('base64'), log: () => {}, mail: async (m) => sent.push(m), karta: { dir, fetch } });
  const pass = (to) => sent.findLast((m) => m.to === to).text.match(/Пароль: (\S+)/)[1];
  await core.createUser({ email: 'ag@x.test', role: 'agent' });
  const agent = await core.session((await core.login({ login: 'ag@x.test', password: pass('ag@x.test') })).token);
  await core.makeOwner('own@x.test');
  const owner = await core.session((await core.login({ login: 'own@x.test', password: pass('own@x.test') })).token);
  const read = (rel) => JSON.parse(readFileSync(join(dir, rel), 'utf8'));

  await assert.rejects(core.devFeeds(agent), { code: 'forbidden' });
  await assert.rejects(core.saveDevFeed(agent, { developer: 'Альфа', url: 'https://x.test/f.xml' }), { code: 'forbidden' });
  let list = await core.devFeeds(owner);
  assert.deepEqual(list.map((d) => [d.name, d.status]), [['Альфа', 'none'], ['Бета', 'none'], ['Гамма', 'legacy']]);
  await assert.rejects(core.saveDevFeed(owner, { developer: 'Альфа', url: 'file:///etc/passwd' }), { code: 'bad_url' });
  await assert.rejects(core.saveDevFeed(owner, { developer: 'Нет такого', url: 'https://x.test/f.xml' }), { code: 'not_found' });

  const a = await core.saveDevFeed(owner, { developer: 'Альфа', url: 'https://x.test/f.xml' });
  assert.equal(a.status, 'ok');
  assert.equal(a.flats, 3);
  assert.deepEqual(a.zk.map((z) => [z.i, z.feed]), [[10, true], [11, true]]);
  assert.deepEqual(read('feeds/index.json'), [30, 10, 11]);
  assert.deepEqual(read('feeds/own.json'), { 10: 'Альфа', 11: 'Альфа' });
  const f10 = read('feeds/10.json');
  assert.equal(f10.meta.cover, '/c.jpg', 'обложка прежней выгрузки сохранена');
  assert.equal(f10.flats.length, 2);
  assert.equal(read('feeds/media-10.json').p['1'], 'https://cdn.x.test/p1.png');
  assert.equal(read('feeds/flats.json')[11][0].a, 41.5);

  // Загрузка не удалась — статус «ошибка», квартиры на карте прежние
  fail = true;
  const e = await core.syncDevFeed(owner, 'Альфа');
  assert.equal(e.status, 'error');
  assert.deepEqual(read('feeds/index.json'), [30, 10, 11]);

  // karta-sync (прежняя выгрузка) не перезаписывает ЖК с нашим фидом и оставляет их в списке
  const src = mkdtempSync(join(tmpdir(), 'devfeeds-src-'));
  mkdirSync(join(src, 'feeds'));
  writeFileSync(join(src, 'feeds/index.json'), JSON.stringify([10, 30]));
  writeFileSync(join(src, 'feeds/10.json'), JSON.stringify({ zk: 10, flats: [{ id: 'old' }] }));
  writeFileSync(join(src, 'feeds/30.json'), JSON.stringify({ zk: 30, flats: [] }));
  await syncKarta(src, dir, () => {});
  assert.equal(read('feeds/10.json').flats.length, 2);
  assert.deepEqual(read('feeds/index.json').sort(), [10, 11, 30]);

  // Из фида пропал ЖК — уходит из карты; пустая ссылка — фид отключён
  fail = false; body = `<realty-feed>${offer(1, 'Северный парк')}</realty-feed>`;
  await core.syncDevFeed(owner, 'Альфа');
  assert.deepEqual(read('feeds/own.json'), { 10: 'Альфа' });
  assert.ok(!read('feeds/index.json').includes(11));
  const off = await core.saveDevFeed(owner, { developer: 'Альфа', url: '' });
  assert.equal(off.url, '');
  assert.deepEqual(read('feeds/own.json'), {});
  assert.deepEqual(read('feeds/index.json'), [30]);
});
