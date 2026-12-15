// Рейтинг застройщиков: сборщик ЕРЗ на подставных ответах — без сети и без реальных пауз.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { syncErz, snapshots, readStatus, num, pubDate, nextRunIn, DAY_MS } from '../src/erz-sync.js';

const KEYS = { 143443001: 'msk', 143449001: 'mo', 0: 'rf' };
const dev = (i, key = 143443001, extra = {}) => ({ id: 1000 + i, name: 'Застройщик ' + i, place: i, rfPlace: i + 2, upDown: '+1', coefficientRating: '50', square: 100000 - i,
  regionPercent: '1.5', rating: '4.50', orgType: 'БРЕНД', urlId: 'z-' + i, region: { id: key }, delay: { deadlinePercent: '0', deadlineSquare: 0, months: '0' }, counts: { gk: 3, md: 7, developers: 2 }, address: 'г.Москва', ...extra });
const DATES = [{ id: 261101, text: '01.11.2026' }, { id: 261201, text: '01.12.2026' }, { id: 261001, text: '01.10.2026' }, { id: 231201, text: '01.12.2023' }, { id: 1, text: 'мусор' }];

// Подставной ЕРЗ: total строк на территорию, страницы min..max включительно; over — подмена ответа по номеру запроса
function fakeErz(total, { over = {}, rows = (i, key) => dev(i, key), recount, dates = DATES } = {}) {
  const calls = [];
  const fetch = async (url) => {
    const u = new URL(url), n = calls.push(u) - 1;
    if (over[n]) return over[n](u);
    const json = (v, status = 200) => new Response(JSON.stringify(v), { status });
    const key = +u.searchParams.get('regionKey'), t = typeof total === 'object' ? total[KEYS[key]] : total;
    if (u.pathname.endsWith('/dates')) return json(dates);
    if (u.pathname.endsWith('/count')) return json(recount && calls.filter((c) => c.pathname.endsWith('/count')).length > 1 ? recount : t);
    const min = +u.searchParams.get('min'), max = +u.searchParams.get('max'), out = [];
    for (let i = min; i <= Math.min(max, t); i++) out.push(rows(i, key));
    return json(out);
  };
  return { fetch, calls };
}
// Время идёт только паузами сборщика
function clock(start = Date.parse('2026-12-09T03:00:00Z')) {
  let t = start; const waits = [];
  return { now: () => t, sleep: async (ms) => { waits.push(ms); t += ms; }, waits };
}
const tmp = () => mkdtempSync(join(tmpdir(), 'erz-'));
const run = (dir, erz, c = clock(), opts = {}) => syncErz({ dir, fetch: erz.fetch, sleep: c.sleep, now: c.now, log: () => {}, territories: ['msk'], archive: false, ...opts });

test('числа ЕРЗ: строки и числа, «+1», null — нет данных, единицы в строке — ошибка', () => {
  assert.equal(num('57.07'), 57.07);
  assert.equal(num('+1'), 1);
  assert.equal(num(12), 12);
  assert.equal(num(null), null);
  assert.equal(num(''), null);
  assert.throws(() => num('1 000 м²', 'square'), /square/);
  assert.throws(() => num('12%', 'share'));
  assert.equal(pubDate('01.12.2026'), '2026-12-01');
  assert.equal(pubDate('31.02.2026'), null);
});

test('полный срез: страницы 1–50, 51–100, неполная последняя; паузы ≥ 10 с; последняя дата по разбору', async () => {
  const dir = tmp(), erz = fakeErz(136), c = clock();
  const st = await run(dir, erz, c);
  assert.equal(st.status, 'ok');
  assert.equal(st.msk.publicationDate, '2026-12-01');
  const pages = erz.calls.filter((u) => u.searchParams.has('min')).map((u) => u.searchParams.get('min') + '-' + u.searchParams.get('max'));
  assert.deepEqual(pages, ['1-50', '51-100', '101-136']);
  assert.equal(erz.calls.length, 6); // даты, count, 3 страницы, count
  assert.equal(erz.calls[2].searchParams.get('datePublication'), '261201');
  assert.ok(c.waits.length === 5 && c.waits.every((w) => w >= 10_000));
  const [snap] = await snapshots(dir);
  assert.equal(snap.rows.length, 136);
  assert.equal(snap.raw.length, 136);
  assert.equal(new Set(snap.rows.map((r) => r.id)).size, 136);
  assert.deepEqual([snap.rows[0].m2, snap.rows[0].share, snap.rows[0].delayMon, snap.rows[0].change], [99999, 1.5, 0, 1]);
});

