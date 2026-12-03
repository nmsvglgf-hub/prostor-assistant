// Тестовые аккаунты для localhost: владелец-разработчик и агент. Пароли — в server/.data/seed.test.json.
//   node server/src/seed.js
// Только для разработки: в продакшене не запускать.
import { production } from './env.js';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { readFileSync, writeFileSync } from 'node:fs';
import { createCore } from './core.js';

// Тестовые владельцы с известным паролем не должны попасть в рабочую базу
if (production || process.env.PA_CORP_DOMAINS) throw new Error('seed — только для разработки (без NODE_ENV=production и PA_CORP_DOMAINS)');
const dataDir = new URL('../.data/', import.meta.url);
const sent = [];
const core = createCore({
  db: new DatabaseSync(fileURLToPath(new URL('assistant.db', dataDir))),
  dataKey: readFileSync(new URL('dev.key', dataDir), 'utf8').trim(),
  mail: async (m) => sent.push(m)
});
const accounts = [['owner@prostor.test', 'Тест Владелец', 'developer'], ['agent@prostor.test', 'Тест Агент', 'agent']];
for (const [email, name, role] of accounts) {
  await core.createUser({ email, name, role }).catch((e) => { if (e.code !== 'exists') throw e; });
}
await core.makeOwner('owner@prostor.test');
const creds = Object.fromEntries(sent.map((m) => [m.to, m.text.match(/Пароль: (\S+)/)[1]]));
writeFileSync(new URL('seed.test.json', dataDir), JSON.stringify(creds, null, 2), { mode: 0o600 });
console.log('Готово: server/.data/seed.test.json', Object.keys(creds));
