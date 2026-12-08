// Метрика генераций по форматам: «Калькулятор», «Пошагово», «Подробно».
// Работает только на странице claude.ai (общая база `db` + `user`). Локально и у тех, кто не может писать в базу, — молча ничего не делает.
// Каждая генерация — отдельная запись (счётчик «прочитал–прибавил–записал» в этой базе ненадёжен).
// Структура: metrics/<id человека> — отметка, metrics/<id>/events/<авто> — {format, slides, at}.
// Права (в capabilities при публикации): каждый пишет только своё, читает всё только владелец страницы.

export const FORMATS = { calc: 'Калькулятор', simple: 'Пошагово', pro: 'Подробно' };

const use = (name) => (window.claude?.use ? window.claude.use(name).catch(() => null) : Promise.resolve(null));
let queue = Promise.resolve();

export function trackGeneration(format, slides) {
  // по одной записи за раз; ошибки метрики не должны мешать скачиванию
  queue = queue.then(async () => {
    const [db, user] = await Promise.all([use('db'), use('user')]);
    if (!db || !user || (await user.can('data.write')) === false) return;
    const id = await user.id();
    if (!id) return;
    const me = db.doc(`metrics/${id}`);
    if (!(await me.get()).exists) await me.set({ since: Date.now() });
    await me.collection('events').add({ format, slides, at: Date.now() });
  }).catch(() => {});
  return queue;
}

export async function isOwner() {
  const user = await use('user');
  return (await user?.isOwner()) ?? false;
}

// Сводка для владельца: по каждому формату — генерации, слайды, люди; всего и за 7 дней.
export async function readMetrics() {
  const db = await use('db');
  if (!db) return null;
  const people = (await db.collection('metrics').get()).docs;
  const weekAgo = Date.now() - 7 * 864e5;
  const out = Object.fromEntries(Object.keys(FORMATS).map((k) => [k, { gens: 0, slides: 0, week: 0, people: new Set() }]));
  for (const p of people) {
    const events = (await db.collection(`metrics/${p.id}/events`).get()).docs;
    for (const e of events) {
      const d = e.data();
      const row = out[d.format];
      if (!row) continue;
      row.gens += 1;
      row.slides += Number(d.slides) || 0;
      if (d.at >= weekAgo) row.week += 1;
      row.people.add(p.id);
    }
  }
  return out;
}
