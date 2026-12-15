// Слой базы на SQLite (node:sqlite) — разработка, тесты и откат с MS SQL. Тот же асинхронный интерфейс, что у db/mssql.js:
//   one(sql, ...args) → строка или undefined; all → строки; run → { changes }; tx(fn) → результат fn.
//   seq — столбец порядка вставки (здесь rowid); limit(n) — «первые n строк» в конце запроса после ORDER BY.
// Плейсхолдеры — «?». Внутри tx(fn) любые one/all/run (и через ctx.audit, ctx.notify) идут в эту транзакцию —
// их находит AsyncLocalStorage; запросы снаружи ждут её конца: соединение одно, чужой запрос иначе попал бы в транзакцию.
import { DatabaseSync } from 'node:sqlite';
import { AsyncLocalStorage } from 'node:async_hooks';

export function sqliteDb(file = ':memory:') {
  const db = file instanceof DatabaseSync ? file : new DatabaseSync(file);
  if (typeof file === 'string' && file !== ':memory:') db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
  const inTx = new AsyncLocalStorage();
  let queue = Promise.resolve();
  const ready = () => (inTx.getStore() ? undefined : queue);
  const q = (fn) => async (sql, ...a) => { await ready(); return fn(db.prepare(sql), a); };

  return {
    kind: 'sqlite',
    raw: db, // только для schema.sql, migrations.js и тестов структуры
    seq: 'rowid',
    limit: (n) => `LIMIT ${Math.trunc(n)}`,
    one: q((st, a) => st.get(...a)),
    all: q((st, a) => st.all(...a)),
    run: q((st, a) => ({ changes: Number(st.run(...a).changes) })),
    tx(fn) {
      if (inTx.getStore()) return fn(); // вложенный вызов — та же транзакция
      const p = queue.then(async () => {
        db.exec('BEGIN IMMEDIATE');
        try { const r = await inTx.run(true, fn); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
      });
      queue = p.catch(() => {});
      return p;
    },
    // Целая копия базы в файл на ходу, без остановки сервера (расписание — backup.js)
    backup: async (file) => { await ready(); db.prepare('VACUUM INTO ?').run(file); },
    close: async () => { await queue; db.close(); }
  };
}
