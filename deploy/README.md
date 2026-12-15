# Миграция на свои серверы: Linux (фронт + Node) и Microsoft SQL Server (база)

Маршрут для исполнителя (человек или ИИ-агент). Перед работой прочитать `AGENTS.md` и `docs/ARCHITECTURE.md`.
Карта страниц и их API — [pages.html](pages.html). Схема базы — [mssql/schema.sql](mssql/schema.sql),
перенос данных — [mssql/export-sqlite.mjs](mssql/export-sqlite.mjs) (сверка схемы с кодом — `server/test/mssql-export.test.js`).

## Что переезжает

```
Сейчас (Mac):   браузер → node server/src/main.js :8790 → SQLite server/.data/assistant.db
Цель:           браузер → nginx :443 (Linux) → node :8790 (Linux) → MS SQL :1433 (отдельный сервер)
```

Node раздаёт и страницы (`app/`), и API (`/api/*`) — это одно приложение, его нельзя делить на «статику в nginx» и «бэк»:
сервер сам проверяет, кому отдавать данные карты и сборки. Nginx — только HTTPS и прокси.

Миграция идёт **в два этапа**, чтобы сайт заработал на своих серверах до переписывания слоя базы:

| Этап | Что | Правки кода | Риск |
|---|---|---|---|
| A | Linux + nginx + Node, база пока SQLite на Linux | нет | низкий |
| B | Слой базы → MS SQL, перенос данных, переключение | сделаны в ветке `mssql` (B3) | средний |

## 1. Пакеты на Linux-машину

Проверено для Ubuntu 24.04 LTS / Debian 12. Для RHEL/Astra/РЕД ОС — те же пакеты из их репозиториев (`dnf`), Microsoft-репозиторий — `packages.microsoft.com/rhel/9`.

```bash
sudo apt update && sudo apt install -y ca-certificates curl gnupg git rsync nginx certbot python3-certbot-nginx sqlite3 ufw chrony
```

| Пакет | Зачем |
|---|---|
| **Node.js 26 LTS** (минимум 22.13) — из NodeSource | сервер приложения; нужны встроенные `node:sqlite`, `process.loadEnvFile`. Локально проверено на 26.13 |
| nginx | HTTPS и обратный прокси, конфиг — [nginx.conf](nginx.conf) |
| certbot, python3-certbot-nginx | сертификат Let's Encrypt (не нужен, если сертификат выдаёт компания) |
| git | получить код из корпоративного git |
| rsync | перенести данные вне git (база, ключ, файлы карты) |
| sqlite3 | этап A и выгрузка на этапе B: проверка базы, `.backup` |
| **mssql-tools18 + unixodbc-dev** | `sqlcmd`/`bcp`: создать схему и залить данные в MS SQL (этап B) |
| ufw | открыть только 22, 80, 443 |
| chrony | точное время: сессии, коды и блокировки считаются по часам сервера |

```bash
# Node.js 26 LTS
curl -fsSL https://deb.nodesource.com/setup_26.x | sudo -E bash - && sudo apt install -y nodejs
# sqlcmd / bcp (Ubuntu 24.04; для Debian 12 — путь /debian/12/prod)
curl -fsSL https://packages.microsoft.com/keys/microsoft.asc | sudo gpg --dearmor -o /usr/share/keyrings/microsoft-prod.gpg
echo "deb [signed-by=/usr/share/keyrings/microsoft-prod.gpg] https://packages.microsoft.com/ubuntu/24.04/prod noble main" | sudo tee /etc/apt/sources.list.d/mssql-release.list
sudo apt update && sudo ACCEPT_EULA=Y apt install -y mssql-tools18 unixodbc-dev
echo 'export PATH="$PATH:/opt/mssql-tools18/bin"' | sudo tee /etc/profile.d/mssql-tools.sh
```

Единственная npm-зависимость — драйвер **`mssql`** (на основе `tedious`, чистый JavaScript, ODBC не нужен; согласован владельцем).
Ставится из `package-lock.json` после каждого обновления кода: `cd /opt/prostor-assistant && sudo -u prostor npm ci --omit=dev`.
Без `PA_MSSQL_SERVER` драйвер не загружается — на SQLite сервер работает и без `node_modules`.

