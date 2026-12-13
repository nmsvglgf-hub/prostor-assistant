// «Контакты застройщиков» (раздел сборки): свои четыре верхних блока вместо её плиток — менеджеры ЖК «Выгодно» с карты
// (широкий блок 1–2), мои открытые фиксации, топ КВ — карусель (по умолчанию 5 ЖК с самой высокой КВ, подборку и порядок
// задают владелец и «Разработчик»).
// Данные — GET /api/dev-contacts (server/src/modules/dev-contacts.js); поиск и список контактов ниже остаются сборки.
// Поиск сборки по названию застройщика оставляет только его группы (devQuery).
// Подключает legacy.js в окно сборки; без доступа или при ошибке остаются плитки сборки.
import { api, esc, errText } from './ui.js';

const CSS = `
main.content section.ig.pa-dc-ok:not(.pa-dc){display:none!important}
main.content>div:has(.pa-dc) .page-head .lead{display:none}
main.content>div:has(.pa-dc) .page-head{margin-bottom:16px}
.dc-group.pa-dc-off{display:none!important}
.pa-dc.ig{grid-template-columns:repeat(2,minmax(0,1fr))}
.pa-dc .ig__tile{gap:6px}
.pa-dc .ig__tile--wide{grid-column:1/-1}
@media (min-width:1180px){.pa-dc.ig{grid-template-columns:repeat(4,minmax(0,1fr))}.pa-dc .ig__tile--wide{grid-column:span 2}}
@media (max-width:640px){.pa-dc.ig{grid-template-columns:minmax(0,1fr)}}
.pa-dc__list{list-style:none;margin:6px 0 0;padding:0;display:grid;gap:2px}
.pa-dc__row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 10px;align-items:center;padding:7px 8px;margin:0 -8px;border-radius:12px}
.pa-dc__row:hover{background:var(--surface-2,rgba(127,127,127,.08))}
.pa-dc__zk{min-width:0;font:inherit;font-weight:600;color:var(--fg);background:none;border:0;padding:0;text-align:left;cursor:pointer;overflow-wrap:anywhere}
.pa-dc__zk:hover{color:var(--accent);text-decoration:underline}
.pa-dc__zk:focus-visible,.pa-dc__tel:focus-visible,.pa-dc__btn:focus-visible{outline:2px solid var(--accent);outline-offset:2px;border-radius:6px}
.pa-dc__kv{font-weight:700;font-variant-numeric:tabular-nums;color:var(--fg);white-space:nowrap}
.pa-dc__who{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:2px 10px;font-size:13px;color:var(--fg-muted);min-width:0}
.pa-dc__who b{font-weight:500;color:var(--fg)}
.pa-dc__tel{color:var(--accent);text-decoration:none;font-variant-numeric:tabular-nums;white-space:nowrap}
.pa-dc__tel:hover{text-decoration:underline}
.pa-dc__st{font-size:12px;font-weight:600;padding:2px 8px;border-radius:999px;background:var(--st-orange-soft,rgba(255,140,0,.14));color:var(--fg);white-space:nowrap}
.pa-dc__st--ok{background:rgba(34,160,90,.14)}
.pa-dc__empty{margin:6px 0 0;font-size:13px;color:var(--fg-muted)}
.pa-dc__head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.pa-dc__btn{font:inherit;font-size:13px;font-weight:600;color:var(--accent);background:none;border:0;padding:4px 0;cursor:pointer;min-height:24px}
.pa-dc__btn:hover{text-decoration:underline}
.pa-dc__more{align-self:flex-start;margin-top:2px}
.pa-dc-dlg{border:0;border-radius:var(--cube-radius-dialog,28px);padding:0;width:min(560px,calc(100vw - 32px));max-height:min(640px,calc(100vh - 32px));background:var(--surface);color:var(--fg);box-shadow:0 24px 60px -20px rgba(0,0,0,.45)}
.pa-dc-dlg::backdrop{background:var(--cube-scrim,rgba(15,20,27,.35))}
.pa-dc-dlg form{display:flex;flex-direction:column;gap:12px;padding:20px;max-height:inherit;box-sizing:border-box}
.pa-dc-dlg h2{margin:0;font-size:18px}
.pa-dc-dlg p{margin:0;font-size:13px;color:var(--fg-muted)}
.pa-dc-dlg ol{margin:0;padding:0;list-style:none;display:grid;gap:4px}
.pa-dc-dlg ol li{display:grid;grid-template-columns:24px minmax(0,1fr) auto auto auto;gap:6px;align-items:center;font-size:14px}
.pa-dc-dlg ol li span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pa-dc-dlg input[type=search]{font:inherit;padding:9px 12px;border:1px solid var(--line);border-radius:12px;background:var(--bg,transparent);color:var(--fg)}
.pa-dc-dlg .pa-dc-opts{overflow:auto;min-height:120px;flex:1;display:grid;align-content:start;gap:2px;border-top:1px solid var(--line);padding-top:8px}
.pa-dc-dlg .pa-dc-opts button{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;text-align:left;font:inherit;font-size:14px;color:var(--fg);background:none;border:0;border-radius:10px;padding:7px 8px;cursor:pointer}
.pa-dc-dlg .pa-dc-opts button:hover,.pa-dc-dlg .pa-dc-opts button:focus-visible{background:var(--surface-2,rgba(127,127,127,.1))}
.pa-dc-dlg .pa-dc-opts button:disabled{opacity:.45;cursor:default}
.pa-dc-dlg .pa-dc-opts small{display:block;color:var(--fg-muted);font-size:12px}
.pa-dc-dlg .ico{font:inherit;width:28px;height:28px;border:1px solid var(--line);border-radius:8px;background:none;color:var(--fg);cursor:pointer}
.pa-dc-dlg .ico:disabled{opacity:.35;cursor:default}
.pa-dc-dlg footer{display:flex;justify-content:flex-end;gap:8px;align-items:center}
.pa-dc-dlg footer .err{margin-right:auto;font-size:13px;color:#c4320a}
:root[data-pa-theme="dark"] .pa-dc-dlg footer .err{color:#ff8a65}
.pa-dc-dlg footer button{font:inherit;font-weight:600;padding:9px 16px;border-radius:12px;cursor:pointer;border:1px solid var(--line);background:none;color:var(--fg)}
.pa-dc-dlg footer button[value=save]{background:var(--accent);border-color:var(--accent);color:#fff}
:root[data-pa-theme="dark"] .pa-dc-dlg footer button[value=save]{color:#0b1620} /* как .btn--primary в cube-theme.css: белый на голубом — 2,9:1 */
.pa-car{display:grid;gap:8px;margin-top:6px;min-width:0}
.pa-car__win{overflow:hidden;border-radius:16px}
.pa-car__track{display:flex}
.pa-car__slide{flex:0 0 100%;min-width:0;display:grid;gap:4px}
.pa-car__img{position:relative;display:block;width:100%;aspect-ratio:16/10;padding:0;border:0;border-radius:16px;overflow:hidden;cursor:pointer;background:var(--accent-soft,rgba(0,90,200,.1));color:var(--accent);font:inherit;font-size:32px;font-weight:700}
.pa-car__img img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.pa-car__kv{position:absolute;left:10px;bottom:10px;padding:5px 10px;border-radius:10px;background:rgba(10,20,30,.72);color:#fff;font-size:15px;font-weight:700;font-variant-numeric:tabular-nums}
.pa-car__dev{font-size:13px;color:var(--fg-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pa-car__nav{display:flex;align-items:center;gap:2px;flex-wrap:wrap}
.pa-car__nav button{min-width:24px;min-height:24px;padding:0;border:0;background:none;color:var(--fg-muted);cursor:pointer;display:inline-grid;place-items:center;font:inherit;font-size:16px;border-radius:6px}
.pa-car__nav button:hover{color:var(--fg)}
.pa-car__nav button:focus-visible,.pa-car__img:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.pa-car__dot::before{content:'';width:6px;height:6px;border-radius:50%;background:var(--line);transition:scale .2s,background .2s}
.pa-car__dot[aria-current]::before{scale:1.6;background:var(--accent)}
.pa-car__step{margin-left:auto}
@media (prefers-reduced-motion:no-preference){.pa-dc__row{transition:background .15s}.pa-car__track{transition:transform .6s cubic-bezier(.22,1,.36,1)}}`;

