// Общее для сервера и служебных команд: база, ключ шифрования, почта, ядро.
// Переменные окружения:
//   PA_DATA_KEY       — главный ключ шифрования, 32 байта в base64 (обязателен в продакшене)
//   PA_DB             — путь к файлу SQLite (по умолчанию server/.data/assistant.db), если MS SQL не задан
//   PA_MSSQL_SERVER   — сервер MS SQL (имя или адрес, можно «сервер:порт»); задан — база в MS SQL, иначе SQLite (разработка, тесты)
//   PA_MSSQL_DB, PA_MSSQL_USER, PA_MSSQL_PASS — база, логин и пароль приложения (схема — deploy/mssql/schema.sql, её ставит администратор)
//   PA_MSSQL_TRUST_CERT — 1: доверять самоподписанному сертификату сервера (внутренний TLS); соединение шифруется всегда
//   PA_CORP_DOMAINS   — корпоративные домены почты через запятую (например, naprostore.ru); только с них можно получить доступ
//   PA_APP_URL        — адрес входа, попадает в письмо с паролем
//   PA_SMTP_*         — почта, см. mail.js
//   PA_BACKUP_DIR     — папка ежедневных копий базы (по умолчанию server/.data/backups), PA_BACKUP_KEEP — сколько дней хранить
//   PA_TRUST_PROXY    — 1: сервер за своим обратным прокси, адрес сотрудника брать из X-Forwarded-For (иначе не включать)
//   PA_EMAIL_CODES    — 1: коды на корпоративную почту при входе и смене телефона (сейчас выключено)
//   PA_CONSULT_PASS   — пароль дашборда «Аналитики консультаций»: сервер расшифровывает дашборд сам (modules/consult.js)
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createCore } from './core.js';
import { sqliteDb } from './db/sqlite.js';
import { smtpMailer, consoleMailer } from './mail.js';

// Настройки можно положить в server/.env (образец — server/.env.example). Файл не попадает в git.
// Переменные, заданные при запуске, важнее файла.
const envFile = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

export const production = process.env.NODE_ENV === 'production';

// Слой базы по переменным: MS SQL (драйвер грузится только тогда) или файл SQLite
async function openDb(env, dataDir) {
  if (!env.PA_MSSQL_SERVER) return sqliteDb(env.PA_DB || fileURLToPath(new URL('assistant.db', dataDir)));
  if (!env.PA_MSSQL_DB || !env.PA_MSSQL_USER || !env.PA_MSSQL_PASS) throw new Error('Для MS SQL нужны PA_MSSQL_DB, PA_MSSQL_USER и PA_MSSQL_PASS');
  const [server, port] = env.PA_MSSQL_SERVER.split(':');
  const { mssqlDb } = await import('./db/mssql.js');
  return mssqlDb({ server, port: port ? +port : undefined, database: env.PA_MSSQL_DB, user: env.PA_MSSQL_USER, password: env.PA_MSSQL_PASS,
    options: { encrypt: true, trustServerCertificate: env.PA_MSSQL_TRUST_CERT === '1' } });
}

export async function openCore() {
  const env = process.env;
  const dataDir = new URL('../.data/', import.meta.url);
  mkdirSync(dataDir, { recursive: true });

  let dataKey = env.PA_DATA_KEY;
  if (!dataKey) {
    if (production) throw new Error('Нужен PA_DATA_KEY');
    // Для разработки ключ создаётся один раз и лежит рядом с базой. В продакшене — только из хранилища секретов.
    const keyFile = new URL('dev.key', dataDir);
    if (!existsSync(keyFile)) writeFileSync(keyFile, randomBytes(32).toString('base64'), { mode: 0o600 });
    dataKey = readFileSync(keyFile, 'utf8').trim();
  }
  const corpDomains = (env.PA_CORP_DOMAINS || '').split(',').filter(Boolean);
  if (production && !corpDomains.length) throw new Error('Нужен PA_CORP_DOMAINS: без него доступ сможет получить любая почта');
  if (production && !env.PA_SMTP_HOST) throw new Error('Нужен PA_SMTP_HOST: пароли уходят только на почту');

  const mail = env.PA_SMTP_HOST
    ? smtpMailer({ host: env.PA_SMTP_HOST, port: env.PA_SMTP_PORT || 465, user: env.PA_SMTP_USER, pass: env.PA_SMTP_PASS, from: env.PA_MAIL_FROM || env.PA_SMTP_USER })
    : consoleMailer;

  const db = await openDb(env, dataDir);
  return createCore({ db, dataKey, mail, corpDomains, appUrl: env.PA_APP_URL || '', emailCodes: env.PA_EMAIL_CODES === '1', consultPass: env.PA_CONSULT_PASS || '' });
}
