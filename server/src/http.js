// HTTP API ядра поверх node:http. Ответы — JSON. Сессия — cookie HttpOnly, SameSite=Strict.
// Статика: у каждого раздела свой адрес (/stats, /dev-console…) — отдельная страница, грузит только свой модуль.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, normalize, extname } from 'node:path';
import { gzipSync } from 'node:zlib';
import { CoreError } from './core.js';
import { MODULE_IDS, PAGES, LEGACY_DATA } from '../../app/core/catalog.js';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2'
};
const COMPRESS = new Set(['.html', '.js', '.css', '.json', '.svg']);
const COOKIE = 'pa_session';
const MAX_BODY = 64 * 1024;
const SESSION_SEC = 12 * 3600;
// Тяжёлые данные карты не лежат в проекте — берём с опубликованной сборки ПРОСТОРа
// shortcut: внешний адрес на время альфы; при переезде на свои серверы положить karta/ рядом и убрать редирект
const KARTA_ORIGIN = 'https://yushkaaa1818-max.github.io/trade-in-prostor/assistant/';
// Адреса страниц: любой раздел каталога, профиль, центр управления, вход
const PAGE_IDS = new Set([...MODULE_IDS, ...PAGES, 'login']);
// Открыто без входа: стили, шрифты и картинки сборки (на них нарисован экран входа). Скрипты с данными — только после входа.
const PUBLIC_LEGACY = /^legacy\/assets\/[^/]+\.(css|woff2|png)$/;

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (ch) => {
      size += ch.length;
      if (size > MAX_BODY) { reject(new CoreError('too_large', 413)); req.destroy(); return; }
      chunks.push(ch);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(new CoreError('bad_json')); }
    });
    req.on('error', reject);
  });
}

// Ограничение частоты входа: ключ — адрес + почта. Весь офис за одним адресом не мешает друг другу,
// а перебор паролей к одной почте упирается в лимит (вдобавок к блокировке аккаунта).
// shortcut: счётчик в памяти одного процесса; за балансировщиком брать адрес из X-Forwarded-For и общий счётчик
export function rateLimiter(limit, windowMs, now = Date.now) {
  const hits = new Map();
  return (key) => {
    const t = now();
    const h = hits.get(key)?.filter((x) => t - x < windowMs) || [];
    h.push(t);
    hits.set(key, h);
    // Переполнение: убираем только записи без свежих попыток — живые счётчики не обнуляются
    if (hits.size > 50000) for (const [k, v] of hits) if (t - v.at(-1) >= windowMs) hits.delete(k);
    if (h.length > limit) throw new CoreError('too_many_requests', 429);
  };
}

// Статика с gzip и проверкой изменений (ETag): сжатая копия держится в памяти, пока файл не поменялся
function staticFiles(dir) {
  const cache = new Map();
  return async (rel) => {
    const path = join(dir, rel);
    const st = await stat(path).catch(() => null);
    if (!st?.isFile()) return null;
    const hit = cache.get(path);
    if (hit && hit.mtime === st.mtimeMs) return hit;
    const raw = await readFile(path);
    const ext = extname(rel);
    const file = { mtime: st.mtimeMs, raw, gz: COMPRESS.has(ext) ? gzipSync(raw) : null, etag: `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`, type: TYPES[ext] || 'application/octet-stream' };
    cache.set(path, file);
    return file;
  };
}