**Исходящий доступ с Linux-машины** (сервер сам ходит за данными):

| Адрес | Что |
|---|---|
| docs.google.com | план и листы брокер-туров, дежурства, менеджеры застройщиков, КВ |
| erzrf.ru | рейтинг застройщиков (раз в сутки) |
| nmsvglgf-hub.github.io, yushkaaa1818-max.github.io | дашборд консультаций; запасной источник фидов карты |
| cdn.brusnika.ru, moskva.brusnika.ru | фото ЖК (`karta-photos.js`) |
| адреса фидов застройщиков | из центра управления, любые HTTPS |
| SMTP (порт 465) | письма с паролями |
| MS SQL сервер, порт 1433 | база (этап B) |

Браузеры сотрудников сами берут подложку карты с `tiles.openfreemap.org` и шрифт Manrope с `fonts.googleapis.com` / `fonts.gstatic.com` —
в закрытом контуре их нужно разрешить или перенести на свой сервер (`STYLE` в `app/modules/karta/basemap.js`, ссылка на шрифт в `app/index.html`).

## 2. Код: корпоративный git

Полная выгрузка репозитория со всей историей и ветками — файл `git bundle` (делается на Mac):

```bash
git -C ~/Desktop/prostor-assistant bundle create ~/Desktop/prostor-assistant.bundle --all
```

На любой машине с доступом к корпоративному git:

```bash
git clone --mirror prostor-assistant.bundle prostor-assistant.git
git -C prostor-assistant.git push --mirror <адрес-корпоративного-репозитория>
```

В git **нет** (и не должно быть): `server/.env`, `server/.data/` (база, ключ, срезы ЕРЗ, копии), файлы карты
`app/modules/karta/{feeds,gal,img,media}` (~1 ГБ). Их переносят отдельно (A3).

## Этап A. Linux + SQLite

A1. Пользователь и код:
```bash
sudo useradd --system --create-home --home-dir /opt/prostor-assistant prostor
sudo -u prostor git clone <адрес-корпоративного-репозитория> /opt/prostor-assistant
sudo mkdir -p /var/backups/prostor && sudo chown prostor: /var/backups/prostor
```

A2. Настройки: `server/.env` по образцу `server/.env.example`, `chmod 600`, владелец `prostor`. Обязательно для продакшена:
`PA_DATA_KEY` (см. A3), `PA_CORP_DOMAINS`, `PA_SMTP_HOST` (+ `PA_SMTP_USER/PASS/PORT`, `PA_MAIL_FROM`), `PA_APP_URL=https://<домен>`,
`PA_TRUST_PROXY=1`, `PA_BACKUP_DIR=/var/backups/prostor` (лучше другой диск). По желанию: `PA_CONSULT_PASS`, `PA_EMAIL_CODES`, `PA_ERZ_SYNC=0`.

A3. Данные вне git — с Mac, при **остановленном** сервере на 8790 (иначе копия базы может быть рваной):
```bash
# база + срезы ЕРЗ (ключ dev.key передаётся НЕ так — см. ниже)
rsync -a --exclude dev.key --exclude backups ~/Desktop/prostor-assistant/server/.data/ prostor@<linux>:/opt/prostor-assistant/server/.data/
# файлы карты (~1 ГБ); можно не копировать, а собрать на сервере: node server/src/karta-sync.js && node server/src/karta-photos.js
rsync -a ~/Desktop/prostor-assistant/app/modules/karta/{feeds,gal,img,media} prostor@<linux>:/opt/prostor-assistant/app/modules/karta/
```
**Ключ шифрования.** Почта и телефоны сотрудников, данные клиентов в фиксации зашифрованы ключом. Если сервер на Mac работал без `PA_DATA_KEY`,
ключ лежит в `server/.data/dev.key`. Его содержимое — это значение `PA_DATA_KEY` в `server/.env` на Linux.
Передавать вручную по защищённому каналу, не через git, чат или почту. Без этого ключа перенесённые данные не расшифруются.

