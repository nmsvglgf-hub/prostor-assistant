-- Ассистент по новостройкам — схема для Microsoft SQL Server 2019+ (перенос с SQLite: server/src/schema.sql).
-- Соответствует SQLite-базе после всех 17 шагов server/src/migrations.js. Запуск:
--   sqlcmd -S <сервер> -U <логин> -d master -C -b -i create-db.sql   (создать базу, см. deploy/README.md)
--   sqlcmd -S <сервер> -U <логин> -d prostor_assistant -C -b -i schema.sql
--
-- Правила переноса (код ядра на них рассчитан — не менять без правки модулей):
--   * Время — BIGINT, миллисекунды UTC (как в SQLite). Дни отчётов — строка 'ГГГГ-ММ-ДД' по Москве.
--   * Флаги — INT 0/1, не BIT: драйвер вернул бы true/false, а код сравнивает с 1/0.
--   * Текст — NVARCHAR (кириллица). Ключи ограничены 450 символами (предел индекса SQL Server).
--   * *_enc — шифротекст AES-256-GCM в base64 от ключа PA_DATA_KEY; переносится как есть, тот же ключ обязателен.
--   * seq — замена SQLite rowid там, где код сортирует «по порядку вставки» (лист ожидания туров, роли, заявки).
--   * Сравнение строк — с учётом регистра (база создаётся с COLLATE Cyrillic_General_100_CS_AS), как в SQLite.

SET NOCOUNT ON;

-- Версия схемы вместо PRAGMA user_version: 17 = все шаги migrations.js уже учтены в этой схеме
CREATE TABLE schema_version (version INT NOT NULL);
INSERT INTO schema_version (version) VALUES (17);

-- Сотрудник. Почта и телефон зашифрованы, поиск по почте — по слепому индексу. Пароль — только хеш scrypt.
CREATE TABLE users (
  id            NVARCHAR(64)   NOT NULL PRIMARY KEY,
  email_idx     NVARCHAR(128)  NOT NULL UNIQUE,
  email_enc     NVARCHAR(MAX)  NOT NULL,
  phone_enc     NVARCHAR(MAX)  NULL,
  name          NVARCHAR(400)  NOT NULL DEFAULT N'',
  role          NVARCHAR(64)   NOT NULL DEFAULT N'agent',
  is_owner      INT            NOT NULL DEFAULT 0,
  blocked       INT            NOT NULL DEFAULT 0,
  pass_hash     NVARCHAR(512)  NOT NULL,
  must_change   INT            NOT NULL DEFAULT 0,
  created_at    BIGINT         NOT NULL,
  last_login    BIGINT         NULL,
  last_seen     BIGINT         NULL,
  notify_off    NVARCHAR(400)  NOT NULL DEFAULT N''
);

-- Блокировка за перебор по паре «сотрудник + адрес»
CREATE TABLE login_locks (
  user_id       NVARCHAR(64)   NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ip            NVARCHAR(64)   NOT NULL,
  failed        INT            NOT NULL DEFAULT 0,
  lockouts      INT            NOT NULL DEFAULT 0,
  locked_until  BIGINT         NOT NULL DEFAULT 0,
  at            BIGINT         NOT NULL,
  PRIMARY KEY (user_id, ip)
);

CREATE TABLE sessions (
  token_hash    NVARCHAR(128)  NOT NULL PRIMARY KEY,   -- sha256 токена; сам токен только в cookie
  user_id       NVARCHAR(64)   NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at    BIGINT         NOT NULL,
  view_as       NVARCHAR(64)   NULL
);
CREATE INDEX sessions_expires ON sessions(expires_at);

-- Одноразовые коды на почту (kind: login | phone)
CREATE TABLE codes (
  token_hash    NVARCHAR(128)  NOT NULL PRIMARY KEY,
  user_id       NVARCHAR(64)   NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind          NVARCHAR(32)   NOT NULL,
  code_hash     NVARCHAR(256)  NOT NULL,
  payload       NVARCHAR(MAX)  NULL,
  attempts      INT            NOT NULL DEFAULT 0,
  expires_at    BIGINT         NOT NULL
);

-- Роли. «Разработчик» — только в app/core/catalog.js, в базе его нет. ORDER BY created_at, seq
CREATE TABLE roles (
  id            NVARCHAR(64)   NOT NULL PRIMARY KEY,
  title         NVARCHAR(200)  NOT NULL,
  pinned        INT            NOT NULL DEFAULT 0,
  created_at    BIGINT         NOT NULL DEFAULT 0,
  seq           BIGINT         IDENTITY(1,1) NOT NULL
);

