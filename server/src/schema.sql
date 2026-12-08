-- Ассистент по новостройкам — схема ядра. Выполняется при каждом запуске (IF NOT EXISTS).
-- Время везде — миллисекунды UTC; дни для отчётов — по Москве (UTC+3), см. mskDay в core.js.

-- Сотрудник. Почта и телефон зашифрованы (AES-256-GCM), поиск по почте — по слепому индексу. Пароль — только хеш scrypt.
-- Почта не меняется никогда: это и логин, и второй фактор входа (код на почту).
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email_idx TEXT NOT NULL UNIQUE,
  email_enc TEXT NOT NULL,
  phone_enc TEXT,
  name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'agent',
  is_owner INTEGER NOT NULL DEFAULT 0,      -- доступ к «Центру управления»
  blocked INTEGER NOT NULL DEFAULT 0,
  pass_hash TEXT NOT NULL,
  failed INTEGER NOT NULL DEFAULT 0,        -- неверных попыток подряд (пароль или код)
  lockouts INTEGER NOT NULL DEFAULT 0,      -- сколько раз блокировался: штраф растёт
  locked_until INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  last_login INTEGER,
  last_seen INTEGER
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,              -- храним sha256 токена, сам токен только в cookie
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_expires ON sessions(expires_at);

-- Одноразовые коды на почту: второй шаг входа (kind = login) и смена телефона (kind = phone, в payload — новый номер, зашифрован)
CREATE TABLE IF NOT EXISTS codes (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  payload TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL
);

-- Роли сотрудников. «Разработчик» (видит всё) — в catalog.js, здесь его нет. pinned — закреплена: удалить нельзя.
CREATE TABLE IF NOT EXISTS roles (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  pinned INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT 0
);

-- Какие разделы видит роль (галочки центра управления). Разработчик видит всё — его строк здесь нет.
CREATE TABLE IF NOT EXISTS role_modules (
  role TEXT NOT NULL,
  module TEXT NOT NULL,
  PRIMARY KEY (role, module)
);

-- Активность: открытия разделов и клики. Сырые события хранятся 90 дней (для «последних действий» и частых кликов),
-- сводка по дням — без срока: на ней строятся отчёты консоли.
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  module TEXT NOT NULL,
  action TEXT NOT NULL,                     -- open | click
  label TEXT NOT NULL DEFAULT '',
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS events_at ON events(at);
CREATE INDEX IF NOT EXISTS events_user ON events(user_id, at);

CREATE TABLE IF NOT EXISTS events_daily (
  day TEXT NOT NULL,                        -- ГГГГ-ММ-ДД по Москве
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  module TEXT NOT NULL,
  opens INTEGER NOT NULL DEFAULT 0,
  clicks INTEGER NOT NULL DEFAULT 0,
  last_at INTEGER NOT NULL,
  PRIMARY KEY (day, user_id, module)
);

-- Журнал действий в «Центре управления» и консоли: кто, что, кому.
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY,
  actor_id TEXT,
  action TEXT NOT NULL,
  target TEXT,
  detail TEXT,
  at INTEGER NOT NULL
);
