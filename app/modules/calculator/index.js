// Ипотечный калькулятор: формулы calcus.ru, доход и вычет — по правилам Домклика (расчёт — app/core/mortgage.js).
// Слева условия (программа, цена, взнос в ₽ и %, срок, ставка, тип платежа, начало выплат, маткапитал, транши,
// досрочные погашения, вычет) и кнопка «Рассчитать»; справа — платёж, проценты, переплата, доход, диаграмма и график.
// Условия хранятся в браузере.
import { esc } from '../../core/ui.js';
import { calc } from '../../core/mortgage.js';
import { downloadReport } from './report.js';

// Программы. Ставки — ориентиры для новостроек (декабрь 2026), их можно поменять в поле ставки.
// prefYears — сколько лет действует льготная ставка, дальше — рыночная (market) на остаток срока.
const PROGRAMS = {
  base: { title: 'Базовая', rate: 18.7, minDown: 20, hint: 'Рыночная ставка без господдержки' },
  family: { title: 'Семейная', rate: 12, prefYears: 15, minDown: 20, maxLoan: 12e6, hint: 'Условия с 1 октября 2026: ставка и лимит кредита в Москве зависят от числа детей, нужен ребёнок до 7 лет. Льготная ставка — 15 лет, дальше рыночная' },
  it: { title: 'IT-ипотека', rate: 6, minDown: 20, maxLoan: 18e6, hint: 'Сотрудники аккредитованных IT-компаний. До 18 млн ₽ в городах-миллионниках, в остальных — до 9 млн ₽' }
};
// Семейная ипотека в Москве с 1 октября 2026 (решение Минфина от 22.09.2026): [ставка %, лимит тела кредита] для 1, 2, 3, 4, 5+ детей.
// При пересмотре программы правится только эта таблица.
const FAMILY = [[12, 12e6], [10, 15e6], [8, 18e6], [6, 18e6], [4, 18e6]];
const FAMILY_HALF = 6; // при взносе от 50 % — 6 % при любом числе детей
const DEFAULTS = { program: 'base', price: 12e6, down: 3e6, years: 30, rate: 18.7, market: 18.7, kids: 1, type: 'annuity', start: '',
  useMatcap: false, matcap: 0, tranche: false, tranches: [{ amount: 0, after: 12 }], early: false, extra: 100000, every: '1', once: 12, mode: 'term', deduction: false };
const KEY = 'pa.calculator.v4'; // v4: семейная ставка по числу детей; прежние сохранённые условия не подхватываем
const MAX_TRANCHES = 4; // кроме первого: всего до 5, как у банков
// Частота досрочных погашений: число месяцев между взносами или «один раз»
const EVERY = [['1', 'Каждый месяц'], ['3', 'Раз в квартал'], ['6', 'Раз в полгода'], ['12', 'Раз в год'], ['once', 'Один раз']];

const rub = (n) => `${Math.round(n).toLocaleString('ru-RU')} ₽`;
const num = (n, d = 0) => n.toLocaleString('ru-RU', { maximumFractionDigits: d });
const kop = (n) => `${n.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₽`;
const pct = (n) => `${num(Math.round(n * 100) / 100, 2)} %`;
const digits = (s) => Number(String(s).replace(/[^\d]/g, '')) || 0;
const decimal = (s) => parseFloat(String(s).replace(',', '.')) || 0;
const plural = (n, one, few, many) => { const a = n % 100, b = n % 10; return a > 10 && a < 20 ? many : b === 1 ? one : b >= 2 && b <= 4 ? few : many; };
const MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
const thisMonth = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Moscow' }).slice(0, 7); // ГГГГ-ММ по Москве
const monthName = (ym) => `${MONTHS[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}`;
const span = (m) => [Math.floor(m / 12) && `${Math.floor(m / 12)} ${plural(Math.floor(m / 12), 'год', 'года', 'лет')}`, m % 12 && `${m % 12} ${plural(m % 12, 'месяц', 'месяца', 'месяцев')}`].filter(Boolean).join(' ');