-- Какие разделы видит роль (галочки центра управления)
CREATE TABLE role_modules (
  role          NVARCHAR(64)   NOT NULL,
  module        NVARCHAR(64)   NOT NULL,
  PRIMARY KEY (role, module)
);

-- Сырые события активности (90 дней)
CREATE TABLE events (
  id            BIGINT         IDENTITY(1,1) NOT NULL PRIMARY KEY,
  user_id       NVARCHAR(64)   NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  module        NVARCHAR(64)   NOT NULL,
  action        NVARCHAR(16)   NOT NULL,               -- open | click
  label         NVARCHAR(400)  NOT NULL DEFAULT N'',   -- код режет до 80 символов
  at            BIGINT         NOT NULL
);
CREATE INDEX events_at ON events(at);
CREATE INDEX events_user ON events(user_id, at);

-- Сводка активности по дням (без срока)
CREATE TABLE events_daily (
  day           CHAR(10)       NOT NULL,               -- ГГГГ-ММ-ДД по Москве
  user_id       NVARCHAR(64)   NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  module        NVARCHAR(64)   NOT NULL,
  opens         INT            NOT NULL DEFAULT 0,
  clicks        INT            NOT NULL DEFAULT 0,
  last_at       BIGINT         NOT NULL,
  PRIMARY KEY (day, user_id, module)
);

-- Журнал действий центра управления и консоли
CREATE TABLE audit (
  id            BIGINT         IDENTITY(1,1) NOT NULL PRIMARY KEY,
  actor_id      NVARCHAR(64)   NULL,
  action        NVARCHAR(64)   NOT NULL,
  target        NVARCHAR(MAX)  NULL,
  detail        NVARCHAR(MAX)  NULL,
  at            BIGINT         NOT NULL
);

-- Брокер-туры. Отменённый тур не удаляется
CREATE TABLE tours (
  id             NVARCHAR(64)  NOT NULL PRIMARY KEY,
  date           NVARCHAR(10)  NOT NULL,               -- ГГГГ-ММ-ДД; '' — без даты
  time           NVARCHAR(5)   NOT NULL DEFAULT N'',
  project        NVARCHAR(MAX) NOT NULL,
  developer      NVARCHAR(MAX) NOT NULL DEFAULT N'',
  address        NVARCHAR(MAX) NOT NULL DEFAULT N'',
  notes          NVARCHAR(MAX) NOT NULL DEFAULT N'',
  seats          INT           NOT NULL,
  responsible    NVARCHAR(MAX) NOT NULL DEFAULT N'',
  status         NVARCHAR(16)  NOT NULL DEFAULT N'open', -- open | cancelled
  stage          NVARCHAR(16)  NOT NULL DEFAULT N'',     -- '' | tbd | agreed | done
  sheet_key      NVARCHAR(450) NULL,                     -- строка Google-таблицы «дата|ЖК»
  zks            NVARCHAR(400) NOT NULL DEFAULT N'',     -- номера ЖК карты через запятую
  responsible_id NVARCHAR(64)  NULL,
  created_by     NVARCHAR(64)  NULL,
  created_at     BIGINT        NOT NULL,
  updated_at     BIGINT        NOT NULL
);
CREATE INDEX tours_date ON tours(date);
CREATE INDEX tours_sheet ON tours(sheet_key);

-- Запись на тур. Кто едет — первые seats по (at, seq): seq обязателен в ORDER BY вместо rowid
CREATE TABLE tour_signups (
  tour_id       NVARCHAR(64)   NOT NULL REFERENCES tours(id) ON DELETE CASCADE,
  user_id       NVARCHAR(64)   NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  at            BIGINT         NOT NULL,
  attended      INT            NULL,                   -- NULL / 1 был / 0 не приехал
  seq           BIGINT         IDENTITY(1,1) NOT NULL,
  PRIMARY KEY (tour_id, user_id)
);
CREATE INDEX tour_signups_user ON tour_signups(user_id);

-- Архив участников с листов туров Google-таблицы
CREATE TABLE tour_people (
  tour_id       NVARCHAR(64)   NOT NULL REFERENCES tours(id) ON DELETE CASCADE,
  sheet         NVARCHAR(64)   NOT NULL,               -- gid листа
  n             INT            NOT NULL,
  name          NVARCHAR(400)  NOT NULL,
  phone_enc     NVARCHAR(MAX)  NULL,
  office        NVARCHAR(400)  NOT NULL DEFAULT N'',
  added_by      NVARCHAR(400)  NOT NULL DEFAULT N'',
  tg            INT            NULL,
  came          INT            NULL,
  note          NVARCHAR(MAX)  NOT NULL DEFAULT N'',
  PRIMARY KEY (sheet, n)
);
CREATE INDEX tour_people_tour ON tour_people(tour_id);