test('пропуски полей — null, а не ноль; неверная схема — срез не публикуется', async () => {
  const dir = tmp();
  assert.equal((await run(dir, fakeErz(3, { rows: (i, k) => dev(i, k, { regionPercent: null, delay: undefined, upDown: i === 3 ? 'new' : '-2' }) }))).status, 'ok');
  const row = (await snapshots(dir))[0].rows[0];
  assert.equal(row.share, null);
  assert.equal(row.delayM2, null);
  assert.deepEqual((await snapshots(dir))[0].rows.map((r) => r.change), [-2, -2, null]); // «new» у новичка — нет изменения
  for (const bad of [{ square: '1 000 м²' }, { id: 'x' }, { name: '' }, { region: { id: 1 } }, { regionPercent: '140' }]) {
    const d = tmp(), st = await run(d, fakeErz(3, { rows: (i, k) => dev(i, k, i === 2 ? bad : {}) }));
    assert.equal(st.msk.errorCode, 'bad_schema', JSON.stringify(bad));
    assert.equal((await snapshots(d)).length, 0);
  }
});

test('дубли id, повтор страницы, ранний пустой ответ, расхождение с count — ошибка, прежний срез цел', async () => {
  const dir = tmp();
  assert.equal((await run(dir, fakeErz(60))).status, 'ok');
  const before = readFileSync(join(dir, 'msk', '2026-12-01.json'), 'utf8');
  const cases = {
    duplicate: fakeErz(60, { rows: (i, k) => dev(i === 55 ? 3 : i, k) }),
    empty: fakeErz(60, { over: { 3: () => new Response('[]') } }),                         // пустая вторая страница
    again: fakeErz(60, { recount: 61 }),                                                    // count изменился
    repeat: fakeErz(120, { rows: (i, k) => dev(((i - 1) % 50) + 1, k) })                    // сайт отдаёт первую страницу снова
  };
  for (const [name, erz] of Object.entries(cases)) {
    const st = await run(dir, erz);
    assert.equal(st.status, 'error', name);
    assert.ok(['duplicate', 'incomplete'].includes(st.msk.errorCode), name + ': ' + st.msk.errorCode);
    assert.equal(readFileSync(join(dir, 'msk', '2026-12-01.json'), 'utf8'), before, name);
  }
  const st = (await readStatus(dir)).msk;
  assert.equal(st.status, 'error');
  assert.ok(st.lastError && st.lastSuccessAt); // время прошлого успеха не затирается ошибкой
});

test('резкое сокращение строк — подозрительно: рабочий срез не трогаем, копия для проверки', async () => {
  const dir = tmp();
  await run(dir, fakeErz(136));
  const st = await run(dir, fakeErz(20));
  assert.equal(st.msk.errorCode, 'suspect');
  assert.equal((await snapshots(dir))[0].rows.length, 136);
  assert.ok(existsSync(join(dir, 'msk', 'suspect.json')));
});

test('429 с Retry-After: короткий — ждём и повторяем, длинный — запуск заканчивается, следующий ждёт', async () => {
  const short = fakeErz(10, { over: { 1: () => new Response('', { status: 429, headers: { 'retry-after': '30' } }) } });
  const c = clock();
  assert.equal((await run(tmp(), short, c)).status, 'ok');
  assert.ok(c.waits.some((w) => w >= 30_000));

  const dir = tmp(), c2 = clock();
  const later = new Date(c2.now() + 3 * 3600_000).toUTCString();
  const long = fakeErz(10, { over: { 1: () => new Response('', { status: 429, headers: { 'retry-after': later } }) } });
  const st = await run(dir, long, c2, { territories: ['msk', 'mo', 'rf'] });
  assert.equal(st.msk.errorCode, 'rate_limited');
  assert.equal(st.mo, undefined); // остальные территории в этом запуске не трогаем
  assert.ok(st.nextRetryAt >= c2.now() + 2.9 * 3600_000);
  assert.equal(long.calls.length, 2);
  const again = fakeErz(10);
  assert.equal((await run(dir, again, c2)).status, 'waiting');
  assert.equal(again.calls.length, 0);
});

test('403 — сразу стоп без повторов; 5xx и таймаут — два повтора с растущей паузой; 404 не повторяется', async () => {
  const f403 = fakeErz(10, { over: { 0: () => new Response('', { status: 403 }) } });
  assert.equal((await run(tmp(), f403)).msk.errorCode, 'forbidden');
  assert.equal(f403.calls.length, 1);

  const f5 = fakeErz(10, { over: { 0: () => new Response('', { status: 502 }), 1: () => new Response('', { status: 503 }) } });
  const c = clock();
  assert.equal((await run(tmp(), f5, c)).status, 'ok');
  assert.ok(c.waits[1] > c.waits[0]);

  const timeout = () => { throw Object.assign(new Error('timeout'), { name: 'TimeoutError' }); };
  const ft = fakeErz(10, { over: { 0: timeout, 1: timeout, 2: timeout } });
  const st = await run(tmp(), ft);
  assert.equal(st.msk.errorCode, 'network');
  assert.equal(ft.calls.length, 3);

  const f404 = fakeErz(10, { over: { 0: () => new Response('', { status: 404 }) } });
  assert.equal((await run(tmp(), f404)).msk.errorCode, 'http');
  assert.equal(f404.calls.length, 1);
});