A4. Служба и прокси:
```bash
sudo cp /opt/prostor-assistant/deploy/prostor-assistant.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now prostor-assistant
sudo cp /opt/prostor-assistant/deploy/nginx.conf /etc/nginx/sites-available/prostor-assistant   # поправить домен и сертификат
sudo ln -s /etc/nginx/sites-available/prostor-assistant /etc/nginx/sites-enabled/ && sudo nginx -t && sudo systemctl reload nginx
sudo ufw allow OpenSSH && sudo ufw allow 'Nginx Full' && sudo ufw enable
```
Порт 8790 наружу не открывать: Node слушает его только для nginx.

A5. Обновление фидов карты по расписанию (раз в сутки, ночью), `crontab -u prostor -e`:
```
30 4 * * * cd /opt/prostor-assistant && /usr/bin/node server/src/karta-sync.js && /usr/bin/node server/src/karta-photos.js
```

A6. Проверка этапа A — см. раздел «Проверка». Владелец центра управления уже есть в перенесённой базе;
на пустой базе: `sudo -u prostor node server/src/admin.js owner почта@домен "Имя"`.

## Этап B. MS SQL Server

### B1. База на MS SQL (делает администратор SQL)

SQL Server 2019 или новее. Регистр в сравнении строк учитывается, как в SQLite:

```sql
CREATE DATABASE prostor_assistant COLLATE Cyrillic_General_100_CS_AS;
GO
CREATE LOGIN prostor_app WITH PASSWORD = '<пароль>', CHECK_POLICY = ON;
GO
USE prostor_assistant;
CREATE USER prostor_app FOR LOGIN prostor_app;
ALTER ROLE db_datareader ADD MEMBER prostor_app;
ALTER ROLE db_datawriter ADD MEMBER prostor_app;
GO
```
Схему создаёт администратор (у приложения нет прав DDL):
```bash
sqlcmd -S <сервер> -U <админ> -d prostor_assistant -C -b -f 65001 -i deploy/mssql/schema.sql
```
Подключение — по TLS (`Encrypt=true`); `-C` / `trustServerCertificate` — только для внутреннего самоподписанного сертификата.
Порт 1433 открыть только для Linux-машины. Копии базы — средствами SQL Server (план обслуживания: полная копия раз в сутки,
журнал — по политике компании). Встроенные копии `backup.js` на этапе B отключаются (они копируют файл SQLite).

### B2. Таблицы

18 таблиц + `schema_version`, полное описание с комментариями — в [mssql/schema.sql](mssql/schema.sql).

| Таблица | Ключ | Что хранит |
|---|---|---|
| users | id | сотрудники; почта/телефон зашифрованы, `email_idx` — слепой индекс, пароль — scrypt |
| login_locks | user_id + ip | блокировка за перебор |
| sessions | token_hash | сессии (12 ч) |
| codes | token_hash | одноразовые коды на почту |
| roles | id (+ seq) | роли сотрудников |
| role_modules | role + module | какие разделы видит роль |
| events | id IDENTITY | сырые клики (90 дней) |
| events_daily | day + user_id + module | сводка активности по дням |
| audit | id IDENTITY | журнал действий |
| tours | id | брокер-туры |
| tour_signups | tour_id + user_id (+ seq) | запись на тур; порядок записи = лист ожидания |
| tour_people | sheet + n | архив участников из Google-листов |
| presentations | id | подборки карты для клиента (90 дней) |
| developer_feeds | developer | ссылки на фиды застройщиков |
| karta_edits | zk | правки карточек ЖК |
| fixations | id (+ seq) | заявки на фиксацию клиентов, данные клиента зашифрованы |
| notifications | id IDENTITY | личные уведомления (90 дней) |
| kv_top | zk | свой топ ЖК по КВ |

Типы: время — `BIGINT` (мс UTC), флаги — `INT` 0/1, текст — `NVARCHAR`, шифротексты и JSON — `NVARCHAR(MAX)`.
`seq` заменяет SQLite `rowid` там, где код сортирует по порядку вставки.

### B3. Код: слой базы под MS SQL — сделано