-- Подборки карты для клиента: ссылка без входа, 90 дней
CREATE TABLE presentations (
  id            NVARCHAR(64)   NOT NULL PRIMARY KEY,
  data          NVARCHAR(MAX)  NOT NULL,               -- JSON
  created_by    NVARCHAR(64)   NULL,
  created_at    BIGINT         NOT NULL,
  expires_at    BIGINT         NOT NULL
);
CREATE INDEX presentations_exp ON presentations(expires_at);
CREATE INDEX presentations_author ON presentations(created_by, created_at);

-- Фиды от застройщиков
CREATE TABLE developer_feeds (
  developer     NVARCHAR(450)  NOT NULL PRIMARY KEY,
  url           NVARCHAR(MAX)  NOT NULL,
  updated_by    NVARCHAR(64)   NULL,
  updated_at    BIGINT         NOT NULL,
  synced_at     BIGINT         NULL,
  ok            INT            NULL,
  error         NVARCHAR(MAX)  NULL,
  zk            NVARCHAR(MAX)  NULL,                   -- JSON
  flats         INT            NULL,
  unmatched     NVARCHAR(MAX)  NULL                    -- JSON
);

-- Наши правки карточек ЖК карты
CREATE TABLE karta_edits (
  zk            INT            NOT NULL PRIMARY KEY,
  data          NVARCHAR(MAX)  NOT NULL,               -- JSON
  updated_by    NVARCHAR(64)   NULL,
  updated_at    BIGINT         NOT NULL
);

-- Фиксация клиентов. Заявки не удаляются. ORDER BY created_at DESC, seq DESC
CREATE TABLE fixations (
  id            NVARCHAR(64)   NOT NULL PRIMARY KEY,
  agent_id      NVARCHAR(64)   NOT NULL REFERENCES users(id),
  client_enc    NVARCHAR(MAX)  NOT NULL,
  phone_enc     NVARCHAR(MAX)  NOT NULL,
  phone_idx     NVARCHAR(128)  NULL,
  developer     NVARCHAR(450)  NOT NULL,
  zk            NVARCHAR(450)  NOT NULL,
  kind          NVARCHAR(200)  NOT NULL DEFAULT N'',
  budget        NVARCHAR(200)  NOT NULL DEFAULT N'',
  notes_enc     NVARCHAR(MAX)  NULL,
  status        NVARCHAR(16)   NOT NULL DEFAULT N'new', -- new | work | unique | not_unique | extend | dispute
  until         NVARCHAR(10)   NULL,                    -- ГГГГ-ММ-ДД
  answer_enc    NVARCHAR(MAX)  NULL,
  file_enc      NVARCHAR(MAX)  NULL,                    -- зашифрованный JSON с файлом в base64 (до мегабайт)
  file_name_enc NVARCHAR(MAX)  NULL,
  source        NVARCHAR(16)   NOT NULL DEFAULT N'manual',
  fixer_id      NVARCHAR(64)   NULL REFERENCES users(id),
  created_at    BIGINT         NOT NULL,
  answered_at   BIGINT         NULL,
  request_enc   NVARCHAR(MAX)  NULL,
  stage         NVARCHAR(16)   NOT NULL DEFAULT N'',    -- show | booking | contract | registered | paid | lost
  reminded      INT            NOT NULL DEFAULT 0,
  seq           BIGINT         IDENTITY(1,1) NOT NULL
);
CREATE INDEX fixations_agent ON fixations(agent_id, created_at);
CREATE INDEX fixations_created ON fixations(created_at);
CREATE INDEX fixations_phone ON fixations(phone_idx);

-- Личные уведомления (90 дней)
CREATE TABLE notifications (
  id            BIGINT         IDENTITY(1,1) NOT NULL PRIMARY KEY,
  user_id       NVARCHAR(64)   NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind          NVARCHAR(32)   NOT NULL,
  title_enc     NVARCHAR(MAX)  NOT NULL,
  body_enc      NVARCHAR(MAX)  NULL,
  link          NVARCHAR(200)  NOT NULL DEFAULT N'',
  created_at    BIGINT         NOT NULL,
  read_at       BIGINT         NULL
);
CREATE INDEX notifications_user ON notifications(user_id, created_at);

-- Свой топ ЖК по КВ
CREATE TABLE kv_top (
  zk            INT            NOT NULL PRIMARY KEY,
  pos           INT            NOT NULL,
  updated_by    NVARCHAR(64)   NULL,
  updated_at    BIGINT         NOT NULL
);
