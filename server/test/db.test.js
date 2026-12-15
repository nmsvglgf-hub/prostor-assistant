// Слой базы (server/src/db): транзакции SQLite не смешиваются с параллельными запросами; плейсхолдеры MS SQL.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sqliteDb } from '../src/db/sqlite.js';

test('SQLite: запрос снаружи ждёт конца транзакции, откат не уносит его запись, вложенный tx — та же транзакция', async () => {
  const db = sqliteDb();
  db.raw.exec('CREATE TABLE t (v TEXT)');
  let release;
  const gate = new Promise((r) => (release = r));
  const failed = db.tx(async () => {
    await db.run("INSERT INTO t VALUES ('в транзакции')");
    await db.tx(() => db.run("INSERT INTO t VALUES ('вложенный')"));
    await gate;
    throw new Error('откат');
  });
  const outside = db.run("INSERT INTO t VALUES ('снаружи')"); // пришёл, пока транзакция открыта
  await new Promise((r) => setTimeout(r, 20));
  release();
  await assert.rejects(failed, /откат/);
  await outside;
  assert.deepEqual((await db.all('SELECT v FROM t')).map((r) => r.v), ['снаружи']);
  assert.equal((await db.run("UPDATE t SET v = 'x'")).changes, 1);
});

const hasDriver = await import('mssql').then(() => true, () => false);
test('MS SQL: ? → @p1…@pN, внутри строк в кавычках не трогается', { skip: !hasDriver && 'нет npm-пакета mssql' }, async () => {
  const { placeholders } = await import('../src/db/mssql.js');
  assert.equal(placeholders("SELECT ? AS a WHERE b = 'что?' AND c = ? AND d = 'it''s ?'"), "SELECT @p1 AS a WHERE b = 'что?' AND c = @p2 AND d = 'it''s ?'");
});
