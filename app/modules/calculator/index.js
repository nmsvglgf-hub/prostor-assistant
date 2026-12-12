// Ипотечный калькулятор: аннуитет по формулам calcus.ru (расчёт — app/core/mortgage.js).
// Слева условия (программа, цена, взнос в ₽ и %, срок, ставка) и «Рассчитать»; справа — платёж, сумма кредита и транши.
// Весь экран помещается без прокрутки. Условия хранятся в браузере.
import { esc } from '../../core/ui.js';
import { calc, family, familyDown, FAMILY, FAMILY_YEARS, FAMILY_MARKET, FAMILY_MIN_DOWN } from '../../core/mortgage.js';
import { downloadReport } from './report.js';

// Программы. Ставка базовой — ориентир для новостроек (декабрь 2026), её можно поменять; у семейной она считается сама.
const PROGRAMS = {
  base: { title: 'Базовая', rate: 18.7, minDown: 20 },
  family: { title: 'Семейная', minDown: 20 }
};
const DEFAULTS = { program: 'base', price: 12e6, down: 2.4e6, years: 30, rate: 18.7, kids: 1, disabled: false, repay: false,
  tranche: false, t1: 0, tranches: [], restAfter: 24 };
const KEY = 'pa.calculator.v5'; // v5: семейная по правилам 2026, транши с настраиваемым первым; прежние условия не подхватываем
const MAX_TRANCHES = 3; // между первым траншем и остатком: всего до 5, как у банков
const YEARS = { base: [10, 15, 20, 25, 30], family: [10, 15, 20, 25, 30] };

const rub = (n) => `${Math.round(n).toLocaleString('ru-RU')} ₽`;
const num = (n, d = 0) => n.toLocaleString('ru-RU', { maximumFractionDigits: d });
const kop = (n) => `${n.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₽`;
const pct = (n) => `${num(Math.round(n * 100) / 100, 2)} %`;
const digits = (s) => Number(String(s).replace(/[^\d]/g, '')) || 0;
const decimal = (s) => parseFloat(String(s).replace(',', '.')) || 0;
const plural = (n, one, few, many) => { const a = n % 100, b = n % 10; return a > 10 && a < 20 ? many : b === 1 ? one : b >= 2 && b <= 4 ? few : many; };
const yearsText = (y) => `${y} ${plural(y, 'год', 'года', 'лет')}`;
const kidsText = (k) => `${k === 5 ? '5 и больше' : k} ${plural(k, 'ребёнок', 'ребёнка', 'детей')}`;