const SHOW = 4; // строк в блоке до «Показать все»
const TOP_MAX = 10;
const TURN_MS = 5000; // карусель топа листается сама
const PAUSE = '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>';
const PLAY = '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="7 4 19 12 7 20 7 4"/></svg>';
const cover = (i) => `/modules/karta/img/${encodeURIComponent(i)}.jpg`; // фото ЖК карты, как в «КВ застройщиков»
const STATUS = { new: ['Ждёт фиксатора', ''], work: ['В работе', ''], unique: ['Уникален', 'ok'] };
const tel = (p) => { const d = String(p || '').replace(/\D/g, ''); return d.length === 11 ? `+7 ${d.slice(1, 4)} ${d.slice(4, 7)}-${d.slice(7, 9)}-${d.slice(9)}` : String(p || ''); };
const day = (s) => (s ? new Date(s + 'T12:00:00+03:00').toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }) : '');

const who = (ms) => (ms.length
  ? ms.map((m) => `<span><b>${esc(m.name)}</b>${m.phone ? ` · <a class="pa-dc__tel" href="tel:+${esc(String(m.phone).replace(/\D/g, ''))}">${esc(tel(m.phone))}</a>` : ''}</span>`).join('')
  : '<span>Менеджера нет в таблице контактов</span>');
