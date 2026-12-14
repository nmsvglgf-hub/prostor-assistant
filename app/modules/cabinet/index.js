// Личный кабинет — у каждого сотрудника свой: приветствие по имени, свои цифры по фиксации и сделкам, сроки уникальности,
// которые скоро кончатся, свои брокер-туры, полная лента уведомлений и выбор, какие уведомления присылать.
// Блоки фиксации и туров — только тем, кому открыты эти разделы. Сервер — modules/cabinet.js и modules/notifications.js;
// колокольчик в шапке — core/bell.js (общая разметка уведомления notifItem).
import { api, esc, say } from '../../core/ui.js';
import { icon } from '../../core/icons.js';
import { enterWhen } from '../../core/drops.js';
import { NOTIFY_KINDS, DEAL_STAGES } from '../../core/catalog.js';
import { notifItem, readOne } from '../../core/bell.js';

const MSK = { timeZone: 'Europe/Moscow' };
const day = (d) => new Date(d + 'T12:00:00+03:00').toLocaleDateString('ru-RU', { ...MSK, day: 'numeric', month: 'long' });
const left = (d) => { const n = Math.round((Date.parse(d + 'T00:00:00Z') - Date.parse(new Date().toLocaleDateString('sv-SE', MSK) + 'T00:00:00Z')) / 864e5); return n <= 0 ? 'сегодня последний день' : n === 1 ? 'остался 1 день' : `осталось ${n} ${n < 5 ? 'дня' : 'дней'}`; };
const greet = () => { const h = +new Date().toLocaleString('en-GB', { ...MSK, hour: '2-digit', hour12: false }); return h < 5 ? 'Доброй ночи' : h < 12 ? 'Доброе утро' : h < 18 ? 'Добрый день' : 'Добрый вечер'; };
const tnum = (n) => `<b class="tnum">${n}</b>`;
const stat = (n, label) => `<span>${tnum(n)}<small>${label}</small></span>`;

function fixationBlocks(f) {
  const deals = f.funnel.booking, conv = f.funnel.fixed ? Math.round((deals / f.funnel.fixed) * 100) : 0;
  const steps = [['fixed', 'Уникальны'], ...DEAL_STAGES.filter((s) => s.id !== 'lost').map((s) => [s.id, s.title])];
  const top = Math.max(1, f.funnel.fixed);
  return `<section class="cab-kpis" aria-label="Мои цифры">
      ${stat(f.clients, 'клиентов в карточках')}${stat(f.unique, 'уникальны сейчас')}${stat(f.waiting, 'ждут фиксатора')}
      ${stat(deals, 'дошли до брони')}${stat(f.funnel.fixed ? conv + ' %' : '—', 'фиксаций → бронь')}${stat(f.month, 'заявок в этом месяце')}
    </section>
    <div class="home-grid">
      <section class="card card--pad"><div class="home-card__head"><h2 class="card__title">Требует внимания</h2><a class="btn btn--ghost btn--sm" href="/fixation">К клиентам</a></div>
        ${f.expiring.length ? `<ul class="cab-list">${f.expiring.map((x) => `<li><span><b>${esc(x.client)}</b><small>${esc(x.zk)} · уникален до ${day(x.until)}${x.status === 'extend' ? ' · продление запрошено' : ''}</small></span><span class="badge ${x.until <= new Date().toLocaleDateString('sv-SE', MSK) ? 'badge--bad' : 'badge--mo'}">${left(x.until)}</span></li>`).join('')}</ul>`
          : '<p class="home-empty">Ни у одного клиента уникальность не кончается в ближайшие 7 дней.</p>'}
        ${f.notUnique ? `<p class="cab-note">${icon('fixation', 16)} Не уникальны: ${f.notUnique}. Если есть доказательства — оспорьте в карточке клиента.</p>` : ''}
      </section>
      <section class="card card--pad"><div class="home-card__head"><h2 class="card__title">Воронка сделок</h2></div>
        ${f.funnel.fixed ? `<ul class="home-bars cab-funnel">${steps.map(([id, t], i) => `<li><span class="home-bars__name">${esc(t)}</span><span class="home-bars__bar"><i style="width:${(f.funnel[id] / top) * 100}%;--i:${i}"></i></span><span class="home-bars__val tnum">${f.funnel[id]}</span></li>`).join('')}</ul>
          ${f.funnel.lost ? `<p class="home-empty">Отказались: ${f.funnel.lost}</p>` : ''}`
          : '<p class="home-empty">Когда фиксатор подтвердит уникальность, отмечайте этап сделки в карточке клиента — здесь появится воронка.</p>'}
      </section>
    </div>`;
}