const STYLE = `<style>
.mc-page .page-head{margin-bottom:8px}
.content:has(>.mc-page){padding-bottom:16px} /* экран должен влезть целиком — нижний отступ оболочки меньше */
.mc{display:grid;grid-template-columns:minmax(300px,440px) minmax(300px,1fr);grid-template-areas:'form result' 'form tr';grid-template-rows:auto 1fr;gap:16px;align-items:start}
.mc-form{grid-area:form}.mc-hero{grid-area:result}.mc-tr{grid-area:tr;padding:10px 16px;display:flex;flex-direction:column;gap:6px}
.mc-form{padding:16px;display:flex;flex-direction:column;gap:10px}
.mc-form .field{margin:0;gap:4px}
.mc-pair{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.mc-row{display:flex;gap:6px}
.mc-row>*{flex:1;min-width:0}
.mc-row>.mc-narrow{flex:0 0 72px}
.mc-unit{position:relative;display:block}
.mc-unit .input{width:100%;padding-right:34px}
.mc-unit::after{content:attr(data-unit);position:absolute;right:12px;top:50%;transform:translateY(-50%);color:var(--fg-muted);pointer-events:none}
.mc-unit .input[readonly]{background:var(--accent-soft);border-color:transparent;font-weight:600}
.mc-money{font-variant-numeric:tabular-nums}
.mc-range{width:100%;margin:2px 0 0;accent-color:var(--accent);cursor:pointer}
.mc-chips{display:flex;gap:6px;flex-wrap:wrap}
.mc-chip{border:1px solid var(--line);background:none;color:var(--fg);border-radius:999px;min-height:32px;padding:4px 12px;font:inherit;font-size:13px;cursor:pointer;transition:background var(--cube-fast) var(--cube-ease),border-color var(--cube-fast) var(--cube-ease)}
.mc-chip[aria-pressed=true]{background:var(--accent-soft);border-color:var(--accent);color:var(--accent)}
.mc-chip:focus-visible,.mc-x:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.mc-family{display:flex;flex-direction:column;gap:4px;padding:10px 12px;border-radius:var(--r);background:var(--accent-soft)}
.mc-opt{display:flex;align-items:center;gap:8px;cursor:pointer;font-size:14px}
.mc-kids{display:flex;align-items:center;gap:8px;font-size:14px}
.mc-checks{display:flex;flex-wrap:wrap;gap:4px 12px}
.mc-opt input{width:18px;height:18px;accent-color:var(--accent);flex:none;margin:0}
.mc-note{font-size:12px;line-height:1.35;color:var(--fg-muted);margin:0}
.mc-note b{color:var(--fg);font-weight:600}
.mc-tranches{display:flex;flex-direction:column;gap:4px}
.mc-tranche{display:grid;grid-template-columns:92px minmax(0,1fr) 96px 28px;gap:6px;align-items:center;font-size:13px}
.mc-tranche>b{font-variant-numeric:tabular-nums;padding-left:4px}
.mc-tname{display:flex;flex-direction:column;line-height:1.25}
.mc-tpay{color:var(--fg-muted);font-size:12px;font-variant-numeric:tabular-nums;white-space:nowrap}
.mc-tranche .input{height:32px}
.mc-x{border:0;background:none;color:var(--fg-muted);font-size:20px;line-height:1;height:32px;cursor:pointer;border-radius:var(--r-sm)}
.mc-x:hover{color:var(--fg);background:var(--surface)}
.mc-calc{width:100%;justify-content:center}
.mc-hero{padding:16px 20px;display:grid;grid-template-areas:'warn' 'main' 'grid' 'actions' 'foot'}
.mc-warn{grid-area:warn}.mc-hero__main{grid-area:main;min-width:0}.mc-grid{grid-area:grid}.mc-actions{grid-area:actions}.mc-foot{grid-area:foot}
.mc-hero__label{color:var(--fg-muted);font-size:14px;line-height:1.3}
.mc-hero__pay{display:block;font-size:clamp(26px,3vw,40px);font-weight:700;letter-spacing:-.02em;line-height:1.1;margin:4px 0;white-space:nowrap;font-variant-numeric:tabular-nums}
.mc-hero__sub{color:var(--fg-muted);font-size:13px;line-height:1.35;display:block}
.mc-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px 20px;margin:12px 0 0;padding-top:12px;border-top:1px solid var(--line)}
.mc-stat dt{color:var(--fg-muted);font-size:13px;line-height:1.3;margin-bottom:2px}
.mc-stat dd{margin:0;font-size:18px;font-weight:600;font-variant-numeric:tabular-nums}
.mc-stat dd small{display:block;font-size:12px;font-weight:400;color:var(--fg-muted)}
.mc-stat--tranche{padding-left:8px;border-left:3px solid var(--accent)}
.mc-warn{display:flex;flex-direction:column;gap:6px;margin-bottom:12px}
.mc-warn .notice{font-size:13px;padding:8px 12px}
.mc-actions{margin-top:12px;display:flex;gap:8px}
.mc-actions .btn{white-space:nowrap}
.mc-foot{color:var(--fg-muted);font-size:12px;margin:12px 0 0}
@media (max-width:1180px){.mc{grid-template-columns:1fr 1fr}}
@media (max-width:760px){.mc{grid-template-columns:1fr;grid-template-areas:'result' 'form' 'tr';grid-template-rows:auto}}
@media (max-height:820px){.mc-range{display:none}} /* невысокий экран: ползунки дублируют поля — убираем, чтобы всё влезло без прокрутки */
@media (max-width:600px){
  .mc-page .page-head,.mc-range,[data-years-chips],.mc-stat dd small,.mc-hero__sub,.mc-wide{display:none}
  .mc-foot{font-size:11px;margin-top:6px} /* оговорку для клиента не прячем — только мельче */
  .mc-actions .btn{min-height:40px;padding-block:4px}
  .content:has(>.mc-page){padding-bottom:8px}
  .mc-family{padding:8px 10px}
  .mc{gap:8px}
  .mc-form{padding:12px;gap:8px}
  .mc-pair{gap:8px}
  .mc-opt,.mc-kids{font-size:13px}
  .mc-chip{min-height:30px;padding:2px 10px}
  .mc-calc{min-height:40px}
  .mc-hero{padding:12px 14px;grid-template-columns:minmax(0,1fr) auto;grid-template-areas:'warn warn' 'main actions' 'grid grid';column-gap:10px}
  .mc-hero__pay{font-size:24px;margin:0}
  .mc-grid{grid-template-columns:repeat(3,minmax(0,1fr));margin-top:8px;padding-top:8px;gap:8px}
  .mc-stat dt{font-size:12px}
  .mc-stat dd{font-size:14px;white-space:nowrap}
  .mc-grid:has(.mc-stat--tranche){grid-template-columns:repeat(2,minmax(0,1fr))} /* с траншами плашек больше — по две в ряд, чтобы суммы не переносились */
  .mc-actions{margin:0;flex-direction:column;justify-content:center;gap:6px}
  .mc-actions .btn{justify-content:center}
  .mc-tr{padding:10px 12px}
  .mc-tranche{grid-template-columns:84px minmax(0,1fr) 68px 22px;gap:4px}
  .mc-tranche .input{padding-left:8px;padding-right:26px}
  .mc-tranche .mc-unit::after{right:8px}
  .mc-tpay{font-size:11px}
}
@media (prefers-reduced-motion:reduce){.mc-chip{transition:none}}
</style>`;