const zkBtn = (z) => `<button type="button" class="pa-dc__zk" data-zk="${z.i}" title="Открыть на карте: ${esc(z.n)} · ${esc(z.d)}">${esc(z.n)}</button>`;

function list(rows, open, key) {
  if (!rows.length) return '';
  const shown = open ? rows : rows.slice(0, SHOW);
  return `<ul class="pa-dc__list">${shown.join('')}</ul>`
    + (rows.length > SHOW ? `<button type="button" class="pa-dc__btn pa-dc__more" data-more="${key}" aria-expanded="${open}">${open ? 'Свернуть' : `Показать все · ${rows.length}`}</button>` : '');
}

// Топ КВ — карусель: фото ЖК карты с КВ, название (на карту), застройщик, менеджер; листается сама, стоит под мышью и в фокусе
function carousel(top, car) {
  const n = top.length, i = car.i % n;
  const slide = (z, k) => `<div class="pa-car__slide" role="group" aria-roledescription="слайд" aria-label="${k + 1} из ${n}: ${esc(z.n)}"${k === i ? '' : ' aria-hidden="true" inert'}>
      <button type="button" class="pa-car__img" data-zk="${z.i}" tabindex="-1" aria-hidden="true">${esc((z.n.replace(/^жк\s+/i, '')[0] || '').toUpperCase())}<img src="${esc(cover(z.i))}" alt="" loading="lazy" decoding="async"><span class="pa-car__kv">КВ ${esc(z.kv)}</span></button>
      ${zkBtn(z)}<span class="pa-car__dev">${esc(z.d)}</span><span class="pa-dc__who">${who(z.managers.slice(0, 1))}</span></div>`;
  return `<div class="pa-car" role="region" aria-roledescription="карусель" aria-label="Топ КВ">
    <div class="pa-car__win"><div class="pa-car__track" style="transform:translateX(${-i * 100}%)">${top.map(slide).join('')}</div></div>
    ${n > 1 ? `<div class="pa-car__nav"><button type="button" data-pause aria-label="${car.paused ? 'Продолжить листание' : 'Остановить листание'}">${car.paused ? PLAY : PAUSE}</button>
      ${top.map((z, k) => `<button type="button" class="pa-car__dot" data-dot="${k}" aria-label="${esc(z.n)}"${k === i ? ' aria-current="true"' : ''}></button>`).join('')}
      <button type="button" class="pa-car__step" data-step="-1" aria-label="Предыдущий ЖК">‹</button><button type="button" data-step="1" aria-label="Следующий ЖК">›</button></div>` : ''}
  </div>`;
}

