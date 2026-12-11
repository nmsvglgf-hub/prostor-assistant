// Центр управления → «Фиды от застройщиков»: все застройщики карты новостроек, у кого фид работает, а у кого нет.
// Владелец вставляет ссылку на XML-фид (формат Яндекс Недвижимости) — сервер сразу его загружает и раскладывает
// квартиры по ЖК карты (server/src/modules/dev-feeds.js), дальше обновляет сам раз в 6 часов. Только владельцам.
import { api, esc, when, say, busy, ask } from '../../core/ui.js';
import { CONTROL_TABS } from '../../core/catalog.js';
import { enterWhen } from '../../core/drops.js';

const STATUS = {
  ok: ['Фид работает', 'df-ok'], error: ['Фид не работает', 'df-bad'], wait: ['Загружается', 'df-wait'],
  legacy: ['Квартиры из прежней выгрузки', 'df-old'], none: ['Нет фида', 'df-none']
};
const FILTERS = [['all', 'Все'], ['broken', 'Без фида или с ошибкой'], ['ok', 'Работают']];
const broken = (d) => d.status !== 'ok';
const tabs = `<nav class="seg" aria-label="Центр управления" style="margin-bottom:16px">${CONTROL_TABS.map((t) =>
  `<a class="seg__btn" href="/${t.id}"${t.id === 'dev-feeds' ? ' aria-current="page" aria-pressed="true"' : ''}>${esc(t.title)}</a>`).join('')}</nav>`;

const STYLE = `<style>
.df-bar{display:flex;gap:12px;flex-wrap:wrap;align-items:center;margin-bottom:16px}
.df-bar .input{flex:1 1 240px;max-width:360px}
.df-list{display:grid;gap:12px}
.df-item{padding:16px 20px}
.df-head{display:flex;gap:12px;align-items:baseline;flex-wrap:wrap}
.df-head h2{margin:0;font-size:17px;font-weight:600;overflow-wrap:anywhere}
.df-st{font-size:13px;font-weight:600;border-radius:999px;padding:2px 10px;white-space:nowrap}
.df-ok{color:var(--ok);background:color-mix(in srgb,var(--ok) 12%,transparent)}
.df-bad{color:var(--bad);background:color-mix(in srgb,var(--bad) 12%,transparent)}
.df-wait,.df-old{color:var(--fg-muted);background:var(--surface-2)}
.df-none{color:var(--fg-muted);border:1px dashed var(--line)}
.df-zk{display:flex;flex-wrap:wrap;gap:6px 14px;margin:8px 0 0;padding:0;list-style:none;font-size:14px;color:var(--fg-muted)}
.df-zk li::before{content:"";display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px;background:var(--line);vertical-align:1px}
.df-zk li.on{color:inherit}.df-zk li.on::before{background:var(--ok)}
.df-meta{font-size:13px;color:var(--fg-muted);margin-top:8px}
.df-err{font-size:13px;color:var(--bad);margin-top:6px;overflow-wrap:anywhere}
.df-item details{margin-top:10px}
.df-item summary{cursor:pointer;color:var(--accent);font-size:14px;font-weight:600;width:max-content}
.df-form{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}
.df-form .input{flex:1 1 320px;min-width:0}
</style>`;

