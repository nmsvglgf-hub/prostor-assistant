// Запуск: node server/src/main.js  (переменные — в env.js; PORT — порт, по умолчанию 8790)
import { fileURLToPath } from 'node:url';
import { openCore, production } from './env.js';
import { createApi } from './http.js';

const core = openCore();
const port = +process.env.PORT || 8790;
// fileURLToPath, а не .pathname: в пути могут быть русские буквы
const app = fileURLToPath(new URL('../../app/', import.meta.url));
createApi(core, { staticDir: app, secureCookie: production })
  .listen(port, () => console.log(`Ассистент по новостройкам: http://localhost:${port}`));