function tiles(v, open, car) {
  const zkRow = (z) => `<li class="pa-dc__row">${zkBtn(z)}<span class="pa-dc__kv">${esc(z.kv ? 'КВ ' + z.kv : '')}</span><span class="pa-dc__who">${who(z.managers)}</span></li>`;
  const fxRow = (f) => { const [t, c] = STATUS[f.status] || ['', '']; return `<li class="pa-dc__row"><span class="pa-dc__zk" title="${esc(f.zk)} · ${esc(f.developer)}">${esc(f.zk)}</span>`
    + `<span class="pa-dc__st${c ? ' pa-dc__st--' + c : ''}">${esc(t)}${f.status === 'unique' && f.until ? ' до ' + esc(day(f.until)) : ''}</span><span class="pa-dc__who">${who(f.managers.slice(0, 1))}</span></li>`; };
  return `
  <div class="ig__tile ig__tile--wide">
    <span class="ig__label">Выгодно · менеджеры</span>
    <span class="ig__sub">ЖК с пометкой «Выгодно» на карте новостроек — кому звонить</span>
    ${list(v.hot.map(zkRow), open.hot, 'hot') || '<p class="pa-dc__empty">Пока нет ЖК с пометкой «Выгодно». Её ставят в карточке ЖК на карте — менеджеры появятся здесь сами.</p>'}
  </div>
  <div class="ig__tile">
    <span class="ig__label">Мои фиксации</span>
    <span class="ig__sub">${v.fixations.length ? `Открытых заявок: ${v.fixations.length}` : 'Ваши открытые заявки и кому звонить'}</span>
    ${list(v.fixations.map(fxRow), open.fx, 'fx') || '<p class="pa-dc__empty">Открытых заявок нет. <button type="button" class="pa-dc__btn" data-go="fixation">Зафиксировать клиента</button></p>'}
  </div>
  <div class="ig__tile">
    <div class="pa-dc__head"><span class="ig__label">Топ КВ</span>${v.canEditTop ? '<button type="button" class="pa-dc__btn" data-edit-top>Настроить</button>' : ''}</div>
    <span class="ig__sub">${v.topAuto ? `${v.top.length} ЖК с самой высокой КВ из «КВ застройщиков»` : 'Подборка ЖК с высокой КВ'}</span>
    ${v.top.length ? carousel(v.top, car) : '<p class="pa-dc__empty">ЖК с КВ пока нет.</p>'}
  </div>`;
}

// Окно выбора топа: выбранные по порядку (вверх, вниз, убрать) и поиск по ЖК с КВ
function editTop(d, v, save) {
  let pick = v.top.map((z) => z.i), q = ''; // топ по умолчанию — отправная точка для своей подборки
  const byI = new Map(v.kvOptions.map((z) => [z.i, z]));
  v.top.forEach((z) => byI.has(z.i) || byI.set(z.i, z));
  const dlg = d.createElement('dialog');
  dlg.className = 'pa-dc-dlg';
  dlg.setAttribute('aria-labelledby', 'pa-dc-dlg-h');
  dlg.innerHTML = `<form method="dialog"><h2 id="pa-dc-dlg-h">Топ КВ</h2><p>До ${TOP_MAX} ЖК, порядок — как в карусели; КВ и менеджеры подтянутся сами. Пустой список — 5 ЖК с самой высокой КВ.</p>
    <ol data-picked></ol><input type="search" placeholder="Найти ЖК или застройщика" aria-label="Найти ЖК или застройщика" data-q>
    <div class="pa-dc-opts" data-opts role="list"></div>
    <footer><span class="err" role="alert" data-err></span><button type="button" value="auto">Очистить</button><button type="button" value="cancel">Отмена</button><button type="button" value="save">Сохранить</button></footer></form>`;
  d.body.append(dlg);
  const $ = (s) => dlg.querySelector(s);
  const draw = () => {
    $('[data-picked]').innerHTML = pick.length ? pick.map((i, n) => { const z = byI.get(i); return `<li><b>${n + 1}</b><span title="${esc(z?.d)}">${esc(z?.n || i)} · ${esc(z?.kv || '')}</span>`
      + `<button type="button" class="ico" data-up="${n}" aria-label="Выше" ${n ? '' : 'disabled'}>↑</button><button type="button" class="ico" data-down="${n}" aria-label="Ниже" ${n < pick.length - 1 ? '' : 'disabled'}>↓</button><button type="button" class="ico" data-del="${n}" aria-label="Убрать">×</button></li>`; }).join('')
      : '<li><span></span><span>Пусто — покажем 5 ЖК с самой высокой КВ</span></li>';
    const words = q.toLowerCase().replace(/ё/g, 'е').split(/\s+/).filter(Boolean);
    const hit = v.kvOptions.filter((z) => words.every((w) => (z.n + ' ' + z.d).toLowerCase().replace(/ё/g, 'е').includes(w))).slice(0, 60);
    $('[data-opts]').innerHTML = hit.map((z) => `<button type="button" role="listitem" data-add="${z.i}" ${pick.includes(z.i) || pick.length >= TOP_MAX ? 'disabled' : ''}><span>${esc(z.n)}<small>${esc(z.d)}</small></span><b>${esc(z.kv)}</b></button>`).join('')
      || '<p>Не нашлось ЖК с КВ.</p>';
  };
  dlg.addEventListener('input', (e) => { if (e.target.matches('[data-q]')) { q = e.target.value; draw(); } });
  dlg.addEventListener('click', async (e) => {
    if (e.target === dlg) return dlg.close(); // клик по затемнению — как «Отмена»
    const b = e.target.closest('button');
    if (!b) return;
    const ds = b.dataset;
    if (ds.add) pick.push(+ds.add);
    else if (ds.del) pick.splice(+ds.del, 1);
    else if (ds.up || ds.down) { const n = +(ds.up ?? ds.down), m = ds.up ? n - 1 : n + 1; [pick[n], pick[m]] = [pick[m], pick[n]]; }
    else if (b.value === 'cancel') return dlg.close();
    else if (b.value === 'auto') pick = [];
    else if (b.value === 'save') {
      b.disabled = true;
      try { await save(pick); dlg.close(); } catch (err) { $('[data-err]').textContent = errText(err); b.disabled = false; }
      return;
    } else return;
    draw();
    if (ds.add || ds.del || b.value === 'auto') $('[data-q]').focus(); // нажатая кнопка перерисована — фокус не теряется
    else dlg.querySelector(`[data-${ds.up ? 'up' : 'down'}="${ds.up ? +ds.up - 1 : +ds.down + 1}"]`)?.focus();
  });
  // Фокус — обратно на «Настроить» (после сохранения блок перерисован, ищем кнопку заново)
  dlg.addEventListener('close', () => { dlg.remove(); d.querySelector('[data-edit-top]')?.focus({ preventScroll: true }); });
  dlg.addEventListener('keydown', (e) => e.stopPropagation()); // Esc окна не закрывает панели сборки под ним
  draw();
  dlg.showModal();
  $('[data-q]').focus();
}

