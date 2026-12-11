// Правки карточек ЖК поверх выгрузки (app/modules/karta/editor.js): пометка «Выгодно» и наши тексты —
// описание, особенности, плашка, выгода агента. Данные фидов застройщиков здесь не правятся.
// Читают все с доступом к карте, пишет только роль с seesAll («Разработчик»).
import { CoreError } from '../kit.js';

// Поле → предел длины. Пустая строка — «как в выгрузке».
export const FIELDS = { about: 400, desc: 4000, adv: 3000, tag: 40, fee: 80 };

const clean = (b = {}) => {
  const out = {};
  if (b.hot === true) out.hot = true;
  for (const [k, n] of Object.entries(FIELDS)) {
    const v = typeof b[k] === 'string' ? b[k].replace(/\r/g, '').trim().slice(0, n) : '';
    if (v) out[k] = v;
  }
  return out;
};

export default (ctx) => {
  const canEdit = (u) => !!ctx.role(u.role)?.seesAll;
  const api = {
    kartaEdits(user) {
      ctx.need(user, 'karta');
      const edits = {}, meta = {}, can = canEdit(user);
      for (const r of ctx.all('SELECT e.zk, e.data, e.updated_at, u.name FROM karta_edits e LEFT JOIN users u ON u.id = e.updated_by')) {
        edits[r.zk] = JSON.parse(r.data);
        if (can) meta[r.zk] = { at: r.updated_at, by: r.name || '' }; // кто и когда правил — только редакторам (список правок)
      }
      return can ? { canEdit: true, edits, meta } : { canEdit: false, edits };
    },
    saveKartaEdit(user, zk, body) {
      ctx.need(user, 'karta');
      if (!canEdit(user)) throw new CoreError('forbidden', 403);
      if (!/^\d{1,9}$/.test(String(zk))) throw new CoreError('bad_request');
      const data = clean(body);
      if (Object.keys(data).length) ctx.run('INSERT OR REPLACE INTO karta_edits (zk, data, updated_by, updated_at) VALUES (?, ?, ?, ?)', +zk, JSON.stringify(data), user.id, ctx.now());
      else ctx.run('DELETE FROM karta_edits WHERE zk = ?', +zk);
      ctx.audit(user, 'karta.edit', String(zk), Object.keys(data).join(','));
      return { ...data, _meta: { at: ctx.now(), by: user.name || '' } };
    }
  };
  const routes = [
    { method: 'GET', path: '/api/karta/edits', run: (r) => api.kartaEdits(r.user()) },
    { method: 'PUT', path: '/api/karta/edits/:zk', run: (r) => api.saveKartaEdit(r.user(), r.params.zk, r.body) }
  ];
  return { api, routes };
};
