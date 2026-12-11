// Брокер-туры: план туров с записью на сервере. Туры из Google-плана сервер подтягивает сам (main.js → syncTours),
// новые АУП, консультант и разработчик создают и правят здесь, видят телефоны записавшихся и отмечают явку.
// Остальные записываются сами: одна запись на сотрудника, при нехватке мест — лист ожидания, из которого сервер сам поднимает следующего.
// Вид — как у прежнего раздела сборки ПРОСТОРа: классы ig/tcard/drawer берутся из её стилей, подключённых в app/index.html.
import { api, esc, say, busy, ask } from '../../core/ui.js';
import { icon } from '../../core/icons.js';
import { enterWhen, EASE, EASE_IN } from '../../core/drops.js';

const SHEET = 'https://docs.google.com/spreadsheets/d/1L9WhfNccurYFQLSk2pkwr8vkIKsmjNGZ-HaJ8LFbrkY/edit#gid=1095435533';
const MSK = { timeZone: 'Europe/Moscow' };
const at = (d) => new Date(d + 'T12:00:00+03:00');
const fmt = (d, o) => at(d).toLocaleDateString('ru-RU', { ...MSK, ...o });
const DAY = 86400000;
const days = (a, b) => Math.round((at(b) - at(a)) / DAY);
const shift = (d, n) => new Date(at(d).getTime() + n * DAY).toISOString().slice(0, 10);
const monday = (d) => shift(d, -((at(d).getUTCDay() + 6) % 7));
const plural = (n, one, few, many) => { const a = n % 100, b = n % 10; return a > 10 && a < 20 ? many : b === 1 ? one : b >= 2 && b <= 4 ? few : many; };
const phone = (p) => p && p.length === 11 ? `+7 ${p.slice(1, 4)} ${p.slice(4, 7)}-${p.slice(7, 9)}-${p.slice(9)}` : p ? '+' + p : '—';
const STAGES = { '': ['Без статуса', 'mo'], tbd: ['Уточняем', 'mo'], agreed: ['Согласован', 'ok'], done: ['Состоялся', 'muted'] };

// Значки lucide, которых нет в общем наборе icons.js
const svg = (p, size = 15) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const I = {
  clock: svg('<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>', 14),
  range: svg('<rect width="18" height="18" x="3" y="4" rx="2"/><path d="M16 2v4"/><path d="M3 10h18"/><path d="M8 2v4"/><path d="M17 14h-6"/><path d="M13 18H7"/>'),
  ticket: svg('<path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/><path d="M13 5v2"/><path d="M13 17v2"/><path d="M13 11v2"/>'),
  building: svg('<path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z"/><path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/><path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"/><path d="M10 6h4"/><path d="M10 10h4"/><path d="M10 14h4"/><path d="M10 18h4"/>'),
  search: svg('<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>', 16),
  ext: svg('<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>', 13),
  x: svg('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>', 18),
  plus: svg('<path d="M5 12h14"/><path d="M12 5v14"/>', 15),
  phone: svg('<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>', 16)
};

const ago = (d, today) => { const n = days(today, d); return n === 0 ? 'сегодня' : n === 1 ? 'завтра' : n > 0 ? `через ${n} ${plural(n, 'день', 'дня', 'дней')}` : `${-n} дн. назад`; };
const range = (from) => { const to = shift(from, 6), m1 = fmt(from, { month: 'long' }), m2 = fmt(to, { month: 'long' });
  return m1 === m2 ? `${fmt(from, { day: 'numeric' })}–${fmt(to, { day: 'numeric', month: 'long' })}` : `${fmt(from, { day: 'numeric', month: 'long' })} – ${fmt(to, { day: 'numeric', month: 'long' })}`; };
