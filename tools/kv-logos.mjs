// Логотипы застройщиков для «КВ застройщиков»: с официального сайта каждого застройщика → app/modules/commission/logos/.
//   node tools/kv-logos.mjs [sites.json]   — sites.json: { "Застройщик": "домен" | null } (по умолчанию — logos/index.json)
// Что берём с главной страницы (по порядку): <img> с «logo» в адресе/классе/alt → встроенный <svg> с «logo» →
// apple-touch-icon → иконка сайта. Растровые файлы проверяются по сигнатуре; SVG — без скриптов, обработчиков и внешних
// ссылок (их отдаёт наш сервер — скрипт в SVG выполнился бы на нашем адресе). Уже скачанные логотипы не перекачиваются.
// Итог — logos/index.json: { "Застройщик": { site, logo, dark?, rejected? } }, его читает commission/index.js.
// После скачивания логотипы смотрят глазами: белый на прозрачном → "dark": true (тёмная плашка),
// чужой знак (студия, заглушка домена, баннер) → "rejected": true — такой сайт больше не перекачивается.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const DIR = new URL('../app/modules/commission/logos/', import.meta.url);
const INDEX = new URL('index.json', DIR);
const MAX = 400 * 1024;
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36';

const get = async (url, max = 3 * 1024 * 1024) => {
  const r = await fetch(url, { headers: { 'user-agent': UA, accept: '*/*' }, redirect: 'follow', signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error('http ' + r.status);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > max) throw new Error('слишком большой');
  return { buf, url: r.url, type: r.headers.get('content-type') || '' };
};
const attr = (tag, name) => { const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag); return m ? m[1] ?? m[2] : undefined; };
const abs = (u, base) => { try { const x = new URL(u.replace(/&amp;/g, '&'), base); return /^https?:$/.test(x.protocol) ? x.href : null; } catch { return null; } };

// Безопасный SVG: только разметка рисунка
export function cleanSvg(text) {
  const s = String(text).replace(/<\?xml[^>]*>|<!DOCTYPE[^>]*>|<!--[\s\S]*?-->/gi, '').trim();
  if (!/^<svg[\s>]/i.test(s) || !/<\/svg>\s*$/i.test(s)) return null;
  if (/<(script|foreignObject|iframe|object|embed|a)\b|\son\w+\s*=|javascript:|@import|url\(\s*["']?\s*(?!#)/i.test(s)) return null;
  // ссылки — только внутрь рисунка (#id) или на встроенную картинку (data:image)
  for (const m of s.matchAll(/(?:xlink:)?href\s*=\s*["']([^"']*)/gi)) if (!/^(#|data:image\/(png|jpe?g|webp|gif);)/i.test(m[1].trim())) return null;
  return /\sxmlns=/.test(s) ? s : s.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
}
// Растровое изображение по сигнатуре → расширение
const kind = (b) => b[0] === 0x89 && b[1] === 0x50 ? 'png' : b[0] === 0xff && b[1] === 0xd8 ? 'jpg' : b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP' ? 'webp'
  : b.slice(0, 3).toString() === 'GIF' ? 'gif' : b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0 ? 'ico' : null;

async function logoOf(site) {
  const home = await get('https://' + site + '/');
  const html = home.buf.toString('utf8'), base = home.url;
  // Сначала то, что в шапке сайта; значки веб-студий и CMS из подвала («сделано в …») не берём
  const head = (/<header\b[\s\S]*?<\/header>/i.exec(html) || { index: -1, 0: '' });
  const inHead = (i) => i >= head.index && i < head.index + head[0].length;
  const STUDIO = /ida[-_ ]?(project|lite)|idalite|wordpress|bitrix|tilda|made[-_ ]?by|developer|studio|sale|banner|partner|award|footer/i;
  const found = [];
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
    const t = m[0], src = attr(t, 'src') || attr(t, 'data-src');
    const around = html.slice(Math.max(0, m.index - 200), m.index);
    if (src && /logo/i.test(t) && !/data:/i.test(src) && !STUDIO.test(t) && !STUDIO.test(around)) found.push({ at: m.index, url: abs(src, base) });
  }
  for (const m of html.matchAll(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi)) {
    const before = html.slice(Math.max(0, m.index - 300), m.index);
    if ((/logo/i.test(m[0].slice(0, 300)) || /logo[^<]*$/i.test(before)) && !STUDIO.test(before.slice(-200))) found.push({ at: m.index, svg: m[0] });
  }
  const cands = [...found.filter((c) => inHead(c.at)), ...found.filter((c) => !inHead(c.at))];
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const rel = attr(m[0], 'rel') || '', href = attr(m[0], 'href');
    if (href && /apple-touch-icon/i.test(rel)) cands.push({ url: abs(href, base) });
  }
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const rel = attr(m[0], 'rel') || '', href = attr(m[0], 'href');
    if (href && /(^|\s)icon(\s|$)/i.test(rel)) cands.push({ url: abs(href, base) });
  }
  cands.push({ url: abs('/favicon.ico', base) });
  for (const c of cands) {
    try {
      if (c.svg) { const s = cleanSvg(c.svg); if (s && s.length > 200) return { ext: 'svg', data: Buffer.from(s) }; continue; }
      if (!c.url) continue;
      const { buf } = await get(c.url, MAX);
      const k = kind(buf);
      if (k && buf.length > 300) return { ext: k, data: buf };
      const s = !k && cleanSvg(buf.toString('utf8'));
      if (s) return { ext: 'svg', data: Buffer.from(s) };
    } catch {}
  }
  return null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const src = process.argv[2] ? JSON.parse(await readFile(process.argv[2], 'utf8')) : null;
  const old = existsSync(INDEX) ? JSON.parse(await readFile(INDEX, 'utf8')) : {};
  const sites = src || Object.fromEntries(Object.entries(old).map(([k, v]) => [k, v.site]));
  await mkdir(DIR, { recursive: true });
  const out = {};
  let ok = 0;
  for (const [name, site] of Object.entries(sites)) {
    const prev = old[name];
    if (!site) { out[name] = { site: null, logo: null }; continue; }
    if (prev?.site === site && prev.rejected) { out[name] = prev; continue; }
  if (prev?.site === site && prev.logo && existsSync(new URL(prev.logo, DIR))) { out[name] = prev; ok++; continue; }
    const got = await logoOf(site).catch(() => null);
    const file = got && createHash('sha1').update(name).digest('hex').slice(0, 12) + '.' + got.ext;
    if (got) { await writeFile(new URL(file, DIR), got.data); ok++; }
    out[name] = { site, logo: file || null };
    console.log(got ? '✓' : '✗', name, site, file || '');
  }
  await writeFile(INDEX, JSON.stringify(out, null, 1) + '\n');
  console.log(`Логотипы: ${ok} из ${Object.keys(out).length}`);
}
