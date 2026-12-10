// Рейтинг застройщиков: ТОП ЕРЗ по объёму текущего строительства — Москва, МО, Россия, ежемесячные срезы с января 2024.
// Данные — сохранённые срезы на сервере (/api/erz/<территория>, собирает server/src/erz-sync.js раз в сутки).
// «Сравнить с» выбирает второй срез: изменение места, объёма (м² и %) и доли считаются между ними (compare.js),
// по нему же работают «Поднялись / Опустились / Новые».
import { api, esc, when, say, busy, errText } from '../../core/ui.js';
import { compare, dropped, baseDate, monthsBack } from './compare.js';

const PERIODS = [['1', 'Месяц назад'], ['3', '3 мес.'], ['6', '6 мес.'], ['12', 'Год назад'], ['2024-01-01', 'Янв. 2024'], ['other', 'Другой срез']];
const MOVES = [['all', 'Все'], ['up', 'Поднялись'], ['down', 'Опустились'], ['new', 'Новые']];
const COLS = [
  ['place', 'Место', 'num'], ['dPlace', '±', 'num'], ['name', 'Застройщик', ''], ['m2', 'Объём, м²', 'num'], ['dM2', 'Δ м²', 'num'],
  ['share', 'Доля, %', 'num'], ['dShare', 'Δ доли', 'num'], ['delayM2', 'Перенос сроков, м²', 'num'], ['delayPct', '%', 'num'],
  ['delayMon', 'мес.', 'num'], ['zk', 'ЖК', 'num'], ['rating', 'Оценка', 'num']
];
const MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
const month = (d) => `${MONTHS[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`;
const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const sinceMonth = (d) => `с ${MONTHS_GEN[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`;
const fmt = (n, digits = 0) => n == null ? '—' : n.toLocaleString('ru-RU', { maximumFractionDigits: digits });
const signed = (n, digits = 0, unit = '') => n == null ? '' : n === 0 ? `0${unit}` : `${n > 0 ? '+' : '−'}${fmt(Math.abs(n), digits)}${unit}`;
const tone = (n) => (n > 0 ? 'rtg-up' : n < 0 ? 'rtg-down' : 'rtg-same');

const STYLE = `<style>
.rtg-bar{display:flex;flex-wrap:wrap;gap:10px 16px;align-items:center;margin-bottom:12px}
.rtg-bar .field__label{font-size:12px;color:var(--fg-muted);margin-right:6px}
.rtg-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin:0 0 16px}
.rtg-kpi{padding:14px 16px;background:var(--surface);border:1px solid var(--line)}
.rtg-kpi b{display:block;font-size:24px;font-variant-numeric:tabular-nums}
.rtg-kpi span{color:var(--fg-muted);font-size:13px}
.rtg-table th{white-space:nowrap}
.rtg-table th button{all:unset;cursor:pointer;user-select:none}
.rtg-table th button:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.rtg-table th[aria-sort]::after{content:" ↓";color:var(--accent)}
.rtg-table th[aria-sort=ascending]::after{content:" ↑"}
.rtg-table td{font-variant-numeric:tabular-nums;white-space:nowrap}
.rtg-table td.rtg-name{white-space:normal;min-width:180px}
.rtg-up{color:var(--ok,#1a8f4e)}
.rtg-down{color:var(--danger,#d23c3c)}
.rtg-same{color:var(--fg-muted)}
.rtg-new{font-size:11px;padding:1px 6px;border-radius:999px;background:var(--accent-soft);color:var(--accent);margin-left:6px}
.rtg-sub{display:block;font-size:12px}
</style>`;

