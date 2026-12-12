// КВ застройщиков: вознаграждение агенту одной цифрой на ЖК (без разбивки на ТрендАгент и прямые договоры),
// у застройщика — карусель фото его ЖК с карты новостроек, у каждого ЖК — условия, контакты менеджеров и «Зафиксировать».
// Сервер — server/src/modules/commission.js. Связи: карточка ЖК на карте ведёт сюда (sessionStorage 'pa.kv' = номер ЖК),
// «Зафиксировать» открывает окно фиксации с этим ЖК (sessionStorage 'pa.fix' = { developer, zk }, читает fixation/index.js).
import { api, esc } from '../../core/ui.js';

const SEARCH = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>';
const PAUSE = '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>';
const PLAY = '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="7 4 19 12 7 20 7 4"/></svg>';
const MAX_SLIDES = 8;
const slides = (dev) => dev.zks.filter((z) => z.zk).slice(0, MAX_SLIDES); // ЖК в карусели застройщика (с фото карты)
const cover = (i) => `/modules/karta/img/${encodeURIComponent(i)}.jpg`;
const phone = (p) => p?.length === 11 ? `+7 ${p.slice(1, 4)} ${p.slice(4, 7)}-${p.slice(7, 9)}-${p.slice(9)}` : p || '';
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const STYLE = `<style>
.kv-list{display:grid;gap:16px}
.kv-dev{display:grid;grid-template-columns:minmax(200px,240px) 1fr;gap:20px;padding:16px}
.kv-dev h2{margin:0;font-size:18px;font-weight:600;overflow-wrap:anywhere}
.kv-pay{font-size:var(--fs-cap);color:var(--fg-muted)}
.kv-viz{position:relative;min-width:0}
.kv-logo{position:absolute;top:8px;left:8px;z-index:1;display:grid;place-items:center;height:40px;max-width:calc(100% - 16px);padding:6px 10px;border-radius:10px;background:#fff;box-shadow:0 1px 4px rgb(0 0 0/.18);pointer-events:none}
.kv-logo--dark{background:#1d2633}
.kv-logo img{display:block;height:100%;max-width:140px;object-fit:contain}
.kv-noimg{display:grid;place-items:center;aspect-ratio:16/10;border-radius:14px;background:var(--accent-soft);color:var(--accent);font-size:28px;font-weight:600}
.kv-zks{list-style:none;margin:10px 0 0;padding:0;display:grid}
.kv-zk{display:grid;grid-template-columns:1fr auto;gap:6px 16px;align-items:start;padding:12px 0;border-top:1px solid var(--line);border-radius:8px;transition:background-color .6s}
.kv-zk.is-flash{background:var(--accent-soft)}
.kv-zk__name{display:flex;gap:8px 12px;align-items:baseline;flex-wrap:wrap}
.kv-zk__name b{font-size:15px;font-weight:600;overflow-wrap:anywhere}
.kv-val{font-size:18px;font-weight:700;color:var(--accent);font-variant-numeric:tabular-nums}
.kv-zk details{font-size:14px;color:var(--fg-muted)}
.kv-zk summary{cursor:pointer;width:max-content;max-width:100%}
.kv-zk details p{margin:6px 0 0;white-space:pre-line;overflow-wrap:anywhere}
.kv-zk[data-slide]{margin:0 -8px;padding-inline:8px}
.kv-zk[data-slide]:hover,.kv-zk[data-slide]:focus-within{background:color-mix(in srgb,var(--accent-soft) 55%,transparent)}
.kv-mgr{grid-column:1/-1;display:flex;align-items:baseline;gap:2px 14px;justify-self:start;max-width:100%;overflow-x:auto;scrollbar-width:thin;padding:5px 10px;border-radius:12px;background:var(--accent-soft);color:var(--accent);font-size:13px}
.kv-mgr__h{font-size:var(--fs-cap);font-weight:600;white-space:nowrap}
.kv-mgr__list{display:contents;color:var(--fg)}
.kv-mgr__list>span:not(.kv-mgr__none){color:var(--fg);white-space:nowrap}
.kv-mgr a{color:var(--accent);font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap}
.kv-mgr__none{color:var(--fg-muted)}
.kv-zk__side{grid-row:span 3}
@media (max-width:720px){.kv-mgr{flex-wrap:wrap}.kv-mgr__list>span:not(.kv-mgr__none){white-space:normal}.kv-dev{grid-template-columns:1fr}.kv-zk{grid-template-columns:1fr}.kv-zk__side{grid-row:auto}}
</style>`;

// Логотип застройщика (tools/kv-logos.mjs → logos/index.json) — белая плашка в углу фото, строки ЖК не трогает
const LOGOS = '/modules/commission/logos/';
const logoChip = ({ logo: file, dark } = {}, name) => file ? `<span class="kv-logo${dark ? ' kv-logo--dark' : ''}"><img src="${esc(LOGOS + file)}" alt="${esc('Логотип ' + name)}" loading="lazy" decoding="async"></span>` : '';

