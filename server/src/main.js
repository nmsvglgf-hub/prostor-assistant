// Запуск: node server/src/main.js  (переменные — в env.js; PORT — порт, по умолчанию 8790)
import { fileURLToPath } from 'node:url';
import { openCore, production } from './env.js';
import { createApi } from './http.js';
import { scheduleBackups } from './backup.js';
import { scheduleErz } from './erz-sync.js';
import { TOUR_SHEET_CSV, TOUR_SHEET_INDEX, MANAGERS_CSV, sheetIndex, tourSheetCsv } from './modules/tours.js';
import { DUTY_SHEET_CSV } from './modules/duty.js';
import { KV_SHEET_CSV } from './modules/commission.js';
import { CONSULT_URL } from './modules/consult.js';

const core = await openCore();
// Ежедневная копия файла базы — только у SQLite (при MS SQL копии делает SQL Server, scheduleBackups ничего не делает)
scheduleBackups(core, process.env.PA_BACKUP_DIR || fileURLToPath(new URL('../.data/backups/', import.meta.url)), +process.env.PA_BACKUP_KEEP || 14);
// Брокер-туры: новые строки Google-плана и списки участников с листов туров попадают в раздел сами — при запуске и раз в час
const get = (url) => fetch(url, { signal: AbortSignal.timeout(60000) }).then((r) => r.ok ? r.text() : Promise.reject(new Error('http ' + r.status)));
const syncTours = async () => {
  try {
    await core.syncTours(await get(TOUR_SHEET_CSV));
    const sheets = [];
    // Один недоступный лист (удалён, закрыт) не мешает остальным: пропускаем его, его архив на сервере остаётся
    for (const { gid, name } of sheetIndex(await get(TOUR_SHEET_INDEX))) {
      const text = await get(tourSheetCsv(gid)).catch((e) => console.error(`Брокер-туры, лист «${name}»:`, e.message));
      if (text) sheets.push({ gid, name, text });
    }
    await core.syncTourLists(sheets);
  } catch (e) { console.error('Брокер-туры, Google-таблица:', e.message); }
};
syncTours();
setInterval(syncTours, 60 * 60 * 1000).unref();
// Менеджеры застройщиков для туров — лист «Контакты застройщиков», раз в час
const syncManagers = () => get(MANAGERS_CSV).then((t) => core.syncManagers(t)).catch((e) => console.error('Менеджеры застройщиков, Google-таблица:', e.message));
syncManagers();
// КВ застройщиков: пока нет ссылки на Google-таблицу — цифры из server/kv.csv (commission.js); есть ссылка — раз в час
if (KV_SHEET_CSV) {
  const syncKv = () => get(KV_SHEET_CSV).then((t) => core.syncCommission(t)).catch((e) => console.error('КВ застройщиков, Google-таблица:', e.message));
  syncKv();
  setInterval(syncKv, 60 * 60 * 1000).unref();
}
setInterval(syncManagers, 60 * 60 * 1000).unref();
// Дежурства для главной: таблицу правят руками перед субботой — сверяемся чаще, раз в 15 минут
const syncDuty = () => get(DUTY_SHEET_CSV).then((t) => core.syncDuty(t)).catch((e) => console.error('Дежурства, Google-таблица:', e.message));
syncDuty();
setInterval(syncDuty, 15 * 60 * 1000).unref();
// Аналитика консультаций: свежий дашборд с GitHub Pages — при запуске и раз в час, расшифровка паролем PA_CONSULT_PASS
if (process.env.PA_CONSULT_PASS) {
  const syncConsult = () => get(CONSULT_URL).then((t) => core.syncConsult(t) || console.error('Аналитика консультаций: PA_CONSULT_PASS не подходит к дашборду'))
    .catch((e) => console.error('Аналитика консультаций:', e.message));
  syncConsult();
  setInterval(syncConsult, 60 * 60 * 1000).unref();
}
// Рейтинг застройщиков: срез ЕРЗ раз в сутки, отсчёт от прошлого запуска (status.json). PA_ERZ_SYNC=0 — выключить, срезы остаются
if (process.env.PA_ERZ_SYNC !== '0') scheduleErz();
// Фиды от застройщиков (центр управления): квартиры на карте обновляются при запуске и раз в 6 часов
const syncFeeds = () => core.syncDevFeeds().catch((e) => console.error('Фиды застройщиков:', e.message));
syncFeeds();
setInterval(syncFeeds, 6 * 60 * 60 * 1000).unref();
// Фиксация: напоминания агентам о конце срока уникальности — при запуске и раз в час (каждое — один раз на срок)
const remind = () => core.fixationReminders().catch((e) => console.error('Напоминания о фиксации:', e.message));
remind();
setInterval(remind, 60 * 60 * 1000).unref();
const port = +process.env.PORT || 8790;
// fileURLToPath, а не .pathname: в пути могут быть русские буквы
const app = fileURLToPath(new URL('../../app/', import.meta.url));
createApi(core, { staticDir: app, secureCookie: production, trustProxy: process.env.PA_TRUST_PROXY === '1' })
  .listen(port, () => console.log(`Ассистент по новостройкам: http://localhost:${port}`));
