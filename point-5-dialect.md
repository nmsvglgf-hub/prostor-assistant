# Пункт 5. Диалект SQL — что сделано (ветка `mssql`)

Принцип: один и тот же код модулей работает на обеих базах. Где синтаксис расходится —
выбор по `ctx.mssql`, либо через помощники адаптера `ctx.seq` и `ctx.limit(n)`, либо запрос,
одинаковый для SQLite и MS SQL.

## Помощники адаптера (`server/src/db/`)

| Помощник | SQLite | MS SQL |
|---|---|---|
| `ctx.seq` — порядок записи | `rowid` | `seq` (столбец IDENTITY из `deploy/mssql/schema.sql`) |
| `ctx.limit(n)` | `LIMIT n` | `OFFSET 0 ROWS FETCH NEXT n ROWS ONLY` |
| `?` в запросах | как есть | `@p1, @p2…` (строковые литералы не трогаются) |
| `run()` → `{ changes }` | `changes` | `rowsAffected` |

## Замены по файлам

| Было (SQLite) | Стало | Где |
|---|---|---|
| `INSERT OR IGNORE` | `INSERT … SELECT ?,… WHERE NOT EXISTS (…)` — одинаково в обеих базах | modules/access.js (role_modules), modules/tours.js (tour_signups) |
| `INSERT OR REPLACE` | MS SQL: `MERGE … WITH (HOLDLOCK)` | modules/karta-edits.js (константа `SAVE`) |
| `ON CONFLICT … DO UPDATE` | MS SQL: `MERGE … WITH (HOLDLOCK)` | modules/auth.js (`BUMP`, login_locks), modules/activity.js (`DAILY`, events_daily), modules/dev-feeds.js (developer_feeds) |
| `RETURNING` | MS SQL: `OUTPUT inserted.…` | modules/auth.js (`BUMP` → failed, `LOCKOUT` → lockouts) |
| `LIMIT n` | `ctx.limit(n)` | modules/activity.js (20, 50), access.js (100), notifications.js (PAGE) |
| `… ORDER BY … LIMIT 1` | `SELECT MAX(tour_id)` | modules/tours.js (листы туров) |
| `rowid` | `ctx.seq` | core.js (roles), modules/fixations.js (`NEWEST`), tours.js (2), cabinet.js |
| `PRAGMA` | только для SQLite: `db/sqlite.js`, `migrations.js` | при MS SQL не выполняются |
| `schema.sql` / `migrate()` | только SQLite; для MS SQL — проверка `schema_version` = `MIGRATIONS.length`, иначе запуск отменяется | core.js |
| `\|\|` (склейка строк в SQL) | не найдено в SQL-строках модулей | — |

## Проверка через rg

```
rg -n "OR IGNORE|OR REPLACE|ON CONFLICT|LIMIT|RETURNING|rowid|PRAGMA" server/src
```

Остаются только:
- SQLite-ветки тернарников `ctx.mssql ? MERGE… : ON CONFLICT…` — auth.js, activity.js, dev-feeds.js, karta-edits.js;
- `migrations.js`, `schema.sql` — только SQLite;
- `db/sqlite.js` (`rowid`, `LIMIT`, `PRAGMA`), `db/for-tests.js` (сиды ролей из SQLite);
- комментарии («как INSERT OR IGNORE…»).

Все `||` в выдаче — JavaScript (`a || b`), не SQL.

## Не проверено

Запросы MS SQL проверены только чтением кода: живого MS SQL не было. Первый прогон —
`PA_TEST_MSSQL='…' npm run test:mssql` на отдельной тестовой базе (в имени должно быть `test`).