// Карусель фото ЖК застройщика (разметка и стили — как у брокер-туров, .tz-car в app.css); листает сама справа налево
function carousel(dev) {
  const list = slides(dev);
  if (!list.length) return `<div class="kv-noimg" aria-hidden="true">${esc(dev.name.trim()[0] || '—')}</div>`;
  const slide = (z, clone) => `<div class="tz-car__slide"${clone ? ' aria-hidden="true"' : ''}>
      <span class="tz-car__img"><img src="${esc(cover(z.zk.i))}" alt="${clone ? '' : esc(z.n)}" loading="lazy" decoding="async"></span>
      <span class="tz-car__cap"><b>${esc(z.n)}</b><em>${esc(z.kv)}</em></span></div>`;
  return `<div class="tz-car" data-car role="group" aria-roledescription="карусель" aria-label="${esc('ЖК застройщика ' + dev.name)}">
    <div class="tz-car__win"><div class="tz-car__track">${list.map((z) => slide(z)).join('')}${list.length > 1 ? slide(list[0], true) : ''}</div></div>
    ${list.length > 1 ? `<div class="tz-car__nav"><button class="tz-car__pause" type="button" data-pause aria-label="Остановить листание">${PAUSE}</button>
      ${list.map((z, i) => `<button class="tz-car__dot" type="button" data-dot="${i}" aria-label="${esc(z.n)}"${i ? '' : ' aria-current="true"'}></button>`).join('')}</div>` : ''}
  </div>`;
}

function zkRow(dev, z, canFix, slide) {
  const cond = [z.cond, z.higher && `Повышенная КВ: ${z.higher}`].filter(Boolean).join('\n');
  const fix = { developer: z.zk?.d || dev.name, zk: z.zk?.n || z.n };
  return `<li class="kv-zk"${z.zk ? ` data-zk="${z.zk.i}"` : ''}${slide >= 0 ? ` data-slide="${slide}"` : ''}>
    <span class="kv-zk__name"><b>${esc(z.n)}</b><span class="kv-val">${esc(z.kv)}</span>${z.scale ? '<span class="badge badge--mo">Шкала</span>' : ''}</span>
    <span class="kv-zk__side">${canFix ? `<a class="btn btn--ghost btn--sm" href="/fixation" data-fix="${esc(JSON.stringify(fix))}" aria-label="${esc(`Зафиксировать клиента: ${z.n}`)}">Зафиксировать</a>` : ''}</span>
    ${cond ? `<details><summary>Условия<span class="sr-only">: ${esc(z.n)}</span></summary><p>${esc(cond)}</p></details>` : ''}
    <div class="kv-mgr"><span class="kv-mgr__h">${z.managers.length > 1 ? 'Менеджеры:' : 'Менеджер:'}</span>
      <span class="kv-mgr__list">${z.managers.length ? z.managers.map((m) => `<span>${esc(m.name)}${m.phone ? ` <a href="tel:+${esc(m.phone)}">${esc(phone(m.phone))}</a>` : ''}</span>`).join('')
        : '<span class="kv-mgr__none">Пока нет — появятся из листа контактов менеджеров</span>'}</span></div>
  </li>`;
}

