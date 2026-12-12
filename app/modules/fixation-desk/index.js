// Заявки на фиксацию — экран фиксатора: все заявки агентов, контакты агента, ответ «в работе» / «уникален до …» /
// «не уникален» с комментарием и файлом-подтверждением от застройщика. Новые заявки подтягиваются раз в минуту.
// Сервер — server/src/modules/fixations.js; агент отправляет и видит ответ в разделе fixation.
import { api, esc, when, say, busy, openDialog } from '../../core/ui.js';
import { icon } from '../../core/icons.js';
import { enterWhen } from '../../core/drops.js';

const MSK = { timeZone: 'Europe/Moscow' };
const SEARCH = icon('search', 16);
const today = () => new Date().toLocaleDateString('sv-SE', MSK);
const plusDays = (n) => new Date(Date.now() + n * 864e5).toLocaleDateString('sv-SE', MSK);
const day = (d) => new Date(d + 'T12:00:00+03:00').toLocaleDateString('ru-RU', { ...MSK, day: 'numeric', month: 'long', year: 'numeric' });
const phone = (p) => p?.length === 11 ? `+7 ${p.slice(1, 4)} ${p.slice(4, 7)}-${p.slice(7, 9)}-${p.slice(9)}` : p || '';
const tel = (p) => p ? `<a href="tel:+${esc(p)}">${esc(phone(p))}</a>` : '';
const badge = (f) => f.status === 'unique'
  ? (f.until >= today() ? `<span class="badge badge--ok">Уникален до ${day(f.until)}</span>` : `<span class="badge badge--muted">Уникальность истекла ${day(f.until)}</span>`)
  : f.status === 'not_unique' ? '<span class="badge badge--bad">Не уникален</span>'
  : f.status === 'work' ? '<span class="badge badge--mo">В работе</span>' : '<span class="badge badge--mo">Новая</span>';
const FILTERS = [['new', 'Новые'], ['work', 'В работе'], ['unique', 'Уникальны'], ['not_unique', 'Не уникальны'], ['all', 'Все']];
const pick = (f, k) => k === 'all' || f.status === k;
const ANSWERS = [['work', 'В работе'], ['unique', 'Уникален'], ['not_unique', 'Не уникален']];
const MAX_FILE = 3 * 1024 * 1024;


const answerForm = (f) => `<form class="stack" data-form>
  <h2>Ответ по заявке</h2>
  <div class="fx-meta">${esc(f.client)}, ${esc(phone(f.phone))} · ${esc(f.zk)} · ${esc(f.developer)}</div>
  <fieldset class="pa-choice pa-choice--lg"><legend class="field__label">Результат</legend>
    ${ANSWERS.map(([v, t]) => `<label class="pa-choice__opt"><input type="radio" name="status" value="${v}" ${(f.status === 'new' ? 'work' : f.status) === v ? 'checked' : ''}> ${t}</label>`).join('')}</fieldset>
  <label class="field" data-until><span class="field__label">Уникален до</span><input class="input" type="date" name="until" min="${today()}" value="${esc(f.until || '')}">
    <span class="fx-quick">${[30, 60, 90].map((n) => `<button class="btn btn--ghost btn--sm" type="button" data-days="${n}">${n} дней</button>`).join('')}</span></label>
  <label class="field"><span class="field__label">Комментарий агенту</span><textarea class="input" name="answer" rows="3" maxlength="2000" placeholder="Условия фиксации, менеджер застройщика, что делать дальше">${esc(f.answer)}</textarea></label>
  <label class="field"><span class="field__label">Подтверждение от застройщика</span><input class="input" type="file" name="file" accept="image/png,image/jpeg,image/webp,image/heic,application/pdf">
    <span class="field__hint">${f.fileName ? `Сейчас: ${esc(f.fileName)}. Новый файл заменит его. <label><input type="checkbox" name="dropFile"> Убрать файл</label>` : 'Скриншот или PDF, до 3 МБ'}</span></label>
  <div class="notice" data-form-msg hidden role="alert"></div>
  <div class="pa-ask__acts"><button class="btn btn--ghost" type="button" data-close>Отмена</button><button class="btn btn--primary" type="submit">Отправить агенту</button></div>
</form>`;

const readFile = (file) => new Promise((ok, fail) => {
  const r = new FileReader();
  r.onload = () => ok({ name: file.name, type: file.type, data: String(r.result).split(',')[1] || '' });
  r.onerror = () => fail(r.error);
  r.readAsDataURL(file);
});

