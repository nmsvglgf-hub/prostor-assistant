// HTTP API ядра поверх node:http. Ответы — JSON. Сессия — cookie HttpOnly, SameSite=Strict.
// Статика: у каждого раздела свой адрес (/stats, /dev-console…) — на любой из них отдаётся один каркас index.html.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, normalize, extname } from 'node:path';
import { gzipSync } from 'node:zlib';
import { CoreError } from './core.js';
import { MODULE_IDS, PAGES, LEGACY_DATA } from '../../app/core/catalog.js';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2'
};
const COMPRESS = new Set(['.html', '.js', '.css', '.json', '.svg']);
const COOKIE = 'pa_session';
const MAX_BODY = 64 * 1024;
const SESSION_SEC = 12 * 3600;
// Фиды, фото и галереи карты забирает на сервер server/src/karta-sync.js. Пока не забрал — обложки и фиды берём с опубликованной сборки ПРОСТОРа.
// shortcut: запасной внешний адрес на время альфы; на своих серверах после первого karta-sync его можно убрать
const KARTA_ORIGIN = 'https://yushkaaa1818-max.github.io/trade-in-prostor/assistant/';
// Адреса страниц: любой раздел каталога, профиль, центр управления, вход
const PAGE_IDS = new Set([...MODULE_IDS, ...PAGES, 'login']);
// Открыто без входа: стили, шрифты и картинки сборки (на них нарисован экран входа). Скрипты с данными — только после входа.
const PUBLIC_LEGACY = /^legacy\/assets\/[^/]+\.(css|woff2|png)$/;

function readJson(req, max = MAX_BODY) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (ch) => {
      size += ch.length;
      // Остаток тела не копим и не читаем дальше; соединение закроется после ответа 413 (destroy оборвал бы и сам ответ)
      if (size > max) { reject(new CoreError('too_large', 413)); req.removeAllListeners('data'); req.pause(); return; }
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
    hits.set(key, h);
    // Сверх лимита попытки не копим — иначе список растёт и каждый запрос перебирает его целиком
    if (h.length >= limit) throw new CoreError('too_many_requests', 429);
    h.push(t);
    // Переполнение: убираем только записи без свежих попыток — живые счётчики не обнуляются
    if (hits.size > 50000) for (const [k, v] of hits) if (t - v.at(-1) >= windowMs) hits.delete(k);
  };
}

// Статика с gzip и проверкой изменений (ETag): текстовые файлы (с сжатой копией) держатся в памяти, пока не поменялись.
// Картинки в память не кладём — их сотни мегабайт (фото карты); читаются с диска, браузер кеширует их сам.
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
    if (file.gz) cache.set(path, file);
    return file;
  };
}