export default {
  id: 'commission',
  title: 'КВ застройщиков',
  render: () => `${STYLE}<div class="page-head"><div class="page-head__text"><span class="eyebrow">Вознаграждение</span><h1 class="h1">КВ застройщиков</h1>
      <p class="lead">Вознаграждение агенту по каждому ЖК, условия и контакты менеджеров застройщика.</p></div></div>
    <div class="toolbar"><label class="search"><span class="sr-only">Поиск</span>${SEARCH}<input class="input" type="search" data-q placeholder="Застройщик или ЖК"></label></div>
    <div class="kv-list" data-list aria-live="polite"><div class="empty">Загружаем…</div></div>`,

  mount(root, { me } = {}) {
    const list = root.querySelector('[data-list]'), q = root.querySelector('[data-q]');
    const canFix = !!me?.modules?.includes('fixation');
    let devs = [], logos = {};
    function draw() {
      const s = q.value.trim().toLowerCase();
      const shown = devs.map((d) => (!s || d.name.toLowerCase().includes(s) ? d : { ...d, zks: d.zks.filter((z) => z.n.toLowerCase().includes(s)) })).filter((d) => d.zks.length);
      list.innerHTML = shown.length ? shown.map((d) => `<article class="card kv-dev"><div class="kv-viz">${logoChip(logos[d.name], d.name)}${carousel(d)}</div><div>
          <h2>${esc(d.name)}</h2>${d.pay || d.due ? `<span class="kv-pay">${esc([d.pay, d.due].filter(Boolean).join(' · '))}</span>` : ''}
          <ul class="kv-zks">${d.zks.map((z) => zkRow(d, z, canFix, slides(d).indexOf(z))).join('')}</ul></div></article>`).join('')
        : `<div class="empty">${devs.length ? 'Ничего не нашлось.' : 'Таблица КВ пока пуста.'}</div>`;
    }
    // Пришли из карточки ЖК на карте — показать строку этого ЖК
    function focusZk() {
      let id = null;
      try { id = sessionStorage.getItem('pa.kv'); sessionStorage.removeItem('pa.kv'); } catch {}
      const row = id && list.querySelector(`[data-zk="${CSS.escape(id)}"]`);
      if (!row) return;
      // Позиция по раскладке (offsetTop), а не getBoundingClientRect/scrollIntoView: экран ещё въезжает со сдвигом (enter)
      let y = 0;
      for (let e = row; e; e = e.offsetParent) y += e.offsetTop;
      window.scrollTo({ top: Math.max(0, y - (innerHeight - row.offsetHeight) / 2), behavior: calm() ? 'auto' : 'smooth' });
      row.classList.add('is-flash'); setTimeout(() => row.classList.remove('is-flash'), 2400);
    }

    function go(car, i, smooth = true) {
      const track = car.querySelector('.tz-car__track'), dots = car.querySelectorAll('[data-dot]'), n = dots.length;
      car.dataset.i = i;
      track.style.transition = smooth && !calm() ? '' : 'none';
      track.style.transform = `translateX(${-i * 100}%)`;
      dots.forEach((d, k) => d.toggleAttribute('aria-current', k === i % n));
      if (i === n) track.addEventListener('transitionend', () => go(car, 0, false), { once: true }); // с копии первого — тихо на настоящий
    }
    // Листают только видимые карусели, не под мышью и не в фокусе; при «меньше движения» не листают совсем
    const timer = setInterval(() => {
      if (calm() || document.hidden) return;
      for (const car of list.querySelectorAll('[data-car]')) {
        const n = car.querySelectorAll('[data-dot]').length, r = car.getBoundingClientRect();
        if (n > 1 && !car.dataset.paused && !car.dataset.hold && r.bottom > 0 && r.top < innerHeight && !car.matches(':hover, :focus-within')) go(car, (+car.dataset.i || 0) % n + 1);
      }
    }, 4000);

    // Наведение (или фокус) на строку ЖК — в карусели застройщика этот ЖК; ушли со строки — карусель возвращается и листает дальше
    let held = null;
    function hold(row) {
      if (row === held) return;
      if (held) {
        const car = held.closest('.kv-dev').querySelector('[data-car]');
        if (car) { delete car.dataset.hold; go(car, +car.dataset.back || 0); }
      }
      held = row;
      const car = row?.closest('.kv-dev').querySelector('[data-car]');
      if (!car || car.querySelectorAll('[data-dot]').length < 2) return;
      if (!car.dataset.hold) car.dataset.back = (+car.dataset.i || 0) % car.querySelectorAll('[data-dot]').length;
      car.dataset.hold = '1';
      go(car, +row.dataset.slide);
    }
    list.addEventListener('mouseover', (e) => hold(e.target.closest('[data-slide]')));
    list.addEventListener('mouseleave', () => hold(null));
    list.addEventListener('focusin', (e) => hold(e.target.closest('[data-slide]')));
    list.addEventListener('focusout', (e) => { if (!e.relatedTarget?.closest?.('[data-slide]')) hold(null); });

    // фото нет — фон плитки; логотип не загрузился — убираем плашку целиком
    list.addEventListener('error', (e) => { if (e.target.tagName === 'IMG') { const chip = e.target.closest('.kv-logo'); if (chip) chip.remove(); else e.target.hidden = true; } }, true);
    list.addEventListener('click', (e) => {
      const el = e.target.closest('button, a[data-fix]');
      if (!el) return;
      if (el.dataset.fix) { try { sessionStorage.setItem('pa.fix', el.dataset.fix); } catch {} return; } // переход делает оболочка (ссылка /fixation)
      if (el.dataset.dot) return go(el.closest('[data-car]'), +el.dataset.dot);
      if (el.matches('[data-pause]')) {
        const car = el.closest('[data-car]'), on = !car.dataset.paused;
        if (on) car.dataset.paused = '1'; else delete car.dataset.paused;
        el.setAttribute('aria-label', on ? 'Продолжить листание' : 'Остановить листание');
        el.innerHTML = on ? PLAY : PAUSE;
      }
    });
    q.addEventListener('input', draw);
    // Логотипы необязательны: нет файла — раздел работает без них
    const logoList = fetch(LOGOS + 'index.json').then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
    Promise.all([api('/api/commission'), logoList]).then(([d, l]) => { devs = d.developers; logos = l || {}; draw(); focusZk(); })
      .catch(() => { list.innerHTML = '<div class="empty">Не удалось загрузить таблицу КВ. Обновите страницу.</div>'; });
    return () => clearInterval(timer);
  }
};
