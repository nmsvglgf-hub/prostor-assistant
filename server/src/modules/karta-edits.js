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
  const canEdit = async (u) => !!(await ctx.role(u.role))?.seesAll;
  // Запись целиком заменяет прежнюю (как INSERT OR REPLACE)
  const SAVE = ctx.mssql
    ? `MERGE karta_edits WITH (HOLDLOCK) AS e USING (SELECT ? AS zk, ? AS data, ? AS updated_by, ? AS updated_at) AS s ON e.zk = s.zk
      WHEN MATCHED THEN UPDATE SET data = s.data, updated_by = s.updated_by, updated_at = s.updated_at
      WHEN NOT MATCHED THEN INSERT (zk, data, updated_by, updated_at) VALUES (s.zk, s.data, s.updated_by, s.updated_at);`
    : 'INSERT OR REPLACE INTO karta_edits (zk, data, updated_by, updated_at) VALUES (?, ?, ?, ?)';
  const api = {
    async kartaEdits(user) {
      await ctx.need(user, 'karta');
      const edits = {}, meta = {}, can = await canEdit(user);
      for (const r of await ctx.all('SELECT e.zk, e.data, e.updated_at, u.name FROM karta_edits e LEFT JOIN users u ON u.id = e.updated_by')) {
        edits[r.zk] = JSON.parse(r.data);
        if (can) meta[r.zk] = { at: r.updated_at, by: r.name || '' }; // кто и когда правил — только редакторам (список правок)
      }
      return can ? { canEdit: true, edits, meta } : { canEdit: false, edits };
    },
    async saveKartaEdit(user, zk, body) {
      await ctx.need(user, 'karta');
      if (!(await canEdit(user))) throw new CoreError('forbidden', 403);
      if (!/^\d{1,9}$/.test(String(zk))) throw new CoreError('bad_request');
      const data = clean(body);
      if (Object.keys(data).length) await ctx.run(SAVE, +zk, JSON.stringify(data), user.id, ctx.now());
      else await ctx.run('DELETE FROM karta_edits WHERE zk = ?', +zk);
      await ctx.audit(user, 'karta.edit', String(zk), Object.keys(data).join(','));
      return { ...data, _meta: { at: ctx.now(), by: user.name || '' } };
    }
  };
  const routes = [
    { method: 'GET', path: '/api/karta/edits', run: async (r) => api.kartaEdits(await r.user()) },
    { method: 'PUT', path: '/api/karta/edits/:zk', run: async (r) => api.saveKartaEdit(await r.user(), r.params.zk, r.body) }
  ];
  return { api, routes };
};