const toursBlock = (tours) => `<section class="card card--pad"><div class="home-card__head"><h2 class="card__title">Мои брокер-туры</h2><a class="btn btn--ghost btn--sm" href="/tours">Все туры</a></div>
  ${tours.length ? `<ul class="cab-list">${tours.map((t) => `<li><span><b>${esc(t.project)}</b><small>${day(t.date)}${t.time ? ', сбор в ' + esc(t.time) : ''}</small></span>
    <span class="badge ${t.cancelled ? 'badge--bad' : t.going ? 'badge--ok' : 'badge--mo'}">${t.cancelled ? 'Отменён' : t.going ? 'Еду' : 'Лист ожидания'}</span></li>`).join('')}</ul>`
    : '<p class="home-empty">Вы пока не записаны на туры.</p>'}</section>`;

export default {
  id: 'cabinet',
  title: 'Личный кабинет',
  render: () => `<div class="page-head"><div class="page-head__text"><span class="eyebrow">Личный кабинет</span><h1 class="h1" data-hello>Личный кабинет</h1>
      <p class="lead" data-who></p></div><a class="btn btn--ghost" href="/profile">Профиль и пароль</a></div>
    <div class="notice pa-mb" data-msg hidden role="status"></div>
    <div data-mine></div>
    <div class="home-grid cab-bottom">
      <section class="card card--pad" aria-labelledby="cab-notif"><div class="home-card__head"><h2 class="card__title" id="cab-notif">Уведомления</h2><button class="btn btn--ghost btn--sm" type="button" data-all hidden>Прочитать все</button></div>
        <ul class="cab-feed" data-feed><li class="home-empty">Загружаем…</li></ul></section>
      <section class="card card--pad"><h2 class="card__title">Что присылать</h2>
        <p class="field__hint">Уведомления видны в колокольчике вверху и здесь. О роли и пароле сообщаем всегда.</p>
        <form class="stack" data-settings>${NOTIFY_KINDS.map((k) => `<label class="cab-switch"><input type="checkbox" name="${k.id}" checked><span><b>${esc(k.title)}</b><small>${esc(k.hint)}</small></span></label>`).join('')}</form>
        <div class="notice" data-set-msg hidden role="status"></div></section>
    </div>`,

  mount(root, { me }) {
    const $ = (s) => root.querySelector(s);
    const msg = $('[data-msg]');
    const sync = (n) => dispatchEvent(new CustomEvent('pa:notifications', { detail: n })); // число в колокольчике

    $('[data-hello]').textContent = `${greet()}, ${(me.name || '').split(/\s+/)[0] || 'коллега'}`;
    const cab = api('/api/cabinet').then((c) => {
      $('[data-who]').textContent = `${c.roleTitle} · в ассистенте с ${new Date(c.since).toLocaleDateString('ru-RU', { ...MSK, day: 'numeric', month: 'long', year: 'numeric' })}`;
      $('[data-mine]').innerHTML = (c.fixation ? fixationBlocks(c.fixation) : '') + (c.tours ? toursBlock(c.tours) : '');
    });
    function drawFeed(r) {
      $('[data-feed]').innerHTML = r.items.map(notifItem).join('') || '<li class="home-empty">Уведомлений пока нет.</li>';
      $('[data-all]').hidden = !r.unread;
    }
    const feed = api('/api/notifications').then((r) => {
      drawFeed(r);
      for (const k of NOTIFY_KINDS) $('[data-settings]')[k.id].checked = !r.off.includes(k.id);
    });
    enterWhen(root.firstElementChild, Promise.all([cab, feed]).catch((e) => say(msg, e)));

    $('[data-all]').onclick = () => api('/api/notifications/read', { method: 'POST', body: {} })
      .then(() => api('/api/notifications')).then((r) => { drawFeed(r); sync(r.unread); }).catch((e) => say(msg, e));
    $('[data-feed]').addEventListener('click', (e) => {
      const li = e.target.closest('.is-new');
      if (li) readOne(+li.dataset.notif).then((r) => sync(r.unread)).catch(() => {});
    });
    // Галочки сохраняются сразу
    $('[data-settings]').addEventListener('change', async (e) => {
      const f = e.currentTarget, out = $('[data-set-msg]');
      const off = NOTIFY_KINDS.filter((k) => !f[k.id].checked).map((k) => k.id);
      try { await api('/api/notifications/settings', { method: 'PUT', body: { off } }); say(out, off.length ? 'Сохранено. Выключенные уведомления больше не придут.' : 'Сохранено. Присылаем все уведомления.'); }
      catch (err) { e.target.checked = !e.target.checked; say(out, err); }
    });
  }
};
