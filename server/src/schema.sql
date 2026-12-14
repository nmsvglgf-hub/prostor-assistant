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
  must_change INTEGER NOT NULL DEFAULT 0,   -- пароль выдан системой или разработчиком: при входе попросить сменить
  created_at INTEGER NOT NULL,
  last_login INTEGER,
  last_seen INTEGER,
  notify_off TEXT NOT NULL DEFAULT ''       -- выключенные виды уведомлений через запятую (fixation, tours)
);

-- Блокировка за перебор — по паре «сотрудник + адрес»: чужой перебор с другого адреса не запирает сотрудника.
CREATE TABLE IF NOT EXISTS login_locks (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ip TEXT NOT NULL,
  failed INTEGER NOT NULL DEFAULT 0,        -- неверных попыток подряд (пароль или код)
  lockouts INTEGER NOT NULL DEFAULT 0,      -- сколько раз блокировался: штраф растёт
  locked_until INTEGER NOT NULL DEFAULT 0,
  at INTEGER NOT NULL,                      -- последняя неверная попытка: старые записи убирает уборка
  PRIMARY KEY (user_id, ip)
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,              -- храним sha256 токена, сам токен только в cookie
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  view_as TEXT                              -- разработчик смотрит платформу глазами этой роли (NULL — своими)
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

-- Брокер-туры: создают АУП, консультант, разработчик (TOUR_MANAGERS в modules/tours.js). Отменённый тур не удаляется — остаётся в истории.
CREATE TABLE IF NOT EXISTS tours (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,                       -- ГГГГ-ММ-ДД по Москве; '' — без даты («в проработке»)
  time TEXT NOT NULL DEFAULT '',            -- ЧЧ:ММ сбора
  project TEXT NOT NULL,                    -- ЖК (через « + », если несколько)
  developer TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  seats INTEGER NOT NULL,                   -- лимит агентов; 0 — не задан
  responsible TEXT NOT NULL DEFAULT '',     -- кто едет от «Простора»
  status TEXT NOT NULL DEFAULT 'open',      -- open | cancelled
  stage TEXT NOT NULL DEFAULT '',           -- статус плана: '' | tbd (уточняем) | agreed (согласован) | done (состоялся)
  sheet_key TEXT,                           -- строка Google-таблицы «дата|ЖК», из которой тур пришёл: повторная синхронизация его не дублирует
  zks TEXT NOT NULL DEFAULT '',             -- ЖК карты новостроек через запятую (it.i в karta.json): за одну поездку бывает 2–3 ЖК
  responsible_id TEXT,                      -- ответственный — сотрудник (TOUR_RESPONSIBLE в modules/tours.js); responsible — его имя или текст из плана
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS tours_date ON tours(date);
CREATE INDEX IF NOT EXISTS tours_sheet ON tours(sheet_key); -- синхронизация плана ищет тур по строке таблицы

-- Запись агента на тур: одна на пару (тур, сотрудник) — дубль невозможен на уровне базы.
-- Кто едет, а кто в листе ожидания, не хранится: первые seats по времени записи едут, остальные ждут.
-- Поэтому отмена записи или прибавка мест сама поднимает следующего из листа ожидания.
CREATE TABLE IF NOT EXISTS tour_signups (
  tour_id TEXT NOT NULL REFERENCES tours(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  attended INTEGER,                         -- NULL — не отмечено, 1 — был, 0 — не приехал
  PRIMARY KEY (tour_id, user_id)
);
CREATE INDEX IF NOT EXISTS tour_signups_user ON tour_signups(user_id);

-- Участники из листов туров Google-таблицы (у каждого тура свой лист): архив на сервере — список остаётся, даже если лист удалят.
-- Синхронизация (modules/tours.js, syncTourLists) переписывает строки листа целиком; пустой или пропавший лист архив не трогает.
CREATE TABLE IF NOT EXISTS tour_people (
  tour_id TEXT NOT NULL REFERENCES tours(id) ON DELETE CASCADE,
  sheet TEXT NOT NULL,                      -- gid листа в таблице
  n INTEGER NOT NULL,                       -- порядок строки в листе
  name TEXT NOT NULL,                       -- ФИО агента
  phone_enc TEXT,                           -- телефон, зашифрован
  office TEXT NOT NULL DEFAULT '',
  added_by TEXT NOT NULL DEFAULT '',        -- кто записал
  tg INTEGER,                               -- добавлен в группу в Телеграме: 1/0/NULL
  came INTEGER,                             -- пришёл: 1/0/NULL (в старых листах колонки нет)
  note TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (sheet, n)
);
CREATE INDEX IF NOT EXISTS tour_people_tour ON tour_people(tour_id);

-- Презентации для клиента из лотов карты (modules/presentations.js): снимок выбранных лотов, ссылка без входа, срок 90 дней
CREATE TABLE IF NOT EXISTS presentations (
  id TEXT PRIMARY KEY,                      -- случайный ключ ссылки (96 бит)
  data TEXT NOT NULL,                       -- JSON: название, клиент, контакты создателя, лоты (поля по белому списку)
  created_by TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS presentations_exp ON presentations(expires_at);
CREATE INDEX IF NOT EXISTS presentations_author ON presentations(created_by, created_at); -- предел подборок в сутки

-- Фиды от застройщиков (центр управления): ссылка и итог последней загрузки; квартиры — файлы карты (server/src/dev-feeds.js)
CREATE TABLE IF NOT EXISTS developer_feeds (
  developer TEXT PRIMARY KEY,               -- застройщик it.d из karta.json
  url TEXT NOT NULL,
  updated_by TEXT,
  updated_at INTEGER NOT NULL,
  synced_at INTEGER,                        -- последняя попытка загрузки
  ok INTEGER,                               -- 1 — удалась, 0 — ошибка, NULL — ещё не загружали
  error TEXT,
  zk TEXT,                                  -- JSON: номера ЖК, получивших квартиры
  flats INTEGER,
  unmatched TEXT                            -- JSON: названия ЖК из фида, не найденные на карте
);

-- Правки карточек ЖК карты (modules/karta-edits.js): «Выгодно» и наши тексты поверх выгрузки; пишет только «Разработчик»
CREATE TABLE IF NOT EXISTS karta_edits (
  zk INTEGER PRIMARY KEY,                   -- номер ЖК it.i из karta.json
  data TEXT NOT NULL,                       -- JSON: hot, about, desc, adv, tag, fee
  updated_by TEXT,
  updated_at INTEGER NOT NULL
);

-- Фиксация клиентов (modules/fixations.js): заявка агента → фиксатор фиксирует клиента у застройщика и отвечает.
-- Личные данные клиента зашифрованы. Заявки не удаляются: агент видит свои за всё время, фиксатор — все.
CREATE TABLE IF NOT EXISTS fixations (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL REFERENCES users(id),
  client_enc TEXT NOT NULL,                 -- имя клиента
  phone_enc TEXT NOT NULL,                  -- телефон клиента, 7XXXXXXXXXX
  phone_idx TEXT,                           -- слепой индекс телефона: по нему фиксации собираются в карточку клиента
  developer TEXT NOT NULL,
  zk TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT '',            -- тип недвижимости
  budget TEXT NOT NULL DEFAULT '',
  notes_enc TEXT,
  status TEXT NOT NULL DEFAULT 'new',       -- new | work | unique | not_unique | extend (агент просит продлить) | dispute (агент оспаривает)
  until TEXT,                               -- уникален до (ГГГГ-ММ-ДД)
  answer_enc TEXT,                          -- комментарий фиксатора
  file_enc TEXT,                            -- JSON { name, type, data(base64) }: подтверждение застройщика
  file_name_enc TEXT,                       -- имя того же файла: список заявок не расшифровывает сам файл
  source TEXT NOT NULL DEFAULT 'manual',    -- manual — ответил фиксатор; api — пришло от застройщика
  fixer_id TEXT REFERENCES users(id),
  created_at INTEGER NOT NULL,
  answered_at INTEGER,
  request_enc TEXT,                         -- комментарий агента к продлению или спору
  stage TEXT NOT NULL DEFAULT '',           -- этап сделки после фиксации: show | booking | contract | registered | paid | lost
  reminded INTEGER NOT NULL DEFAULT 0       -- последнее напоминание о сроке: 7, 1 (дней до конца), -1 (истекла); 0 — не было
);
CREATE INDEX IF NOT EXISTS fixations_agent ON fixations(agent_id, created_at);
CREATE INDEX IF NOT EXISTS fixations_created ON fixations(created_at);

-- Уведомления сотруднику (ctx.notify в core.js, чтение — modules/notifications.js). Текст зашифрован: в нём имена клиентов.
-- Хранятся 90 дней (уборка в core.js).
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,                       -- fixation | tours | account
  title_enc TEXT NOT NULL,
  body_enc TEXT,
  link TEXT NOT NULL DEFAULT '',            -- раздел ассистента, куда ведёт уведомление: /fixation
  created_at INTEGER NOT NULL,
  read_at INTEGER
);
CREATE INDEX IF NOT EXISTS notifications_user ON notifications(user_id, created_at);

-- Топ ЖК по КВ в разделе «Контакты застройщиков» (modules/dev-contacts.js): порядок выставляют разработчик и владелец
CREATE TABLE IF NOT EXISTS kv_top (
  zk INTEGER PRIMARY KEY,                   -- номер ЖК it.i из karta.json
  pos INTEGER NOT NULL,
  updated_by TEXT,
  updated_at INTEGER NOT NULL
);
