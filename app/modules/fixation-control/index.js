// Центр управления → «Фиксация клиентов»: какие роли отправляют заявки на фиксацию (раздел fixation)
// и какие их обрабатывают как фиксаторы (fixation-desk). Это те же галочки ролей, что в «Доступ и роли»,
// собранные отдельно для фиксации. Только владельцам.
import { api, esc, say } from '../../core/ui.js';
import { CONTROL_TABS } from '../../core/catalog.js';
import { enterWhen } from '../../core/drops.js';

const COLS = [['fixation', 'Отправляет на фиксацию', 'Форма заявки и свои заявки за всё время'],
  ['fixation-desk', 'Фиксирует', 'Видит заявки всех агентов и отвечает']];
const tabs = `<nav class="seg" aria-label="Центр управления" style="margin-bottom:16px">${CONTROL_TABS.map((t) =>
  `<a class="seg__btn" href="/${t.id}"${t.id === 'fixation-control' ? ' aria-current="page" aria-pressed="true"' : ''}>${esc(t.title)}</a>`).join('')}</nav>`;

export default {
  id: 'fixation-control',
  title: 'Фиксация клиентов',
  render: () => `<div class="page-head"><div class="page-head__text"><span class="eyebrow">Управление</span><h1 class="h1">Центр управления</h1>
      <p class="lead">Кто может отправить клиента на фиксацию и кто фиксирует. Сотрудника делают фиксатором, выдав ему роль «Фиксатор» во вкладке «Доступ и роли».</p></div></div>
    ${tabs}
    <div class="notice" data-msg hidden role="status" style="margin-bottom:16px"></div>
    <section class="card card--pad"><h2 class="card__title">Права на фиксацию по ролям</h2><div class="table-scroll" data-grid></div></section>`,

  mount(root) {
    const $ = (s) => root.querySelector(s);
    const fail = (err) => say($('[data-msg]'), err);

    async function load() {
      const { roles, access } = await api('/api/control');
      const focus = document.activeElement?.dataset?.key;
      const cell = (r, [m, t]) => r.seesAll
        ? `<td><input type="checkbox" checked disabled aria-label="${esc(r.title)}: ${esc(t)} — видит всё"></td>`
        : `<td><input type="checkbox" data-key="${esc(r.id + '|' + m)}" data-role="${esc(r.id)}" data-module="${m}" aria-label="${esc(r.title)}: ${esc(t)}" ${access[r.id]?.includes(m) ? 'checked' : ''}></td>`;
      $('[data-grid]').innerHTML = `<table class="table table--compact"><thead><tr><th>Роль</th>${COLS.map(([, t, hint]) => `<th>${esc(t)}<div class="muted" style="font-weight:400">${esc(hint)}</div></th>`).join('')}<th>Сотрудников</th></tr></thead><tbody>
        ${roles.map((r) => `<tr><td><b>${esc(r.title)}</b></td>${COLS.map((c) => cell(r, c)).join('')}<td class="tnum">${r.users}</td></tr>`).join('')}</tbody></table>`;
      if (focus) root.querySelector(`[data-key="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
    }

    root.addEventListener('change', async (e) => {
      const el = e.target;
      if (!el.dataset.module) return;
      $('[data-msg]').hidden = true;
      try { await api('/api/control/access', { method: 'PUT', body: { role: el.dataset.role, module: el.dataset.module, allowed: el.checked } }); } catch (err) { fail(err); }
      load().catch(fail);
    });
    enterWhen(root.firstElementChild, load().catch(fail));
  }
};