// Поле с единицей измерения внутри (₽, %, мес.)
const unit = (name, u, attrs = '') => `<span class="mc-unit" data-unit="${u}"><input class="input mc-money" name="${name}" autocomplete="off" ${attrs}></span>`;
const NUM = 'inputmode="numeric"', DEC = 'inputmode="decimal"';
const chips = (label, attr, items) => `<div class="mc-chips" role="group" aria-label="${label}">${items.map(([v, t]) => `<button class="mc-chip" type="button" ${attr}="${v}">${t}</button>`).join('')}</div>`;

const form = () => `<form class="mc" data-form novalidate><div class="card mc-form">
  ${chips('Программа', 'data-program', Object.entries(PROGRAMS).map(([id, p]) => [id, p.title]))}
  <div class="mc-family" data-family>
    <div class="mc-kids"><span aria-hidden="true">Детей</span>${chips('Детей в семье', 'data-kids', [1, 2, 3, 4, 5].map((k) => [k, k === 5 ? '5+' : k]))}</div>
    <div class="mc-checks"><label class="mc-opt"><input type="checkbox" name="disabled">Ребёнок-инвалид</label>
    <label class="mc-opt"><input type="checkbox" name="repay">Погашу 50 % в 1-й год</label></div>
    <p class="mc-note" data-family-hint></p></div>
  <div class="field"><span class="field__label">Стоимость квартиры</span>${unit('price', '₽', `${NUM} aria-label="Стоимость квартиры"`)}
    <input class="mc-range" type="range" name="priceRange" min="1000000" max="60000000" step="100000" aria-label="Стоимость квартиры, ползунок"></div>
  <div class="field"><span class="field__label">Первоначальный взнос</span>
    <div class="mc-row">${unit('down', '₽', `${NUM} aria-label="Первоначальный взнос, рублей"`)}<span class="mc-narrow">${unit('downPct', '%', `${DEC} aria-label="Первоначальный взнос, процентов от стоимости"`)}</span></div>
    <input class="mc-range" type="range" name="downRange" min="0" max="90" step="0.5" aria-label="Первоначальный взнос, ползунок в процентах"></div>
  <div class="mc-pair">
    <div class="field"><span class="field__label">Срок кредита</span>${unit('years', 'лет', `${NUM} aria-label="Срок кредита, лет"`)}</div>
    <div class="field"><span class="field__label">Ставка</span>${unit('rate', '%', `${DEC} aria-label="Ставка, % годовых"`)}</div>
  </div>
  <div data-years-chips></div>
  <button class="btn btn--primary mc-calc" type="submit">Рассчитать</button></div>
  <section class="card mc-hero" data-result aria-live="polite"></section>
  <div class="card mc-tr"><label class="mc-opt"><input type="checkbox" name="tranche">Траншевая ипотека<span class="mc-wide"> — кредит выдаётся частями</span></label>
  <div class="mc-tranches" data-tranche hidden></div></div>
</form>`;