Итог (ветка `mssql`): слой `server/src/db/` (`sqlite.js`, `mssql.js`), выбор по `PA_MSSQL_SERVER` в `env.js`, ядро и модули асинхронные,
SQL общий для обоих движков (правила — `docs/ARCHITECTURE.md`, «Два движка»), `backup.js` при MS SQL не запускается.
Ниже — исходный план, по нему сделано.

Было: ядро синхронное: `ctx.one/all/run/tx` в `server/src/core.js` вызывают `node:sqlite`. Драйверы MS SQL асинхронные,
поэтому правка затрагивает ядро и все модули, которые ходят в базу. Порядок:

1. **Адаптер.** `server/src/db/` — два исполнения одного асинхронного интерфейса `{ one, all, run, tx }`: `sqlite.js` (для тестов,
   оборачивает `node:sqlite`) и `mssql.js` (пул `mssql`, плейсхолдеры `?` → `@p1…@pN`, `run` возвращает `{ changes }` из `rowsAffected`).
   `tx(fn)` в MS SQL — `Transaction` с уровнем `SERIALIZABLE`: на нём держатся лимит мест в туре и блокировки входа.
   Внутри `tx` все запросы — через объект транзакции, не через пул.
2. **env.js.** Вместо `DatabaseSync` — адаптер по переменным `PA_MSSQL_SERVER`, `PA_MSSQL_DB`, `PA_MSSQL_USER`, `PA_MSSQL_PASS`,
   `PA_MSSQL_TRUST_CERT` (добавить в `.env.example` и комментарий `env.js`). Без `PA_MSSQL_SERVER` — SQLite, как сейчас (разработка, тесты).
3. **core.js.** `ctx.one/all/run/tx` → `async`; `schema.sql`/`migrate()` выполняются только для SQLite, для MS SQL — проверка
   `SELECT version FROM schema_version` = `MIGRATIONS.length`, иначе отказ запуска. Новые миграции дальше пишутся в двух вариантах.
4. **Модули.** Добавить `await` во всех вызовах `one/all/run/tx` и в цепочке выше (методы `api` → `async`; `http.js` уже ждёт `r.run`,
   но `r.user()` → `await r.user()`). Найти места: `rg -n "\b(one|all|run|tx)\(" server/src`.
5. **Диалект SQL** — найдено в коде на момент выгрузки:

| SQLite | MS SQL | Где |
|---|---|---|
| `INSERT OR IGNORE` | `IF NOT EXISTS (…) INSERT` или `MERGE … WHEN NOT MATCHED` | modules/tours.js, modules/access.js, migrations.js |
| `INSERT OR REPLACE` | `MERGE` | modules/karta-edits.js |
| `ON CONFLICT (…) DO UPDATE` | `MERGE … WITH (HOLDLOCK)` | modules/auth.js (login_locks), modules/activity.js (events_daily), modules/dev-feeds.js |
| `LIMIT n` | `SELECT TOP (n)` или `OFFSET 0 ROWS FETCH NEXT n ROWS ONLY` | modules/activity.js, access.js, notifications.js, tours.js |
| `RETURNING …` | `OUTPUT inserted.…` / `deleted.…` | modules/auth.js (2 места) |
| `rowid` | `seq` | core.js (roles), modules/fixations.js (3), tours.js (3), cabinet.js |
| `PRAGMA …` | не нужен | migrations.js, env.js |
| `x != ''`, `COUNT(*)`, `GROUP BY` | без изменений | — |

   После правок — `rg -n "OR IGNORE|OR REPLACE|ON CONFLICT|LIMIT|RETURNING|rowid|PRAGMA|\|\|" server/src` (в SQL-строках `||` — склейка, в T-SQL `+`).
6. **backup.js** — не запускать при MS SQL (копии делает SQL Server).
7. **Тесты.** `node --test server/` идёт на адаптере SQLite и обязан проходить целиком. Плюс один интеграционный прогон тех же тестов
   на тестовой базе MS SQL, прежде чем переключать рабочий сервер. Отдельная база с «test» в имени, та же схема, логин с правом
   читать и писать (тесты очищают все таблицы перед каждым ядром):
   ```bash
   sqlcmd -S <сервер> -U <админ> -d prostor_test -C -b -f 65001 -i deploy/mssql/schema.sql
   PA_TEST_MSSQL='Server=<сервер>,1433;Database=prostor_test;User Id=<логин>;Password=<пароль>;Encrypt=true;TrustServerCertificate=true' \
     npm run test:mssql      # = node --test --test-concurrency=1 server/
   ```
