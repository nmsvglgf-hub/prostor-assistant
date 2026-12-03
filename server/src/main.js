// Запуск: node server/src/main.js  (переменные — в env.js; PORT — порт, по умолчанию 8790)
import { fileURLToPath } from 'node:url';
import { openCore, production } from './env.js';
import { createApi } from './http.js';
import { scheduleBackups } from './backup.js';

const core = openCore();
scheduleBackups(core, process.env.PA_BACKUP_DIR || fileURLToPath(new URL('../.data/backups/', import.meta.url)), +process.env.PA_BACKUP_KEEP || 14);
const port = +process.env.PORT || 8790;
// fileURLToPath, а не .pathname: в пути могут быть русские буквы
const app = fileURLToPath(new URL('../../app/', import.meta.url));
createApi(core, { staticDir: app, secureCookie: production })
  .listen(port, () => console.log(`Ассистент по новостройкам: http://localhost:${port}`));
