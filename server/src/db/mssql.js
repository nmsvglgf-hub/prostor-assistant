// Слой базы на Microsoft SQL Server (драйвер mssql). Интерфейс — как у db/sqlite.js: one, all, run → { changes }, tx, seq, limit.
// Плейсхолдеры «?» превращаются в @p1…@pN (внутри строк в кавычках не трогаются); тип параметра драйвер берёт по значению.
// BIGINT (время в мс, IDENTITY) драйвер отдаёт строкой — здесь он снова число, как в SQLite.
// tx(fn) — транзакция SERIALIZABLE (на ней держатся лист ожидания туров и блокировки входа). Все запросы внутри fn,
// в том числе из ctx.audit/ctx.notify, идут через объект транзакции (AsyncLocalStorage), а не через пул.
// Внутри fn запросы только последовательно (await), без Promise.all: у транзакции одно соединение.
// Жертва взаимоблокировки (ошибка 1205) повторяется заново до 3 раз: fn должна менять только базу.
import sql from 'mssql';
import { AsyncLocalStorage } from 'node:async_hooks';

const DEADLOCK = 1205;
const TRIES = 3;

export const placeholders = (text) => { let i = 0; return text.replace(/'(?:[^']|'')*'|\?/g, (m) => (m === '?' ? `@p${++i}` : m)); };

// config — как у mssql.ConnectionPool: { server, port, database, user, password, options: { encrypt, trustServerCertificate } }
export async function mssqlDb(config) {
  const pool = new sql.ConnectionPool(config);
  pool.on('error', (e) => console.error('MS SQL:', e.message)); // без слушателя ошибка пула роняет процесс
  await pool.connect();
  const inTx = new AsyncLocalStorage();

  async function query(text, args) {
    const req = (inTx.getStore() || pool).request();
    args.forEach((v, i) => req.input(`p${i + 1}`, v));
    const res = await req.query(placeholders(text));
    const rows = res.recordset || [];
    const big = Object.values(rows.columns || {}).filter((c) => c.type === sql.BigInt).map((c) => c.name);
    if (big.length) for (const r of rows) for (const c of big) if (r[c] !== null) r[c] = Number(r[c]);
    return { rows, changes: res.rowsAffected.reduce((a, b) => a + b, 0) };
  }

  async function tx(fn) {
    if (inTx.getStore()) return fn(); // вложенный вызов — та же транзакция
    for (let attempt = 1; ; attempt++) {
      const t = new sql.Transaction(pool);
      await t.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
      try {
        const r = await inTx.run(t, fn);
        await t.commit();
        return r;
      } catch (e) {
        await t.rollback().catch(() => {}); // сервер мог уже откатить сам (взаимоблокировка, XACT_ABORT)
        if (e.number !== DEADLOCK || attempt >= TRIES) throw e;
      }
    }
  }

  return {
    kind: 'mssql',
    seq: 'seq',
    limit: (n) => `OFFSET 0 ROWS FETCH NEXT ${Math.trunc(n)} ROWS ONLY`,
    one: async (text, ...a) => (await query(text, a)).rows[0],
    all: async (text, ...a) => (await query(text, a)).rows,
    run: async (text, ...a) => ({ changes: (await query(text, a)).changes }),
    tx,
    close: () => pool.close()
  };
}
