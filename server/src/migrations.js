// Изменения структуры базы — по порядку, каждое ровно один раз, в своей транзакции.
// Номер последнего выполненного хранится в самой базе (PRAGMA user_version).
// schema.sql описывает текущую структуру для новой базы; здесь — шаги, которые доводят до неё базы, созданные раньше.
// Новое изменение: поправить schema.sql и дописать шаг в КОНЕЦ списка. Старые шаги не менять и не удалять.
import { DEFAULT_ACCESS } from '../../app/core/catalog.js';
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
