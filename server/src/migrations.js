// Изменения структуры базы — по порядку, каждое ровно один раз, в своей транзакции.
// Номер последнего выполненного хранится в самой базе (PRAGMA user_version).
// schema.sql описывает текущую структуру для новой базы; здесь — шаги, которые доводят до неё базы, созданные раньше.
// Новое изменение: поправить schema.sql и дописать шаг в КОНЕЦ списка. Старые шаги не менять и не удалять.
import { DEFAULT_ACCESS, ROLES } from '../../app/core/catalog.js';
import { MSK_OFFSET_MS } from './kit.js';

const hasColumn = (db, table, col) => db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col);
const hasTable = (db, name) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);

export const MIGRATIONS = [
  // 1. Телефон сотрудника (зашифрован)
  (db) => { if (!hasColumn(db, 'users', 'phone_enc')) db.exec('ALTER TABLE users ADD COLUMN phone_enc TEXT'); },

  // 2. Кто что видит — галочки по ролям. Если в базе остались «уровни» из ранней версии, переносим их:
  //    раздел уровня X видят роль X и все выше (разработчику строки не нужны — он видит всё). Иначе — стартовые галочки.
  (db) => {
    const ins = db.prepare('INSERT OR IGNORE INTO role_modules VALUES (?, ?)');
    if (hasTable(db, 'module_levels')) {
      const ladder = ['agent', 'consultant', 'rop'];
      for (const { module, role } of db.prepare('SELECT module, role FROM module_levels').all()) {
        const from = ladder.indexOf(role);
        if (from >= 0) ladder.slice(from).forEach((r) => ins.run(r, module));
      }
      db.exec('DROP TABLE module_levels');
    } else {
      for (const [r, mods] of Object.entries(DEFAULT_ACCESS)) mods.forEach((m) => ins.run(r, m));
    }
  },

  // 3. Сводка по дням появилась позже сырых событий — собираем её из того, что есть
  (db) => {
    if (db.prepare('SELECT 1 FROM events_daily LIMIT 1').get()) return;
    db.prepare(`INSERT INTO events_daily (day, user_id, module, opens, clicks, last_at)
      SELECT date((at + ?) / 1000, 'unixepoch'), user_id, module, SUM(action = 'open'), SUM(action = 'click'), MAX(at)
      FROM events GROUP BY 1, user_id, module`).run(MSK_OFFSET_MS);
  },

  // 4. Студия сторис 3.0 — новый раздел: видят те роли, кому уже открыта Студия сторис 2.0
  (db) => { db.exec("INSERT OR IGNORE INTO role_modules SELECT role, 'studio' FROM role_modules WHERE module = 'promo'"); },

  // 5. Роли переехали из кода в базу, чтобы их можно было добавлять и удалять. Стартовые роли (и новая АУП) — закреплены.
  (db) => {
    const ins = db.prepare('INSERT OR IGNORE INTO roles (id, title, pinned, created_at) VALUES (?, ?, 1, ?)');
    Object.entries(ROLES).filter(([, r]) => !r.seesAll).forEach(([id, r], i) => ins.run(id, r.title, i + 1));
    const grant = db.prepare('INSERT OR IGNORE INTO role_modules VALUES (?, ?)');
    if (!db.prepare("SELECT 1 FROM role_modules WHERE role = 'aup' LIMIT 1").get()) DEFAULT_ACCESS.aup.forEach((m) => grant.run('aup', m));
  },

  // 6. Убраны «Регламент и скрипт», «Почему через ПРОСТОР», «Простор × Гранель»; «Источники данных» — вкладка центра управления (только владельцам)
  (db) => { db.exec("DELETE FROM role_modules WHERE module IN ('process', 'speech', 'granel', 'sources')"); },

  // 7. Брокер-туры стали своим разделом с записью на сервере: АУП создаёт туры — открываем ему раздел
  //    (таблицы tours и tour_signups создаёт schema.sql)
  (db) => { db.exec("INSERT OR IGNORE INTO role_modules VALUES ('aup', 'tours')"); },

  // 8. Туры подтягиваются из Google-таблицы сами: статус плана и ключ строки таблицы
  (db) => {
    if (!hasColumn(db, 'tours', 'stage')) db.exec("ALTER TABLE tours ADD COLUMN stage TEXT NOT NULL DEFAULT ''");
    if (!hasColumn(db, 'tours', 'sheet_key')) db.exec('ALTER TABLE tours ADD COLUMN sheet_key TEXT');
  },

  // 9. Карта новостроек открыта агентам (решение владельца 2026-12-09): поиск ЖК с главной ведёт в карту
  (db) => { db.exec("INSERT OR IGNORE INTO role_modules SELECT id, 'karta' FROM roles WHERE id = 'agent'"); },

  // 10. Блокировка за перебор переехала в login_locks (по паре «сотрудник + адрес», её создаёт schema.sql);
  //     выданный системой пароль просим сменить при входе — у старых аккаунтов не спрашиваем
  (db) => {
    for (const c of ['failed', 'lockouts', 'locked_until']) if (hasColumn(db, 'users', c)) db.exec(`ALTER TABLE users DROP COLUMN ${c}`);
    if (!hasColumn(db, 'users', 'must_change')) db.exec('ALTER TABLE users ADD COLUMN must_change INTEGER NOT NULL DEFAULT 0');
  },

  // 11. Фиксация клиентов (таблицу fixations создаёт schema.sql): роль «Фиксатор» (закреплена) обрабатывает заявки,
  //     агент, консультант и РОП их отправляют
  (db) => {
    db.prepare("INSERT OR IGNORE INTO roles (id, title, pinned, created_at) VALUES ('fixer', ?, 1, 6)").run(ROLES.fixer.title);
    const grant = db.prepare('INSERT OR IGNORE INTO role_modules SELECT id, ? FROM roles WHERE id = ?');
    for (const r of ['agent', 'consultant', 'rop']) grant.run('fixation', r);
    DEFAULT_ACCESS.fixer.forEach((m) => grant.run(m, 'fixer'));
  },

  // 12. Разработчик смотрит платформу глазами другой роли: роль просмотра хранится в сессии
  (db) => { if (!hasColumn(db, 'sessions', 'view_as')) db.exec('ALTER TABLE sessions ADD COLUMN view_as TEXT'); },

  // 13. Брокер-тур привязан к ЖК карты (фото и данные) и к ответственному-сотруднику
  (db) => {
    if (!hasColumn(db, 'tours', 'zk')) db.exec('ALTER TABLE tours ADD COLUMN zk INTEGER');
    if (!hasColumn(db, 'tours', 'responsible_id')) db.exec('ALTER TABLE tours ADD COLUMN responsible_id TEXT');
  },

  // 14. За одну поездку бывает несколько ЖК: tours.zk (один номер) → tours.zks (номера через запятую)
  (db) => {
    if (!hasColumn(db, 'tours', 'zks')) db.exec("ALTER TABLE tours ADD COLUMN zks TEXT NOT NULL DEFAULT ''");
    if (hasColumn(db, 'tours', 'zk')) { db.exec("UPDATE tours SET zks = CAST(zk AS TEXT) WHERE zk IS NOT NULL"); db.exec('ALTER TABLE tours DROP COLUMN zk'); }
  },

  // 15. Имя файла ответа по фиксации — отдельно от файла: список заявок не расшифровывает файлы.
  //     Старые строки заполняет modules/fixations.js при первом чтении (шифрование — не дело миграций)
  (db) => { if (!hasColumn(db, 'fixations', 'file_name_enc')) db.exec('ALTER TABLE fixations ADD COLUMN file_name_enc TEXT'); },

  // 16. Карточка клиента в фиксации: заявки с одним телефоном собираются вместе по слепому индексу телефона.
  //     Старые строки заполняет modules/fixations.js при запуске (шифрование — не дело миграций)
  (db) => {
    if (!hasColumn(db, 'fixations', 'phone_idx')) db.exec('ALTER TABLE fixations ADD COLUMN phone_idx TEXT');
    db.exec('CREATE INDEX IF NOT EXISTS fixations_phone ON fixations(phone_idx)');
  },

  // 17. Уведомления (таблицу notifications создаёт schema.sql): свои настройки у сотрудника;
  //     у фиксации — продление и спор от агента, этап сделки и отметка о напоминании про срок
  (db) => {
    if (!hasColumn(db, 'users', 'notify_off')) db.exec("ALTER TABLE users ADD COLUMN notify_off TEXT NOT NULL DEFAULT ''");
    if (!hasColumn(db, 'fixations', 'request_enc')) db.exec('ALTER TABLE fixations ADD COLUMN request_enc TEXT');
    if (!hasColumn(db, 'fixations', 'stage')) db.exec("ALTER TABLE fixations ADD COLUMN stage TEXT NOT NULL DEFAULT ''");
    if (!hasColumn(db, 'fixations', 'reminded')) db.exec('ALTER TABLE fixations ADD COLUMN reminded INTEGER NOT NULL DEFAULT 0');
  }
];

export function migrate(db) {
  const done = db.prepare('PRAGMA user_version').get().user_version;
  MIGRATIONS.slice(done).forEach((step, i) => {
    db.exec('BEGIN IMMEDIATE');
    try {
      step(db);
      db.exec(`PRAGMA user_version = ${done + i + 1}`);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw new Error(`Изменение базы №${done + i + 1} не выполнено: ${e.message}`);
    }
  });
}