export default {
  id: 'calculator',
  title: 'Ипотечный калькулятор',
  render: () => `${STYLE}<div class="mc-page"><div class="page-head"><div class="page-head__text"><h1 class="h1">Ипотечный калькулятор</h1></div></div>
    ${form()}</div>`,

  mount(root, { me } = {}) {
    const $ = (q) => root.querySelector(q);
    const f = $('[data-form]'), el = (n) => f.elements[n];
    let s = { ...DEFAULTS };
    try { s = { ...s, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { /* испорченное сохранение — берём значения по умолчанию */ }
    let result = null;

    const isFamily = () => s.program === 'family';
    // Семейная: ставка и лимит по числу детей и галочкам; 6 % — при взносе от 50 % или погашении половины в первый год
    function prog() {
      if (!isFamily()) return { ...PROGRAMS.base, rate: s.rate };
      const base = family({ kids: s.kids, disabled: s.disabled });
      const half = s.repay || (s.price > 0 && need(base.maxLoan) >= s.price / 2);
      return { ...PROGRAMS.family, ...family({ kids: s.kids, disabled: s.disabled, half }), half };
    }
    // Взнос для расчёта: в семейной кредит не больше лимита — всё сверх лимита считается взносом
    function need(maxLoan = isFamily() ? family({ kids: s.kids }).maxLoan : 0) {
      const down = Math.min(s.down, s.price);
      return maxLoan ? Math.min(s.price, Math.max(down, s.price - maxLoan)) : down;
    }
    const years = () => s.years;
    // Семейная: при смене цены, числа детей или программы взнос подстраивается под лимит (familyDown).
    // Взнос, который выбрали сами сверх минимума, сохраняется долей от цены
    function refit(change) {
      const was = familyDown(s.price, s.kids), chosen = s.down > was + 1000, share = s.price ? s.down / s.price : FAMILY_MIN_DOWN;
      change();
      if (isFamily()) s.down = chosen ? Math.max(familyDown(s.price, s.kids), Math.round((s.price * share) / 1000) * 1000) : familyDown(s.price, s.kids);
    }
    // Семейная: льготная ставка FAMILY_YEARS лет, дальше рыночная на остаток долга и срока
    const pref = () => (isFamily() && s.years > FAMILY_YEARS ? FAMILY_YEARS * 12 + 1 : 0);
    const loanNow = () => Math.max(0, s.price - need());
    const rest = () => loanNow() - s.t1 - s.tranches.reduce((a, t) => a + t.amount, 0);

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

    // Транш 1 — сразу, сумма задаётся; транши 2… — сумма и срок; последним всегда идёт остаток со своим сроком
    function tranchePanel() {
      const box = $('[data-tranche]');
      const after = (name, i, label) => unit(name, 'мес.', `${NUM} data-i="${i}" aria-label="${label}: через сколько месяцев"`);
      if (box.querySelectorAll('[data-t]').length !== s.tranches.length || !box.childElementCount) {
        box.innerHTML = `<div class="mc-tranche"><span class="mc-tname">Транш 1<small class="mc-tpay" data-pay="t1"></small></span>${unit('t1', '₽', `${NUM} aria-label="Транш 1, выдаётся сразу"`)}<span class="mc-note">сразу</span></div>
          ${s.tranches.map((_, i) => `<div class="mc-tranche" data-t="${i}"><span class="mc-tname">Транш ${i + 2}<small class="mc-tpay" data-pay="${i}"></small></span>${unit('tAmount', '₽', `${NUM} data-i="${i}" aria-label="Транш ${i + 2}, сумма"`)}${after('tAfter', i, `Транш ${i + 2}`)}
            <button class="mc-x" type="button" data-drop="${i}" aria-label="Убрать транш ${i + 2}">×</button></div>`).join('')}
          <div class="mc-tranche"><span class="mc-tname">Остаток<small class="mc-tpay" data-pay="rest"></small></span><b data-rest></b>${after('restAfter', '', 'Остаток')}</div>
          ${s.tranches.length < MAX_TRANCHES ? '<button class="btn btn--ghost btn--sm" type="button" data-add style="align-self:flex-start">+ Добавить транш</button>' : ''}`;
      }
      put(el('t1'), num(s.t1));
      box.querySelector('[data-rest]').textContent = rub(Math.max(0, rest()));
      box.querySelectorAll('[data-t]').forEach((row, i) => {
        put(row.querySelector('[name=tAmount]'), s.tranches[i].amount ? num(s.tranches[i].amount) : '');
        put(row.querySelector('[name=tAfter]'), String(s.tranches[i].after));
      });
      put(el('restAfter'), String(s.restAfter));
      // Платёж с момента выдачи каждого транша: до следующего транша (или смены ставки) он не меняется
      const pay = (amount, after) => (!result?.loan ? '' : amount > 0 && result.rows[after] ? `${rub(result.rows[after].payment)}/мес` : 'нет суммы');
      const show = (key, text, when) => { const e = box.querySelector(`[data-pay="${key}"]`); e.textContent = text; e.title = text.endsWith('/мес') ? `Платёж с ${when + 1}-го месяца` : ''; };
      show('t1', pay(s.t1, 0), 0);
      s.tranches.forEach((t, i) => show(i, pay(t.amount, t.after), t.after));
      show('rest', rest() > 0 ? pay(rest(), s.restAfter) : '', s.restAfter); // остаток считается сам — при нуле подсказка не нужна
    }

    function sync() {
      const p = prog(), fam = isFamily();
      root.querySelectorAll('[data-program]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.program === s.program));
      $('[data-family]').hidden = !fam;
      root.querySelectorAll('[data-kids]').forEach((b) => b.setAttribute('aria-pressed', +b.dataset.kids === s.kids));
      el('disabled').checked = s.disabled; el('repay').checked = s.repay;
      const mln = (v) => `${num(v / 1e6, 2)} млн ₽`;
      if (fam) $('[data-family-hint]').innerHTML = `Кредит до <b>${mln(p.maxLoan)}</b>: дороже ${mln(p.maxLoan / (1 - FAMILY_MIN_DOWN))} растёт только взнос. Льгота ${FAMILY_YEARS} лет, дальше ${pct(FAMILY_MARKET)}${p.half && !s.repay ? '; 6 % — взнос от 50 %' : ''}. Ребёнку до 7 лет`;
      // Условия по числу детей — в подсказке каждой кнопки
      root.querySelectorAll('[data-kids]').forEach((b) => { const [rate, max] = FAMILY[+b.dataset.kids - 1]; b.title = `${kidsText(+b.dataset.kids)}: ${rate} %, кредит до ${mln(max)}, взнос 20 % при цене до ${mln(max / (1 - FAMILY_MIN_DOWN))}`; });
      const ys = YEARS[s.program] || YEARS.base;
      if ($('[data-years-chips]').dataset.set !== s.program) {
        $('[data-years-chips]').innerHTML = chips('Срок кредита', 'data-years', ys.map((y) => [y, `${y} лет`]));
        $('[data-years-chips]').dataset.set = s.program;
      }
      root.querySelectorAll('[data-years]').forEach((b) => b.setAttribute('aria-pressed', +b.dataset.years === years()));
      put(el('price'), num(s.price)); el('priceRange').value = s.price;
      put(el('down'), num(s.down));
      putNum('downPct', s.price ? (s.down / s.price) * 100 : 0, 1);
      el('downRange').value = s.price ? (s.down / s.price) * 100 : 0;
      put(el('years'), String(years()));
      el('rate').readOnly = fam;
      if (fam) el('rate').value = num(p.rate, 2); else putNum('rate', s.rate);
      el('tranche').checked = s.tranche; $('[data-tranche]').hidden = !s.tranche; if (s.tranche) tranchePanel();
    }

    function tranches() {
      if (!s.tranche) return [];
      const last = rest();
      return [...s.tranches, ...(last > 0 ? [{ amount: last, after: s.restAfter }] : [])];
    }

    function results() {
      const p = prog();
      result = calc({ price: s.price, down: need(), years: years(), rate: p.rate, tranches: tranches(), rates: pref() ? [{ from: pref(), rate: FAMILY_MARKET }] : [] });
      const r = result, warn = [];
      if (need() > s.down) warn.push(`Кредит по семейной ипотеке — не больше ${rub(p.maxLoan)}, поэтому расчёт сделан со взносом ${rub(need())}. «Рассчитать» подставит его в поле.`);
      if (need() < (s.price * p.minDown) / 100) warn.push(`По программе «${p.title}» взнос — от ${p.minDown} %, сейчас ${num((need() / (s.price || 1)) * 100, 1)} %.`);
      if (s.tranche && rest() < 0) warn.push('Транши больше суммы кредита — лишнее не учтено. Уменьшите транши.');
      if (!r.loan) {
        $('[data-result]').innerHTML = `<span class="mc-hero__label">Кредит не нужен</span><b class="mc-hero__pay">0 ₽</b><span class="mc-hero__sub">Взнос покрывает стоимость квартиры.</span>`;
        return sync();
      }
      const varies = r.lastT > 0 || !!pref();
      $('[data-result]').innerHTML = `
        ${warn.length ? `<div class="mc-warn">${warn.map((w) => `<div class="notice notice--warn" role="alert">${esc(w)}</div>`).join('')}</div>` : ''}
        <div class="mc-hero__main"><span class="mc-hero__label">${varies ? 'Первый платёж' : 'Ежемесячный платёж'}</span>
        <b class="mc-hero__pay">${kop(r.payment)}</b>
        ${subs(r).map((x) => `<span class="mc-hero__sub">${x}</span>`).join('')}</div>
        <dl class="mc-grid">
          <div class="mc-stat"><dt>Сумма кредита</dt><dd>${rub(r.loan)}<small>${num((r.loan / s.price) * 100, 1)} % стоимости</small></dd></div>
          ${steps(r).map((x) => `<div class="mc-stat mc-stat--tranche"><dt>${x.name} · ${x.year}-й год</dt><dd>${kop(x.pay)}<small>с ${x.after + 1}-го месяца</small></dd></div>`).join('')}
          ${pref() ? `<div class="mc-stat"><dt>С ${FAMILY_YEARS + 1}-го года</dt><dd>${kop(marketPay(r))}<small>по ставке ${pct(FAMILY_MARKET)}</small></dd></div>` : ''}
          <div class="mc-stat"><dt>Всего выплат</dt><dd>${rub(r.total)}<small>кредит + проценты</small></dd></div>
        </dl>
        <div class="mc-actions"><button class="btn btn--primary btn--sm" type="button" data-pdf><span class="mc-wide">Скачать </span>PDF</button><button class="btn btn--ghost btn--sm" type="button" data-copy title="Скопировать расчёт текстом, чтобы отправить клиенту">Скопировать<span class="mc-wide"> текст</span></button></div>
        <p class="mc-foot">Расчёт предварительный: ставку и одобрение определяет банк.</p>`;
      sync();
    }
    // Платёж после выдачи каждого следующего транша: плашка рядом с первым платежом
    // Названия — как в блоке траншей; транши с одним сроком выдачи — одной плашкой
    function steps(r) {
      if (!s.tranche) return [];
      const named = [...s.tranches.map((t, i) => [t.after, t.amount, `Транш ${i + 2}`]), [s.restAfter, rest(), 'Остаток']].filter(([after, amount]) => amount > 0 && r.rows[after]);
      const by = new Map();
      for (const [after, , name] of named) by.set(after, [...(by.get(after) || []), name]);
      return [...by].sort(([x], [y]) => x - y).map(([after, names]) => ({ after, name: names.join(' + '), year: Math.floor(after / 12) + 1, pay: r.rows[after].payment }));
    }
    const marketPay = (r) => r.rows[pref() - 1]?.payment || 0;
    const rateText = (r) => `${pct(r.rate)}${pref() ? ` на ${FAMILY_YEARS} лет, затем ${pct(FAMILY_MARKET)}` : ''}`;
    const subs = (r) => [`ставка ${rateText(r)} · ${yearsText(years())} (${r.months} ${plural(r.months, 'платёж', 'платежа', 'платежей')})`];
    const programText = () => `${PROGRAMS[s.program]?.title || PROGRAMS.base.title}${isFamily() ? ` · ${kidsText(s.kids)}${s.disabled ? ', ребёнок-инвалид' : ''}${s.repay ? ', погашение 50 % в первый год' : ''}` : ''}`;
    // Транши с платежом с момента выдачи каждого: [['Транш 1', '4 500 000 ₽ сразу, платёж …'], …]
    const trancheRows = (r) => [[0, r.first], ...r.tranches.map((t) => [t.after, t.amount])].map(([after, amount], i) =>
      [`Транш ${i + 1}`, `${rub(amount)} ${after ? `через ${after} мес.` : 'сразу'}, платёж ${kop(r.rows[after]?.payment || 0)} с ${after + 1}-го месяца`]);

    // Данные для PDF: всё уже отформатировано, report.js только верстает
    function report() {
      const r = result;
      return {
        title: `Расчёт ипотеки — ${rub(s.price)}, ${yearsText(years())}`,
        date: new Date().toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Moscow' }),
        payLabel: r.lastT || pref() ? 'Первый платёж' : 'Ежемесячный платёж', payment: kop(r.payment), subs: subs(r),
        params: [['Программа', programText()], ['Стоимость квартиры', rub(s.price)], ['Первоначальный взнос', `${rub(r.down)} (${num((r.down / s.price) * 100, 1)} %)`],
          ['Сумма кредита', rub(r.loan)], ['Срок', yearsText(years())], ['Ставка', rateText(r)], ['Платёж', 'аннуитетный'],
          ...(r.tranches.length ? trancheRows(r) : [])],
        stats: [['Сумма кредита', rub(r.loan), `${num((r.loan / s.price) * 100, 1)} % стоимости`],
          ...(r.lastT ? [['После всех траншей', kop(r.fullPayment), `с ${r.lastT + 1}-го платежа`]] : []),
          ...(pref() ? [[`С ${FAMILY_YEARS + 1}-го года`, kop(marketPay(r)), `по ставке ${pct(FAMILY_MARKET)}`]] : []),
          ['Всего выплат', rub(r.total), 'кредит + проценты']],
        agent: me?.name ? { name: me.name, phone: me.phone ? `+${me.phone}` : '', email: me.email || '' } : null
      };
    }

    // Любое изменение условий сразу пересчитывает результат и запоминает условия
    function update() { results(); try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* приватный режим — просто не запоминаем */ } }

    f.addEventListener('input', (e) => {
      const t = e.target, n = t.name, i = +t.dataset.i, after = () => Math.min(years() * 12 - 1, Math.max(1, digits(t.value) || 1));
      if (n === 'price' || n === 'priceRange') {
        if (isFamily()) refit(() => { s.price = digits(t.value); });
        else { const share = s.price ? s.down / s.price : 0.2; s.price = digits(t.value); if (n === 'priceRange') s.down = Math.round((s.price * share) / 1000) * 1000; }
      }
      else if (n === 'down') s.down = digits(t.value);
      else if (n === 'downPct' || n === 'downRange') s.down = Math.round((s.price * Math.min(100, decimal(t.value))) / 100);
      else if (n === 'years') s.years = Math.min(30, Math.max(1, digits(t.value) || 1));
      else if (n === 'rate') { if (isFamily()) return; s.rate = Math.min(50, decimal(t.value)); }
      else if (['disabled', 'repay', 'tranche'].includes(n)) {
        s[n] = t.checked;
        if (n === 'tranche' && s.tranche && !s.t1) s.t1 = Math.round(loanNow() / 2 / 1e5) * 1e5; // по умолчанию — половина сразу
      }
      else if (n === 't1') s.t1 = digits(t.value);
      else if (n === 'tAmount') s.tranches[i].amount = digits(t.value);
      else if (n === 'tAfter') s.tranches[i].after = after();
      else if (n === 'restAfter') s.restAfter = after();
      else return;
      update();
    });
    // Поля с процентами и ставкой переформатируются, когда фокус уходит
    // В семейной взнос ниже лимита не оставляем: когда поле взноса теряет фокус, кредит прижимается к лимиту
    f.addEventListener('focusout', (e) => {
      if (isFamily() && ['down', 'downPct'].includes(e.target.name) && need() > s.down) { s.down = need(); return setTimeout(update); }
      setTimeout(sync);
    });
    // «Рассчитать»: подставляет взнос, с которым кредит укладывается в лимит, и срок программы
    f.addEventListener('submit', (e) => { e.preventDefault(); s.down = need(); update(); });

    root.addEventListener('click', async (e) => {
      const b = e.target.closest('button');
      if (!b || b.type === 'submit') return;
      if (b.dataset.program) { refit(() => { s.program = b.dataset.program; }); return update(); }
      if (b.dataset.kids) { refit(() => { s.kids = +b.dataset.kids; }); return update(); }
      if (b.dataset.years) { s.years = +b.dataset.years; return update(); }
      if (b.matches('[data-add]')) {
        const last = s.tranches.at(-1)?.after || 0;
        // По умолчанию — половина остатка: платёж нового транша виден сразу, остаток не уходит в ноль
        s.tranches.push({ amount: Math.max(0, Math.round(rest() / 2 / 1e5) * 1e5), after: Math.min(years() * 12 - 1, last + 12) });
        s.restAfter = Math.max(s.restAfter, Math.min(years() * 12 - 1, last + 24));
        update(); return $(`[data-t="${s.tranches.length - 1}"] input`)?.focus();
      }
      if (b.dataset.drop) { s.tranches.splice(+b.dataset.drop, 1); return update(); }
      const label = b.innerHTML;
      if (b.matches('[data-pdf]')) {
        b.disabled = true; b.textContent = 'Готовим…';
        try { await downloadReport(report()); b.innerHTML = label; } catch (err) { console.error(err); b.textContent = 'Не получилось — ещё раз'; setTimeout(() => { b.innerHTML = label; }, 2500); }
        b.disabled = false; return;
      }
      if (b.matches('[data-copy]')) {
        const r = result;
        const text = [`Ипотека «${programText()}», ставка ${rateText(r)}, ${yearsText(years())}`,
          `Стоимость: ${rub(s.price)}`, `Первоначальный взнос: ${rub(r.down)} (${num((r.down / s.price) * 100, 1)} %)`,
          `Сумма кредита: ${rub(r.loan)}`, ...(r.tranches.length ? trancheRows(r).map(([k, v]) => `${k}: ${v}`) : []),
          `${r.lastT || pref() ? 'Первый платёж' : 'Ежемесячный платёж'}: ${kop(r.payment)}`,
          pref() ? `С ${FAMILY_YEARS + 1}-го года по ставке ${pct(FAMILY_MARKET)}: ${kop(marketPay(r))}` : '',
          r.lastT ? `После выдачи всех траншей: ${kop(r.fullPayment)}` : '',
          'Расчёт предварительный, ставку и одобрение определяет банк.'].filter(Boolean).join('\n');
        try { await navigator.clipboard.writeText(text); b.textContent = 'Скопировано'; } catch { b.textContent = 'Не удалось скопировать'; }
        setTimeout(() => { b.innerHTML = label; }, 1800);
      }
    });

    sync();
    results();
  }
};