const STYLE = `<style>
.mc{display:grid;grid-template-columns:minmax(300px,420px) minmax(0,1fr);gap:20px;align-items:start}
@media (max-width:960px){.mc{grid-template-columns:1fr}}
.mc-form{padding:20px;display:flex;flex-direction:column;gap:18px}
.mc-form .field{margin:0}
.mc-row{display:flex;gap:10px;align-items:flex-end}
.mc-row>*{flex:1;min-width:0}
.mc-row>.mc-narrow{flex:0 0 104px}
.mc-unit{position:relative;display:block}
.mc-unit .input{width:100%;padding-right:34px}
.mc-unit::after{content:attr(data-unit);position:absolute;right:14px;top:50%;transform:translateY(-50%);color:var(--fg-muted);pointer-events:none}
.mc-money{font-variant-numeric:tabular-nums}
.mc-range{width:100%;margin:8px 0 0;accent-color:var(--accent);cursor:pointer}
.mc-chips{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}
.mc-chip{border:1px solid var(--line);background:none;color:var(--fg);border-radius:999px;padding:4px 12px;font:inherit;font-size:13px;cursor:pointer;transition:background var(--cube-fast) var(--cube-ease),border-color var(--cube-fast) var(--cube-ease)}
.mc-chip[aria-pressed=true]{background:var(--accent-soft);border-color:var(--accent);color:var(--accent)}
.mc-opts{display:flex;flex-direction:column;gap:10px;margin:0;padding:16px 0 0;border:0;border-top:1px solid var(--line)}
.mc-opt{display:flex;align-items:center;gap:10px;padding:4px 0;cursor:pointer}
.mc-opt input{width:18px;height:18px;accent-color:var(--accent);flex:none;margin:0}
.mc-opt span{flex:1;min-width:0}
.mc-opt small{display:block;color:var(--fg-muted);font-size:12px}
.mc-panel{display:flex;flex-direction:column;gap:12px;padding:14px;border-radius:var(--r);background:var(--accent-soft)}
.mc-panel__note{font-size:13px;color:var(--fg-muted)}
.mc-panel__note b{color:var(--fg);font-variant-numeric:tabular-nums}
.mc-tranche{display:grid;grid-template-columns:1fr 104px 32px;gap:8px;align-items:end}
.mc-x{border:0;background:none;color:var(--fg-muted);font-size:20px;line-height:1;height:40px;cursor:pointer;border-radius:var(--r-sm)}
.mc-x:hover{color:var(--fg);background:var(--surface)}
.mc-calc{width:100%;justify-content:center}
.mc-side{display:flex;flex-direction:column;gap:20px;min-width:0}
.mc-hero{padding:24px}
.mc-hero__label{color:var(--fg-muted);font-size:14px}
.mc-hero__pay{display:block;font-size:clamp(32px,4vw,44px);font-weight:700;letter-spacing:-.02em;line-height:1.1;margin:6px 0 4px;font-variant-numeric:tabular-nums}
.mc-hero__sub{color:var(--fg-muted);font-size:14px;display:block}
.mc-hero__sub+.mc-hero__sub{margin-top:4px}
.mc-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:16px 24px;margin-top:22px}
.mc-stat dt{color:var(--fg-muted);font-size:13px;margin-bottom:4px}
.mc-stat dd{margin:0;font-size:18px;font-weight:600;font-variant-numeric:tabular-nums}
.mc-stat dd small{display:block;font-size:12px;font-weight:400;color:var(--fg-muted);margin-top:2px}
.mc-split{display:flex;align-items:center;gap:20px;margin-top:24px;padding-top:20px;border-top:1px solid var(--line);flex-wrap:wrap}
.mc-donut{width:132px;height:132px;flex:none}
.mc-donut circle{fill:none;stroke-width:14}
.mc-donut .mc-d1{stroke:var(--accent);transition:stroke-dasharray var(--cube-slow) var(--cube-ease)}
.mc-donut .mc-d2{stroke:var(--brand-orange,#f59e0b)}
.mc-donut text{font:600 15px var(--font);fill:var(--fg);font-variant-numeric:tabular-nums}
.mc-donut .mc-dsub{font-size:10px;font-weight:400;fill:var(--fg-muted)}
.mc-legend{display:flex;flex-direction:column;gap:10px;font-size:14px;min-width:0}
.mc-legend span{display:grid;grid-template-columns:12px 1fr;gap:2px 8px;align-items:center}
.mc-legend em{width:12px;height:12px;border-radius:4px;display:inline-block}
.mc-legend small{grid-column:2;color:var(--fg-muted);font-size:13px;font-variant-numeric:tabular-nums}
.mc-c1{background:var(--accent)}.mc-c2{background:var(--brand-orange,#f59e0b)}
.mc-more{margin-top:10px}
.mc-warn{display:flex;flex-direction:column;gap:8px;margin-bottom:16px}
.mc-plan{padding:20px}
.mc-plan__head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:12px}
.mc-plan__head h2{margin:0;font-size:18px}
.mc-plan .table-scroll{max-height:560px;overflow:auto}
.mc-plan td.mc-hl{color:var(--accent);font-weight:600}
.mc-plan td,.mc-plan th{font-variant-numeric:tabular-nums;white-space:nowrap}
.mc-plan td:not(:first-child),.mc-plan th:not(:first-child){text-align:right}
.mc-plan thead th{position:sticky;top:0;background:var(--surface);z-index:1}
.mc-year td{font-weight:600}
.mc-year td:first-child button{all:unset;cursor:pointer;display:inline-flex;align-items:center;gap:6px}
.mc-year td:first-child button::before{content:'';width:6px;height:6px;border-right:2px solid currentColor;border-bottom:2px solid currentColor;transform:rotate(-45deg);transition:transform var(--cube-fast) var(--cube-ease)}
.mc-year[aria-expanded=true] td:first-child button::before{transform:rotate(45deg)}
.mc-foot{color:var(--fg-muted);font-size:12px;margin-top:12px}
@media (prefers-reduced-motion:reduce){.mc-donut .mc-d1,.mc-chip{transition:none}}
</style>`;

// Поле с единицей измерения внутри (₽, %, мес.)
const unit = (name, u, attrs = '') => `<span class="mc-unit" data-unit="${u}"><input class="input mc-money" name="${name}" autocomplete="off" ${attrs}></span>`;
const field = (label, inner, hint = '', attrs = '') => `<label class="field"${attrs}><span class="field__label">${label}</span>${inner}${hint ? `<span class="field__hint">${hint}</span>` : ''}</label>`;
const NUM = 'inputmode="numeric"', DEC = 'inputmode="decimal"';

