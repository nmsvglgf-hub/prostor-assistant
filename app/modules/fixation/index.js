// Фиксация клиентов — экран агента: окно «Отправить на фиксацию» (клиент, телефон, застройщик и ЖК из карты новостроек,
// тип, бюджет, примечание) и свои заявки за всё время с ответом фиксатора: «Уникален до …», комментарий, файл.
// Сервер — server/src/modules/fixations.js; фиксатор отвечает в разделе fixation-desk.
// Из «КВ застройщиков» приходят с готовым ЖК: sessionStorage 'pa.fix' = { developer, zk } → окно заявки уже заполнено.
import { api, esc, when, say, busy, ask } from '../../core/ui.js';
import { enterWhen } from '../../core/drops.js';

const MSK = { timeZone: 'Europe/Moscow' };
const SEARCH = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>';
const today = () => new Date().toLocaleDateString('sv-SE', MSK);
const day = (d) => new Date(d + 'T12:00:00+03:00').toLocaleDateString('ru-RU', { ...MSK, day: 'numeric', month: 'long', year: 'numeric' });
const phone = (p) => p?.length === 11 ? `+7 ${p.slice(1, 4)} ${p.slice(4, 7)}-${p.slice(7, 9)}-${p.slice(9)}` : p || '';
const badge = (f) => f.status === 'unique'
  ? (f.until >= today() ? `<span class="badge badge--ok">Уникален до ${day(f.until)}</span>` : `<span class="badge badge--muted">Уникальность истекла ${day(f.until)}</span>`)
  : f.status === 'not_unique' ? '<span class="badge badge--bad">Не уникален</span>'
  : f.status === 'work' ? '<span class="badge badge--mo">Фиксатор в работе</span>' : '<span class="badge badge--mo">Отправлена, ждёт фиксатора</span>';
const FILTERS = [['all', 'Все'], ['wait', 'Ждут ответа'], ['unique', 'Уникальны'], ['not_unique', 'Не уникальны']];
const pick = (f, k) => k === 'all' || (k === 'wait' ? ['new', 'work'].includes(f.status) : f.status === k);

const STYLE = `<style>
.fx-dlg{width:min(600px,calc(100vw - 32px));max-height:calc(100dvh - 32px)}
.fx-dlg .pa-ask__in{gap:16px}
.fx-dlg h2{margin:0;font-size:19px;font-weight:600}
.fx-list{display:grid;gap:12px}
.fx-item{padding:16px 20px;display:grid;gap:6px}
.fx-head{display:flex;gap:8px 12px;align-items:baseline;flex-wrap:wrap}
.fx-head h3{margin:0;font-size:16px;font-weight:600;overflow-wrap:anywhere}
.fx-meta{font-size:14px;color:var(--fg-muted);overflow-wrap:anywhere}
.fx-answer{font-size:14px;white-space:pre-line;overflow-wrap:anywhere;border-left:3px solid var(--line);padding-left:10px}
.fx-file{justify-self:start}
</style>`;

