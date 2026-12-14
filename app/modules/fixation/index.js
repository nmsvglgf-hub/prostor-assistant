// Фиксация клиентов — экран агента: карточки клиентов, в каждой — все фиксации клиента по ЖК с ответом фиксатора
// («Уникален до …», комментарий, файл). Карточка = телефон: новый клиент с номером, который уже есть, попадает в ту же
// карточку (форма предупреждает сразу при вводе). Из карточки — «Добавить фиксацию», за раз можно отправить несколько ЖК.
// Сервер — server/src/modules/fixations.js; фиксатор отвечает в разделе fixation-desk.
// Из «КВ застройщиков» приходят с готовым ЖК: sessionStorage 'pa.fix' = { developer, zk } → окно заявки уже заполнено.
import { api, esc, when, say, busy, ask, openDialog } from '../../core/ui.js';
import { icon } from '../../core/icons.js';
import { enterWhen } from '../../core/drops.js';

const MSK = { timeZone: 'Europe/Moscow' };
const SEARCH = icon('search', 16);
const MAX_OBJECTS = 10; // как на сервере
const today = () => new Date().toLocaleDateString('sv-SE', MSK);
const day = (d) => new Date(d + 'T12:00:00+03:00').toLocaleDateString('ru-RU', { ...MSK, day: 'numeric', month: 'long', year: 'numeric' });
const phone = (p) => p?.length === 11 ? `+7 ${p.slice(1, 4)} ${p.slice(4, 7)}-${p.slice(7, 9)}-${p.slice(9)}` : p || '';
// Как normalizePhone на сервере: по нему ищем карточку, пока агент вводит номер
const norm = (s) => { let d = String(s || '').replace(/\D/g, ''); if (d.length === 10) d = '7' + d; if (d.length === 11 && d[0] === '8') d = '7' + d.slice(1); return /^7\d{10}$/.test(d) ? d : ''; };
const plural = (n, a, b, c) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? a : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? b : c}`;
const badge = (f) => f.status === 'unique'
  ? (f.until >= today() ? `<span class="badge badge--ok">Уникален до ${day(f.until)}</span>` : `<span class="badge badge--muted">Уникальность истекла ${day(f.until)}</span>`)
  : f.status === 'not_unique' ? '<span class="badge badge--bad">Не уникален</span>'
  : f.status === 'work' ? '<span class="badge badge--mo">Фиксатор в работе</span>' : '<span class="badge badge--mo">Отправлена, ждёт фиксатора</span>';
const FILTERS = [['all', 'Все'], ['wait', 'Ждут ответа'], ['unique', 'Уникальны'], ['not_unique', 'Не уникальны']];
const pick = (f, k) => k === 'all' || (k === 'wait' ? ['new', 'work'].includes(f.status) : f.status === k);

// Строка ЖК в форме: застройщик, ЖК (подсказки — свои на строку), тип, бюджет
const objectRow = (o, n) => `<fieldset class="fx-obj" data-obj>
  <legend class="fx-obj__title"><span data-obj-n>ЖК ${n}</span><button class="btn btn--ghost btn--sm btn--icon" type="button" data-drop aria-label="Убрать ЖК">${icon('x', 16)}</button></legend>
  <div class="cols pa-m0">
    <label class="field"><span class="field__label">Застройщик</span><input class="input" name="developer" required maxlength="200" list="fx-devs" autocomplete="off"></label>
    <label class="field"><span class="field__label">Жилой комплекс</span><input class="input" name="zk" required maxlength="200" list="fx-zks-${n}" autocomplete="off"><datalist id="fx-zks-${n}"></datalist></label>
  </div>
  <div class="cols pa-m0">
    <label class="field"><span class="field__label">Тип недвижимости</span><select class="select" name="kind">${o.kinds.map((k) => `<option>${esc(k)}</option>`).join('')}</select></label>
    <label class="field"><span class="field__label">Бюджет</span><input class="input" name="budget" maxlength="60" placeholder="Например, 15 млн ₽"></label>
  </div>
</fieldset>`;

// card — добавить фиксацию в карточку (клиент и телефон уже известны); без неё — новый клиент
const form = (o, card) => `<form class="stack" data-form method="dialog">
  <h2>${card ? 'Новая фиксация' : 'Новый клиент'}</h2>
  ${card ? `<div class="fx-meta"><b>${esc(card.client)}</b>, ${esc(phone(card.phone))} · ${plural(card.fixations.length, 'фиксация', 'фиксации', 'фиксаций')} в карточке</div>
    <input type="hidden" name="client" value="${esc(card.client)}"><input type="hidden" name="phone" value="${esc(card.phone)}">`
  : `<div class="cols pa-m0">
    <label class="field"><span class="field__label">Телефон клиента</span><input class="input" name="phone" type="tel" required inputmode="tel" placeholder="+7 900 000-00-00" autocomplete="off"></label>
    <label class="field"><span class="field__label">Имя клиента</span><input class="input" name="client" required maxlength="120" autocomplete="off"></label>
  </div>
  <div class="notice" data-match hidden role="status"></div>`}
  <div class="fx-objs" data-objs></div>
  <button class="btn btn--ghost btn--sm fx-add" type="button" data-more>${icon('plus', 16)} Ещё ЖК</button>
  <label class="field"><span class="field__label">Примечание</span><textarea class="input" name="notes" rows="3" maxlength="2000"></textarea></label>
  <datalist id="fx-devs">${o.developers.map((d) => `<option value="${esc(d.name)}">`).join('')}</datalist>
  <div class="notice" data-form-msg hidden role="alert"></div>
  <div class="pa-ask__acts"><button class="btn btn--ghost" type="button" data-close>Отмена</button><button class="btn btn--primary" type="submit">Отправить фиксатору</button></div>