export function createApi(core, { staticDir = null, secureCookie = false, trustProxy = false } = {}) {
  const authLimit = rateLimiter(20, 10 * 60 * 1000);
  // Запрос доступа: почту можно менять бесконечно, поэтому ещё и лимит на один адрес — не больше 10 в час
  const ipLimit = rateLimiter(10, 60 * 60 * 1000);
  // Вход с одного адреса на любые почты: каждая попытка — scrypt (32 МБ, ~40 мс), без общего предела перебор почт грузит сервер
  const loginIpLimit = rateLimiter(300, 10 * 60 * 1000);
  // За обратным прокси (PA_TRUST_PROXY=1) адрес сотрудника — последний в X-Forwarded-For: его дописал наш прокси, раньше — что угодно от клиента
  const ipOf = (req) => (trustProxy && String(req.headers['x-forwarded-for'] || '').split(',').at(-1).trim()) || req.socket.remoteAddress || '';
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
    // CSP без списка источников: сборка ПРОСТОРа и карта грузят скрипты и стили отовсюду; закрыты плагины, чужой <base> и встраивание
    const headers = { 'x-content-type-options': 'nosniff', 'x-frame-options': 'SAMEORIGIN', 'referrer-policy': 'same-origin',
      'content-security-policy': "object-src 'none'; base-uri 'self'; frame-ancestors 'self'",
      ...(secureCookie ? { 'strict-transport-security': 'max-age=31536000' } : {}) };
    const send = (status, data) => {
      const h = { ...headers, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', vary: 'accept-encoding' };
      let body = JSON.stringify(data) ?? '';
      // Большие ответы (рейтинг ЕРЗ — сотни КБ) сжимаем, как статику; мелкие — нет смысла
      if (body.length > 8192 && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) { body = gzipSync(body); h['content-encoding'] = 'gzip'; }
      res.writeHead(status, h);
      res.end(body);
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
        const body = req.method === 'GET' ? {} : await readJson(req, r.maxBody); // свой предел — у маршрутов с картинками (презентации карты)
        // Ограничение частоты: адрес + поле (почта), см. rateLimiter
        const ip = ipOf(req);
        if (r.limit) loginIpLimit(ip);
        if (r.limit) authLimit(`${ip}|${String(body?.[r.limit] || '').trim().toLowerCase()}`);
        if (r.ipLimit) ipLimit(ip);
        const token = tokenOf(req);
        const out = await r.run({
          body, token, ip, query: url.searchParams,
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
      // Сравнение без учёта регистра и вида букв: на macOS /LEGACY/… и /moduleſ/… (ſ = s) открывают тот же файл, что /legacy/… и /modules/…
      const low = rel.normalize('NFKC').toLowerCase();
      // Имя, которое диск понимает иначе, чем проверка ниже (ſ, K, лигатуры), — не отдаём: допуск проверяется по low
      if (low !== rel.toLowerCase()) return send(404, { error: 'not_found' });
      if (low.startsWith('legacy/') && !PUBLIC_LEGACY.test(low)) {
        const user = me(req);
        // Сборку открываем только во встроенном окне оболочки, а не отдельной страницей со своим меню и всеми разделами.
        // shortcut: мешает случайному обходу, но не тому, кто скачает файлы сборки сам; полностью закроет перенос разделов в свои модули
        if (low === 'legacy/index.html' && req.headers['sec-fetch-dest'] === 'document') return send(403, { error: 'forbidden' });
        // Файл данных — только тем, у кого открыт раздел, который его читает
        const data = Object.entries(LEGACY_DATA).find(([prefix]) => low.startsWith(`legacy/assets/${prefix}-`));
        if (data && !core.me(user).modules.some((m) => data[1].includes(m))) return send(403, { error: 'forbidden' });
      }
      // Данные своего раздела (modules/<id>/data, у карты ещё фото и фиды) — только тем, у кого раздел открыт
      const own = low.match(/^modules\/([^/]+)\/(data|img|gal|feeds|media)\//);
      // Фото ЖК (обложки img/, галереи gal/ и их файлы media/) показывают и брокер-туры, и КВ застройщиков — у АУП и консультанта карты может не быть
      if (own && !core.me(me(req)).modules.some((m) => m === own[1] || (own[1] === 'karta' && ['img', 'gal', 'media'].includes(own[2]) && ['tours', 'commission'].includes(m)))) return send(403, { error: 'forbidden' });
      const file = await files(rel);
      if (!file && own?.[1] === 'karta' && ['img', 'feeds'].includes(own[2])) {
        res.writeHead(302, { location: KARTA_ORIGIN + 'karta/' + rel.slice('modules/karta/'.length) + url.search });
        return res.end();
      }
      if (!file) return send(404, { error: 'not_found' });
      // Файлы сборки с хешем в имени не меняются — кешируем надолго; остальное браузер сверяет по ETag
      // Имя = хеш содержимого (сборка, фото карты) — не меняется, кешируем на год
      const immutable = low.startsWith('legacy/assets/') || low.startsWith('modules/karta/media/');
      const h = { ...headers, 'content-type': file.type, etag: file.etag, vary: 'accept-encoding',
        'cache-control': immutable ? 'private, max-age=31536000, immutable' : 'private, no-cache' };
      if (req.headers['if-none-match'] === file.etag) { res.writeHead(304, h); return res.end(); }
      const gz = file.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
      if (gz) h['content-encoding'] = 'gzip';
      res.writeHead(200, h);
      res.end(req.method === 'HEAD' ? undefined : gz ? file.gz : file.raw);
    } catch (e) {
      if (e instanceof CoreError) {
        if (e.status === 413) res.setHeader('connection', 'close');
        return send(e.status, { error: e.code });
      }
      if (e instanceof URIError) return send(404, { error: 'not_found' }); // битая %-кодировка в параметре адреса
      console.error(e);
      send(500, { error: 'server_error' });
    }
  });
}