// Поиск сборки ищет и по комментариям: «Самолет» находит менеджера Forma с пометкой «работал … от Самолёта».
// Запрос — название застройщика (каждое слово — начало слова в названии, от 3 букв) → только группы этого застройщика.
const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').match(/[a-zа-я0-9]+/g) || [];
export function devQuery(q, title) {
  const want = norm(q), have = norm(title);
  return want.join('').length >= 3 && want.every((w) => have.some((h) => h.startsWith(w)));
}
function filterGroups(d) {
  const q = d.querySelector('.st__filters .st__search input')?.value || '';
  const groups = [...d.querySelectorAll('.dc-groups > .dc-group')];
  const title = (g) => g.querySelector('.dc-group__head h2')?.textContent || '';
  const dev = groups.some((g) => devQuery(q, title(g)));
  groups.forEach((g) => g.classList.toggle('pa-dc-off', dev && !devQuery(q, title(g))));
}

export function installDevContacts(d) {
  const w = d.defaultView, top = w.parent;
  let data = null, at = 0, loading = null, off = false; // off — нет доступа или ошибка: остаются плитки сборки
  const open = { hot: false, fx: false };
  const car = { i: 0, paused: false }; // карусель топа: слайд и пауза переживают перерисовку
  d.head.append(Object.assign(d.createElement('style'), { textContent: CSS }));

  const isContacts = () => w.location.hash.slice(1).split(/[/?]/)[0] === 'dev-contacts';
  const load = () => (loading ||= api('/api/dev-contacts').then((v) => { data = v; at = Date.now(); }).finally(() => { loading = null; }));
  const draw = (box) => { box.innerHTML = tiles(data, open, car); };
  const calm = () => w.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Листать без перерисовки: сдвиг ленты, неактивные слайды вне фокуса и чтения, точка текущего
  const turn = (box, k) => {
    const el = box.querySelector('.pa-car'), n = data?.top.length || 0;
    if (!el || n < 2) return;
    car.i = (k + n) % n;
    el.querySelector('.pa-car__track').style.transform = `translateX(${-car.i * 100}%)`;
    el.querySelectorAll('.pa-car__slide').forEach((s, j) => { s.inert = j !== car.i; s.toggleAttribute('aria-hidden', j !== car.i); });
    el.querySelectorAll('[data-dot]').forEach((b, j) => b.toggleAttribute('aria-current', j === car.i));
  };

  // Блоки встают прямо перед карточкой со списком контактов (.dc-groups); плитки сборки (section.ig перед ней —
  // у ролей, которым сборка их показывает) прячутся, когда свои загрузились
  const place = () => {
    // Только раздел «Контакты застройщиков»: класс списка .dc-groups сборка использует и в «Сделках», «Аренде», «Дежурствах»
    const card = isContacts() ? d.querySelector('main.content .dc-groups')?.closest('main.content > div > *') : null;
    const prev = card?.previousElementSibling, orig = prev?.matches('section.ig:not(.pa-dc)') ? prev : null;
    const anchor = orig || card;
    // Сборка открывает все разделы в одном окне и переиспользует обёртку страницы: свои блоки и пометку плиток
    // вне «Контактов» убираем — иначе они остаются в «Сделках», «Дежурствах»…
    d.querySelectorAll('section.pa-dc').forEach((b) => { if (!anchor || off || b.nextElementSibling !== anchor) b.remove(); });
    d.querySelectorAll('.pa-dc-ok').forEach((s) => { if (s !== orig) s.classList.remove('pa-dc-ok'); });
    if (!anchor || off) return;
    let box = anchor.previousElementSibling?.classList.contains('pa-dc') ? anchor.previousElementSibling : null;
    const fresh = Date.now() - at < 60000;
    if (box && fresh) return;
    if (!box) {
      box = d.createElement('section');
      box.className = 'ig pa-dc';
      box.setAttribute('aria-label', 'Контакты: выгодно, мои фиксации, топ КВ');
      anchor.before(box);
    }
    if (data) { orig?.classList.add('pa-dc-ok'); draw(box); }
    // Пока грузилось, могли уйти в другой раздел: блоки уже сняты — плитки чужой страницы не прячем
    if (!fresh) load().then(() => { if (box.isConnected) { orig?.classList.add('pa-dc-ok'); draw(box); } }, () => { off = true; box.remove(); });
  };

  d.addEventListener('click', async (e) => {
    const box = e.target.closest('.pa-dc');
    const b = e.target.closest('button');
    if (!box || !b) return;
    if (b.dataset.zk) { // ЖК — на карту: страницу ЖК откроет karta/index.js (как поиск на главной)
      try { top.sessionStorage.setItem('pa.karta.open', b.dataset.zk); } catch {}
      top.paGo?.('karta');
      top.dispatchEvent(new Event('pa:karta-open'));
    } else if (b.dataset.go) top.paGo?.(b.dataset.go);
    else if (b.dataset.dot) turn(box, +b.dataset.dot);
    else if (b.dataset.step) turn(box, car.i + +b.dataset.step);
    else if ('pause' in b.dataset) { car.paused = !car.paused; b.setAttribute('aria-label', car.paused ? 'Продолжить листание' : 'Остановить листание'); b.innerHTML = car.paused ? PLAY : PAUSE; }
    else if (b.dataset.more) { open[b.dataset.more] = !open[b.dataset.more]; draw(box); box.querySelector(`[data-more="${b.dataset.more}"]`)?.focus(); }
    else if ('editTop' in b.dataset) editTop(d, data, async (zks) => { data = await api('/api/dev-contacts/top', { method: 'PUT', body: { zks } }); at = Date.now(); car.i = 0; draw(box); });
  });

  // Сборка перерисовывает раздел сама (смена раздела, «Обновить») — ставим блоки заново
  let queued = false;
  new w.MutationObserver(() => { if (!queued) { queued = true; w.requestAnimationFrame(() => { queued = false; place(); if (isContacts()) filterGroups(d); else d.querySelectorAll('.pa-dc-off').forEach((g) => g.classList.remove('pa-dc-off')); }); } }).observe(d.body, { childList: true, subtree: true });
  // Нет фото ЖК — остаётся плашка с буквой
  d.addEventListener('error', (e) => { if (e.target.closest?.('.pa-car__img')) e.target.remove(); }, true);
  // Автолистание: только видимая карусель, не под мышью и не в фокусе, без паузы и без «уменьшения движения»
  w.setInterval(() => {
    const box = d.querySelector('section.pa-dc'), el = box?.querySelector('.pa-car');
    if (!el || car.paused || calm() || d.hidden || el.matches(':hover, :focus-within')) return;
    const r = el.getBoundingClientRect();
    if (r.bottom > 0 && r.top < w.innerHeight && r.width) turn(box, car.i + 1);
  }, TURN_MS);
  place();
}