</form>`;

// Файл ответа фиксатора — скачать
async function download(id) {
  const f = await api(`/api/fixations/${encodeURIComponent(id)}/file`);
  const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(f.data), (ch) => ch.charCodeAt(0))], { type: f.type }));
  Object.assign(document.createElement('a'), { href: url, download: f.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export default {
  id: 'fixation',
  title: 'Фиксация клиентов',
  render: () => `<div class="page-head"><div class="page-head__text"><span class="eyebrow">Фиксация</span><h1 class="h1">Фиксация клиентов</h1>
      <p class="lead">Карточка на каждого клиента: в ней все его фиксации по ЖК и ответы фиксатора. Клиент с тем же телефоном попадает в свою карточку.</p></div>
      <button class="btn btn--primary" type="button" data-new>Новый клиент</button></div>
    <div class="toolbar">
      <div class="seg" role="group" aria-label="Показать">${FILTERS.map(([id, t], i) => `<button class="seg__btn" type="button" data-f="${id}" aria-pressed="${i === 0}">${t}</button>`).join('')}</div>
      <label class="search"><span class="sr-only">Поиск</span>${SEARCH}<input class="input" type="search" data-q placeholder="Клиент, телефон, ЖК"></label>
    </div>
    <div class="notice pa-mb" data-msg hidden role="status"></div>
    <div class="fx-list" data-list aria-live="polite"></div>`,

  mount(root) {
    const $ = (s) => root.querySelector(s);
    const msg = $('[data-msg]');
    let cards = [], filter = 'all', options = null;
    const cardOf = (p) => cards.find((c) => c.phone === p);
    const put = (card) => { cards = [card, ...cards.filter((c) => c.phone !== card.phone)]; };

    const row = (f) => `<li class="fx-row"><div class="fx-head"><b>${esc(f.zk)}</b><span class="fx-meta">${esc(f.developer)}${f.kind ? ` · ${esc(f.kind)}` : ''}${f.budget ? ` · ${esc(f.budget)}` : ''}</span>${badge(f)}</div>
      ${f.notes ? `<div class="fx-meta">Примечание: ${esc(f.notes)}</div>` : ''}
      ${f.answer ? `<div class="fx-answer">${esc(f.answer)}</div>` : ''}
      ${f.fileName ? `<button class="btn btn--ghost btn--sm fx-file" type="button" data-file="${esc(f.id)}">Подтверждение: ${esc(f.fileName)}</button>` : ''}
      <div class="fx-meta">Отправлена ${esc(when(f.createdAt))}${f.answeredAt ? ` · ответ ${esc(when(f.answeredAt))}${f.fixer ? `, ${esc(f.fixer)}` : f.source === 'api' ? ', от застройщика' : ''}` : ''}</div></li>`;
    const item = (c) => `<article class="card fx-item" data-phone="${esc(c.phone)}"><div class="fx-head"><h3>${esc(c.client)}</h3><span class="fx-meta">${esc(phone(c.phone))} · ${plural(c.fixations.length, 'фиксация', 'фиксации', 'фиксаций')}</span>
        <button class="btn btn--ghost btn--sm fx-head__act" type="button" data-add>${icon('plus', 16)} Добавить фиксацию</button></div>
      <ul class="fx-rows">${c.fixations.map(row).join('')}</ul></article>`;

    function draw() {
      const q = $('[data-q]').value.trim().toLowerCase(), digits = q.replace(/\D/g, '');
      const hit = (c) => !q || [c.client, ...c.fixations.flatMap((f) => [f.zk, f.developer])].some((v) => v.toLowerCase().includes(q)) || (digits.length > 2 && c.phone.includes(digits));
      const shown = cards.filter((c) => c.fixations.some((f) => pick(f, filter)) && hit(c));
      root.querySelectorAll('[data-f]').forEach((b) => {
        const n = cards.filter((c) => c.fixations.some((f) => pick(f, b.dataset.f))).length;
        b.textContent = FILTERS.find(([id]) => id === b.dataset.f)[1] + (n ? ` · ${n}` : '');
      });
      $('[data-list]').innerHTML = shown.length ? shown.map(item).join('')
        : `<div class="empty">${cards.length ? 'Ничего не нашлось.' : 'Клиентов пока нет. Нажмите «Новый клиент».'}</div>`;
    }

    async function openForm(card, pre) {
      options ||= await api('/api/fixations/options');
      const typed = () => [...f.querySelectorAll('input:not([type=hidden]),textarea')].some((x) => x.value.trim());
      // Escape по ошибке не стирает набранное: с заполненными полями — сначала вопрос
      const { dlg, close } = openDialog(form(options, card), { label: card ? 'Новая фиксация' : 'Новый клиент', className: 'fx-dlg',
        onCancel: async () => { if (!typed() || await ask('Закрыть окно? Введённое не сохранится.', { ok: 'Закрыть', cancel: 'Продолжить' })) close(); } });
      const f = dlg.querySelector('form'), box = dlg.querySelector('[data-objs]'), more = dlg.querySelector('[data-more]');
      let seq = 0;
      const renumber = () => {
        const rows = box.querySelectorAll('[data-obj]');
        rows.forEach((r, i) => { r.querySelector('[data-obj-n]').textContent = `ЖК ${i + 1}`; r.querySelector('[data-drop]').hidden = rows.length < 2; });
        more.hidden = rows.length >= MAX_OBJECTS;
      };
      // ЖК — по выбранному застройщику строки; выбрали ЖК без застройщика — подставляем его
      const addRow = (o = {}) => {
        box.insertAdjacentHTML('beforeend', objectRow(options, ++seq));
        const r = box.lastElementChild, dev = r.querySelector('[name=developer]'), zk = r.querySelector('[name=zk]');
        const zks = () => {
          const d = options.developers.find((x) => x.name === dev.value);
          r.querySelector('datalist').innerHTML = (d ? d.zk : options.developers.flatMap((x) => x.zk)).map((z) => `<option value="${esc(z)}">`).join('');
        };
        dev.addEventListener('input', zks);
        zk.addEventListener('change', () => { if (!dev.value) { const d = options.developers.find((x) => x.zk.includes(zk.value)); if (d) { dev.value = d.name; zks(); } } });
        dev.value = o.developer || ''; zk.value = o.zk || '';
        zks(); renumber();
        return r;
      };
      addRow(pre);
      more.onclick = () => addRow().querySelector('[name=developer]').focus();
      box.addEventListener('click', (e) => { if (e.target.closest('[data-drop]')) { e.target.closest('[data-obj]').remove(); renumber(); more.focus(); } });

      // Сопоставление: номер уже есть в карточке — новые фиксации лягут в неё
      const match = dlg.querySelector('[data-match]');
      if (match) f.phone.addEventListener('input', () => {
        const c = cardOf(norm(f.phone.value));
        match.hidden = !c;
        if (!c) return;
        match.textContent = `Клиент уже есть: «${c.client}», фиксации — ${[...new Set(c.fixations.map((x) => x.zk))].join(', ')}. Новые фиксации добавятся в его карточку.`;
        if (!f.client.value.trim()) f.client.value = c.client;
      });

      dlg.querySelector('[data-close]').onclick = close;
      f.addEventListener('submit', async (e) => {
        e.preventDefault();
        await busy(f.querySelector('[type=submit]'), async () => {
          try {
            const objects = [...box.querySelectorAll('[data-obj]')].map((r) => Object.fromEntries(['developer', 'zk', 'kind', 'budget'].map((n) => [n, r.querySelector(`[name=${n}]`).value])));
            const saved = await api('/api/fixations', { method: 'POST', body: { client: f.client.value, phone: f.phone.value, notes: f.notes.value, objects } });
            const merged = !card && cardOf(saved.phone);
            put(saved); close(); draw();
            say(msg, `Отправлено фиксатору: ${plural(objects.length, 'фиксация', 'фиксации', 'фиксаций')} по «${saved.client}»${merged ? ' — добавлены в уже существующую карточку клиента' : ''}. Ответ появится в карточке.`);
          } catch (err) { say(dlg.querySelector('[data-form-msg]'), err); }
        });
      });
      (card ? box.querySelector('[name=developer]') : f.phone).focus();
    }

    root.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-f],[data-new],[data-add],[data-file]');
      if (!b) return;
      if (b.dataset.f) { filter = b.dataset.f; root.querySelectorAll('[data-f]').forEach((x) => x.setAttribute('aria-pressed', x === b)); return draw(); }
      msg.hidden = true;
      const run = 'new' in b.dataset ? openForm() : 'add' in b.dataset ? openForm(cardOf(b.closest('[data-phone]').dataset.phone)) : download(b.dataset.file);
      await busy(b, () => run.catch((err) => say(msg, err)));
    });
    $('[data-q]').addEventListener('input', draw);
    enterWhen(root.firstElementChild, api('/api/fixations').then((l) => { cards = l; draw(); }).catch((err) => say(msg, err)));
    // «Зафиксировать» в КВ застройщиков: сразу окно нового клиента с этим застройщиком и ЖК (commission/index.js кладёт 'pa.fix')
    let pre = null;
    try { pre = JSON.parse(sessionStorage.getItem('pa.fix') || 'null'); sessionStorage.removeItem('pa.fix'); } catch {}
    if (pre) openForm(null, pre).catch((err) => say(msg, err));
  }
};
