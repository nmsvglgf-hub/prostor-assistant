// Тестовые аккаунты для localhost: владелец-разработчик и агент. Пароли — в server/.data/seed.test.json.
// Аккаунт уже есть — получает новый пароль (повторный запуск всегда даёт рабочие пароли).
//   node server/src/seed.js
// Только для разработки: в продакшене не запускать.
import { production } from './env.js';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { readFileSync, writeFileSync } from 'node:fs';
import { createCore } from './core.js';
import { generatePassword, hashPassword, makeCipher } from './crypto.js';

// Тестовые владельцы с известным паролем не должны попасть в рабочую базу
if (production || process.env.PA_CORP_DOMAINS) throw new Error('seed — только для разработки (без NODE_ENV=production и PA_CORP_DOMAINS)');
const dataDir = new URL('../.data/', import.meta.url);
const sent = [];
const db = new DatabaseSync(fileURLToPath(new URL('assistant.db', dataDir)));
const dataKey = readFileSync(new URL('dev.key', dataDir), 'utf8').trim();
const core = createCore({ db, dataKey, mail: async (m) => sent.push(m) });
const index = makeCipher(dataKey).index;
const accounts = [['owner@prostor.test', 'Тест Владелец', 'developer'], ['agent@prostor.test', 'Тест Агент', 'agent']];
const creds = {};
for (const [email, name, role] of accounts) {
  const made = await core.createUser({ email, name, role }).then(() => true, (e) => { if (e.code !== 'exists') throw e; return false; });
  if (made) creds[email] = sent.at(-1).text.match(/Пароль: (\S+)/)[1];
  else {
    creds[email] = generatePassword();
    db.prepare('UPDATE users SET pass_hash = ? WHERE email_idx = ?').run(await hashPassword(creds[email]), index(email));
  }
  // Тестовым аккаунтам смена пароля при входе и прежние блокировки за перебор не нужны
  const { id } = db.prepare('SELECT id FROM users WHERE email_idx = ?').get(index(email));
  db.prepare('UPDATE users SET must_change = 0 WHERE id = ?').run(id);
  db.prepare('DELETE FROM login_locks WHERE user_id = ?').run(id);
}
await core.makeOwner('owner@prostor.test');
writeFileSync(new URL('seed.test.json', dataDir), JSON.stringify(creds, null, 2), { mode: 0o600 });
console.log('Готово: server/.data/seed.test.json', Object.keys(creds));