export default {
  id: 'erz',
  title: 'Рейтинг застройщиков',
  render: () => `${STYLE}<div class="page-head"><div class="page-head__text"><span class="eyebrow">Рейтинг застройщиков</span>
      <h1 class="h1">ТОП застройщиков по объёму строительства</h1>
      <p class="lead">Данные ЕРЗ.РФ по ежемесячным срезам. Выберите, с каким срезом сравнить: место, объём и доля покажут изменение за этот период.</p></div>
      <span class="src src--live" data-src hidden><span class="src__dot" aria-hidden="true"></span><span data-src-text></span></span></div>
    <div class="rtg-bar">
      <div class="seg" role="group" aria-label="Территория" data-terr></div>
      <label><span class="field__label">Срез</span><select class="select" data-slice aria-label="Срез"></select></label>
      <label><span class="field__label">Сравнить с</span><select class="select" data-period aria-label="Сравнить с">${PERIODS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
      <select class="select" data-other aria-label="Срез для сравнения" hidden></select>
    </div>
    <div class="rtg-bar">
      <div class="seg" role="group" aria-label="Изменение за период">${MOVES.map(([v, l]) => `<button class="seg__btn" type="button" data-move="${v}" aria-pressed="${v === 'all'}"><span>${l}</span></button>`).join('')}</div>
      <label class="search"><span class="sr-only">Поиск</span><input class="input" data-q placeholder="Застройщик"></label>
    </div>
    <div class="notice" data-msg hidden role="status" style="margin-bottom:16px"></div>
    <div class="rtg-kpis" data-kpis></div>
    <div class="card"><div class="widget__body" style="padding-top:4px"><div class="table-scroll"><table class="table table--compact rtg-table">
      <thead><tr>${COLS.map(([k, l, c]) => `<th class="${c}" data-sort="${k}" scope="col"><button type="button">${l}</button></th>`).join('')}</tr></thead><tbody data-rows></tbody></table></div></div>
      <div class="widget__foot"><span data-foot></span><span data-owner hidden><button class="btn btn--ghost" type="button" data-sync>Обновить сейчас</button></span></div></div>`,

  mount(root, { me } = {}) {
    const $ = (s) => root.querySelector(s);
    const msg = $('[data-msg]');
    const state = { terr: 'msk', slice: null, period: '1', other: null, move: 'all', q: '', sort: 'place', asc: true };
    let data = null;

    const rowsOf = (s) => s ? s.rows.map((a) => Object.fromEntries(data.fields.map((f, i) => [f, a[i]]))) : [];
    const sliceAt = (d) => data.slices.find((s) => s.date === d);

    function base() {
      const dates = data.slices.map((s) => s.date).filter((d) => d < state.slice);
      if (state.period === 'other') return state.other;
      const target = /^\d+$/.test(state.period) ? monthsBack(state.slice, +state.period) : state.period;
      return baseDate(dates, target);
    }

    function draw() {
      if (!data?.slices?.length) return; // срезов нет (или не загрузились) — сортировка и фильтры ничего не рисуют
      const cur = rowsOf(sliceAt(state.slice)), bDate = base(), bRows = bDate ? rowsOf(sliceAt(bDate)) : null;
      const all = compare(cur, bRows), gone = dropped(cur, bRows);
      const q = state.q.trim().toLowerCase();
      const pick = { all: () => true, up: (r) => r.dPlace > 0, down: (r) => r.dPlace < 0, new: (r) => r.isNew }[state.move];
      const list = all.filter((r) => pick(r) && (!q || r.name.toLowerCase().includes(q)));
      const k = state.sort, dir = state.asc ? 1 : -1;
      list.sort((a, b) => k === 'name' ? dir * a.name.localeCompare(b.name, 'ru') : a[k] == null ? 1 : b[k] == null ? -1 : dir * (a[k] - b[k]));

      const wanted = state.period === 'other' ? state.other : /^\d+$/.test(state.period) ? monthsBack(state.slice, +state.period) : state.period;
      const note = !bDate ? 'Более раннего среза для сравнения пока нет — изменения не считаются.'
        : bDate !== wanted ? `Среза за ${month(wanted)} нет — сравнение с ближайшим более ранним: ${month(bDate)}.` : '';
      if (note) say(msg, note); else msg.hidden = true;

      const up = all.filter((r) => r.dPlace > 0).length, down = all.filter((r) => r.dPlace < 0).length, fresh = all.filter((r) => r.isNew).length;
      $('[data-kpis]').innerHTML = [
        [fmt(cur.length), `застройщиков в срезе за ${month(state.slice)}`],
        [bDate ? fmt(up) : '—', bDate ? `поднялись ${sinceMonth(bDate)}` : 'поднялись'],
        [bDate ? fmt(down) : '—', 'опустились'],
        [bDate ? `${fmt(fresh)} / ${fmt(gone.length)}` : '—', 'новые / выбыли']
      ].map(([v, l]) => `<div class="rtg-kpi"><b>${v}</b><span>${esc(l)}</span></div>`).join('');

      root.querySelectorAll('[data-sort]').forEach((th) => th.dataset.sort === k ? th.setAttribute('aria-sort', state.asc ? 'ascending' : 'descending') : th.removeAttribute('aria-sort'));
      const cell = (r) => ({
        place: fmt(r.place),
        dPlace: r.isNew ? '' : `<span class="${tone(r.dPlace)}" title="${r.basePlace ? 'было ' + r.basePlace : ''}">${r.dPlace == null ? '' : r.dPlace === 0 ? '=' : (r.dPlace > 0 ? '▲' : '▼') + Math.abs(r.dPlace)}</span>`,
        name: `${esc(r.name)}${r.isNew ? '<span class="rtg-new">новый</span>' : ''}`,
        m2: fmt(r.m2),
        dM2: r.dM2 == null ? '' : `<span class="${tone(r.dM2)}">${signed(r.dM2)}<span class="rtg-sub">${signed(r.dM2Pct, 1, ' %')}</span></span>`,
        share: fmt(r.share, 2),
        dShare: r.dShare == null ? '' : `<span class="${tone(r.dShare)}">${signed(r.dShare, 2, ' п.п.')}</span>`,
        delayM2: fmt(r.delayM2), delayPct: fmt(r.delayPct, 1), delayMon: fmt(r.delayMon, 1), zk: fmt(r.zk), rating: fmt(r.rating, 2)
      });
      $('[data-rows]').innerHTML = list.length
        ? list.map((r) => { const c = cell(r); return `<tr>${COLS.map(([key, , cls]) => `<td class="${cls}${key === 'name' ? ' rtg-name' : ''}">${c[key]}</td>`).join('')}</tr>`; }).join('')
        : `<tr><td colspan="${COLS.length}" class="muted">Нет застройщиков по этим условиям</td></tr>`;
    }

    function fillSlices() {
      const dates = data.slices.map((s) => s.date).reverse();
      state.slice = dates.includes(state.slice) ? state.slice : dates[0];
      $('[data-slice]').innerHTML = dates.map((d) => `<option value="${d}" ${d === state.slice ? 'selected' : ''}>${month(d)}</option>`).join('');
      const earlier = dates.filter((d) => d < state.slice);
      if (!earlier.includes(state.other)) state.other = earlier[0] || null;
      $('[data-other]').innerHTML = earlier.map((d) => `<option value="${d}" ${d === state.other ? 'selected' : ''}>${month(d)}</option>`).join('');
      $('[data-other]').hidden = state.period !== 'other';
    }

    function foot() {
      const s = data.status, last = data.slices.at(-1);
      $('[data-src]').hidden = !last;
      $('[data-src-text]').textContent = last ? `ЕРЗ · срез ${month(last.date)}` : '';
      $('[data-foot]').innerHTML = `Источник: <a href="${esc(data.source)}" target="_blank" rel="noreferrer">ЕРЗ.РФ — ТОП застройщиков, ${esc(data.title)}</a>`
        + (data.limit ? ` · первые ${data.limit} из ${fmt(last?.total)}` : '')
        + ` · обновлено ${when(s.lastSuccessAt)}`
        + (s.failed ? ' · <span class="rtg-down">последнее обновление не удалось, показан прошлый успешный срез</span>' : '');
    }

    // Быстрое переключение территорий: рисуем только ответ на последний запрос; при сбое — без чужой таблицы
    let req = 0;
    async function load() {
      const my = ++req;
      msg.hidden = true;
      let got;
      try { got = await api('/api/erz/' + state.terr); } catch (e) {
        if (my !== req) return;
        $('[data-kpis]').innerHTML = ''; $('[data-rows]').innerHTML = '';
        return say(msg, e);
      }
      if (my !== req) return;
      data = got;
      $('[data-terr]').innerHTML = (data.territories || []).map((t) => `<button class="seg__btn" type="button" data-t="${t.id}" aria-pressed="${t.id === state.terr}"><span>${esc(t.title)}</span></button>`).join('');
      if (!data.slices?.length) {
        $('[data-kpis]').innerHTML = ''; $('[data-rows]').innerHTML = '';
        $('[data-slice]').innerHTML = '';
        return say(msg, 'Срезов ЕРЗ по этой территории ещё нет — они появятся после первого обновления.');
      }
      fillSlices(); foot(); draw();
      // Владельцу — причина сбоя последнего обновления (сотрудникам — только отметка в подвале)
      if (me?.isOwner && data.status.failed) api('/api/control/erz').then((st) => st[state.terr]?.lastError && say(msg, 'Последнее обновление ЕРЗ: ' + st[state.terr].lastError, true), () => {});
    }

    root.addEventListener('click', (e) => {
      const t = e.target.closest('[data-t]'), m = e.target.closest('[data-move]'), th = e.target.closest('[data-sort]');
      if (t && t.dataset.t !== state.terr) { state.terr = t.dataset.t; root.querySelectorAll('[data-t]').forEach((b) => b.setAttribute('aria-pressed', b === t)); load(); }
      if (m) { state.move = m.dataset.move; root.querySelectorAll('[data-move]').forEach((b) => b.setAttribute('aria-pressed', b === m)); draw(); }
      if (th) { state.asc = state.sort === th.dataset.sort ? !state.asc : ['place', 'name'].includes(th.dataset.sort); state.sort = th.dataset.sort; draw(); }
    });
    $('[data-slice]').addEventListener('change', (e) => { state.slice = e.target.value; fillSlices(); draw(); });
    $('[data-period]').addEventListener('change', (e) => { state.period = e.target.value; fillSlices(); draw(); });
    $('[data-other]').addEventListener('change', (e) => { state.other = e.target.value; draw(); });
    $('[data-q]').addEventListener('input', (e) => { state.q = e.target.value; draw(); });

    // Владелец: состояние сбора и ручной запуск (сбор идёт на сервере минутами — ответ сразу)
    if (me?.isOwner) {
      $('[data-owner]').hidden = false;
      $('[data-sync]').addEventListener('click', (e) => busy(e.currentTarget, async () => {
        try {
          await api('/api/control/erz/sync', { method: 'POST', body: {} });
          say(msg, 'Обновление запущено: срезы ЕРЗ скачиваются с паузами, это займёт несколько минут. Откройте раздел позже.');
        } catch (err) { say(msg, errText(err), true); }
      }));
    }
    load();
  }
};