8. Обновить `docs/ARCHITECTURE.md` (раздел «База»), `docs/MODULES.md` и `README.md`.

### B4. Перенос данных и переключение

1. Остановить приложение: `sudo systemctl stop prostor-assistant` (окно простоя — минуты).
2. Сделать копию SQLite: `sqlite3 server/.data/assistant.db ".backup /var/backups/prostor/before-mssql.db"`.
3. Выгрузить и залить:
   ```bash
   node deploy/mssql/export-sqlite.mjs server/.data/assistant.db > /tmp/data.sql 2> /tmp/counts.txt
   sqlcmd -S <сервер> -U <админ> -d prostor_assistant -C -b -f 65001 -i /tmp/data.sql
   ```
   Всё идёт одной транзакцией: при ошибке ничего не записано. В конце `sqlcmd` печатает число строк по таблицам — сравнить с `/tmp/counts.txt`.
   Затем удалить `/tmp/data.sql` (в нём шифротексты и хеши паролей).
4. `npm ci --omit=dev`. В `server/.env` прописать `PA_MSSQL_SERVER`, `PA_MSSQL_DB`, `PA_MSSQL_USER`, `PA_MSSQL_PASS`, `PA_MSSQL_TRUST_CERT=1`
   (самоподписанный сертификат) и `PA_DATA_KEY` — **тот же**. Запустить службу, пройти «Проверку». Схема другой версии —
   служба не стартует, в журнале «Схема MS SQL версии N, код ждёт M».
5. Откат: убрать `PA_MSSQL_SERVER` из `.env` и перезапустить — приложение вернётся на SQLite-копию (изменения после переключения в ней не окажутся).

## Миграции

Структуру SQLite сервер доводит сам (`migrations.js`), у MS SQL её меняет администратор: у приложения нет прав DDL.
Новое изменение базы пишется в двух вариантах одним коммитом:
1. SQLite — `server/src/schema.sql` + шаг в конец `MIGRATIONS` (`server/src/migrations.js`);
2. MS SQL — то же в `deploy/mssql/schema.sql` (с новым числом в `INSERT INTO schema_version`) и файл `deploy/mssql/migrate-<номер>.sql`:
   изменение для существующей базы и последней строкой `UPDATE schema_version SET version = <номер>;`.

Выкладка: `sqlcmd … -i deploy/mssql/migrate-<номер>.sql` → обновить код → перезапустить службу. Сервер сверяет `schema_version`
с числом шагов `MIGRATIONS` и со старой схемой не запускается.

## Проверка (после каждого этапа)

- `node --test server/` на Linux — все тесты проходят.
- `systemctl status prostor-assistant`, `journalctl -u prostor-assistant -n 100` — без ошибок синхронизаций (туры, дежурства, ЕРЗ, фиды).
- `curl -I https://<домен>/` → 200; `curl https://<домен>/api/me` → 401 без входа.
- Войти владельцем, пройти каждую страницу из [pages.html](pages.html): данные на месте, телефоны и почты сотрудников читаются
  (значит, ключ верный), запись на тур, заявка на фиксацию с файлом, уведомления, карта с фото.
- Войти агентом: недоступные разделы не открываются, в том числе по прямому адресу.
- Письмо с паролем доходит (новый сотрудник через консоль разработчика).

## Что передать исполнителю отдельно (не в git)

- адрес корпоративного git и доступ к нему; адрес и доступ к Linux-машине;
- значения для `server/.env`: SMTP-ящик и пароль приложения, `PA_CONSULT_PASS`, домен;
- ключ `PA_DATA_KEY` (содержимое `server/.data/dev.key`, если ключ не задавался отдельно);
- сервер, имя базы, логин и пароль MS SQL (этап B).
