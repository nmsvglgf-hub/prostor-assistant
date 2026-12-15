// Фиды от застройщиков (вкладка центра управления): ссылка на XML-фид застройщика → квартиры его ЖК на карте.
// Только владельцам. Разбор и запись файлов карты — dev-feeds.js; ссылки и итог последней загрузки — таблица developer_feeds.
// Обновляются сами раз в 6 часов (main.js → syncDevFeeds), после сохранения ссылки — сразу.
import { CoreError } from '../kit.js';
import { KARTA_DIR, kartaDevelopers, feedState, fetchFeed, privateHost, applyDeveloperFeed, dropDeveloperFeed } from '../dev-feeds.js';

const okUrl = (s) => { try { const u = new URL(s); return /^https?:$/.test(u.protocol) && !u.username && !u.password && !privateHost(s); } catch { return false; } };

export default (ctx) => {
  const dir = ctx.karta?.dir || KARTA_DIR;
  const get = ctx.karta?.fetch || fetch;
  let queue = Promise.resolve();
  // index.json и flats.json общие — записи по очереди; сбой одной записи очередь не останавливает
  const serial = (fn) => (queue = queue.catch(() => {}).then(fn));

  // Скачать и разложить фид одного застройщика; итог (или ошибка) — в базу
  const syncOne = (developer) => serial(async () => {
    const row = await ctx.one('SELECT url FROM developer_feeds WHERE developer = ?', developer);
    if (!row) return;
    const zks = (await kartaDevelopers(dir))[developer] || [];
    try {
      const r = await applyDeveloperFeed(developer, await fetchFeed(row.url, get), zks, dir, ctx.now());
      await ctx.run('UPDATE developer_feeds SET synced_at = ?, ok = 1, error = NULL, zk = ?, flats = ?, unmatched = ? WHERE developer = ?',
        ctx.now(), JSON.stringify(r.zk), r.flats, JSON.stringify(r.unmatched), developer);
    } catch (e) {
      // Старые квартиры на карте остаются до следующей удачной загрузки — карта не пустеет из-за сбоя у застройщика
      await ctx.run('UPDATE developer_feeds SET synced_at = ?, ok = 0, error = ? WHERE developer = ?', ctx.now(), String(e.message).slice(0, 300), developer);
      ctx.log(`Фид «${developer}»:`, e.message);
    }
  });

  const api = {
    async devFeeds(user) {
      ctx.owner(user);
      const [devs, { has, own }] = await Promise.all([kartaDevelopers(dir), feedState(dir)]);
      const rows = Object.fromEntries((await ctx.all('SELECT * FROM developer_feeds')).map((r) => [r.developer, r]));
      return Object.entries(devs).sort(([a], [b]) => a.localeCompare(b, 'ru')).map(([name, zks]) => {
        const r = rows[name];
        const list = zks.map((z) => ({ ...z, feed: has(z.i), own: own[z.i] === name }));
        // ok — фид по нашей ссылке загружен; error — ссылка есть, но последняя загрузка не удалась;
        // legacy — квартиры есть из прежней выгрузки карты, своей ссылки нет; none — фида нет
        const status = r ? (r.ok === 0 ? 'error' : r.ok ? 'ok' : 'wait') : list.some((z) => z.feed) ? 'legacy' : 'none';
        return { name, status, zk: list, url: r?.url || '', syncedAt: r?.synced_at || null, error: r?.error || '', flats: r?.flats ?? null,
          unmatched: r?.unmatched ? JSON.parse(r.unmatched) : [] };
      });
    },
    // Пустая ссылка — отключить фид: его ЖК уходят из списка карты (прежняя выгрузка вернётся со следующим karta-sync)
    async saveDevFeed(user, body = {}) {
      ctx.owner(user);
      const developer = typeof body.developer === 'string' ? body.developer : '';
      const url = typeof body.url === 'string' ? body.url.trim() : '';
      if (!Object.hasOwn(await kartaDevelopers(dir), developer)) throw new CoreError('not_found', 404);
      if (url && (url.length > 2000 || !okUrl(url))) throw new CoreError('bad_url');
      if (!url) {
        await ctx.run('DELETE FROM developer_feeds WHERE developer = ?', developer);
        await serial(() => dropDeveloperFeed(developer, dir));
      } else {
        await ctx.run(ctx.mssql
          ? `MERGE developer_feeds WITH (HOLDLOCK) AS f USING (SELECT ? AS developer, ? AS url, ? AS updated_by, ? AS updated_at) AS s ON f.developer = s.developer
            WHEN MATCHED THEN UPDATE SET url = s.url, updated_by = s.updated_by, updated_at = s.updated_at, ok = NULL, error = NULL
            WHEN NOT MATCHED THEN INSERT (developer, url, updated_by, updated_at) VALUES (s.developer, s.url, s.updated_by, s.updated_at);`
          : `INSERT INTO developer_feeds (developer, url, updated_by, updated_at) VALUES (?, ?, ?, ?)
          ON CONFLICT (developer) DO UPDATE SET url = excluded.url, updated_by = excluded.updated_by, updated_at = excluded.updated_at, ok = NULL, error = NULL`,
        developer, url, user.id, ctx.now());
        await syncOne(developer);
      }
      await ctx.audit(user, url ? 'feed.set' : 'feed.drop', developer, url ? new URL(url).host : '');
      return (await api.devFeeds(user)).find((d) => d.name === developer);
    },
    async syncDevFeed(user, developer) {
      ctx.owner(user);
      developer = String(developer ?? ''); // из тела запроса: число в MS SQL сравнивалось бы с текстом как число
      if (!(await ctx.one('SELECT 1 AS x FROM developer_feeds WHERE developer = ?', developer))) throw new CoreError('not_found', 404);
      await syncOne(developer);
      return (await api.devFeeds(user)).find((d) => d.name === developer);
    },
    // По расписанию (main.js): все ссылки по очереди
    async syncDevFeeds() {
      for (const { developer } of await ctx.all('SELECT developer FROM developer_feeds')) await syncOne(developer);
    }
  };
  const routes = [
    { method: 'GET', path: '/api/control/feeds', run: async (r) => api.devFeeds(await r.user()) },
    { method: 'PUT', path: '/api/control/feeds', run: async (r) => api.saveDevFeed(await r.user(), r.body) },
    { method: 'POST', path: '/api/control/feeds/sync', run: async (r) => api.syncDevFeed(await r.user(), r.body?.developer) }
  ];
  return { api, routes };
};
