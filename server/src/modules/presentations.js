// Презентации для клиента из лотов «Карты ЖК»: сотрудник с доступом к карте сохраняет подборку и получает ссылку.
// Ссылка открывается без входа (app/modules/karta/share.html) и отдаёт только сохранённое здесь: поля лота — по белому
// списку, без комиссии, пометок для агентов и ссылок на сайт застройщика. Контакты — только того, кто создал подборку.
import { randomBytes } from 'node:crypto';
import { CoreError } from '../kit.js';

export const MAX_LOTS = 30;
export const KEEP_MS = 90 * 24 * 60 * 60 * 1000; // ссылка живёт 90 дней
const MAX_IMG = 300_000; // символов на одну планировку (data-URL); вся подборка ограничена MAX_BODY маршрута
export const MAX_BODY = 4 * 1024 * 1024;
export const MAX_PER_DAY = 200; // подборок от одного сотрудника за сутки: каждая до 4 МБ — без предела можно забить диск

const str = (v, n = 160) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, n) : '');
const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
// Картинка — внешний https-адрес или растровый data-URL (SVG не берём: в нём может быть скрипт)
const img = (v) => (typeof v === 'string' && v.length <= MAX_IMG && /^(https:\/\/[^\s"'<>]+|data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+)$/.test(v) ? v : '');

export function cleanLot(l) {
  if (!l || typeof l !== 'object') throw new CoreError('bad_request');
  const lot = {
    zk: str(l.zk), dev: str(l.dev), addr: str(l.addr, 240), metro: str(l.metro, 160),
    type: str(l.type, 60), a: num(l.a), la: num(l.la), ka: num(l.ka), fl: num(l.fl), fls: num(l.fls),
    b: str(l.b, 80), sec: str(l.sec, 40), no: str(l.no, 40), q: str(l.q, 40), done: l.done === true, d: str(l.d, 80),
    p: num(l.p), p0: num(l.p0), pe: /^\d{4}-\d{2}-\d{2}$/.test(l.pe || '') ? l.pe : '', ppm: num(l.ppm),
    feat: Array.isArray(l.feat) ? l.feat.slice(0, 12).map((x) => str(x, 60)).filter(Boolean) : [],
    plan: img(l.plan)
  };
  if (!lot.zk || lot.p === null) throw new CoreError('bad_request');
  return lot;
}

export default (ctx) => {
  const api = {
    async createPresentation(user, body = {}) {
      await ctx.need(user, 'karta');
      if ((await ctx.one('SELECT COUNT(*) AS n FROM presentations WHERE created_by = ? AND created_at > ?', user.id, ctx.now() - 86400000)).n >= MAX_PER_DAY) throw new CoreError('too_many_requests', 429);
      const lots = Array.isArray(body.lots) ? body.lots : [];
      if (!lots.length || lots.length > MAX_LOTS) throw new CoreError('bad_request');
      const agent = body.contacts === false ? null : { name: user.name || '', phone: user.phone_enc ? ctx.cipher.decrypt(user.phone_enc) : '' };
      const data = { title: str(body.title, 120) || 'Подборка квартир', client: str(body.client, 120), agent, lots: lots.map(cleanLot), createdAt: ctx.now() };
      const id = randomBytes(12).toString('base64url'); // 96 бит — ссылку не подобрать перебором
      await ctx.run('DELETE FROM presentations WHERE expires_at < ?', ctx.now());
      await ctx.run('INSERT INTO presentations (id, data, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?)', id, JSON.stringify(data), user.id, ctx.now(), ctx.now() + KEEP_MS);
      return { id, expiresAt: ctx.now() + KEEP_MS };
    },
    // Без входа: только по ссылке, только пока не истекла
    async presentation(id) {
      const row = /^[\w-]{16}$/.test(String(id)) && await ctx.one('SELECT data, expires_at FROM presentations WHERE id = ?', String(id));
      if (!row || row.expires_at < ctx.now()) throw new CoreError('not_found', 404);
      return JSON.parse(row.data);
    }
  };
  const routes = [
    { method: 'POST', path: '/api/karta/presentations', maxBody: MAX_BODY, run: async (r) => api.createPresentation(await r.user(), r.body) },
    { method: 'GET', path: '/api/karta/p/:id', run: (r) => api.presentation(r.params.id) }
  ];
  return { api, routes };
};