test('бюджет: не больше 25 запросов и 15 минут на территорию', async () => {
  const many = fakeErz(5000);
  const st = await run(tmp(), many);
  assert.equal(st.msk.errorCode, 'budget');
  assert.ok(many.calls.length <= 25);
  const slow = fakeErz(136);
  const st2 = await run(tmp(), slow, clock(), { limits: { gapMs: 4 * 60_000 } });
  assert.equal(st2.msk.errorCode, 'budget');
  assert.ok(slow.calls.length <= 4);
});

test('два параллельных запуска не удваивают нагрузку', async () => {
  const dir = tmp(), erz = fakeErz(136);
  const [a, b] = await Promise.all([run(dir, erz), run(dir, erz)]);
  assert.deepEqual([a.status, b.status].sort(), ['busy', 'ok']);
  assert.equal(erz.calls.length, 6);
});

test('три территории и архив: РФ — первые 100, архив с 2024 года докачивается в пределах бюджета и не перекачивается', async () => {
  const dir = tmp(), erz = fakeErz({ msk: 136, mo: 105, rf: 2978 });
  const st = await run(dir, erz, clock(), { territories: ['msk', 'mo', 'rf'], archive: true });
  assert.equal(st.status, 'ok');
  for (const id of ['msk', 'mo', 'rf']) {
    const days = (await snapshots(dir, id)).map((s) => s.publicationDate);
    assert.deepEqual(days, ['2026-10-01', '2026-11-01', '2026-12-01'], id); // декабрь 2023 — раньше начала архива
    assert.equal(st[id].archiveMissing, 0);
  }
  assert.equal((await snapshots(dir, 'rf'))[0].loadedCount, 100);
  assert.equal((await snapshots(dir, 'rf'))[0].totalCount, 2978);
  const n = erz.calls.length;
  await run(dir, erz, clock(), { territories: ['msk', 'mo', 'rf'], archive: true });
  assert.equal(erz.calls.length - n, 6 + 6 + 5); // только даты и текущие срезы: msk 6, mo 6, rf 5 (с двумя count)
});

test('архив больше бюджета — докачивается за несколько запусков', async () => {
  const dates = Array.from({ length: 12 }, (_, i) => ({ id: 260000 + i, text: `01.${String(12 - i).padStart(2, '0')}.2026` }));
  const dir = tmp(), erz = fakeErz(136, { dates });
  const st = await run(dir, erz, clock(), { archive: true });
  assert.ok(erz.calls.length <= 25);
  assert.ok(st.msk.archiveMissing > 0);
  for (let i = 0; i < 5 && (await readStatus(dir)).msk.archiveMissing; i++) await run(dir, erz, clock(), { archive: true });
  assert.equal((await snapshots(dir)).length, 12);
});

test('сравнение срезов: место, объём (м² и %), доля за период; новые и выбывшие; «месяц назад» — прошлый месяц', async () => {
  const { compare, dropped, baseDate, monthsBack } = await import('../../app/modules/erz/compare.js');
  assert.equal(monthsBack('2026-12-01', 1), '2026-11-01');
  assert.equal(monthsBack('2026-01-01', 1), '2025-12-01');
  assert.equal(monthsBack('2026-12-01', 35), '2024-01-01');
  const dates = ['2024-01-01', '2026-09-01', '2026-11-01'];
  assert.equal(baseDate(dates, '2026-11-01'), '2026-11-01');
  assert.equal(baseDate(dates, '2026-10-01'), '2026-09-01'); // нет среза — ближайший более ранний
  assert.equal(baseDate(dates, '2023-12-01'), null);
  const was = [{ id: 1, place: 1, m2: 1000, share: 10 }, { id: 2, place: 2, m2: 900, share: 9 }, { id: 3, place: 3, m2: 500, share: 5 }];
  const now = [{ id: 2, place: 1, m2: 1200, share: 11.5 }, { id: 1, place: 2, m2: 1000, share: null }, { id: 4, place: 3, m2: 600, share: 6 }];
  const [a, b, c] = compare(now, was);
  assert.deepEqual([a.dPlace, a.dM2, Math.round(a.dM2Pct * 100) / 100, a.dShare], [1, 300, 33.33, 2.5]);
  assert.deepEqual([b.dPlace, b.dM2, b.dM2Pct, b.dShare], [-1, 0, 0, null]);
  assert.equal(c.isNew, true);
  assert.equal(c.dPlace, null);
  assert.deepEqual(dropped(now, was).map((r) => r.id), [3]);
  assert.equal(compare(now, null)[0].isNew, false); // не с чем сравнивать — это не «новые»
});

