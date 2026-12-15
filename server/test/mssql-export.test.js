// Перенос на MS SQL (deploy/mssql): схема MS SQL не отстаёт от SQLite, выгрузка данных даёт корректный T-SQL.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import { createCore } from '../src/core.js';
import { sqliteDb } from '../src/db/sqlite.js';
import { MIGRATIONS } from '../src/migrations.js';
import { TABLES, exportSql } from '../../deploy/mssql/export-sqlite.mjs';

const mssql = readFileSync(new URL('../../deploy/mssql/schema.sql', import.meta.url), 'utf8');
// Таблица → её столбцы из CREATE TABLE схемы MS SQL
const mssqlTables = Object.fromEntries([...mssql.matchAll(/CREATE TABLE (\w+) \(\n([\s\S]*?)\n\);/g)].map(([, name, body]) =>
  [name, body.split('\n').map((l) => l.trim().split(/\s+/)[0]).filter((c) => c && c !== 'PRIMARY' && !c.startsWith('--'))]));

const fresh = async () => {
  const db = new DatabaseSync(':memory:');
  await createCore({ db: sqliteDb(db), dataKey: randomBytes(32).toString('base64'), mail: async () => {}, log: () => {} });
  return db;
};

test('схема MS SQL покрывает все таблицы и столбцы SQLite, версия = числу миграций', async () => {
  const db = await fresh();
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all().map((t) => t.name);
  assert.deepEqual([...tables].sort(), TABLES.map((t) => t.name).sort(), 'список TABLES в export-sqlite.mjs');
  for (const t of tables) {
    assert.ok(mssqlTables[t], `нет таблицы ${t} в deploy/mssql/schema.sql`);
    for (const { name } of db.prepare(`PRAGMA table_info(${t})`).all()) assert.ok(mssqlTables[t].includes(name), `нет столбца ${t}.${name}`);
  }
  for (const t of TABLES.filter((t) => t.rowid)) assert.ok(mssqlTables[t.name].includes('seq'), `${t.name}.seq`);
  assert.match(mssql, new RegExp(`VALUES \\(${MIGRATIONS.length}\\)`), 'schema_version = числу шагов migrations.js');
});

test('выгрузка: кавычки, кириллица, NULL, IDENTITY_INSERT и порядок записи через seq', async () => {
  const db = await fresh();
  db.prepare("INSERT INTO users (id, email_idx, email_enc, name, pass_hash, created_at) VALUES ('u1', 'i1', 'e1', 'Д''Артаньян', 'h', 1)").run();
  db.prepare("INSERT INTO events (user_id, module, action, at) VALUES ('u1', 'karta', 'open', 5)").run();
  db.prepare("INSERT INTO tours (id, date, project, seats, created_at, updated_at) VALUES ('t1', '', 'ЖК', 1, 1, 1)").run();
  db.prepare("INSERT INTO tour_signups (tour_id, user_id, at) VALUES ('t1', 'u1', 7)").run();
  const { sql, counts } = exportSql(db);
  assert.equal(counts.users, 1);
  assert.match(sql, /N'Д''Артаньян'/);
  assert.match(sql, /\[phone_enc\][\s\S]*NULL/);
  assert.match(sql, /SET IDENTITY_INSERT events ON;[\s\S]*INSERT INTO events[\s\S]*SET IDENTITY_INSERT events OFF;/);
  assert.match(sql, /INSERT INTO tour_signups \(\[seq\], \[tour_id\]/);
  assert.ok(sql.indexOf('INSERT INTO users') < sql.indexOf('INSERT INTO tour_signups'), 'родители раньше детей');
  assert.match(sql, /BEGIN TRANSACTION;[\s\S]*COMMIT;/);
});
