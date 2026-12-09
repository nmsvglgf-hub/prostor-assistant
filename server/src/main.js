// Запуск: node server/src/main.js  (переменные — в env.js; PORT — порт, по умолчанию 8790)
import { fileURLToPath } from 'node:url';
import { openCore, production } from './env.js';
import { createApi } from './http.js';
import { scheduleBackups } from './backup.js';
import { TOUR_SHEET_CSV } from './modules/tours.js';

const core = openCore();
scheduleBackups(core, process.env.PA_BACKUP_DIR || fileURLToPath(new URL('../.data/backups/', import.meta.url)), +process.env.PA_BACKUP_KEEP || 14);
// Брокер-туры: новые строки Google-плана попадают в раздел сами — при запуске и раз в час
const syncTours = () => fetch(TOUR_SHEET_CSV, { signal: AbortSignal.timeout(60000) }).then((r) => r.ok ? r.text() : Promise.reject(new Error('http ' + r.status)))
  .then((text) => core.syncTours(text)).catch((e) => console.error('Брокер-туры, Google-таблица:', e.message));
syncTours();
setInterval(syncTours, 60 * 60 * 1000).unref();
const port = +process.env.PORT || 8790;
// fileURLToPath, а не .pathname: в пути могут быть русские буквы
const app = fileURLToPath(new URL('../../app/', import.meta.url));
createApi(core, { staticDir: app, secureCookie: production })
  .listen(port, () => console.log(`Ассистент по новостройкам: http://localhost:${port}`));
