// Общее для сервера и служебных команд: база, ключ шифрования, почта, ядро.
// Переменные окружения:
//   PA_DATA_KEY       — главный ключ шифрования, 32 байта в base64 (обязателен в продакшене)
//   PA_DB             — путь к файлу базы (по умолчанию server/.data/assistant.db)
//   PA_CORP_DOMAINS   — корпоративные домены почты через запятую (например, naprostore.ru); только с них можно получить доступ
//   PA_APP_URL        — адрес входа, попадает в письмо с паролем
//   PA_SMTP_*         — почта, см. mail.js
//   PA_BACKUP_DIR     — папка ежедневных копий базы (по умолчанию server/.data/backups), PA_BACKUP_KEEP — сколько дней хранить
//   PA_TRUST_PROXY    — 1: сервер за своим обратным прокси, адрес сотрудника брать из X-Forwarded-For (иначе не включать)
//   PA_EMAIL_CODES    — 1: коды на корпоративную почту при входе и смене телефона (сейчас выключено)
//   PA_CONSULT_PASS   — пароль дашборда «Аналитики консультаций»: сервер расшифровывает дашборд сам (modules/consult.js)
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createCore } from './core.js';
import { smtpMailer, consoleMailer } from './mail.js';

// Настройки можно положить в server/.env (образец — server/.env.example). Файл не попадает в git.
// Переменные, заданные при запуске, важнее файла.
const envFile = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

export const production = process.env.NODE_ENV === 'production';

export function openCore() {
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

  const db = new DatabaseSync(env.PA_DB || fileURLToPath(new URL('assistant.db', dataDir)));
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
  return createCore({ db, dataKey, mail, corpDomains, appUrl: env.PA_APP_URL || '', emailCodes: env.PA_EMAIL_CODES === '1', consultPass: env.PA_CONSULT_PASS || '' });
}