const badge = (t) => t.status === 'cancelled' ? '<span class="badge badge--bad">Отменён</span>' : `<span class="badge badge--${STAGES[t.stage]?.[1] || 'mo'}">${STAGES[t.stage]?.[0] || 'Без статуса'}</span>`;
const mineBadge = (t) => t.mine === 'going' ? '<span class="badge badge--ok">Вы едете</span>' : t.mine === 'wait' ? '<span class="badge badge--mo">Вы в листе ожидания</span>' : '';
const open = (t, today) => t.status === 'open' && t.date && t.date >= today;
// Обложка ЖК карты новостроек (tours.zk — [{ i, n }], i = it.i); нет на нашем сервере — сервер отправит на копию сборки
const cover = (zk) => `/modules/karta/img/${encodeURIComponent(zk)}.jpg`;
const initials = (name) => String(name || '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '—';

// Карусель ЖК туров: фото с подписью, сама листает справа налево (mount → spin). Первый слайд повторён в конце,
// чтобы после последнего лента ехала дальше влево, а не отматывалась назад.
// tours — слайды { t: тур, z: ЖК }: у поездки на несколько ЖК у каждого свой слайд
function carousel(tours, label) {
  if (!tours.length) return `<span class="ig__sub">Фото появятся, когда у туров будет выбран ЖК с карты</span>`;
  const slide = ({ t, z }, i, clone) => `<button class="tz-car__slide" type="button" data-tour="${esc(t.id)}" tabindex="-1"${clone ? ' aria-hidden="true"' : ` aria-label="${esc(`${z.n || t.project}, ${t.date ? fmt(t.date, { day: 'numeric', month: 'long' }) : 'без даты'}`)}"`}>
      <span class="tz-car__img"><img src="${esc(z.src || cover(z.i))}" alt="" decoding="async"></span>
      <span class="tz-car__cap"><b>${esc(z.n || t.project)}</b>${t.date ? `<em class="tnum">${fmt(t.date, { day: 'numeric', month: 'short' }).replace('.', '')}</em>` : ''}</span></button>`;
  return `<div class="tz-car" data-car role="group" aria-roledescription="карусель" aria-label="${esc(label)}">
    <div class="tz-car__win"><div class="tz-car__track">${tours.map((t, i) => slide(t, i)).join('')}${tours.length > 1 ? slide(tours[0], 1, true) : ''}</div></div>
    ${tours.length > 1 ? `<div class="tz-car__nav"><button class="tz-car__pause" type="button" data-pause aria-label="Остановить листание">${svg('<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>', 12)}</button>
      ${tours.map(({ t, z }, i) => `<button class="tz-car__dot" type="button" data-dot="${i}" aria-label="${esc(z.src ? `Фото ${i + 1} из ${tours.length}` : z.n || t.project)}"${i ? '' : ' aria-current="true"'}></button>`).join('')}</div>` : ''}
  </div>`;
}
// ЖК туров без повторов: у одного ЖК бывает несколько туров — в карусели он один раз (ближайший/последний)
const byZk = (list) => [...new Map(list.flatMap((t) => t.zk.map((z) => [z.i, { t, z }]))).values()].slice(0, 12);

function seats(t, compact = true) {
  if (!t.seats) return '';
  const taken = t.going.length, pct = Math.min(100, (taken / t.seats) * 100);
  const state = t.free === 0 ? 'full' : t.free <= Math.max(2, Math.round(t.seats * 0.2)) ? 'low' : 'ok';
  return `<span class="seats seats--${state}${compact ? ' seats--compact' : ''}"><span class="seats__txt">${t.free ? `<b class="tnum">${t.free}</b> ${plural(t.free, 'место свободно', 'места свободно', 'мест свободно')}` : '<b>Мест нет</b>'}<em class="tnum"> · ${taken} из ${t.seats}</em>${t.waiting.length ? `<em> · в ожидании ${t.waiting.length}</em>` : ''}</span>
    <span class="seats__bar" aria-hidden="true"><i style="width:${pct}%"></i></span></span>`;
}

const action = (t, today, cls = 'btn--sm') => !open(t, today) ? ''
  : t.mine ? `<button class="btn btn--ghost ${cls}" type="button" data-leave>${t.mine === 'wait' ? 'Выйти из ожидания' : 'Отменить запись'}</button>`
  : `<button class="btn btn--cta ${cls}" type="button" data-signup>${icon('users', 14)} ${t.free === 0 ? 'В лист ожидания' : 'Записаться'}</button>`;

function tcard(t, today) {
  const past = t.date && t.date < today;
  const date = t.date ? `<b class="tnum">${fmt(t.date, { day: 'numeric' })}</b><span>${fmt(t.date, { month: 'short' }).replace('.', '')}</span><em>${fmt(t.date, { weekday: 'short' })}</em>` : '<span>Без даты</span>';
  const meta = [t.time && `<span>${I.clock} ${esc(t.time)}</span>`, t.date && `<span>${ago(t.date, today)}</span>`, t.developer && `<span>${esc(t.developer)}</span>`].filter(Boolean).join('');
  // Вся карточка открывается мышью; с клавиатуры и для читалки — кнопка-заголовок (кнопка в кнопке недопустима)
  return `<li><div class="tcard" data-press="soft" data-id="${esc(t.id)}"${t.status === 'cancelled' ? ' style="opacity:.6"' : ''}>
    <div class="tcard__date">${date}</div>
    <div class="tcard__main"><button class="tcard__title tcard__open" type="button" data-open>${esc(t.project)}</button>
      ${meta ? `<span class="row__meta">${meta}</span>` : ''}
      ${past && t.sheet.length ? `<span class="row__meta"><span>${icon('users', 13)} ${listCount(t)}</span></span>` : past || !t.date ? (t.seats ? `<span class="row__meta"><span>${icon('users', 13)} до ${t.seats} ${plural(t.seats, 'агента', 'агентов', 'агентов')}</span></span>` : '') : seats(t)}
      <span class="tcard__foot"><span class="tcard__resp${t.responsible ? '' : ' is-empty'}">${icon('control', 13)} ${t.responsible ? esc(t.responsible) : 'Ответственный не назначен'}</span></span></div>
    <div class="row__side"><span style="display:inline-flex;gap:6px;align-items:center;flex-wrap:wrap;justify-content:flex-end">${mineBadge(t)}${badge(t)}</span>${action(t, today)}</div>
  </div></li>`;
}

// Ответственный за ближайший тур: по клику — окно с фото и телефоном (respDialog)
function respTile(t) {
  const name = t?.resp?.name || t?.responsible || '';
  const body = `<span class="ig__label">${icon('control', 15)}Ответственный за тур</span>
    <div class="tz-resp"><span class="tz-resp__ava" aria-hidden="true">${esc(initials(name))}</span>
      <span class="tz-resp__who"><b>${name ? esc(name) : 'Не назначен'}</b><span class="ig__sub">${t ? `${esc(t.project)}, ${fmt(t.date, { day: 'numeric', month: 'long' })}` : 'предстоящих туров нет'}</span></span></div>
    ${t?.resp ? '<span class="ig__sub tz-resp__hint">Нажмите — телефон для связи</span>' : ''}`;
  return t?.resp ? `<button class="ig__tile tz-resp-tile" type="button" data-resp="${esc(t.id)}">${body}</button>` : `<div class="ig__tile">${body}</div>`;
}

// Блок ЖК ближайшей поездки: фото ЖК листаются (обложка, потом галерея карты — mount → gallery), под фото — название,
// ниже — менеджер застройщика (лучший по звёздам, сервер: tours.managers)
function zkTile({ t, z }) {
  const m = t.managers?.find((x) => x.zk === z.i);
  return `<div class="ig__tile"><span class="ig__label">${I.building}ЖК поездки · ${fmt(t.date, { day: 'numeric', month: 'long' })}</span>
    <div class="ig__viz" data-gal="${z.i}" data-tour-id="${esc(t.id)}">${carousel([{ t, z }], z.n)}</div>
    ${m ? `<div class="tz-tile-mgr"><span class="ig__sub">Менеджер застройщика</span><span class="tz-tile-mgr__row"><b>${esc(m.name)}</b>${rate(m)}</span>
      ${m.phone ? `<a class="link-btn tnum" href="tel:${/^\d{11}$/.test(m.phone) ? '+' + esc(m.phone) : esc(m.phone)}">${/^\d{11}$/.test(m.phone) ? phone(m.phone) : esc(m.phone)}</a>` : ''}</div>`
    : '<span class="ig__sub">Менеджера этого ЖК нет в «Контактах застройщиков»</span>'}
  </div>`;
}

// Инфографика над списком: ближайший тур, карусели ЖК ближайших и прошедших туров, ответственный
function infographic(tours, today) {
  const live = tours.filter((t) => t.status !== 'cancelled' && t.date);
  const next = live.find((t) => t.date >= today);
  const soonAll = live.filter((t) => t.date >= today), past = live.filter((t) => t.date < today).reverse();
  // ЖК ближайшего дня туров (всех туров этого дня): первый — во 2-м блоке, второй — в 3-м; второго нет — там «Где уже были»
  const day = next ? byZk(soonAll.filter((x) => x.date === next.date)) : [];
  return `<section class="ig" aria-label="Брокер-туры в цифрах">
    <div class="ig__tile"><span class="ig__label">${icon('duty', 15)}Ближайший тур</span>${next
      ? `<b class="ig__value tnum">${ago(next.date, today)}</b><span class="ig__sub">${fmt(next.date, { day: 'numeric', month: 'long' })}${next.time ? ', ' + esc(next.time) : ''}</span><div class="ig__viz"><span class="ig__plaque">${esc(next.project)}</span></div>`
      : '<b class="ig__value">—</b><span class="ig__sub">предстоящих туров нет</span>'}</div>
    ${day[0] ? zkTile(day[0]) : `<div class="ig__tile"><span class="ig__label">${I.building}ЖК ближайших туров</span>
      <div class="ig__viz">${carousel(byZk(soonAll), 'ЖК ближайших туров')}</div></div>`}
    ${day[1] ? zkTile(day[1]) : `<div class="ig__tile"><span class="ig__label">${I.range}Где уже были</span>
      <div class="ig__viz">${carousel(byZk(past), 'ЖК прошедших туров')}</div></div>`}
    ${respTile(next)}
  </section>`;
}

// Список с листа тура в Google-таблице (архив на сервере): имена и явку видят все, контакты — организаторы
const listCount = (t) => { const n = t.sheet.length, came = t.sheet.filter((p) => p.came).length;
  return `${n} ${plural(n, 'участник', 'участника', 'участников')}${came ? ` · пришли ${came}` : ''}`; };
function sheetList(t, boss) {
  if (!t.sheet.length) return '';
  const yes = (v) => (v === null || v === undefined ? '' : v ? 'да' : 'нет');
  const head = `<h3 class="detail__h">Список с листа тура · ${listCount(t)}</h3>`;
  if (!boss) return `${head}<p class="field__hint">${t.sheet.map((p) => esc(p.name) + (p.came ? ' ✓' : '')).join(', ')}</p>`;
  return `${head}<div class="table-scroll"><table class="table table--compact"><thead><tr><th>Агент</th><th>Телефон</th><th>Офис</th><th>Кто записал</th><th>ТГ</th><th>Пришёл</th></tr></thead><tbody>
    ${t.sheet.map((p) => `<tr><td>${esc(p.name)}${p.note ? `<br><span class="field__hint">${esc(p.note)}</span>` : ''}</td><td class="tnum">${esc(phone(p.phone))}</td><td>${esc(p.office)}</td><td>${esc(p.by)}</td><td>${yes(p.tg)}</td><td>${yes(p.came)}</td></tr>`).join('')}</tbody></table></div>`;
}

function people(t, boss, today) {
  if (!t.going.length && !t.waiting.length) return '<p class="field__hint">Пока никто не записался.</p>';
  if (!boss) return `<p class="field__hint">Едут: ${[...t.going, ...t.waiting].map((p, i) => `${esc(p.name)}${p.mine ? ' (вы)' : ''}${i >= t.going.length ? ' — ожидание' : ''}`).join(', ')}</p>`;
  const mark = t.date && t.date <= today;
  const row = (p, wait) => `<tr data-user="${esc(p.id)}"><td>${esc(p.name)}${wait ? ' <span class="badge badge--mo">ожидание</span>' : ''}</td><td class="tnum">${esc(phone(p.phone))}</td>
    <td>${!wait && mark ? `<select class="select" data-attend aria-label="Явка: ${esc(p.name)}">${[['', 'не отмечено'], ['1', 'был'], ['0', 'не приехал']].map(([v, l]) => `<option value="${v}" ${String(p.attended === null ? '' : +p.attended) === v ? 'selected' : ''}>${l}</option>`).join('')}</select>` : ''}</td></tr>`;
  return `<div class="table-scroll"><table class="table table--compact"><thead><tr><th>Агент</th><th>Телефон</th><th>${mark ? 'Явка' : ''}</th></tr></thead><tbody>
    ${t.going.map((p) => row(p, false)).join('')}${t.waiting.map((p) => row(p, true)).join('')}</tbody></table></div>`;
}

// Менеджеры застройщика по ЖК тура — лучший по звёздам из «Контактов застройщиков» (сервер: managerRows/byRank).
// Звёзд в таблице пока нет — показываем оценку словами
const rate = (m) => m.stars ? `<span class="badge badge--ok" aria-label="${m.stars} из 5">${'★'.repeat(m.stars)}</span>` : m.rating ? `<span class="badge badge--${/плох/i.test(m.rating) ? 'bad' : 'ok'}">${esc(m.rating)}</span>` : '';
function managers(t) {
  if (!t.managers?.length) return '';
  return `<h3 class="detail__h">${t.managers.length > 1 ? 'Менеджеры застройщиков' : 'Менеджер застройщика'}</h3><ul class="tz-mgr">${t.managers.map((m) => `<li>
    <span class="tz-mgr__who"><b>${esc(m.name)}</b><span class="field__hint">${esc([m.developer, m.project].filter(Boolean).join(' · '))}${m.actual ? ` · контакт проверен ${esc(fmt(m.actual, { day: 'numeric', month: 'short', year: 'numeric' }))}` : ''}</span></span>
    ${rate(m)}${m.phone ? `<a class="link-btn tnum" href="tel:${/^\d{11}$/.test(m.phone) ? '+' + esc(m.phone) : esc(m.phone)}">${/^\d{11}$/.test(m.phone) ? phone(m.phone) : esc(m.phone)}</a>` : ''}</li>`).join('')}</ul>`;
}

function detail(t, boss, today) {
  const who = t.resp?.name || t.responsible;
  const kv = [['Дата', t.date ? fmt(t.date, { weekday: 'long', day: 'numeric', month: 'long' }) : 'без даты — в проработке'], ['Время сбора', t.time], ['Застройщик', t.developer], ['Адрес сбора', t.address], ['Подробности', t.notes]].filter(([, v]) => v);
  const signup = !t.date ? 'Запись откроется, когда у тура появится дата.' : t.status === 'cancelled' ? 'Тур отменён.' : t.date < today ? 'Тур уже прошёл.' : '';
  return `<div class="detail" data-id="${esc(t.id)}">
    ${t.zk.length ? `<div class="tz-covers">${t.zk.map((z) => `<figure class="tz-cover"><img src="${cover(z.i)}" alt="" decoding="async">${t.zk.length > 1 ? `<figcaption>${esc(z.n)}</figcaption>` : ''}</figure>`).join('')}</div>` : ''}
    <div class="thero"><div class="thero__date">${t.date ? `<b class="tnum">${fmt(t.date, { day: 'numeric' })}</b><span>${fmt(t.date, { month: 'short' }).replace('.', '')} · ${fmt(t.date, { weekday: 'short' })}</span>` : '<span>Без даты</span>'}</div>
      <div class="thero__main"><span class="thero__eyebrow">${t.fromSheet ? 'Из плана туров' : 'Создан в ассистенте'}</span><b class="thero__title">${esc(t.project)}</b>
        <span class="thero__meta">${[t.time && `<span>${I.clock} ${esc(t.time)}</span>`, t.date && `<span>${ago(t.date, today)}</span>`, t.developer && `<span>${esc(t.developer)}</span>`].filter(Boolean).join('')}</span></div></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap">${badge(t)}${mineBadge(t)}${t.seats ? `<span class="badge badge--muted">лимит ${t.seats} ${plural(t.seats, 'агента', 'агентов', 'агентов')}</span>` : ''}</div>
    ${t.resp ? `<button class="resp tz-resp-btn" type="button" data-resp="${esc(t.id)}" aria-label="Ответственный: ${esc(who)} — телефон">` : '<div class="resp">'}<span class="resp__ava" aria-hidden="true">${esc(initials(who))}</span><span><span class="resp__label">Ответственный от «Простора»</span><b>${who ? esc(who) : 'не назначен'}</b>${t.resp?.phone ? `<span class="resp__label tnum">${esc(phone(t.resp.phone))}</span>` : ''}</span>${t.resp ? '</button>' : '</div>'}
    ${managers(t)}
    ${kv.length ? `<dl class="kv">${kv.map(([k, v]) => `<div><dt>${k}</dt><dd style="white-space:pre-line">${esc(v)}</dd></div>`).join('')}</dl>` : ''}
    <h3 class="detail__h">Запись</h3>
    ${signup ? `<p class="field__hint">${signup}</p>` : `<div style="display:flex;flex-direction:column;gap:10px;align-items:flex-start">${seats(t, false)}${action(t, today, '')}</div>`}
    ${people(t, boss, today)}
    ${sheetList(t, boss)}
    ${boss ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button class="btn btn--ghost btn--sm" type="button" data-edit>Изменить</button>
      <button class="btn btn--ghost btn--sm" type="button" data-status="${t.status === 'cancelled' ? 'open' : 'cancelled'}">${t.status === 'cancelled' ? 'Вернуть тур' : 'Отменить тур'}</button>
      ${t.createdBy ? `<span class="field__hint" style="align-self:center">Создал: ${esc(t.createdBy)}</span>` : ''}</div>` : ''}
  </div>`;
}

// Выбор ЖК из карты новостроек: поиск и лента карточек с обложкой; отмеченные — первыми. zks — из /api/tours (организаторам).
// Обычно ЖК один, но за одну поездку бывает 2–3: отмечается до MAX_ZK (как на сервере)
const MAX_ZK = 5;
function zkCards(zks, q, sel) {
  const find = q.toLowerCase().replace(/ё/g, 'е');
  const hit = zks.filter((z) => !sel.includes(z.i) && (!find || (z.n + ' ' + z.d).toLowerCase().replace(/ё/g, 'е').includes(find)));
  const full = sel.length >= MAX_ZK;
  const card = (z, on) => `<label class="tz-pick__card"><input type="checkbox" name="zk" value="${z.i}"${on ? ' checked' : full ? ' disabled' : ''}>
    <span class="tz-pick__img"><img src="${cover(z.i)}" alt="" loading="lazy" decoding="async"></span><b>${esc(z.n)}</b><em>${esc(z.d)}</em></label>`;
  // shortcut: показываем первые 40 совпадений — уточняйте поиском; если ЖК в карте станет тысячи, нужна подгрузка
  return sel.map((i) => zks.find((z) => z.i === i)).filter(Boolean).map((z) => card(z, true)).join('') + hit.slice(0, 40).map((z) => card(z, false)).join('');
}
// Название и застройщики по отмеченным ЖК: «Скай Гарден + Сити Бэй», «ФСК / MR Group»
const autoFill = (sel, zks) => { const picked = sel.map((i) => zks.find((z) => z.i === i)).filter(Boolean);
  return { project: picked.map((z) => z.n).join(' + '), developer: [...new Set(picked.map((z) => z.d).filter(Boolean))].join(' / ') }; };
const zkNote = (n) => n ? `В поездке ${n} ${plural(n, 'ЖК', 'ЖК', 'ЖК')} — отметьте ещё, если едете в несколько за один день` : 'Отметьте ЖК; если за один день едете в несколько — отметьте все (до 5)';

const form = (t = {}, zks = [], staff = []) => `<form class="stack" data-form="${esc(t.id || '')}" data-resp-was="${esc(t.resp?.id || '')}" data-sel="${esc(JSON.stringify((t.zk || []).map((z) => z.i)))}" data-auto="${esc(JSON.stringify(autoFill((t.zk || []).map((z) => z.i), zks)))}">
  <fieldset class="field tz-pick"><legend class="field__label">ЖК с карты новостроек</legend>
    <label class="search"><span class="sr-only">Поиск ЖК</span>${I.search}<input class="input" data-zkq placeholder="Название ЖК или застройщик"></label>
    <div class="tz-pick__row" data-zk-cards>${zkCards(zks, '', (t.zk || []).map((z) => z.i))}</div>
    <span class="field__hint" data-zk-note>${zkNote((t.zk || []).length)}</span></fieldset>
  <div class="cols" style="margin:0">
    <label class="field"><span class="field__label">Дата</span><input class="input" type="date" name="date" value="${esc(t.date || '')}"><span class="field__hint">Пусто — тур «в проработке»</span></label>
    <label class="field"><span class="field__label">Время сбора</span><input class="input" name="time" maxlength="17" pattern="\\d{1,2}:\\d{2}(\\s*/\\s*\\d{1,2}:\\d{2}){0,2}" placeholder="10:00 или 10:00/12:00" value="${esc(t.time || '')}"></label>
  </div>
  <div class="cols" style="margin:0">
    <label class="field"><span class="field__label">Мест для агентов</span><input class="input" type="number" name="seats" min="0" max="500" value="${esc(t.seats || '')}"><span class="field__hint">Пусто — без лимита</span></label>
    <label class="field"><span class="field__label">Статус</span><select class="select" name="stage">${Object.entries(STAGES).map(([v, [l]]) => `<option value="${v}" ${(t.stage || '') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
  </div>
  <label class="field"><span class="field__label">Жилой комплекс</span><input class="input" name="project" maxlength="200" required value="${esc(t.project || '')}" placeholder="Несколько — через « + »"></label>
  <div class="cols" style="margin:0">
    <label class="field"><span class="field__label">Застройщик</span><input class="input" name="developer" maxlength="120" value="${esc(t.developer || '')}"></label>
    <label class="field"><span class="field__label">Ответственный от «Простора»</span><select class="select" name="responsibleId">
      <option value="">${!t.resp && t.responsible ? esc(t.responsible) + ' — нет в списке' : 'Не назначен'}</option>
      ${staff.map((p) => `<option value="${esc(p.id)}"${t.resp?.id === p.id ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
      <span class="field__hint">Консультанты и сотрудники, назначенные ответственными</span></label>
  </div>
  <label class="field"><span class="field__label">Адрес сбора</span><input class="input" name="address" maxlength="300" value="${esc(t.address || '')}"></label>
  <label class="field"><span class="field__label">Подробности</span><textarea class="input" name="notes" maxlength="2000" rows="3">${esc(t.notes || '')}</textarea></label>
  <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn--primary" type="submit">${t.id ? 'Сохранить' : 'Создать тур'}</button><button class="btn btn--ghost" type="button" data-close>Отмена</button></div>
</form>`;

const TABS = [['upcoming', 'Предстоящие'], ['week', 'Эта неделя'], ['next', 'Следующая'], ['past', 'Прошедшие'], ['ideas', 'В проработке']];

export default {
  id: 'tours',
  title: 'Брокер-туры',
  render: () => `<div class="page-head"><div class="page-head__text"><span class="eyebrow">Брокер-туры</span><h1 class="h1">План брокер-туров</h1>
      <p class="lead" data-lead>Выберите тур и запишитесь — видно, сколько мест осталось и кто уже едет. Мест нет — встанете в лист ожидания и поедете, если кто-то откажется.</p></div>
      <span class="src src--live"><span class="src__dot" aria-hidden="true"></span>Онлайн</span></div>
    <div data-ig></div>
    <div class="toolbar">
      <div class="seg" role="group" aria-label="Период">${TABS.map(([id, l]) => `<button class="seg__btn" type="button" data-tab="${id}" aria-pressed="${id === 'upcoming'}"><span>${l}</span></button>`).join('')}</div>
      <label class="search"><span class="sr-only">Поиск</span>${I.search}<input class="input" data-q placeholder="ЖК, застройщик, сопровождающий"></label>
      <button class="btn btn--primary" type="button" data-create hidden>${I.plus} Создать тур</button>
    </div>
    <div class="notice" data-msg hidden role="status" style="margin-bottom:16px"></div>
    <div class="card"><div class="widget__body" style="padding-top:4px" data-list></div>
      <div class="widget__foot"><span>Источник: План брокер-туров ${new Date().getFullYear()} · новые строки подтягиваются сами</span>
        <a class="link-btn" href="${SHEET}" target="_blank" rel="noreferrer">Открыть ${I.ext}</a></div></div>
    <div data-drawer></div>`,

  mount(root) {
    const $ = (s) => root.querySelector(s);
    const msg = (m) => say($('[data-msg]'), m);
    let data = { tours: [], today: '', canManage: false }, tab = 'upcoming', q = '', shown = null; // shown — id тура в панели или 'new'

    function list() {
      const { tours, today } = data, mon = monday(today);
      const find = q.toLowerCase();
      const hit = (t) => !find || [t.project, t.developer, t.responsible].some((v) => v.toLowerCase().includes(find));
      const dated = tours.filter((t) => t.date && hit(t));
      const sets = {
        upcoming: dated.filter((t) => t.date >= today),
        week: dated.filter((t) => t.date >= today && t.date < shift(mon, 7)),
        next: dated.filter((t) => t.date >= shift(mon, 7) && t.date < shift(mon, 14)),
        past: dated.filter((t) => t.date < today).reverse(),
        ideas: tours.filter((t) => !t.date && hit(t))
      };
      return { sets, mon };
    }

    function draw() {
      const { tours, today, canManage } = data, { sets, mon } = list();
      $('[data-create]').hidden = !canManage;
      if (canManage) $('[data-lead]').textContent = 'Туры из Google-плана подтягиваются сами. Создавайте и правьте туры здесь — агенты увидят их и запишутся. В карточке тура — телефоны записавшихся и отметка явки.';
      $('[data-ig]').innerHTML = infographic(tours, today);
      spin();
      gallery();
      root.querySelectorAll('[data-tab]').forEach((b) => {
        const n = ['upcoming', 'past', 'ideas'].includes(b.dataset.tab) ? sets[b.dataset.tab].length : 0;
        b.setAttribute('aria-pressed', b.dataset.tab === tab);
        b.firstElementChild.textContent = TABS.find(([id]) => id === b.dataset.tab)[1] + (n ? ` · ${n}` : '');
      });
      const items = sets[tab];
      let html = '';
      if (!items.length) html = `<div class="empty">${q ? 'Ничего не нашлось.' : tab === 'past' ? 'Прошедших туров пока нет.' : tab === 'ideas' ? 'Туров без даты нет.' : canManage ? 'Туров на этот период нет — создайте первый.' : 'Туров на этот период пока нет.'}</div>`;
      else if (tab === 'ideas') html = `<div class="week-label">Идеи и туры без даты · ${items.length}</div><ul class="list">${items.map((t) => tcard(t, today)).join('')}</ul>`;
      else {
        const groups = new Map();
        for (const t of items) { const w = monday(t.date); groups.set(w, [...(groups.get(w) || []), t]); }
        html = [...groups].map(([w, ts]) => `<div><div class="week-label">${w === mon ? 'Эта неделя' : w === shift(mon, 7) ? 'Следующая неделя' : 'Неделя'} · ${range(w)} · ${ts.length}</div><ul class="list">${ts.map((t) => tcard(t, today)).join('')}</ul></div>`).join('');
      }
      $('[data-list]').innerHTML = html;
      drawer();
    }

    // Боковая панель тура: подробности, запись, люди и правка (как в прежнем разделе)
    function drawer() {
      const box = $('[data-drawer]');
      const t = shown && shown !== 'new' && !String(shown).startsWith('edit:') ? data.tours.find((x) => x.id === shown) : null;
      const edit = String(shown || '').startsWith('edit:') ? data.tours.find((x) => 'edit:' + x.id === shown) : null;
      if (!t && !edit && shown !== 'new') return box.querySelector('.drawer') && !box.dataset.closing ? (hide(box), closed()) : hide(box);
      const title = shown === 'new' ? 'Новый брокер-тур' : edit ? 'Изменить тур' : t.project;
      const opening = !box.querySelector('.drawer') || box.dataset.closing;
      box.getAnimations({ subtree: true }).forEach((a) => a.cancel());
      delete box.dataset.closing;
      box.innerHTML = `<div data-scrim style="position:fixed;inset:0;background:var(--cube-scrim);z-index:60"></div>
        <aside class="drawer" role="dialog" aria-modal="true" aria-label="${esc(title)}" style="transform:none;z-index:61">
          <header class="drawer__head"><div style="min-width:0;flex:1"><span class="eyebrow">Брокер-тур</span><h2 class="drawer__title">${esc(title)}</h2></div>
            <button class="btn btn--ghost btn--icon" type="button" data-close aria-label="Закрыть">${I.x}</button></header>
          <div class="drawer__body">${shown === 'new' ? form({}, data.zks, data.staff) : edit ? form(edit, data.zks, data.staff) : detail(t, data.canManage, data.today)}</div></aside>`;
      if (opening && !calm()) {
        // Панель выезжает справа с затуханием фона, движутся только transform и opacity
        box.querySelector('[data-scrim]').animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: EASE });
        box.querySelector('.drawer').animate([{ transform: 'translateX(48px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 420, easing: EASE });
      }
      if (opening) { opener = document.activeElement; setInert(box, true); box.querySelector('input, [data-close]')?.focus({ preventScroll: true }); }
    }
    // Пока панель открыта, всё остальное недоступно с клавиатуры и для читалки; после — фокус туда, откуда открыли
    let opener = null, inerted = [];
    function setInert(box, on) {
      inerted.forEach((el) => (el.inert = false)); inerted = [];
      if (on) for (let el = box; el && el !== document.body; el = el.parentElement)
        for (const sib of el.parentElement.children) if (sib !== el && !sib.inert && sib.tagName !== 'SCRIPT') { sib.inert = true; inerted.push(sib); }
    }
    function closed() {
      setInert(null, false);
      const back = opener?.isConnected ? opener : opener?.closest?.('[data-id]') && $(`[data-id="${CSS.escape(opener.closest('[data-id]').dataset.id)}"] [data-open]`);
      back?.focus({ preventScroll: true }); opener = null;
    }
    // Закрытие — обратное движение, короче открытия; повторный клик во время ухода панель возвращает (drawer выше)
    function hide(box) {
      const d = box.querySelector('.drawer');
      if (!d || box.dataset.closing) return;
      if (calm()) { box.innerHTML = ''; return; }
      box.dataset.closing = '1';
      box.querySelector('[data-scrim]').animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, easing: 'ease-out', fill: 'forwards' });
      d.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateX(48px)', opacity: 0 }], { duration: 240, easing: EASE_IN, fill: 'forwards' })
        .finished.then(() => { if (box.dataset.closing) { delete box.dataset.closing; box.innerHTML = ''; } }, () => {});
    }
    const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

    // Карусели: шаг влево раз в 4 с; стоят под курсором, в фокусе, после «паузы» и при reduced-motion
    let timer = null;
    function go(car, i, smooth = true) {
      const track = car.querySelector('.tz-car__track'), dots = car.querySelectorAll('[data-dot]'), n = dots.length;
      car.dataset.i = i;
      track.style.transition = smooth && !calm() ? '' : 'none';
      track.style.transform = `translateX(${-i * 100}%)`;
      dots.forEach((d, k) => d.toggleAttribute('aria-current', k === i % n));
      if (i === n) track.addEventListener('transitionend', () => go(car, 0, false), { once: true }); // доехали до копии первого — тихо на настоящий первый
    }
    function spin() {
      clearInterval(timer);
      if (calm()) return;
      timer = setInterval(() => {
        if (!root.isConnected) return clearInterval(timer);
        for (const car of root.querySelectorAll('[data-car]')) {
          const n = car.querySelectorAll('[data-dot]').length;
          if (n > 1 && !car.dataset.paused && !car.matches(':hover, :focus-within') && !document.hidden) go(car, (+car.dataset.i || 0) % n + 1);
        }
      }, 4000);
    }
    // Галерея ЖК карты (gal/<номер>.json — список адресов фото) — в карусель блока ЖК после обложки, до 8 фото
    const gals = new Map();
    function gallery() {
      for (const box of root.querySelectorAll('[data-gal]')) {
        const i = +box.dataset.gal, t = data.tours.find((x) => x.id === box.dataset.tourId), z = t?.zk.find((x) => x.i === i);
        if (!z) continue;
        if (!gals.has(i)) gals.set(i, fetch(`/modules/karta/gal/${i}.json`).then((r) => (r.ok ? r.json() : [])).catch(() => []));
        gals.get(i).then((list) => {
          const src = (Array.isArray(list) ? list : []).filter((u) => typeof u === 'string').slice(0, 7)
            .map((u) => (/^(https?:)?\//.test(u) ? u : '/modules/karta/' + u));
          if (src.length && box.isConnected) box.innerHTML = carousel([{ t, z }, ...src.map((u) => ({ t, z: { ...z, src: u } }))], z.n);
        });
      }
    }
    // Фото ЖК не нашлось — вместо битой картинки фон плитки
    root.addEventListener('error', (e) => { if (e.target.tagName === 'IMG') e.target.hidden = true; }, true);

    // Окно ответственного: фото (пока инициалы — фото придут из контактов менеджеров), имя, телефон
    function respDialog(t) {
      const r = t.resp, dlg = document.createElement('dialog'), back = document.activeElement;
      dlg.className = 'pa-ask tz-resp-dlg';
      dlg.setAttribute('aria-label', 'Ответственный за тур');
      dlg.innerHTML = `<div class="pa-ask__in"><div class="tz-resp"><span class="tz-resp__ava tz-resp__ava--lg" aria-hidden="true">${esc(initials(r.name))}</span>
        <span class="tz-resp__who"><span class="ig__sub">Ответственный за тур</span><b>${esc(r.name)}</b><span class="ig__sub">${esc(t.project)}${t.date ? ', ' + fmt(t.date, { day: 'numeric', month: 'long' }) : ''}</span></span></div>
        ${r.phone ? `<a class="btn btn--primary" href="tel:+${esc(r.phone)}">${I.phone} <span class="tnum">${esc(phone(r.phone))}</span></a>` : '<p class="field__hint">Телефон не указан в профиле</p>'}
        <div class="pa-ask__acts"><button type="button" class="btn btn--ghost" data-x>Закрыть</button></div></div>`;
      document.body.append(dlg);
      const close = () => { dlg.close(); dlg.remove(); back?.focus?.({ preventScroll: true }); };
      dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
      dlg.addEventListener('keydown', (e) => e.stopPropagation()); // Esc не должен закрыть и панель тура под окном
      dlg.addEventListener('click', (e) => { if (e.target === dlg || e.target.closest('[data-x]')) close(); });
      dlg.showModal();
      dlg.querySelector('a, [data-x]').focus();
    }
    const show = (id) => { shown = id; drawer(); };

    const load = async () => { data = await api('/api/tours'); draw(); };
    const fail = (e) => msg(e);
    const tourOf = (el) => data.tours.find((t) => t.id === el.closest('[data-id]')?.dataset.id);

    root.addEventListener('input', (e) => {
      if (e.target.matches('[data-q]')) { q = e.target.value.trim(); draw(); }
      if (e.target.matches('[data-zkq]')) {
        const f = e.target.closest('form');
        f.querySelector('[data-zk-cards]').innerHTML = zkCards(data.zks || [], e.target.value.trim(), JSON.parse(f.dataset.sel));
      }
    });
    // Отметили ЖК — название («А + Б») и застройщики подставляются, если их не вписали вручную.
    // Отмеченные хранятся в data-sel формы: поиск перерисовывает карточки
    root.addEventListener('change', (e) => {
      if (!e.target.matches('[name=zk]')) return;
      const f = e.target.form, id = +e.target.value, prev = f.dataset.auto ? JSON.parse(f.dataset.auto) : {};
      let sel = JSON.parse(f.dataset.sel).filter((i) => i !== id);
      if (e.target.checked) sel = [...sel, id].slice(0, MAX_ZK);
      f.dataset.sel = JSON.stringify(sel);
      f.querySelector('[data-zk-note]').textContent = zkNote(sel.length);
      f.querySelectorAll('[name=zk]:not(:checked)').forEach((c) => (c.disabled = sel.length >= MAX_ZK));
      const auto = autoFill(sel, data.zks || []);
      for (const k of ['project', 'developer']) if (!f[k].value || f[k].value === prev[k]) f[k].value = auto[k];
      f.dataset.auto = JSON.stringify(auto);
    });
    root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && shown) return show(null);
    });

    root.addEventListener('click', async (e) => {
      if (e.target.matches('[data-scrim]')) return show(null);
      const el = e.target.closest('button');
      if (el?.dataset.tour) return show(el.dataset.tour);
      if (el?.dataset.resp) return respDialog(data.tours.find((t) => t.id === el.dataset.resp));
      if (el?.dataset.dot) return go(el.closest('[data-car]'), +el.dataset.dot);
      if (el?.matches('[data-pause]')) {
        const car = el.closest('[data-car]'), on = !car.dataset.paused;
        if (on) car.dataset.paused = '1'; else delete car.dataset.paused;
        el.setAttribute('aria-label', on ? 'Продолжить листание' : 'Остановить листание');
        el.innerHTML = on ? svg('<polygon points="7 4 19 12 7 20 7 4"/>', 12) : svg('<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>', 12);
        return;
      }
      if (!el || el.matches('[data-open]')) { const c = e.target.closest('.tcard'); if (c) show(c.dataset.id); return; }
      $('[data-msg]').hidden = true;
      if (el.dataset.tab) { tab = el.dataset.tab; return draw(); }
      if (el.matches('[data-create]')) return show('new');
      if (el.matches('[data-close]')) return show(shown && String(shown).startsWith('edit:') ? shown.slice(5) : null);
      const t = tourOf(el);
      if (!t) return;
      if (el.matches('[data-edit]')) return show('edit:' + t.id);
      try {
        await busy(el, async () => {
          if (el.matches('[data-signup]')) {
            const { status } = await api(`/api/tours/${encodeURIComponent(t.id)}/signup`, { method: 'POST', body: {} });
            msg(status === 'going' ? `Вы записаны: ${t.project}, ${fmt(t.date, { day: 'numeric', month: 'long' })}.` : `Мест нет — вы в листе ожидания: ${t.project}. Если кто-то откажется, поедете вы.`);
          } else if (el.matches('[data-leave]')) {
            if (!(await ask(`Отменить запись на тур «${t.project}»?`, { ok: 'Отменить запись', cancel: 'Оставить', danger: true }))) return;
            await api(`/api/tours/${encodeURIComponent(t.id)}/signup`, { method: 'DELETE', body: {} });
            msg('Запись отменена.');
          } else if (el.dataset.status) {
            const off = el.dataset.status === 'cancelled';
            if (off && !(await ask(`Отменить тур «${t.project}»? Записавшиеся увидят, что он отменён.`, { ok: 'Отменить тур', cancel: 'Оставить', danger: true }))) return;
            await api(`/api/tours/${encodeURIComponent(t.id)}`, { method: 'PATCH', body: { status: el.dataset.status } });
            msg(off ? 'Тур отменён.' : 'Тур снова открыт для записи.');
          }
        });
      } catch (err) { fail(err); }
      load().catch(fail);
    });

    root.addEventListener('change', async (e) => {
      if (!e.target.matches('[data-attend]')) return;
      const t = tourOf(e.target), v = e.target.value;
      try { await api(`/api/tours/${encodeURIComponent(t.id)}/attendance/${encodeURIComponent(e.target.closest('tr').dataset.user)}`, { method: 'PUT', body: { attended: v === '' ? null : v === '1' } }); } catch (err) { fail(err); }
      load().catch(fail);
    });

    root.addEventListener('submit', async (e) => {
      const f = e.target.closest('[data-form]');
      if (!f) return;
      e.preventDefault();
      $('[data-msg]').hidden = true;
      const body = Object.fromEntries(new FormData(f));
      body.seats = Number(body.seats || 0);
      body.zk = JSON.parse(f.dataset.sel);
      if (f.dataset.form && body.responsibleId === f.dataset.respWas) delete body.responsibleId; // не трогали — текст из плана остаётся
      const id = f.dataset.form;
      try {
        await busy(f.querySelector('[type=submit]'), () => id
          ? api(`/api/tours/${encodeURIComponent(id)}`, { method: 'PATCH', body })
          : api('/api/tours', { method: 'POST', body }));
      } catch (err) {
        // Ошибка — в самой панели, введённое остаётся на месте (перерисовка стёрла бы форму, а сообщение ушло бы под затемнение)
        let box = f.querySelector('[data-form-msg]');
        if (!box) { box = Object.assign(document.createElement('div'), { className: 'notice' }); box.setAttribute('role', 'alert'); box.dataset.formMsg = ''; f.prepend(box); }
        return say(box, err);
      }
      shown = id || null;
      msg(id ? 'Тур сохранён.' : `Тур создан: ${body.project}. Агенты уже видят его в плане.`);
      load().catch(fail);
    });

    enterWhen(root.firstElementChild, load().catch(fail));
  }
};
