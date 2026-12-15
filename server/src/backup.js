// Ежедневная копия базы: assistant-ГГГГ-ММ-ДД.db (день по Москве), хранятся последние PA_BACKUP_KEEP (по умолчанию 14).
// Папка — PA_BACKUP_DIR; по умолчанию server/.data/backups, то есть тот же диск: на своих серверах укажите другой диск или хранилище.
import { mkdirSync, existsSync, readdirSync, rmSync, chmodSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { mskDay } from './kit.js';

export async function backupNow(core, dir, keep = 14, now = Date.now) {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `assistant-${mskDay(now())}.db`);
  if (existsSync(file)) return null;
  // Сначала во временный файл: оборвалась (диск полон) — сегодняшней копии нет, через час попытка повторится
  const tmp = file + '.tmp';
  rmSync(tmp, { force: true });
  try { await core.backup(tmp); } catch (e) { rmSync(tmp, { force: true }); throw e; }
  chmodSync(tmp, 0o600);
  renameSync(tmp, file); // в копии хеши паролей и шифр почты — читать только владельцу процесса
  // Имена сортируются по дате; лишние старые — удалить
  const old = readdirSync(dir).filter((f) => /^assistant-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort().slice(0, -keep);
  for (const f of old) rmSync(join(dir, f));
  return file;
}

// Проверка раз в час: копия за сегодня есть — ничего не делать. Только для SQLite: у MS SQL копии делает SQL Server (core.backup нет)
export function scheduleBackups(core, dir, keep, log = console.error) {
  if (!core.backup) return;
  const tick = () => backupNow(core, dir, keep).then((f) => f && log('backup:', f), (e) => log('backup failed:', e.message));
  tick();
  setInterval(tick, 3600000).unref();
}
