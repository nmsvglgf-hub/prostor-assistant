// Рейтинг застройщиков: ТОП ЕРЗ по объёму текущего строительства — Москва, МО, Россия, ежемесячные срезы с января 2024.
// Данные — сохранённые срезы на сервере (/api/erz/<территория>, собирает server/src/erz-sync.js раз в сутки).
// «Сравнить с» выбирает второй срез: изменение места, объёма (м² и %) и доли считаются между ними (compare.js),
// по нему же работают «Поднялись / Опустились / Новые».
// Вид повторяет прежний экран сборки (его классы st__*, erz-*, ins, pd-info уже подключены в оболочке).
// Поиск застройщика и карточка с историей — всплывающее окно <dialog> в стиле окон ассистента (.pa-ask).
import { api, esc, when, say, busy, errText } from '../../core/ui.js';
import { icon } from '../../core/icons.js';
import { compare, dropped, baseDate, monthsBack } from './compare.js';

const PERIODS = [['1', 'месяц назад'], ['3', '3 мес.'], ['6', '6 мес.'], ['12', 'год назад'], ['2024-01-01', 'янв.24'], ['other', 'другой срез']];
const SPAN = { 1: 'за месяц', 3: 'за 3 мес.', 6: 'за 6 мес.', 12: 'за год' };
const MOVES = [['all', 'Все'], ['up', 'Поднялись'], ['down', 'Опустились'], ['new', 'Новые'], ['late', 'Переносы сроков ≥ 30 %']];
const PAGE = 50;
const LATE = 30;
// [ключ сортировки | null, заголовок, класс]
const COLS = [['place', 'Место', 'st__num'], [null, 'Застройщик', 'st__sticky'], ['m2', 'Строится, м²', ''], ['share', 'Доля', 'st__num'],
  ['delayPct', 'Переносы сроков', 'st__num'], ['zk', 'ЖК', 'st__num'], ['rating', 'Рейтинг ЕРЗ', 'st__num'], ['rf', 'Место по РФ', 'st__num'], [null, 'history', 'st__num']];

const SHORT = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const short = (d) => `${SHORT[+d.slice(5, 7) - 1]}.${d.slice(2, 4)}`;
const long = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
const fmt = (n, digits = 0) => n == null ? '—' : n.toLocaleString('ru-RU', { maximumFractionDigits: digits });
const signed = (n, digits = 0, unit = '') => n == null ? '' : n === 0 ? `0${unit}` : `${n > 0 ? '+' : '−'}${fmt(Math.abs(n), digits)}${unit}`;
const tone = (n) => (n > 0 ? 'rtg-up' : n < 0 ? 'rtg-down' : 'rtg-same');
const svg = (d, size) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const I = {
  up: svg('<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>', 11), down: svg('<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>', 11), flat: svg('<path d="M5 12h14"/>', 11),
  sortUp: svg('<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>', 13), sortDown: svg('<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>', 13),
  search: svg('<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>', 17), x: svg('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>', 18),
  back: svg('<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>', 16), ext: svg('<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>', 14)
};

const STYLE = `<style>
.rtg-up{color:var(--ok)}.rtg-down{color:var(--bad)}.rtg-same{color:var(--fg-subtle)}
.rtg-sub{display:block;font-size:12px;font-weight:600;margin-top:2px}
.rtg-late{color:var(--bad);font-weight:700}
.erz-table tbody tr[data-id]{cursor:pointer}
.erz-table tbody tr[data-id]:hover td{background:var(--surface-2)}
.rtg-find{display:inline-flex;align-items:center;gap:8px;min-width:240px;color:var(--fg-muted);cursor:pointer;text-align:left}
.rtg-find:hover{border-color:var(--accent);color:var(--fg)}
.rtg-more{display:flex;justify-content:center;padding:12px 0 4px}
.rtg-dlg{width:min(640px,calc(100vw - 32px));max-height:min(86vh,760px)}
.rtg-dlg[open]{display:flex;flex-direction:column;animation:rtg-in var(--cube-normal,.24s) var(--cube-ease,ease-out)}
@keyframes rtg-in{from{opacity:0;scale:.97}}
@media (prefers-reduced-motion:reduce){.rtg-dlg[open]{animation:none}}
.rtg-dlg__head{display:flex;gap:12px;align-items:flex-start;padding:20px 20px 12px}
.rtg-dlg__head h2{margin:2px 0 0;font-size:20px;line-height:1.25;overflow-wrap:anywhere}
.rtg-dlg__body{padding:0 20px 20px;overflow:auto}
.rtg-dlg .search{display:flex;align-items:center;gap:8px}
.rtg-dlg .search .input{flex:1}
.rtg-hits{list-style:none;margin:12px 0 0;padding:0;display:grid;gap:2px}
.rtg-hits button{width:100%;display:grid;grid-template-columns:auto 1fr auto;gap:12px;align-items:center;padding:10px 8px;border:0;background:none;text-align:left;cursor:pointer;border-radius:10px;color:inherit;font:inherit}
.rtg-hits button:hover,.rtg-hits button:focus-visible{background:var(--surface-2)}
.rtg-hits b{display:block;font-weight:600}
.rtg-hits small{color:var(--fg-muted)}
.rtg-chart{width:100%;height:auto;display:block}
.rtg-chart text{font-size:11px;fill:var(--fg-muted);font-variant-numeric:tabular-nums}
</style>`;