test('API раздела: срезы — только с допуском erz, статус и ручной запуск — только владельцу; история территорий целиком', async () => {
  const { testDb } = await import('../src/db/for-tests.js');
  const { randomBytes } = await import('node:crypto');
  const { createCore } = await import('../src/core.js');
  const dir = tmp();
  await run(dir, fakeErz({ msk: 136, mo: 105, rf: 2978 }), clock(), { territories: ['msk', 'mo', 'rf'], archive: true });
  let syncs = 0;
  const sent = [];
  const core = await createCore({ db: await testDb(), dataKey: randomBytes(32).toString('base64'), log: () => {}, mail: async (m) => sent.push(m),
    emailCodes: false, erz: { dir, sync: async () => { syncs++; } } });
  const signIn = async (email, role) => {
    await core.createUser({ email, role });
    const password = sent.findLast((m) => m.to === email).text.match(/Пароль: (\S+)/)[1];
    return await core.session((await core.login({ login: email, password })).token);
  };
  const agent = await signIn('agent@x.test');
  await core.makeOwner('own@x.test');
  const owner = await core.session((await core.login({ login: 'own@x.test', password: sent.findLast((m) => m.to === 'own@x.test').text.match(/Пароль: (\S+)/)[1] })).token);

  const r = await core.erzRating(agent, 'mo'); // у агента раздел открыт по стартовым галочкам
  assert.deepEqual(r.slices.map((s) => s.date), ['2026-10-01', '2026-11-01', '2026-12-01']);
  assert.equal(r.slices[2].rows.length, 105);
  // Адрес и счётчики (домов, юрлиц) берутся из сохранённого ответа ЕРЗ (raw)
  const row = Object.fromEntries(r.fields.map((f, i) => [f, r.slices[2].rows[0][i]]));
  assert.deepEqual([row.name, row.addr, row.houses, row.group], ['Застройщик 1', 'г.Москва', 7, 2]);
  assert.equal(r.status.failed, false);
  assert.equal('lastError' in r.status, false);
  assert.deepEqual((await core.erzRating(agent, 'rf')).slices.map((s) => s.rows.length), [100, 100, 100]);
  await assert.rejects(core.erzRating(agent, 'constructor'), { code: 'not_found' });
  await assert.rejects(() => core.erzSync(agent), { code: 'forbidden' });
  await assert.rejects(core.erzStatus(agent), { code: 'forbidden' });

  // Готовый ответ держится, пока не изменился status.json: новый срез на диске без нового статуса не виден, со статусом — виден
  const { writeFileSync, readFileSync, utimesSync } = await import('node:fs');
  const { join } = await import('node:path');
  const dec = JSON.parse(readFileSync(join(dir, 'mo', '2026-12-01.json'), 'utf8'));
  writeFileSync(join(dir, 'mo', '2027-01-01.json'), JSON.stringify({ ...dec, publicationDate: '2027-01-01' }));
  assert.equal((await core.erzRating(agent, 'mo')).slices.length, 3);
  utimesSync(join(dir, 'status.json'), new Date(), new Date(Date.now() + 5000));
  assert.equal((await core.erzRating(agent, 'mo')).slices.length, 4);

  const aup = await signIn('aup@x.test', 'aup'); // у АУП раздела нет — срезы не отдаются
  await assert.rejects(core.erzRating(aup, 'msk'), { code: 'forbidden' });

  assert.deepEqual(await core.erzSync(owner), { started: true });
  await core.erzSync(owner); // повторное нажатие во время сбора второй сбор не запускает
  await new Promise((res) => setTimeout(res, 10));
  assert.equal(syncs, 1);
  assert.equal((await core.erzStatus(owner)).msk.status, 'ok');
});

test('расписание: раз в сутки от прошлого запуска (и после рестарта), не раньше разрешения после 429', () => {
  const t = Date.parse('2026-12-09T03:00:00Z');
  assert.equal(nextRunIn({}, t), 60_000); // ещё не запускался — через минуту после старта сервера
  assert.equal(nextRunIn({ lastRunAt: t - 3600_000 }, t), DAY_MS - 3600_000);
  assert.equal(nextRunIn({ lastRunAt: t - 2 * DAY_MS }, t), 60_000);
  assert.equal(nextRunIn({ lastRunAt: t - DAY_MS, nextRetryAt: t + 5 * 3600_000 }, t), 5 * 3600_000);
});
