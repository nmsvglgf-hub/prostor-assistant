// Перенос данных SQLite → MS SQL без зависимостей: читает assistant.db и печатает T-SQL с INSERT для deploy/mssql/schema.sql.
//   node deploy/mssql/export-sqlite.mjs server/.data/assistant.db > data.sql
//   sqlcmd -S <сервер> -U <логин> -d prostor_assistant -C -b -f 65001 -i data.sql
// Шифротексты (*_enc) переносятся как есть: на новом сервере нужен тот же PA_DATA_KEY.
// Все строки идут одной транзакцией: при ошибке sqlcmd -b выходит, незавершённая транзакция откатывается.
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

// Порядок — родители раньше детей (внешние ключи). identity — столбец IDENTITY в MS SQL;
// rowid — у таблицы seq берётся из SQLite rowid, чтобы сохранить порядок записи (лист ожидания туров).
export const TABLES = [
  { name: 'users' }, { name: 'roles', identity: 'seq', rowid: true }, { name: 'role_modules' },
  { name: 'login_locks' }, { name: 'sessions' }, { name: 'codes' },
  { name: 'events', identity: 'id' }, { name: 'events_daily' }, { name: 'audit', identity: 'id' },
  { name: 'tours' }, { name: 'tour_signups', identity: 'seq', rowid: true }, { name: 'tour_people' },
  { name: 'presentations' }, { name: 'developer_feeds' }, { name: 'karta_edits' },
  { name: 'fixations', identity: 'seq', rowid: true }, { name: 'notifications', identity: 'id' }, { name: 'kv_top' }
];
const BATCH = 500; // в одном VALUES SQL Server принимает до 1000 строк

const lit = (v) => v === null || v === undefined ? 'NULL'
  : typeof v === 'number' || typeof v === 'bigint' ? String(v)
  : v instanceof Uint8Array ? '0x' + Buffer.from(v).toString('hex')
  : "N'" + String(v).replaceAll("'", "''") + "'";

export function exportSql(db) {
  const out = ['SET NOCOUNT ON;', 'SET XACT_ABORT ON;', 'BEGIN TRANSACTION;', 'GO'];
  const counts = {};
  for (const t of TABLES) {
    const rows = db.prepare(`SELECT ${t.rowid ? 'rowid AS seq, ' : ''}* FROM ${t.name}`).all();
    counts[t.name] = rows.length;
    if (!rows.length) continue;
    const cols = Object.keys(rows[0]);
    if (t.identity) out.push(`SET IDENTITY_INSERT ${t.name} ON;`);
    for (let i = 0; i < rows.length; i += BATCH) {
      const values = rows.slice(i, i + BATCH).map((r) => '(' + cols.map((c) => lit(r[c])).join(', ') + ')');
      out.push(`INSERT INTO ${t.name} (${cols.map((c) => `[${c}]`).join(', ')}) VALUES\n${values.join(',\n')};`, 'GO');
    }
    if (t.identity) out.push(`SET IDENTITY_INSERT ${t.name} OFF;`, 'GO');
  }
  out.push('COMMIT;', 'GO');
  // Сверка после загрузки: sqlcmd напечатает число строк в каждой таблице — должно совпасть с выводом этой команды в stderr
  out.push(TABLES.map((t) => `SELECT '${t.name}' AS tbl, COUNT(*) AS n FROM ${t.name}`).join('\nUNION ALL\n') + ';', 'GO');
  return { sql: out.join('\n') + '\n', counts };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = process.argv[2];
  if (!file) { console.error('Укажите файл базы: node deploy/mssql/export-sqlite.mjs server/.data/assistant.db > data.sql'); process.exit(1); }
  const db = new DatabaseSync(file, { readOnly: true });
  const { sql, counts } = exportSql(db);
  process.stdout.write(sql);
  for (const [t, n] of Object.entries(counts)) console.error(`${t}\t${n}`);
}
