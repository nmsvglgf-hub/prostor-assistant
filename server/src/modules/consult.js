// «Аналитика консультаций»: дашборд консультаций (одна HTML-страница, опубликована на GitHub Pages) зашифрован паролем.
// Сервер сам скачивает страницу (main.js → syncConsult, при запуске и раз в час), расшифровывает паролем из
// PA_CONSULT_PASS (server/.env) и отдаёт готовый дашборд только с доступом к разделу consult-dash — без формы пароля;
// сам пароль в браузер не уходит. Пока свежей страницы нет — запасной вариант: копия дашборда из сборки ПРОСТОРа.
import { readFileSync } from 'node:fs';
import { pbkdf2Sync, createDecipheriv } from 'node:crypto';
import { CoreError } from '../kit.js';

export const CONSULT_URL = 'https://nmsvglgf-hub.github.io/consult-dashboard/';
const LOCAL = new URL('../../../app/legacy/consult/index.html', import.meta.url);

// Формат страницы: PAYLOAD — base64 «Salted__» + соль 8 байт + AES-256-CBC; ключ и IV — PBKDF2-SHA256 (ITER раз, 48 байт).
// Не та страница или не тот пароль — null, без исключения.
export function unlockDashboard(page, pass) {
  const p = String(page).match(/const PAYLOAD = "([A-Za-z0-9+/=]+)"/), it = String(page).match(/const ITER = (\d+)/);
  if (!p || !it || !pass || +it[1] < 1 || +it[1] > 2e6) return null;
  const raw = Buffer.from(p[1], 'base64');
  if (raw.subarray(0, 8).toString('latin1') !== 'Salted__') return null;
  try {
    const bits = pbkdf2Sync(pass, raw.subarray(8, 16), +it[1], 48, 'sha256');
    const d = createDecipheriv('aes-256-cbc', bits.subarray(0, 32), bits.subarray(32, 48));
    const html = Buffer.concat([d.update(raw.subarray(16)), d.final()]).toString('utf8');
    return /<html/i.test(html) ? html : null;
  } catch { return null; }
}

// Один консультант под двумя учётками записи встреч: встречи «откуда» считаются за «куда» (решение владельца 2026-12-14:
// «Карина» и «Карина Жукаева» — один человек). Новая пара — строка здесь.
export const CONSULT_SAME = { 'a.yushka': 'k.zhukaeva' };

// Данные дашборда — строка `const DATA = {...};` (meta.consultants: ключ → имя, meetings[].consultant / cname).
// Не нашли или не разобрали — страница как есть: лучше двойной консультант, чем пустой дашборд.
export function mergeConsultants(html, same = CONSULT_SAME) {
  const m = html.match(/\nconst DATA = (.*)\n/);
  if (!m) return html;
  let data;
  try { data = JSON.parse(m[1].replace(/;\s*$/, '')); } catch { return html; }
  const names = data?.meta?.consultants;
  if (!names || !Array.isArray(data.meetings)) return html;
  for (const [from, to] of Object.entries(same)) {
    if (!(from in names) || !(to in names)) continue;
    for (const r of data.meetings) if (r.consultant === from) { r.consultant = to; r.cname = names[to]; }
    delete names[from];
  }
  // < экранируем: строка встаёт внутрь <script>, «</script>» в тексте встречи закрыл бы его
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  return html.slice(0, m.index) + '\nconst DATA = ' + json + ';\n' + html.slice(m.index + m[0].length);
}

export default (ctx) => {
  let html = '', at = 0, triedLocal = false;
  const api = {
    // page — HTML страницы дашборда; true — расшифровали и заменили. Неудача не стирает прежний дашборд
    syncConsult(page) {
      const open = unlockDashboard(page, ctx.consultPass), next = open && mergeConsultants(open);
      if (next) { html = next; at = ctx.now(); }
      return !!next;
    },
    consultDashboard(u) {
      ctx.need(u, 'consult-dash');
      if (!html && !triedLocal) {
        triedLocal = true;
        try { if (api.syncConsult(readFileSync(LOCAL, 'utf8'))) at = 0; } catch {}
      }
      if (!html) throw new CoreError(ctx.consultPass ? 'consult_unavailable' : 'consult_no_pass', 503);
      return { html, updatedAt: at || null };
    }
  };
  return { api, routes: [{ method: 'GET', path: '/api/consult/dashboard', run: (r) => api.consultDashboard(r.user()) }] };
};