export function createApi(core, { staticDir = null, secureCookie = false } = {}) {
  const authLimit = rateLimiter(20, 10 * 60 * 1000);
  const tokenOf = (req) => (req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1) || null;
  const setSession = (res, t, maxAgeSec) => res.setHeader('set-cookie', `${COOKIE}=${t}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAgeSec}${secureCookie ? '; Secure' : ''}`);
  const me = (req) => core.session(tokenOf(req));
  const files = staticDir && staticFiles(staticDir);

  // Адреса API объявляют модули ядра (server/src/modules/*.js → core.routes); здесь только разбор пути
  const routes = core.routes.map((r) => {
    const names = [];
    const re = new RegExp('^' + r.path.replace(/:(\w+)/g, (_, n) => (names.push(n), '([^/]+)')) + '$');
    return { ...r, re, names };
  });

  return createServer(async (req, res) => {
    const headers = { 'x-content-type-options': 'nosniff', 'x-frame-options': 'SAMEORIGIN', 'referrer-policy': 'same-origin' };
    const send = (status, data) => {
      res.writeHead(status, { ...headers, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify(data));
    };
    try {
      const url = new URL(req.url, 'http://x');
      let pathname;
      try { pathname = decodeURIComponent(url.pathname); } catch { return send(404, { error: 'not_found' }); }
      for (const r of routes) {
        const m = r.method === req.method && url.pathname.match(r.re);
        if (!m) continue;
        // Защита от подделки запроса с чужого сайта: простая HTML-форма не умеет слать application/json
        if (req.method !== 'GET' && !(req.headers['content-type'] || '').startsWith('application/json')) throw new CoreError('bad_content_type', 415);
        const body = req.method === 'GET' ? {} : await readJson(req);
        // Ограничение частоты: адрес + поле (почта), см. rateLimiter
        if (r.limit) authLimit(`${req.socket.remoteAddress}|${String(body?.[r.limit] || '').trim().toLowerCase()}`);
        const token = tokenOf(req);
        const out = await r.run({
          body, token, query: url.searchParams,
          params: Object.fromEntries(r.names.map((n, i) => [n, decodeURIComponent(m[i + 1])])),
          user: () => core.session(token)
        });
        if (r.session === 'clear') setSession(res, '', 0);
        if (r.session === 'set' && out?.token) { setSession(res, out.token, SESSION_SEC); return send(200, { ok: true }); }
        return send(200, out);
      }
      if (!files || (req.method !== 'GET' && req.method !== 'HEAD') || pathname.startsWith('/api/')) return send(404, { error: 'not_found' });

      // Страница раздела — один и тот же каркас, модуль подгружает сам (по адресу)
      const page = pathname === '/' || PAGE_IDS.has(pathname.slice(1));
      const rel = page ? 'index.html' : normalize(pathname).replace(/^([/\\])+/, '');
      if (rel.startsWith('..')) return send(404, { error: 'not_found' });
      // Сравнение без учёта регистра: на macOS и Windows /LEGACY/… открывает тот же файл, что /legacy/…
      const low = rel.toLowerCase();
      if (low.startsWith('legacy/') && !PUBLIC_LEGACY.test(low)) {
        const user = me(req);
        // Сборку открываем только во встроенном окне оболочки, а не отдельной страницей со своим меню и всеми разделами.
        // shortcut: мешает случайному обходу, но не тому, кто скачает файлы сборки сам; полностью закроет перенос разделов в свои модули
        if (low === 'legacy/index.html' && req.headers['sec-fetch-dest'] === 'document') return send(403, { error: 'forbidden' });
        // Файл данных — только тем, у кого открыт раздел, который его читает
        const data = Object.entries(LEGACY_DATA).find(([prefix]) => low.startsWith(`legacy/assets/${prefix}-`));
        if (data && !core.me(user).modules.some((m) => data[1].includes(m))) return send(403, { error: 'forbidden' });
      }
      const file = await files(rel);
      if (!file && low.startsWith('legacy/karta/')) {
        res.writeHead(302, { location: KARTA_ORIGIN + rel.slice('legacy/'.length) + url.search });
        return res.end();
      }
      if (!file) return send(404, { error: 'not_found' });
      // Файлы сборки с хешем в имени не меняются — кешируем надолго; остальное браузер сверяет по ETag
      const immutable = low.startsWith('legacy/assets/');
      const h = { ...headers, 'content-type': file.type, etag: file.etag, vary: 'accept-encoding',
        'cache-control': immutable ? 'private, max-age=31536000, immutable' : 'private, no-cache' };
      if (req.headers['if-none-match'] === file.etag) { res.writeHead(304, h); return res.end(); }
      const gz = file.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
      if (gz) h['content-encoding'] = 'gzip';
      res.writeHead(200, h);
      res.end(req.method === 'HEAD' ? undefined : gz ? file.gz : file.raw);
    } catch (e) {
      if (e instanceof CoreError) return send(e.status, { error: e.code });
      console.error(e);
      send(500, { error: 'server_error' });
    }
  });
}