const form = () => `<form class="card mc-form" data-form novalidate>
  <div class="field"><span class="field__label">Программа</span>
    <div class="seg" role="group" aria-label="Программа">${Object.entries(PROGRAMS).map(([id, p]) => `<button class="seg__btn" type="button" data-program="${id}"><span>${p.title}</span></button>`).join('')}</div>
    <span class="field__hint" data-program-hint></span></div>
  <div class="field" data-family><span class="field__label">Детей в семье</span>
    <div class="mc-chips" role="group" aria-label="Детей в семье">${[1, 2, 3, 4, 5].map((k) => `<button class="mc-chip" type="button" data-kids="${k}">${k === 5 ? '5 и больше' : k}</button>`).join('')}</div>
    <span class="field__hint" data-family-hint></span></div>
  <div class="field">${field('Стоимость квартиры', unit('price', '₽', NUM))}
    <input class="mc-range" type="range" name="priceRange" min="1000000" max="60000000" step="100000" aria-label="Стоимость квартиры, ползунок"></div>
  <div class="field"><span class="field__label">Первоначальный взнос</span>
    <div class="mc-row">${unit('down', '₽', `${NUM} aria-label="Первоначальный взнос, рублей"`)}<span class="mc-narrow">${unit('downPct', '%', `${DEC} aria-label="Первоначальный взнос, процентов от стоимости"`)}</span></div>
    <input class="mc-range" type="range" name="downRange" min="0" max="90" step="0.5" aria-label="Первоначальный взнос, ползунок в процентах">
    <span class="field__hint" data-down-hint></span></div>
  <div class="field">${field('Срок кредита', unit('years', 'лет', NUM))}
    <input class="mc-range" type="range" name="yearsRange" min="1" max="30" step="1" aria-label="Срок кредита, ползунок">
    <div class="mc-chips">${[10, 15, 20, 25, 30].map((y) => `<button class="mc-chip" type="button" data-years="${y}">${y} лет</button>`).join('')}</div></div>
  ${field('<span data-rate-label>Процентная ставка</span>', unit('rate', '%', DEC), '<span data-rate-hint></span>')}
  ${field('Рыночная ставка после 15 лет', unit('market', '%', DEC), 'С 16-го года платёж пересчитывается по этой ставке на остаток долга', ' data-market')}
  <div class="field"><span class="field__label">Тип платежа</span>
    <div class="seg" role="group" aria-label="Тип платежа"><button class="seg__btn" type="button" data-type="annuity"><span>Аннуитетный</span></button><button class="seg__btn" type="button" data-type="diff"><span>Дифференцированный</span></button></div>
    <span class="field__hint" data-type-hint></span></div>
  ${field('Начало выплат', '<input class="input" type="month" name="start">', 'Месяц первого платежа')}
  <fieldset class="mc-opts"><legend class="sr-only">Дополнительно</legend>
    <label class="mc-opt"><input type="checkbox" name="useMatcap"><span>Материнский капитал<small>Уменьшает сумму кредита, к взносу не относится</small></span></label>
    <div class="mc-panel" data-matcap hidden>${field('Сумма маткапитала', unit('matcap', '₽', NUM))}</div>
    <label class="mc-opt"><input type="checkbox" name="tranche"><span>Траншевая ипотека<small>Кредит выдаётся частями, пока дом строится</small></span></label>
    <div class="mc-panel" data-tranche hidden></div>
    <label class="mc-opt"><input type="checkbox" name="early"><span>Досрочные погашения<small>Дополнительные взносы сверх платежа идут в основной долг</small></span></label>
    <div class="mc-panel" data-early hidden>
      ${field('Сумма досрочного взноса', unit('extra', '₽', NUM))}
      <div class="mc-row">${field('Как часто', `<select class="select" name="every">${EVERY.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>`)}
        <span class="mc-narrow" data-once>${field('Платёж №', unit('once', '', NUM))}</span></div>
      <div class="field"><span class="field__label">Что уменьшать</span>
        <div class="seg" role="group" aria-label="Что уменьшать"><button class="seg__btn" type="button" data-mode="term"><span>Срок</span></button><button class="seg__btn" type="button" data-mode="payment"><span>Платёж</span></button></div>
        <span class="field__hint" data-mode-hint></span></div>
    </div>
    <label class="mc-opt"><input type="checkbox" name="deduction"><span>Налоговый вычет<small>Показать возврат НДФЛ за квартиру и проценты</small></span></label>
  </fieldset>
  <button class="btn btn--primary mc-calc" type="submit">Рассчитать</button>
</form>`;

export default {
  id: 'calculator',
  title: 'Ипотечный калькулятор',
  render: () => `${STYLE}<div class="page-head"><div class="page-head__text"><span class="eyebrow">Ипотека</span><h1 class="h1">Ипотечный калькулятор</h1>
      <p class="lead">Платёж, переплата, нужный доход и график пересчитываются сразу, как меняются условия.</p></div></div>
    <div class="mc">${form()}<div class="mc-side" data-side><section class="card mc-hero" data-result aria-live="polite"></section>
      <section class="card mc-plan" data-plan></section></div></div>`,

  mount(root, { me } = {}) {
    const $ = (q) => root.querySelector(q);
    const f = $('[data-form]'), el = (n) => f.elements[n];
    let s = { ...DEFAULTS };
    try { s = { ...s, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { /* испорченное сохранение — берём значения по умолчанию */ }
    let view = 'month', all = false, open = new Set(), result = null, hero = null; // hero — подписи к платежу для PDF

    const prog = () => {
      if (s.program !== 'family') return PROGRAMS[s.program] || PROGRAMS.base;
      const [rate, maxLoan] = FAMILY[Math.min(5, Math.max(1, s.kids)) - 1], half = s.price > 0 && need(maxLoan) >= s.price / 2;
      return { ...PROGRAMS.family, rate: half ? Math.min(rate, FAMILY_HALF) : rate, maxLoan, half };
    };
    // Взнос для расчёта: в семейной кредит не больше лимита по числу детей — всё сверх лимита считается взносом
    function need(maxLoan = s.program === 'family' ? prog().maxLoan : 0) {
      const down = Math.min(s.down, s.price);
      return maxLoan ? Math.min(s.price, Math.max(down, s.price - (s.useMatcap ? s.matcap : 0) - maxLoan)) : down;
    }
    const loanNow = () => Math.max(0, s.price - need() - (s.useMatcap ? s.matcap : 0));
    const firstTranche = () => loanNow() - s.tranches.reduce((a, t) => a + t.amount, 0);

    // Поле с пробелами между разрядами: курсор остаётся после той же цифры
    function put(input, value) {
      if (!input || input.value === value) return; // не трогаем поле без нужды: иначе сбивается выделение и набор дописывается к старому числу
      if (document.activeElement !== input) { input.value = value; return; }
      const before = input.value.slice(0, input.selectionStart).replace(/\D/g, '').length;
      input.value = value;
      let i = 0, seen = 0;
      while (i < value.length && seen < before) if (/\d/.test(value[i++])) seen++;
      input.setSelectionRange(i, i);
    }
    const putNum = (name, v, d = 2) => { if (document.activeElement !== el(name)) el(name).value = num(v, d); };

    function tranchePanel() {
      const box = $('[data-tranche]'), rest = firstTranche();
      if (box.querySelectorAll('[data-t]').length !== s.tranches.length) {
        box.innerHTML = `<p class="mc-panel__note">Транш 1 выдаётся сразу: <b data-first></b></p>
          ${s.tranches.map((_, i) => `<div class="mc-tranche" data-t="${i}">${field(`Транш ${i + 2}`, unit('tAmount', '₽', `${NUM} data-i="${i}"`))}${field('Через', unit('tAfter', 'мес.', `${NUM} data-i="${i}"`))}
            <button class="mc-x" type="button" data-drop="${i}" aria-label="Убрать транш ${i + 2}">×</button></div>`).join('')}
          ${s.tranches.length < MAX_TRANCHES ? `<button class="btn btn--ghost btn--sm" type="button" data-add style="align-self:flex-start">+ Добавить транш</button>` : ''}
          <p class="mc-panel__note">Пока выдана часть кредита, проценты и платёж считаются только от неё. После каждого транша платёж пересчитывается на оставшийся срок. Обычно все транши выдают в первые 3 года.</p>`;
      }
      box.querySelector('[data-first]').textContent = rub(Math.max(0, rest));
      box.querySelectorAll('[data-t]').forEach((row, i) => {
        put(row.querySelector('[name=tAmount]'), s.tranches[i].amount ? num(s.tranches[i].amount) : '');
        put(row.querySelector('[name=tAfter]'), String(s.tranches[i].after));
      });
    }

    function sync() {
      const p = prog(), pref = p.prefYears && s.years > p.prefYears;
      root.querySelectorAll('[data-program]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.program === s.program));
      root.querySelectorAll('[data-type]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.type === s.type));
      root.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.mode === s.mode));
      root.querySelectorAll('[data-years]').forEach((b) => b.setAttribute('aria-pressed', +b.dataset.years === s.years));
      $('[data-program-hint]').textContent = p.hint;
      $('[data-family]').hidden = s.program !== 'family';
      root.querySelectorAll('[data-kids]').forEach((b) => b.setAttribute('aria-pressed', +b.dataset.kids === s.kids));
      if (s.program === 'family') {
        $('[data-family-hint]').textContent = `Ставка ${pct(p.rate)} на ${p.prefYears} лет${p.half ? ' — взнос от 50 %, при любом числе детей' : ''}. Кредит не больше ${rub(p.maxLoan)}`;
      }
      put(el('price'), num(s.price)); el('priceRange').value = s.price;
      put(el('down'), num(s.down));
      putNum('downPct', s.price ? (s.down / s.price) * 100 : 0, 1);
      el('downRange').value = s.price ? (s.down / s.price) * 100 : 0;
      $('[data-down-hint]').textContent = `От ${p.minDown} % по программе — ${rub((s.price * p.minDown) / 100)}`;
      put(el('years'), String(s.years)); el('yearsRange').value = s.years;
      $('[data-rate-label]').textContent = p.prefYears ? `Льготная ставка на ${p.prefYears} лет` : 'Процентная ставка';
      $('[data-rate-hint]').textContent = p.prefYears ? 'Подставлена по числу детей и взносу — можно поменять на ставку своего банка' : 'Подставлена ставка программы — поменяйте на ставку своего банка';
      putNum('rate', s.rate); putNum('market', s.market);
      $('[data-market]').hidden = !pref;
      $('[data-type-hint]').textContent = s.type === 'diff' ? 'Долг гасится равными частями: платёж в начале больше и уменьшается' : 'Одинаковый платёж весь срок — так считают почти все банки';
      if (document.activeElement !== el('start')) el('start').value = s.start || thisMonth();
      el('useMatcap').checked = s.useMatcap; $('[data-matcap]').hidden = !s.useMatcap; put(el('matcap'), s.matcap ? num(s.matcap) : '');
      el('tranche').checked = s.tranche; $('[data-tranche]').hidden = !s.tranche; if (s.tranche) tranchePanel();
      el('early').checked = s.early; $('[data-early]').hidden = !s.early;
      put(el('extra'), s.extra ? num(s.extra) : ''); el('every').value = s.every;
      $('[data-once]').hidden = s.every !== 'once'; put(el('once'), String(s.once));
      $('[data-mode-hint]').textContent = s.mode === 'term' ? 'Платёж прежний, кредит закроется раньше — экономия на процентах больше' : 'Срок прежний, после каждого взноса платёж пересчитывается и становится меньше';
      el('deduction').checked = s.deduction;
    }

    function results() {
      const p = prog(), mat = s.useMatcap ? s.matcap : 0, loan = loanNow();
      const pref = p.prefYears && s.years > p.prefYears ? [{ from: p.prefYears * 12 + 1, rate: s.market }] : [];
      const extra = s.early && s.extra > 0 ? { amount: s.extra, mode: s.mode, ...(s.every === 'once' ? { once: Math.max(1, s.once) } : { step: +s.every }) } : null;
      result = calc({ price: s.price, down: need(), matcap: mat, years: s.years, rate: s.rate, type: s.type, start: s.start || thisMonth(),
        extra, rates: pref, tranches: s.tranche ? s.tranches : [] });
      const r = result, warn = [];
      if (need() > s.down) warn.push(`Кредит по семейной ипотеке — не больше ${rub(p.maxLoan)}, поэтому расчёт сделан со взносом ${rub(need())}. «Рассчитать» подставит его в поле.`);
      if (need() < (s.price * p.minDown) / 100) warn.push(`По программе «${p.title}» взнос — от ${p.minDown} %, сейчас ${num((need() / (s.price || 1)) * 100, 1)} %.`);
      if (p.maxLoan && loan > p.maxLoan) warn.push(`Кредит ${rub(loan)} больше лимита программы ${rub(p.maxLoan)}: остаток обычно добирают по рыночной ставке или увеличивают взнос.`);
      if (s.tranche && firstTranche() < 1) warn.push('Транши больше суммы кредита — лишнее не учтено. Уменьшите транши, чтобы первый выдавался сразу.');
      if (!r.loan) {
        $('[data-result]').innerHTML = `<span class="mc-hero__label">Кредит не нужен</span><b class="mc-hero__pay">0 ₽</b><span class="mc-hero__sub">Взнос и маткапитал покрывают стоимость квартиры.</span>`;
        $('[data-plan]').innerHTML = '';
        return sync();
      }
      const lastT = Math.max(0, ...r.tranches.map((t) => t.after)), prefFrom = pref[0]?.from;
      const subs = [`ставка ${pct(r.rate)}${prefFrom ? ` первые ${p.prefYears} лет, затем ${pct(s.market)}` : ''} · ${s.years} ${plural(s.years, 'год', 'года', 'лет')} (${r.months} ${plural(r.months, 'платёж', 'платежа', 'платежей')})`];
      if (lastT && r.rows[lastT]) subs.push(`после выдачи всех траншей — ${kop(r.rows[lastT].payment)} с ${lastT + 1}-го платежа`);
      if (prefFrom && r.rows[prefFrom - 1]) subs.push(`по рыночной ставке с ${prefFrom}-го платежа — ${kop(r.rows[prefFrom - 1].payment)}`);
      if (s.type === 'diff' || (extra && s.mode === 'payment')) subs.push(`платёж снижается до ${kop(r.minPayment)}`);
      const varies = subs.length > 1; hero = { subs, varies, lastT };
      const deduct = r.deduction.property + r.deduction.interest;
      const debtShare = r.loan / r.total, C = 2 * Math.PI * 52;
      $('[data-result]').innerHTML = `
        ${warn.length ? `<div class="mc-warn">${warn.map((w) => `<div class="notice notice--warn" role="alert">${esc(w)}</div>`).join('')}</div>` : ''}
        <span class="mc-hero__label">${varies ? 'Первый платёж' : 'Ежемесячный платёж'}</span>
        <b class="mc-hero__pay">${kop(r.payment)}</b>
        ${subs.map((x) => `<span class="mc-hero__sub">${x}</span>`).join('')}
        <dl class="mc-grid">
          <div class="mc-stat"><dt>Сумма кредита</dt><dd>${rub(r.loan)}<small>${num((r.loan / s.price) * 100, 1)} % стоимости</small></dd></div>
          <div class="mc-stat"><dt>Проценты по кредиту</dt><dd>${kop(r.interest)}<small>${r.saved > 0 ? `без досрочных — ${rub(r.interest + r.saved)}, экономия ${rub(r.saved)}` : 'переплата банку'}</small></dd></div>
          <div class="mc-stat"><dt>Переплата</dt><dd>${num(r.share * 100, 2)} %<small>проценты к сумме кредита</small></dd></div>
          <div class="mc-stat"><dt>Кредит + проценты</dt><dd>${kop(r.total)}<small>всего выплат банку</small></dd></div>
          ${r.paidMonths < r.months ? `<div class="mc-stat"><dt>Фактический срок</dt><dd>${span(r.paidMonths)}<small>короче на ${span(r.months - r.paidMonths)}</small></dd></div>` : ''}
          <div class="mc-stat"><dt>Необходимый доход</dt><dd>${rub(r.income)}<small>в месяц, чтобы банк одобрил ${lastT ? 'полный ' : ''}платёж</small></dd></div>
          ${s.deduction ? `<div class="mc-stat"><dt>Налоговый вычет</dt><dd>${rub(deduct)}<small>${rub(r.deduction.property)} за квартиру + ${rub(r.deduction.interest)} за проценты</small></dd></div>` : ''}
        </dl>
        <div class="mc-split">
          <svg class="mc-donut" viewBox="0 0 132 132" role="img" aria-label="Основной долг ${num(debtShare * 100, 1)} %, проценты ${num((1 - debtShare) * 100, 1)} %">
            <circle class="mc-d2" cx="66" cy="66" r="52"></circle>
            <circle class="mc-d1" cx="66" cy="66" r="52" stroke-dasharray="${debtShare * C} ${C}" transform="rotate(-90 66 66)"></circle>
            <text x="66" y="66" text-anchor="middle">${num(r.share * 100, 0)} %</text><text class="mc-dsub" x="66" y="82" text-anchor="middle">переплата</text></svg>
          <div class="mc-legend"><span><em class="mc-c1"></em>Основной долг ${num(debtShare * 100, 1)} %<small>${rub(r.loan)}</small></span>
            <span><em class="mc-c2"></em>Проценты ${num((1 - debtShare) * 100, 1)} %<small>${rub(r.interest)}</small></span></div>
        </div>
        <div style="margin-top:18px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn--primary btn--sm" type="button" data-pdf>Скачать расчёт (PDF)</button><button class="btn btn--ghost btn--sm" type="button" data-copy>Скопировать расчёт для клиента</button></div>`;
      plan();
      sync();
    }

    // График по календарным годам: суммы платежей, долга, процентов, траншей и досрочных; остаток — на конец года
    function byYear(r) {
      const years = new Map();
      for (const row of r.rows) {
        const y = row.month.slice(0, 4), g = years.get(y) || { rows: [], payment: 0, interest: 0, principal: 0, extra: 0, issued: 0, balance: 0, rate: row.rate };
        g.rows.push(row); g.payment += row.payment; g.interest += row.interest; g.principal += row.principal; g.extra += row.extra; g.issued += row.issued; g.balance = row.balance; g.rate = row.rate;
        years.set(y, g);
      }
      return years;
    }

    // Данные для PDF: всё уже отформатировано, report.js только верстает
    function report() {
      const r = result, p = prog(), debtShare = r.loan / r.total;
      const kids = s.program === 'family' ? ` · ${s.kids === 5 ? '5 и больше' : s.kids} ${plural(s.kids, 'ребёнок', 'ребёнка', 'детей')}` : '';
      const extra = s.early && s.extra > 0 ? `${rub(s.extra)} — ${(EVERY.find(([v]) => v === s.every) || [, ''])[1].toLowerCase()}${s.every === 'once' ? ` (платёж № ${s.once})` : ''}, уменьшаем ${s.mode === 'term' ? 'срок' : 'платёж'}` : '';
      return {
        title: `Расчёт ипотеки — ${rub(s.price)}, ${s.years} ${plural(s.years, 'год', 'года', 'лет')}`,
        date: new Date().toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Moscow' }),
        payLabel: hero.varies ? 'Первый платёж' : 'Ежемесячный платёж', payment: kop(r.payment), subs: hero.subs,
        params: [['Программа', `${p.title}${kids}`], ['Стоимость квартиры', rub(s.price)], ['Первоначальный взнос', `${rub(r.down)} (${num((r.down / s.price) * 100, 1)} %)`],
          ...(r.matcap ? [['Материнский капитал', rub(r.matcap)]] : []), ['Сумма кредита', rub(r.loan)], ['Срок', `${s.years} ${plural(s.years, 'год', 'года', 'лет')}`],
          ['Ставка', `${pct(r.rate)}${p.prefYears && s.years > p.prefYears ? ` на ${p.prefYears} лет, затем ${pct(s.market)}` : ''}`],
          ['Платёж', s.type === 'diff' ? 'дифференцированный' : 'аннуитетный'], ['Первый платёж', monthName(s.start || thisMonth())],
          ...(r.tranches.length ? [['Транши', [rub(r.first) + ' сразу', ...r.tranches.map((t) => `${rub(t.amount)} через ${t.after} мес.`)].join('; ')]] : []),
          ...(extra ? [['Досрочно', extra]] : [])],
        money: [['Основной долг', kop(r.loan)], ['Проценты', kop(r.interest)], ['Всего выплат', kop(r.total)]],
        debtShare, debtPct: `${num(debtShare * 100, 1)} %`, intPct: `${num((1 - debtShare) * 100, 1)} %`,
        stats: [['Переплата', `${num(r.share * 100, 2)} %`, 'проценты к сумме кредита'], ['Необходимый доход', rub(r.income), 'в месяц для одобрения'],
          ...(hero.lastT && r.rows[hero.lastT] ? [['После всех траншей', kop(r.rows[hero.lastT].payment), `с ${hero.lastT + 1}-го платежа`]] : []),
          ...(r.paidMonths < r.months ? [['Фактический срок', span(r.paidMonths), `экономия ${rub(r.saved)}`]] : []),
          ...(s.deduction ? [['Налоговый вычет', rub(r.deduction.property + r.deduction.interest), `${rub(r.deduction.property)} + ${rub(r.deduction.interest)}`]] : [])].slice(0, 6),
        cols: { extra: r.rows.some((x) => x.extra), issued: r.rows.some((x) => x.issued) },
        years: [...byYear(r)].map(([year, g]) => ({ year, payment: kop(g.payment), principal: kop(g.principal), interest: kop(g.interest), issued: g.issued ? kop(g.issued) : '—', extra: g.extra ? kop(g.extra) : '—', balance: kop(g.balance) })),
        agent: me?.name ? { name: me.name, phone: me.phone ? `+${me.phone}` : '', email: me.email || '' } : null
      };
    }

    function plan() {
      const r = result, years = byYear(r);
      const cols = { extra: r.rows.some((x) => x.extra), issued: r.rows.some((x) => x.issued), rate: r.rows.some((x) => x.rate !== r.rate) };
      const hl = (v) => `<td class="${v ? 'mc-hl' : ''}">${v ? kop(v) : '—'}</td>`;
      const line = (label, x) => `<td>${label}</td><td>${kop(x.payment)}</td><td>${kop(x.principal)}</td><td>${kop(x.interest)}</td>${cols.rate ? `<td>${pct(x.rate)}</td>` : ''}${cols.issued ? hl(x.issued) : ''}${cols.extra ? hl(x.extra) : ''}<td>${kop(x.balance)}</td>`;
      const month = (row) => `<tr>${line(`${row.n}. ${monthName(row.month)}`, row)}</tr>`;
      const body = view === 'month' ? (all ? r.rows : r.rows.slice(0, 12)).map(month).join('')
        : [...years].map(([y, g]) => `<tr class="mc-year" aria-expanded="${open.has(y)}">${line(`<button type="button" data-year="${y}" aria-label="${y}: показать месяцы">${y}</button>`, g)}</tr>${open.has(y) ? g.rows.map(month).join('') : ''}`).join('');
      $('[data-plan]').innerHTML = `<div class="mc-plan__head"><h2>График погашения</h2>
          <div class="seg" role="group" aria-label="Вид графика"><button class="seg__btn" type="button" data-view="month" aria-pressed="${view === 'month'}"><span>По месяцам</span></button><button class="seg__btn" type="button" data-view="year" aria-pressed="${view === 'year'}"><span>По годам</span></button></div></div>
        <div class="table-scroll"><table class="table table--compact"><thead><tr><th>${view === 'year' ? 'Год' : 'Платёж'}</th><th>Сумма платежа</th><th>Основной долг</th><th>Проценты</th>${cols.rate ? '<th>Ставка</th>' : ''}${cols.issued ? '<th>Выдан транш</th>' : ''}${cols.extra ? '<th>Досрочно</th>' : ''}<th>Остаток долга</th></tr></thead><tbody>${body}</tbody></table></div>
        ${view === 'month' && r.rows.length > 12 ? `<button class="btn btn--ghost btn--sm mc-more" type="button" data-all>${all ? 'Свернуть' : `Показать все ${r.rows.length} ${plural(r.rows.length, 'платёж', 'платежа', 'платежей')}`}</button>` : ''}
        <p class="mc-foot">Проценты за месяц — остаток долга × ставка / 12; последний платёж закрывает остаток. Расчёт предварительный: ставку и одобрение определяет банк.</p>`;
    }

    // Любое изменение условий сразу пересчитывает результат и запоминает условия
    function update() { results(); try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* приватный режим — просто не запоминаем */ } }

    f.addEventListener('input', (e) => {
      const t = e.target, n = t.name, i = +t.dataset.i;
      if (n === 'price' || n === 'priceRange') { const share = s.price ? s.down / s.price : 0.2; s.price = digits(t.value); if (n === 'priceRange') s.down = Math.round((s.price * share) / 1000) * 1000; }
      else if (n === 'down') s.down = digits(t.value);
      else if (n === 'downPct' || n === 'downRange') s.down = Math.round((s.price * Math.min(100, decimal(t.value))) / 100);
      else if (n === 'years' || n === 'yearsRange') s.years = Math.min(30, Math.max(1, digits(t.value) || 1));
      else if (n === 'rate' || n === 'market') s[n] = Math.min(50, decimal(t.value));
      else if (['useMatcap', 'tranche', 'early', 'deduction'].includes(n)) s[n] = t.checked;
      else if (n === 'matcap' || n === 'extra') s[n] = digits(t.value);
      else if (n === 'start') { if (!/^\d{4}-\d{2}$/.test(t.value)) return; s.start = t.value; }
      else if (n === 'every') s.every = t.value;
      else if (n === 'once') s.once = Math.max(1, digits(t.value) || 1);
      else if (n === 'tAmount') s.tranches[i].amount = digits(t.value);
      else if (n === 'tAfter') s.tranches[i].after = Math.min(s.years * 12 - 1, Math.max(1, digits(t.value) || 1));
      else return;
      if (s.program === 'family' && ['price', 'priceRange', 'down', 'downPct', 'downRange', 'matcap', 'useMatcap'].includes(n)) s.rate = prog().rate;
      update();
    });
    // Поля с процентами и ставкой переформатируются, когда фокус уходит
    f.addEventListener('focusout', () => setTimeout(sync));
    // «Рассчитать»: подставляет взнос, с которым кредит укладывается в лимит, и показывает результат
    f.addEventListener('submit', (e) => { e.preventDefault(); s.down = need(); update(); $('[data-result]').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); });

    root.addEventListener('click', async (e) => {
      const b = e.target.closest('button');
      if (!b || b.type === 'submit') return;
      if (b.dataset.program) { s.program = b.dataset.program; s.rate = prog().rate; return update(); }
      if (b.dataset.kids) { s.kids = +b.dataset.kids; s.rate = prog().rate; return update(); }
      if (b.dataset.type) { s.type = b.dataset.type; return update(); }
      if (b.dataset.years) { s.years = +b.dataset.years; return update(); }
      if (b.dataset.mode) { s.mode = b.dataset.mode; return update(); }
      if (b.matches('[data-add]')) { const last = s.tranches.at(-1)?.after || 0; s.tranches.push({ amount: 0, after: Math.min(36, last + 12) }); update(); return $(`[data-t="${s.tranches.length - 1}"] input`)?.focus(); }
      if (b.dataset.drop) { s.tranches.splice(+b.dataset.drop, 1); if (!s.tranches.length) s.tranche = false, s.tranches = [{ amount: 0, after: 12 }]; return update(); }
      if (b.dataset.view) { view = b.dataset.view; return plan(); }
      if (b.matches('[data-all]')) { all = !all; return plan(); }
      if (b.dataset.year) { open.has(b.dataset.year) ? open.delete(b.dataset.year) : open.add(b.dataset.year); return plan(); }
      if (b.matches('[data-pdf]')) {
        b.disabled = true; b.textContent = 'Готовим PDF…';
        try { await downloadReport(report()); b.textContent = 'Скачать расчёт (PDF)'; } catch (err) { console.error(err); b.textContent = 'Не удалось — попробуйте ещё раз'; }
        b.disabled = false; return;
      }
      if (b.matches('[data-copy]')) {
        const r = result, p = prog(), lastT = Math.max(0, ...r.tranches.map((t) => t.after));
        const text = [`Ипотека «${p.title}»${s.program === 'family' ? ` (${s.kids === 5 ? '5 и больше' : s.kids} ${plural(s.kids, 'ребёнок', 'ребёнка', 'детей')})` : ''}, ставка ${pct(r.rate)}${p.prefYears && s.years > p.prefYears ? ` на ${p.prefYears} лет, затем ${pct(s.market)}` : ''}, ${s.years} ${plural(s.years, 'год', 'года', 'лет')}`,
          `Стоимость: ${rub(s.price)}`, `Первоначальный взнос: ${rub(r.down)} (${num((r.down / s.price) * 100, 1)} %)`, r.matcap ? `Материнский капитал: ${rub(r.matcap)}` : '',
          `Сумма кредита: ${rub(r.loan)}`, `Ежемесячный платёж: ${kop(r.payment)}`,
          lastT && r.rows[lastT] ? `После выдачи всех траншей: ${kop(r.rows[lastT].payment)}` : '',
          `Проценты по кредиту: ${kop(r.interest)} (переплата ${num(r.share * 100, 2)} %)`, r.paidMonths < r.months ? `С досрочными погашениями кредит закроется за ${span(r.paidMonths)}` : '',
          `Необходимый доход: от ${rub(r.income)} в месяц`, s.deduction ? `Налоговый вычет: до ${rub(r.deduction.property + r.deduction.interest)}` : '',
          'Расчёт предварительный, ставку и одобрение определяет банк.'].filter(Boolean).join('\n');
        try { await navigator.clipboard.writeText(text); b.textContent = 'Скопировано'; } catch { b.textContent = 'Не удалось скопировать'; }
        setTimeout(() => { b.textContent = 'Скопировать расчёт для клиента'; }, 1800);
      }
    });

    sync();
    results();
  }
};
