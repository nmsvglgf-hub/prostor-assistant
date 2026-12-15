// Служебная команда на сервере: назначить владельца «Центра управления».
//   node server/src/admin.js owner почта@домен [Имя]
// Если аккаунта нет — он создаётся (роль «Разработчик»), пароль уходит на почту.
import { openCore } from './env.js';

const [cmd, email, ...name] = process.argv.slice(2);
if (cmd !== 'owner' || !email) {
  console.log('Использование: node server/src/admin.js owner почта@домен [Имя]');
  process.exit(1);
}
const core = await openCore();
await core.makeOwner(email, name.join(' '));
await core.close(); // соединение с MS SQL иначе держит процесс
console.log(`Готово: ${email} — владелец центра управления.`);