export default {
  id: 'dev-feeds',
  title: 'Фиды от застройщиков',
  render: () => `${STYLE}<div class="page-head"><div class="page-head__text"><span class="eyebrow">Управление</span><h1 class="h1">Центр управления</h1>
      <p class="lead">Фиды застройщиков для карты новостроек. Вставьте ссылку на XML-фид (формат Яндекс Недвижимости) — квартиры появятся в карточках ЖК и обновятся сами раз в 6 часов.</p></div></div>
    ${tabs}
    <div class="notice" data-msg hidden role="status" style="margin-bottom:16px"></div>
    <div class="df-bar"><input class="input" type="search" data-q placeholder="Найти застройщика или ЖК" aria-label="Найти застройщика или ЖК">
      <nav class="seg" aria-label="Показать">${FILTERS.map(([id, t], i) => `<button class="seg__btn" type="button" data-f="${id}" aria-pressed="${i === 0}">${t}</button>`).join('')}</nav>
      <span class="muted" data-count aria-live="polite"></span></div>
    <div class="df-list" data-list></div>`,

  mount(root) {
    const $ = (s) => root.querySelector(s);
    const msg = $('[data-msg]');
    let list = [], filter = 'all';

    const item = (d) => {
      const [label, cls] = STATUS[d.status];
      const own = d.zk.filter((z) => z.feed).length;
      return `<article class="card df-item" data-dev="${esc(d.name)}"><div class="df-head"><h2>${esc(d.name)}</h2><span class="df-st ${cls}">${label}</span>
        <span class="muted">ЖК с квартирами: ${own} из ${d.zk.length}${d.flats != null ? ` · квартир в фиде: ${d.flats.toLocaleString('ru-RU')}` : ''}</span></div>
        <ul class="df-zk" aria-label="ЖК застройщика">${d.zk.map((z) => `<li class="${z.feed ? 'on' : ''}">${esc(z.n)}<span class="sr-only">${z.feed ? ' — есть квартиры' : ' — нет фида'}</span></li>`).join('')}</ul>
        ${d.syncedAt ? `<div class="df-meta">Последняя загрузка: ${esc(when(d.syncedAt))}</div>` : ''}
        ${d.error ? `<div class="df-err">Ошибка: ${esc(d.error)}</div>` : ''}
        ${d.unmatched.length ? `<div class="df-err">Не нашли на карте ЖК из фида: ${esc(d.unmatched.join(', '))}. Их квартиры не показаны.</div>` : ''}
        <details${broken(d) ? ' open' : ''}><summary>${d.url ? 'Ссылка на фид' : 'Добавить фид'}</summary>
          <form class="df-form" data-form><input class="input" type="url" name="url" value="${esc(d.url)}" placeholder="https://…/feed.xml" maxlength="2000" aria-label="Ссылка на фид: ${esc(d.name)}">
            <button class="btn btn--primary" type="submit">${d.url ? 'Сохранить' : 'Подключить'}</button>
            ${d.url ? '<button class="btn btn--ghost" type="button" data-sync>Обновить сейчас</button><button class="btn btn--ghost" type="button" data-drop>Отключить</button>' : ''}</form></details></article>`;
    };

    const count = () => { $('[data-count]').textContent = `Работают ${list.filter((d) => !broken(d)).length} из ${list.length}`; };
    function draw() {
      const q = $('[data-q]').value.trim().toLowerCase();
      const shown = list.filter((d) => (filter === 'all' || (filter === 'ok') !== broken(d))
        && (!q || d.name.toLowerCase().includes(q) || d.zk.some((z) => z.n.toLowerCase().includes(q))));
      count();
      $('[data-list]').innerHTML = shown.length ? shown.map(item).join('') : '<div class="empty">Никого не нашли</div>';
    }
    const load = () => api('/api/control/feeds').then((l) => { list = l; draw(); });
    // Одна карточка после сохранения — остальной список и прокрутка на месте
    const replace = (d) => {
      list = list.map((x) => (x.name === d.name ? d : x));
      count();
      const el = [...root.querySelectorAll('[data-dev]')].find((x) => x.dataset.dev === d.name);
      if (el) { el.outerHTML = item(d); [...root.querySelectorAll('[data-dev]')].find((x) => x.dataset.dev === d.name)?.querySelector('summary')?.focus(); }
    };
    const done = (d) => { replace(d); say(msg, d.status === 'ok' ? `«${d.name}»: фид загружен, квартир — ${d.flats}.` : d.status === 'error' ? `«${d.name}»: ссылка сохранена, но фид не загрузился — см. ошибку в карточке.` : `«${d.name}»: фид отключён.`, d.status === 'error'); };
    const dev = (el) => el.closest('[data-dev]').dataset.dev;

    root.addEventListener('submit', async (e) => {
      if (!e.target.matches('[data-form]')) return;
      e.preventDefault();
      msg.hidden = true;
      const btn = e.target.querySelector('[type=submit]'), label = btn.textContent;
      btn.textContent = 'Загружаем фид…';
      await busy(btn, async () => { try { done(await api('/api/control/feeds', { method: 'PUT', body: { developer: dev(e.target), url: e.target.url.value } })); } catch (err) { btn.textContent = label; say(msg, err); } });
    });
    root.addEventListener('click', async (e) => {
      const f = e.target.closest('[data-f]');
      if (f) { filter = f.dataset.f; root.querySelectorAll('[data-f]').forEach((b) => b.setAttribute('aria-pressed', b === f)); return draw(); }
      const b = e.target.closest('[data-sync],[data-drop]');
      if (!b) return;
      if ('drop' in b.dataset && !(await ask(`Отключить фид «${dev(b)}»? Его квартиры уйдут с карты.`, { ok: 'Отключить', danger: true }))) return;
      msg.hidden = true;
      await busy(b, async () => {
        try {
          done('sync' in b.dataset ? await api('/api/control/feeds/sync', { method: 'POST', body: { developer: dev(b) } })
            : await api('/api/control/feeds', { method: 'PUT', body: { developer: dev(b), url: '' } }));
        } catch (err) { say(msg, err); }
      });
    });
    $('[data-q]').addEventListener('input', draw);
    enterWhen(root.firstElementChild, load().catch((err) => say(msg, err)));
  }
};