const form = (o) => `<form class="stack" data-form method="dialog">
  <h2>Заявка на фиксацию</h2>
  <div class="cols" style="margin:0">
    <label class="field"><span class="field__label">Имя клиента</span><input class="input" name="client" required maxlength="120" autocomplete="off"></label>
    <label class="field"><span class="field__label">Телефон клиента</span><input class="input" name="phone" type="tel" required inputmode="tel" placeholder="+7 900 000-00-00" autocomplete="off"></label>
  </div>
  <div class="cols" style="margin:0">
    <label class="field"><span class="field__label">Застройщик</span><input class="input" name="developer" required maxlength="200" list="fx-devs" autocomplete="off"></label>
    <label class="field"><span class="field__label">Жилой комплекс</span><input class="input" name="zk" required maxlength="200" list="fx-zks" autocomplete="off"><span class="field__hint">Список — из карты новостроек; нет в списке — впишите</span></label>
  </div>
  <div class="cols" style="margin:0">
    <label class="field"><span class="field__label">Тип недвижимости</span><select class="select" name="kind">${o.kinds.map((k) => `<option>${esc(k)}</option>`).join('')}</select></label>
    <label class="field"><span class="field__label">Бюджет</span><input class="input" name="budget" maxlength="60" placeholder="Например, 15 млн ₽"></label>
  </div>
  <label class="field"><span class="field__label">Примечание</span><textarea class="input" name="notes" rows="3" maxlength="2000"></textarea></label>
  <datalist id="fx-devs">${o.developers.map((d) => `<option value="${esc(d.name)}">`).join('')}</datalist>
  <datalist id="fx-zks"></datalist>
  <div class="notice" data-form-msg hidden role="alert"></div>
  <div class="pa-ask__acts"><button class="btn btn--ghost" type="button" data-close>Отмена</button><button class="btn btn--primary" type="submit">Отправить</button></div>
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
  render: () => `${STYLE}<div class="page-head"><div class="page-head__text"><span class="eyebrow">Фиксация</span><h1 class="h1">Фиксация клиентов</h1>
      <p class="lead">Отправьте заявку — фиксатор закрепит клиента за вами у застройщика и ответит здесь. Видны все ваши заявки за всё время.</p></div>
      <button class="btn btn--primary" type="button" data-new>Отправить на фиксацию</button></div>
    <div class="toolbar">
      <div class="seg" role="group" aria-label="Показать">${FILTERS.map(([id, t], i) => `<button class="seg__btn" type="button" data-f="${id}" aria-pressed="${i === 0}">${t}</button>`).join('')}</div>
      <label class="search"><span class="sr-only">Поиск</span>${SEARCH}<input class="input" type="search" data-q placeholder="Клиент, телефон, ЖК"></label>
    </div>
    <div class="notice" data-msg hidden role="status" style="margin-bottom:16px"></div>
    <div class="fx-list" data-list aria-live="polite"></div>`,

  mount(root) {
    const $ = (s) => root.querySelector(s);
    const msg = $('[data-msg]');
    let list = [], filter = 'all', options = null;

    const item = (f) => `<article class="card fx-item"><div class="fx-head"><h3>${esc(f.client)}</h3><span class="fx-meta">${esc(phone(f.phone))}</span>${badge(f)}</div>
      <div class="fx-meta">${esc(f.zk)} · ${esc(f.developer)}${f.kind ? ` · ${esc(f.kind)}` : ''}${f.budget ? ` · ${esc(f.budget)}` : ''}</div>
      ${f.notes ? `<div class="fx-meta">Примечание: ${esc(f.notes)}</div>` : ''}
      ${f.answer ? `<div class="fx-answer">${esc(f.answer)}</div>` : ''}
      ${f.fileName ? `<button class="btn btn--ghost btn--sm fx-file" type="button" data-file="${esc(f.id)}">Подтверждение: ${esc(f.fileName)}</button>` : ''}
      <div class="fx-meta">Отправлена ${esc(when(f.createdAt))}${f.answeredAt ? ` · ответ ${esc(when(f.answeredAt))}${f.fixer ? `, ${esc(f.fixer)}` : f.source === 'api' ? ', от застройщика' : ''}` : ''}</div></article>`;

    function draw() {
      const q = $('[data-q]').value.trim().toLowerCase(), digits = q.replace(/\D/g, '');
      const shown = list.filter((f) => pick(f, filter) && (!q || [f.client, f.zk, f.developer].some((v) => v.toLowerCase().includes(q)) || (digits.length > 2 && f.phone.includes(digits))));
      root.querySelectorAll('[data-f]').forEach((b) => {
        const n = list.filter((f) => pick(f, b.dataset.f)).length;
        b.textContent = FILTERS.find(([id]) => id === b.dataset.f)[1] + (n ? ` · ${n}` : '');
      });
      $('[data-list]').innerHTML = shown.length ? shown.map(item).join('')
        : `<div class="empty">${list.length ? 'Ничего не нашлось.' : 'Заявок пока нет. Нажмите «Отправить на фиксацию».'}</div>`;
    }

    async function openForm(pre) {
      options ||= await api('/api/fixations/options');
      const dlg = document.createElement('dialog');
      dlg.className = 'pa-ask fx-dlg';
      dlg.setAttribute('aria-label', 'Заявка на фиксацию');
      dlg.innerHTML = `<div class="pa-ask__in">${form(options)}</div>`;
      document.body.append(dlg);
      const f = dlg.querySelector('form'), back = document.activeElement;
      const close = () => { dlg.close(); dlg.remove(); back?.focus?.({ preventScroll: true }); };
      // ЖК — по выбранному застройщику; выбрали ЖК без застройщика — подставляем его
      const zks = () => {
        const d = options.developers.find((x) => x.name === f.developer.value);
        dlg.querySelector('#fx-zks').innerHTML = (d ? d.zk : options.developers.flatMap((x) => x.zk)).map((z) => `<option value="${esc(z)}">`).join('');
      };
      f.developer.addEventListener('input', zks);
      f.zk.addEventListener('change', () => {
        if (!f.developer.value) { const d = options.developers.find((x) => x.zk.includes(f.zk.value)); if (d) { f.developer.value = d.name; zks(); } }
      });
      if (pre) { f.developer.value = pre.developer || ''; f.zk.value = pre.zk || ''; } // пришли из «КВ застройщиков» с ЖК
      zks();
      dlg.addEventListener('keydown', (e) => e.stopPropagation());
      // Escape по ошибке не стирает набранное: с заполненными полями — сначала вопрос
      const typed = () => ['client', 'phone', 'notes', 'budget'].some((n) => f[n]?.value.trim());
      dlg.addEventListener('cancel', async (e) => { e.preventDefault(); if (!typed() || await ask('Закрыть заявку? Введённое не сохранится.', { ok: 'Закрыть', cancel: 'Продолжить' })) close(); });
      dlg.querySelector('[data-close]').onclick = close;
      f.addEventListener('submit', async (e) => {
        e.preventDefault();
        await busy(f.querySelector('[type=submit]'), async () => {
          try {
            const body = Object.fromEntries(new FormData(f));
            list = [await api('/api/fixations', { method: 'POST', body }), ...list];
            close(); draw();
            say(msg, `Заявка на «${body.client}» отправлена фиксатору. Ответ появится здесь.`);
          } catch (err) { say(dlg.querySelector('[data-form-msg]'), err); }
        });
      });
      dlg.showModal();
      f.client.focus();
    }

    root.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-f],[data-new],[data-file]');
      if (!b) return;
      if (b.dataset.f) { filter = b.dataset.f; root.querySelectorAll('[data-f]').forEach((x) => x.setAttribute('aria-pressed', x === b)); return draw(); }
      msg.hidden = true;
      await busy(b, () => ('new' in b.dataset ? openForm() : download(b.dataset.file)).catch((err) => say(msg, err)));
    });
    $('[data-q]').addEventListener('input', draw);
    enterWhen(root.firstElementChild, api('/api/fixations').then((l) => { list = l; draw(); }).catch((err) => say(msg, err)));
    // «Зафиксировать» в КВ застройщиков: сразу окно заявки с этим застройщиком и ЖК (commission/index.js кладёт 'pa.fix')
    let pre = null;
    try { pre = JSON.parse(sessionStorage.getItem('pa.fix') || 'null'); sessionStorage.removeItem('pa.fix'); } catch {}
    if (pre) openForm(pre).catch((err) => say(msg, err));
  }
};