export default {
  id: 'erz',
  title: 'Рейтинг застройщиков',
  render: () => `${STYLE}<div class="page-head"><div class="page-head__text"><span class="eyebrow">Застройщики</span>
      <h1 class="h1">Рейтинг застройщиков</h1>
      <p class="lead" data-lead>ТОП застройщиков по объёму текущего строительства по данным ЕРЗ.РФ</p></div>
      <span class="src src--live" data-src hidden><span class="src__dot" aria-hidden="true"></span><span data-src-text></span></span></div>
    <div class="notice" data-msg hidden role="status" style="margin-bottom:16px"></div>
    <section class="card cmp-card">
      <header class="widget__head" style="flex-wrap:wrap"><h2 class="widget__title"><span class="widget__icon">${icon('erz', 18)}</span><span data-head>Рейтинг ЕРЗ</span></h2>
        <span class="widget__actions field__hint">рейтинг ЕРЗ по объёму текущего строительства · заголовок колонки — сортировка, строка — история</span></header>
      <div class="st__region"><div class="seg" role="group" aria-label="Территория" data-terr></div></div>
      <div class="st">
        <div class="st__filters erz-period">
          <span class="erz-period__lbl">Срез</span><select class="input st__select" data-slice aria-label="Срез"></select>
          <span class="erz-period__lbl">Сравнить с</span><div class="seg" role="group" aria-label="Сравнить с" data-period></div>
          <select class="input st__select" data-other aria-label="Срез для сравнения" hidden></select>
          <span class="field__hint" data-span></span>
        </div>
        <div class="st__filters">
          <button type="button" class="input rtg-find" data-find aria-haspopup="dialog">${I.search}<span>Найти застройщика</span></button>
          <div class="seg" role="group" aria-label="Изменение за период" data-moves></div>
          <span class="field__hint st__count" data-count></span>
        </div>
        <div class="st__wrap"><table class="st__table erz-table"><thead><tr data-thead></tr></thead><tbody data-rows></tbody></table></div>
        <div class="rtg-more" data-more hidden><button class="btn btn--ghost" type="button" data-show-more></button></div>
      </div>
      <div class="widget__foot"><span data-foot></span><span style="display:inline-flex;gap:12px;align-items:center"><span data-owner hidden><button class="btn btn--ghost" type="button" data-sync>Обновить сейчас</button></span><a class="link-btn" data-erz-link target="_blank" rel="noreferrer">erzrf.ru ${I.ext}</a></span></div>
    </section>
    <dialog class="pa-ask rtg-dlg" data-dlg aria-labelledby="rtg-dlg-title">
      <header class="rtg-dlg__head"><button class="btn btn--ghost btn--icon" type="button" data-dlg-back aria-label="К поиску" hidden>${I.back}</button>
        <div style="min-width:0;flex:1"><span class="eyebrow" data-dlg-eyebrow></span><h2 id="rtg-dlg-title" data-dlg-title></h2></div>
        <button class="btn btn--ghost btn--icon" type="button" data-dlg-close aria-label="Закрыть">${I.x}</button></header>
      <div class="rtg-dlg__body" data-dlg-body></div>
    </dialog>`,

  mount(root, { me } = {}) {
    const $ = (s) => root.querySelector(s);
    const msg = $('[data-msg]'), dlg = $('[data-dlg]');
    const state = { terr: 'msk', slice: null, period: '1', other: null, move: 'all', sort: 'place', asc: true, shown: PAGE };
    let data = null, history = new Map(), view = { all: [], bDate: null }, query = '', back = null;

    const rowsOf = (s) => s ? s.rows.map((a) => Object.fromEntries(data.fields.map((f, i) => [f, a[i]]))) : [];
    const sliceAt = (d) => data.slices.find((s) => s.date === d);
    const seg = (items, on, attr) => items.map(([v, l]) => `<button class="seg__btn" type="button" ${attr}="${esc(v)}" aria-pressed="${v === on}">${v === on ? '<i class="seg__pill"></i>' : ''}<span>${esc(l)}</span></button>`).join('');

    function wanted() {
      if (state.period === 'other') return state.other;
      return /^\d+$/.test(state.period) ? monthsBack(state.slice, +state.period) : state.period;
    }
    function base() {
      if (state.period === 'other') return state.other;
      return baseDate(data.slices.map((s) => s.date).filter((d) => d < state.slice), wanted());
    }
    const spanText = (bDate) => !bDate ? '' : SPAN[state.period] && bDate === wanted() ? SPAN[state.period] : `с ${short(bDate)}`;

    // Значки как в прежнем экране: оценка ЕРЗ 5, нет переносов, переносы ≥ 30 %, новичок периода
    function badges(r) {
      const b = [];
      if (r.isNew) b.push(['good', 'Новый в рейтинге', 'Не было в срезе, с которым идёт сравнение.']);
      if (r.rating === 5) b.push(['good', 'Рейтинг ЕРЗ 5', 'Максимальная оценка ЕРЗ.РФ по соблюдению сроков ввода.']);
      if (!r.delayM2) b.push(['good', 'Без переносов сроков', 'В текущем строительстве нет объектов с перенесённым сроком ввода.']);
      else if (r.delayPct >= LATE) b.push(['bad', `Переносы сроков ${fmt(r.delayPct, 2)} %`, 'Доля строящейся площади с перенесённым сроком ввода.']);
      return b;
    }
    const sub = (r) => [r.addr, r.group > 1 ? `${fmt(r.group)} юрлиц в группе` : ''].filter(Boolean).map(esc).join(' · ');
    const change = (r) => r.isNew || r.dPlace == null ? '' : `<span class="erz-ch erz-ch--${r.dPlace > 0 ? 'up' : r.dPlace < 0 ? 'down' : 'flat'}" title="${r.basePlace ? 'было ' + r.basePlace : ''}">${r.dPlace > 0 ? I.up : r.dPlace < 0 ? I.down : I.flat}${r.dPlace ? Math.abs(r.dPlace) : ''}</span>`;
    const datesTo = () => data.slices.map((s) => s.date).filter((d) => d <= state.slice);

    // Место по месяцам — линия: выше значит лучше (место 1 — вверху)
    function spark(id, w = 96, h = 26) {
      const pts = (history.get(id) || []).filter((p) => p.date <= state.slice);
      if (pts.length < 2) return '';
      const places = pts.map((p) => p.place), lo = Math.min(...places), hi = Math.max(...places);
      const all = datesTo(), n = all.length - 1 || 1;
      const xy = pts.map((p) => [(4 + (all.indexOf(p.date) / n) * (w - 8)).toFixed(1), (hi === lo ? h / 2 : 4 + ((p.place - lo) / (hi - lo)) * (h - 8)).toFixed(1)]);
      const [lx, ly] = xy.at(-1);
      return `<svg width="${w}" height="${h}" aria-hidden="true"><polyline points="${xy.map((p) => p.join(',')).join(' ')}" fill="none" stroke="var(--fg-subtle)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${lx}" cy="${ly}" r="4" fill="var(--accent)" stroke="var(--surface)" stroke-width="2"/></svg>`;
    }

    function draw() {
      if (!data?.slices?.length) return; // срезов нет (или не загрузились) — сортировка и фильтры ничего не рисуют
      const cur = rowsOf(sliceAt(state.slice)), bDate = base(), bRows = bDate ? rowsOf(sliceAt(bDate)) : null;
      const all = compare(cur, bRows), gone = dropped(cur, bRows);
      view = { all, bDate };
      const span = spanText(bDate);
      const pick = { all: () => true, up: (r) => r.dPlace > 0, down: (r) => r.dPlace < 0, new: (r) => r.isNew, late: (r) => r.delayPct >= LATE }[state.move];
      const list = all.filter(pick);
      const k = state.sort, dir = state.asc ? 1 : -1;
      list.sort((a, b) => a[k] == null ? 1 : b[k] == null ? -1 : dir * (a[k] - b[k]) || a.place - b.place);

      $('[data-head]').textContent = `${data.title} · ${fmt(cur.length)} застройщиков · ${long(state.slice)}`;
      $('[data-period]').innerHTML = seg(PERIODS, state.period, 'data-p');
      $('[data-moves]').innerHTML = seg(MOVES.map(([v, l]) => [v, (v === 'up' || v === 'down') && span ? `${l} ${span}` : l]), state.move, 'data-move');
      $('[data-span]').textContent = bDate ? `изменение места: ${short(bDate)} → ${short(state.slice)}` : '';
      $('[data-count]').textContent = `${fmt(list.length)} из ${fmt(cur.length)}` + (bDate && gone.length ? ` · выбыли ${fmt(gone.length)}` : '');

      const note = !bDate ? 'Более раннего среза для сравнения пока нет — изменения не считаются.'
        : bDate !== wanted() ? `Среза за ${short(wanted())} нет — сравнение с ближайшим более ранним: ${short(bDate)}.` : '';
      if (note) say(msg, note); else msg.hidden = true;

      const first = data.slices[0].date;
      $('[data-thead]').innerHTML = COLS.map(([key, label, cls]) => {
        const text = key === 'place' ? `Место${span ? ' · ' + span : ''}` : label === 'history' ? `Место, ${short(first)}–${short(state.slice)}` : label;
        if (!key) return `<th class="st__th ${cls}" scope="col">${esc(text)}</th>`;
        const on = key === k;
        return `<th class="st__th ${cls}${on ? ' is-on' : ''}" scope="col" aria-sort="${on ? (state.asc ? 'ascending' : 'descending') : 'none'}"><button type="button" data-sort="${key}">${esc(text)}${on ? (state.asc ? I.sortUp : I.sortDown) : ''}</button></th>`;
      }).join('');

      const max = Math.max(...cur.map((r) => r.m2 || 0), 1);
      $('[data-rows]').innerHTML = list.length ? list.slice(0, state.shown).map((r) => `<tr tabindex="0" data-id="${r.id}" aria-label="${esc(r.name)}: открыть историю">
        <td class="st__num"><span class="erz-place tnum">${fmt(r.place)}</span>${change(r)}</td>
        <td class="st__sticky"><b>${esc(r.name)}</b>${sub(r) ? `<span>${sub(r)}</span>` : ''}<span class="ins-row">${badges(r).map(([t, l, h]) => `<span class="ins ins--${t}" title="${esc(h)}">${esc(l)}</span>`).join('')}</span></td>
        <td><span class="erz-bar"><i style="width:${Math.max(1, (r.m2 / max) * 100).toFixed(1)}%"></i></span><span class="tnum erz-m2">${fmt(r.m2)}</span>${r.dM2 == null ? '' : `<span class="rtg-sub tnum ${tone(r.dM2)}">${signed(r.dM2)} · ${signed(r.dM2Pct, 1, ' %')}</span>`}</td>
        <td class="st__num tnum">${fmt(r.share, 2)} %${r.dShare == null ? '' : `<span class="rtg-sub ${tone(r.dShare)}">${signed(r.dShare, 2, ' п.п.')}</span>`}</td>
        <td class="st__num tnum">${r.delayM2 ? `<span class="${r.delayPct >= LATE ? 'rtg-late' : ''}">${fmt(r.delayPct, 2)} %</span>` : '—'}</td>
        <td class="st__num tnum">${fmt(r.zk)}</td><td class="st__num tnum">${fmt(r.rating, 2)}</td><td class="st__num tnum">${r.rf ? '№' + fmt(r.rf) : '—'}</td>
        <td class="st__num">${spark(r.id)}</td></tr>`).join('')
        : `<tr><td colspan="${COLS.length}" class="muted">Нет застройщиков по этим условиям</td></tr>`;
      const left = list.length - state.shown;
      $('[data-more]').hidden = left <= 0;
      $('[data-show-more]').textContent = `Показать ещё · осталось ${fmt(left)}`;
    }

    function fillSlices() {
      const dates = data.slices.map((s) => s.date).reverse();
      state.slice = dates.includes(state.slice) ? state.slice : dates[0];
      $('[data-slice]').innerHTML = dates.map((d) => `<option value="${d}" ${d === state.slice ? 'selected' : ''}>${long(d)}</option>`).join('');
      const earlier = dates.filter((d) => d < state.slice);
      if (!earlier.includes(state.other)) state.other = earlier[0] || null;
      $('[data-other]').innerHTML = earlier.map((d) => `<option value="${d}" ${d === state.other ? 'selected' : ''}>${long(d)}</option>`).join('');
      $('[data-other]').hidden = state.period !== 'other';
    }

    function foot() {
      const s = data.status, first = data.slices[0], last = data.slices.at(-1);
      $('[data-src]').hidden = !s.lastSuccessAt;
      $('[data-src-text]').textContent = s.lastSuccessAt ? `Срез от ${new Date(s.lastSuccessAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })}` : '';
      $('[data-lead]').textContent = `ТОП застройщиков по объёму текущего строительства по данным ЕРЗ.РФ · срезы с ${short(first.date)} по ${short(last.date)}`;
      $('[data-erz-link]').href = data.source;
      $('[data-foot]').innerHTML = `Источник: ЕРЗ.РФ · ТОП застройщиков по объёму текущего строительства · срез ${long(state.slice)}`
        + (data.limit ? ` · первые ${data.limit} из ${fmt(sliceAt(state.slice)?.total)}` : '')
        + ` · обновлено ${when(s.lastSuccessAt)}, обновляется ежедневно`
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
        $('[data-rows]').innerHTML = '';
        return say(msg, e);
      }
      if (my !== req) return;
      data = got;
      $('[data-terr]').innerHTML = seg((data.territories || []).map((t) => [t.id, t.id === 'rf' && t.id === state.terr && data.limit ? `${t.title} · топ-${data.limit}` : t.title]), state.terr, 'data-t');
      history = new Map();
      for (const s of data.slices || []) for (const r of rowsOf(s)) {
        if (!history.has(r.id)) history.set(r.id, []);
        history.get(r.id).push({ date: s.date, place: r.place, m2: r.m2 });
      }
      if (!data.slices?.length) {
        $('[data-rows]').innerHTML = ''; $('[data-slice]').innerHTML = '';
        return say(msg, 'Срезов ЕРЗ по этой территории ещё нет — они появятся после первого обновления.');
      }
      state.shown = PAGE;
      if (dlg.open) dlg.close();
      fillSlices(); foot(); draw();
      // Владельцу — причина сбоя последнего обновления (сотрудникам — только отметка в подвале)
      if (me?.isOwner && data.status.failed) api('/api/control/erz').then((st) => st[state.terr]?.lastError && say(msg, 'Последнее обновление ЕРЗ: ' + st[state.terr].lastError, true), () => {});
    }

    // ── Всплывающее окно: поиск застройщика и его карточка с историей ──
    function chart(points, { invert = false } = {}) {
      if (points.length < 2) return '<p class="field__hint">Истории пока нет: застройщик есть только в одном срезе.</p>';
      const W = 560, H = 150, L = 70, R = 12, T = 12, B = 24;
      const all = datesTo(), n = all.length - 1 || 1;
      const vals = points.map((p) => p.v), lo = Math.min(...vals), hi = Math.max(...vals);
      const y = (v) => hi === lo ? (H - B + T) / 2 : invert ? T + ((v - lo) / (hi - lo)) * (H - T - B) : T + ((hi - v) / (hi - lo)) * (H - T - B);
      const x = (d) => L + (all.indexOf(d) / n) * (W - L - R);
      const xy = points.map((p) => [x(p.date).toFixed(1), y(p.v).toFixed(1)]);
      const top = invert ? lo : hi, bottom = invert ? hi : lo, label = (v) => (invert ? '№' : '') + fmt(v);
      return `<svg class="rtg-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(`${short(points[0].date)}: ${label(points[0].v)}, ${short(points.at(-1).date)}: ${label(points.at(-1).v)}`)}">
        <line x1="${L}" x2="${W - R}" y1="${y(top)}" y2="${y(top)}" stroke="var(--line)"/><line x1="${L}" x2="${W - R}" y1="${y(bottom)}" y2="${y(bottom)}" stroke="var(--line)"/>
        <text x="${L - 6}" y="${y(top) + 4}" text-anchor="end">${esc(label(top))}</text>${hi === lo ? '' : `<text x="${L - 6}" y="${y(bottom) + 4}" text-anchor="end">${esc(label(bottom))}</text>`}
        <text x="${L}" y="${H - 6}">${short(all[0])}</text><text x="${W - R}" y="${H - 6}" text-anchor="end">${short(all.at(-1))}</text>
        <polyline points="${xy.map((p) => p.join(',')).join(' ')}" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
        <circle cx="${xy.at(-1)[0]}" cy="${xy.at(-1)[1]}" r="4.5" fill="var(--accent)" stroke="var(--surface)" stroke-width="2"/></svg>`;
    }

    const openDlg = () => { if (!dlg.open) dlg.showModal(); };
    function showSearch() {
      $('[data-dlg-back]').hidden = true;
      $('[data-dlg-eyebrow]').textContent = `Рейтинг ЕРЗ · ${data.title} · ${short(state.slice)}`;
      $('[data-dlg-title]').textContent = 'Найти застройщика';
      $('[data-dlg-body]').innerHTML = `<label class="search st__search"><span class="sr-only">Застройщик или регион</span>${I.search}<input class="input" data-dlg-q placeholder="Застройщик или регион" autocomplete="off" value="${esc(query)}"></label><ul class="rtg-hits" data-hits aria-live="polite"></ul>`;
      hits();
      openDlg();
      $('[data-dlg-q]').focus();
    }
    function hits() {
      const q = query.trim().toLowerCase();
      const found = q ? view.all.filter((r) => r.name.toLowerCase().includes(q) || (r.addr || '').toLowerCase().includes(q)) : view.all.slice(0, 10);
      $('[data-hits]').innerHTML = (q ? '' : '<li class="field__hint" style="padding:4px 8px">Первые 10 — начните вводить название</li>')
        + (found.length ? found.slice(0, 40).map((r) => `<li><button type="button" data-pick="${r.id}"><span class="erz-place tnum">${fmt(r.place)}</span><span><b>${esc(r.name)}</b><small>${sub(r) || '&nbsp;'}</small></span><span class="tnum erz-m2">${fmt(r.m2)} м²</span></button></li>`).join('')
          : `<li class="field__hint" style="padding:4px 8px">Никого не нашлось в срезе за ${short(state.slice)}</li>`);
    }
    function showCard(id, fromSearch) {
      const r = view.all.find((x) => x.id === id);
      if (!r) return;
      const h = (history.get(id) || []).filter((p) => p.date <= state.slice);
      $('[data-dlg-back]').hidden = !fromSearch;
      $('[data-dlg-eyebrow]').textContent = `Рейтинг ЕРЗ · ${data.title} · ${short(state.slice)}`;
      $('[data-dlg-title]').textContent = r.name;
      const row = (dt, dd, big) => `<div><dt>${esc(dt)}</dt><dd${big ? ' class="pd-info__big"' : ''}>${dd}</dd></div>`;
      $('[data-dlg-body]').innerHTML = `<div class="detail">
        ${badges(r).length ? `<ul class="ins-list">${badges(r).map(([t, l, hint]) => `<li><span class="ins ins--${t}">${esc(l)}</span><span class="ins-list__hint">${esc(hint)}</span></li>`).join('')}</ul>` : ''}
        <dl class="pd-info">
          ${row(`Место · ${data.title}`, `№${fmt(r.place)} ${change(r)}${view.bDate && r.basePlace ? ` <span class="field__hint">было №${fmt(r.basePlace)} в ${short(view.bDate)}</span>` : ''}`, true)}
          ${row('Место по РФ', r.rf ? '№' + fmt(r.rf) : '—')}
          ${row('Строится', `${fmt(r.m2)} м²${r.dM2 == null ? '' : ` <span class="${tone(r.dM2)}">${signed(r.dM2)} · ${signed(r.dM2Pct, 1, ' %')}</span>`}`)}
          ${row('Доля в регионе', `${fmt(r.share, 2)} %${r.dShare == null ? '' : ` <span class="${tone(r.dShare)}">${signed(r.dShare, 2, ' п.п.')}</span>`}`)}
          ${row('С переносом срока', r.delayM2 ? `${fmt(r.delayM2)} м² · ${fmt(r.delayPct, 2)} %${r.delayMon ? ` · в среднем ${fmt(r.delayMon, 1)} мес.` : ''}` : 'нет')}
          ${row('Рейтинг ЕРЗ', fmt(r.rating, 2))}
          ${row('ЖК · домов', `${fmt(r.zk)} · ${fmt(r.houses)}`)}
          ${r.addr ? row('Регион регистрации', esc(r.addr)) : ''}
          ${r.group > 1 ? row('Юрлиц в группе', fmt(r.group)) : ''}
        </dl>
        <h3 class="detail__h">Место в рейтинге по месяцам</h3>${chart(h.map((p) => ({ date: p.date, v: p.place })), { invert: true })}
        <h3 class="detail__h">Объём текущего строительства, м²</h3>${chart(h.map((p) => ({ date: p.date, v: p.m2 })))}
        <p class="field__hint" style="margin-top:16px">Источник: ЕРЗ.РФ, срез ${long(state.slice)}.</p></div>`;
      $('[data-dlg-body]').scrollTop = 0;
      openDlg();
      $('[data-dlg-close]').focus();
    }
    dlg.addEventListener('close', () => back?.focus?.({ preventScroll: true }));
    // Esc и Enter в окне не доходят до оболочки (как в окнах ui.js); Enter в поиске открывает первого найденного
    dlg.addEventListener('keydown', (e) => {
      e.stopPropagation();
      // preventDefault: иначе тот же Enter «нажмёт» кнопку «Закрыть», на которую перешёл фокус
      if (e.key === 'Enter' && e.target.matches('[data-dlg-q]')) { e.preventDefault(); const b = dlg.querySelector('[data-pick]'); if (b) showCard(+b.dataset.pick, true); }
    });
    dlg.addEventListener('input', (e) => { if (e.target.matches('[data-dlg-q]')) { query = e.target.value; hits(); } });
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg || e.target.closest('[data-dlg-close]')) return dlg.close();
      if (e.target.closest('[data-dlg-back]')) return showSearch();
      const p = e.target.closest('[data-pick]');
      if (p) { e.preventDefault(); showCard(+p.dataset.pick, true); }
    });

    root.addEventListener('click', (e) => {
      if (dlg.contains(e.target)) return;
      const t = e.target.closest('[data-t]'), p = e.target.closest('[data-p]'), m = e.target.closest('[data-move]'), s = e.target.closest('[data-sort]'), tr = e.target.closest('tr[data-id]');
      if (t && t.dataset.t !== state.terr) { state.terr = t.dataset.t; load(); }
      if (p) { state.period = p.dataset.p; state.shown = PAGE; fillSlices(); draw(); }
      if (m) { state.move = m.dataset.move; state.shown = PAGE; draw(); }
      if (s) { state.asc = state.sort === s.dataset.sort ? !state.asc : s.dataset.sort === 'place' || s.dataset.sort === 'rf'; state.sort = s.dataset.sort; draw(); }
      if (e.target.closest('[data-show-more]')) { state.shown += PAGE; draw(); }
      if (e.target.closest('[data-find]') && data?.slices?.length) { back = e.target.closest('[data-find]'); showSearch(); }
      if (tr) { back = tr; showCard(+tr.dataset.id, false); }
    });
    root.addEventListener('keydown', (e) => {
      const tr = e.target.closest?.('tr[data-id]');
      if (tr && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); back = tr; showCard(+tr.dataset.id, false); }
    });
    $('[data-slice]').addEventListener('change', (e) => { state.slice = e.target.value; state.shown = PAGE; fillSlices(); foot(); draw(); });
    $('[data-other]').addEventListener('change', (e) => { state.other = e.target.value; draw(); });

    // Владелец: ручной запуск сбора (сбор идёт на сервере минутами — ответ сразу)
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
