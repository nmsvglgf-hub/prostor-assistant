// База для тестов ядра (server/test; лежит здесь, чтобы node --test не считал её файлом тестов): SQLite в памяти. С PA_TEST_MSSQL — те же тесты на тестовой базе MS SQL:
//   PA_TEST_MSSQL='Server=host,1433;Database=prostor_test;User Id=…;Password=…;Encrypt=true;TrustServerCertificate=true' \
//     node --test --test-concurrency=1 server/
// Перед каждым ядром все таблицы базы очищаются, поэтому имя базы обязано содержать «test» (рабочую не тронуть),
// а файлы идут по одному (--test-concurrency=1). Схема — deploy/mssql/schema.sql, её ставит администратор.
import { after } from 'node:test';
import { randomBytes } from 'node:crypto';
import { sqliteDb } from './sqlite.js';
import { createCore } from '../core.js';
import { TABLES } from '../../../deploy/mssql/export-sqlite.mjs';

let mssql;

export async function testDb() {
  const url = process.env.PA_TEST_MSSQL;
  if (!url) return sqliteDb();
  if (!mssql) {
    const name = /(?:^|;)\s*(?:Database|Initial Catalog)\s*=\s*([^;]+)/i.exec(url)?.[1] || '';
    if (!/test/i.test(name)) throw new Error(`PA_TEST_MSSQL: база «${name}» — в имени нет «test», тесты её очищают`);
    const { mssqlDb } = await import('./mssql.js');
    mssql = mssqlDb(url);
    after(async () => (await mssql).close());
  }
  const db = await mssql;
  // Пустая база как у нового SQLite: стартовые роли и галочки — из миграций, их заводит само ядро на SQLite
  await db.run([...TABLES].reverse().map((t) => `DELETE FROM ${t.name};`).join('\n'));
  const seed = sqliteDb();
  await createCore({ db: seed, dataKey: randomBytes(32).toString('base64'), mail: async () => {}, log: () => {} });
  for (const r of await seed.all('SELECT id, title, pinned, created_at FROM roles ORDER BY created_at, rowid')) await db.run('INSERT INTO roles (id, title, pinned, created_at) VALUES (?, ?, ?, ?)', r.id, r.title, r.pinned, r.created_at);
  for (const r of await seed.all('SELECT role, module FROM role_modules')) await db.run('INSERT INTO role_modules (role, module) VALUES (?, ?)', r.role, r.module);
  return db;
}