async function download(id) {
  const f = await api(`/api/fixations/${encodeURIComponent(id)}/file`);
  const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(f.data), (ch) => ch.charCodeAt(0))], { type: f.type }));
  Object.assign(document.createElement('a'), { href: url, download: f.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export default {
  id: 'fixation-desk',
  title: 'Заявки на фиксацию',
  render: () => `<div class="page-head"><div class="page-head__text"><span class="eyebrow">Фиксация</span><h1 class="h1">Заявки на фиксацию</h1>
      <p class="lead">Заявки всех агентов. Зафиксируйте клиента у застройщика и ответьте — агент сразу увидит результат и срок уникальности.</p></div></div>
    <div class="toolbar">
      <div class="seg" role="group" aria-label="Показать">${FILTERS.map(([id, t], i) => `<button class="seg__btn" type="button" data-f="${id}" aria-pressed="${i === 0}">${t}</button>`).join('')}</div>
      <label class="search"><span class="sr-only">Поиск</span>${SEARCH}<input class="input" type="search" data-q placeholder="Клиент, телефон, ЖК, агент"></label>
    </div>
    <div class="notice pa-mb" data-msg hidden role="status"></div>
    <div class="fx-list" data-list></div>`,

  mount(root) {
    const $ = (s) => root.querySelector(s);
    const msg = $('[data-msg]');
    let list = [], filter = 'new', dialogOpen = false;

    const item = (f) => `<article class="card fx-item" data-id="${esc(f.id)}"><div class="fx-head"><h3>${esc(f.client)}</h3><span class="fx-meta">${tel(f.phone)}</span>${badge(f)}</div>
      <div class="fx-meta">${esc(f.zk)} · ${esc(f.developer)}${f.kind ? ` · ${esc(f.kind)}` : ''}${f.budget ? ` · ${esc(f.budget)}` : ''}</div>
      ${f.notes ? `<div class="fx-meta">Примечание: ${esc(f.notes)}</div>` : ''}
      <div class="fx-meta">Агент: <b>${esc(f.agent.name || f.agent.email)}</b> · <a href="mailto:${esc(f.agent.email)}">${esc(f.agent.email)}</a>${f.agent.phone ? ` · ${tel(f.agent.phone)}` : ''} · отправлена ${esc(when(f.createdAt))}</div>
      ${f.answer ? `<div class="fx-answer">${esc(f.answer)}</div>` : ''}
      ${f.answeredAt ? `<div class="fx-meta">Ответ ${esc(when(f.answeredAt))}${f.fixer ? `, ${esc(f.fixer)}` : f.source === 'api' ? ', от застройщика по API' : ''}</div>` : ''}
      <div class="fx-acts"><button class="btn ${f.status === 'new' || f.status === 'work' ? 'btn--primary' : 'btn--ghost'} btn--sm" type="button" data-answer>${f.status === 'new' ? 'Ответить' : 'Изменить ответ'}</button>
        ${f.fileName ? `<button class="btn btn--ghost btn--sm" type="button" data-file>Файл: ${esc(f.fileName)}</button>` : ''}</div></article>`;

    function draw() {
      const q = $('[data-q]').value.trim().toLowerCase(), digits = q.replace(/\D/g, '');
      const shown = list.filter((f) => pick(f, filter) && (!q || [f.client, f.zk, f.developer, f.agent.name, f.agent.email].some((v) => (v || '').toLowerCase().includes(q)) || (digits.length > 2 && f.phone.includes(digits))));
      root.querySelectorAll('[data-f]').forEach((b) => {
        const n = list.filter((f) => pick(f, b.dataset.f)).length;
        b.textContent = FILTERS.find(([id]) => id === b.dataset.f)[1] + (n ? ` · ${n}` : '');
      });
      $('[data-list]').innerHTML = shown.length ? shown.map(item).join('') : `<div class="empty">${q ? 'Ничего не нашлось.' : filter === 'new' ? 'Новых заявок нет.' : 'Заявок нет.'}</div>`;
    }
    const load = () => api('/api/fixations/desk').then((l) => { list = l; draw(); });

    function openAnswer(f) {
      dialogOpen = true;
      const d = openDialog(answerForm(f), { label: 'Ответ по заявке', className: 'fx-dlg', onCancel: () => close() });
      const dlg = d.dlg, form = dlg.querySelector('form');
      const close = () => { dialogOpen = false; return d.close(); };
      const sync = () => { const u = form.status.value === 'unique'; dlg.querySelector('[data-until]').hidden = !u; form.until.required = u; };
      form.addEventListener('change', sync);
      sync();
      dlg.addEventListener('click', (e) => { const d = e.target.closest('[data-days]'); if (d) form.until.value = plusDays(+d.dataset.days); });
      dlg.querySelector('[data-close]').onclick = close;
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fail = dlg.querySelector('[data-form-msg]');
        const file = form.file.files[0];
        if (file && file.size > MAX_FILE) return say(fail, 'Файл больше 3 МБ — сожмите скриншот или PDF.', true);
        await busy(form.querySelector('[type=submit]'), async () => {
          try {
            const body = { status: form.status.value, until: form.until.value, answer: form.answer.value };
            if (file) body.file = await readFile(file);
            else if (form.dropFile?.checked) body.file = null;
            const saved = await api('/api/fixations/' + encodeURIComponent(f.id), { method: 'PATCH', body });
            list = list.map((x) => (x.id === saved.id ? saved : x));
            close(); draw();
            say(msg, `Ответ по «${saved.client}» отправлен агенту.`);
          } catch (err) { say(fail, err); }
        });
      });
      form.querySelector('input[name=status]:checked')?.focus();
    }

    root.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-f],[data-answer],[data-file]');
      if (!b) return;
      if (b.dataset.f) { filter = b.dataset.f; root.querySelectorAll('[data-f]').forEach((x) => x.setAttribute('aria-pressed', x === b)); return draw(); }
      const f = list.find((x) => x.id === b.closest('[data-id]').dataset.id);
      msg.hidden = true;
      if ('answer' in b.dataset) return openAnswer(f);
      await busy(b, () => download(f.id).catch((err) => say(msg, err)));
    });
    $('[data-q]').addEventListener('input', draw);
    // Новые заявки — раз в минуту, пока экран открыт и не идёт ответ
    const box = $('[data-list]');
    const timer = setInterval(() => {
      if (!box.isConnected) return clearInterval(timer); // ушли в другой раздел
      if (!dialogOpen && document.visibilityState === 'visible') load().catch(() => {});
    }, 60000);
    enterWhen(root.firstElementChild, load().catch((err) => say(msg, err)));
  }
};
