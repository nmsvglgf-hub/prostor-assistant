// Центр управления: роли (добавить, переименовать, закрепить, удалить), галочки «какая роль видит раздел»
// (разработчик видит всё), роли сотрудников, владельцы, журнал; вкладка «Источники данных». Только для владельцев.
import { api, esc, when, say, ask } from '../../core/ui.js';
import { MODULES, OWNER_ONLY, CONTROL_TABS } from '../../core/catalog.js';
import { enterWhen } from '../../core/drops.js';

const ACTIONS = {
  'user.create': 'создан аккаунт', 'user.role': 'новая роль', 'user.block': 'отключён', 'user.unblock': 'включён',
  'user.reset': 'новый пароль', 'user.locked': 'блок за перебор', 'owner.grant': 'стал владельцем', 'owner.revoke': 'больше не владелец',
  'access.grant': 'открыт раздел для роли', 'access.revoke': 'закрыт раздел для роли', 'user.phone': 'сменил телефон',
  'role.create': 'добавлена роль', 'role.rename': 'переименована роль', 'role.pin': 'закреплена роль', 'role.unpin': 'откреплена роль', 'role.delete': 'удалена роль',
  'tour.create': 'создан брокер-тур', 'tour.update': 'изменён брокер-тур', 'tour.cancel': 'отменён брокер-тур', 'tour.reopen': 'возвращён брокер-тур',
  'fixation.work': 'фиксация: в работе', 'fixation.unique': 'фиксация: уникален', 'fixation.not_unique': 'фиксация: не уникален',
  'feed.set': 'ссылка на фид застройщика', 'feed.drop': 'отключён фид застройщика',
  'tour.signup': 'записался на тур', 'tour.wait': 'в листе ожидания тура', 'tour.leave': 'отменил запись на тур', 'tour.attend': 'отмечена явка на туре'
};
// Вкладки центра: сам центр и разделы группы 'control' (источники данных, фиды застройщиков)
const tabs = (current) => `<nav class="seg pa-mb" aria-label="Центр управления">${CONTROL_TABS.map((t) =>
  `<a class="seg__btn" href="/${t.id}"${t.id === current ? ' aria-current="page" aria-pressed="true"' : ''}>${esc(t.title)}</a>`).join('')}</nav>`;

export default {
  id: 'control',
  title: 'Центр управления',
  render: () => `<div class="page-head"><div class="page-head__text"><span class="eyebrow">Управление</span><h1 class="h1">Центр управления</h1>
      <p class="lead">Роли, доступ к разделам, сотрудники и источники данных. Изменения действуют сразу и записываются в журнал.</p></div></div>
    ${tabs('control')}
    <div class="notice pa-mb" data-msg hidden role="status"></div>
    <section class="card card--pad pa-mb"><h2 class="card__title">Роли</h2>
      <p class="field__hint pa-m0 pa-mb-sm">Закреплённую роль нельзя удалить. Удаляется только роль без сотрудников. Новые сотрудники получают роль «Агент».</p>
      <div class="table-scroll" data-roles></div>
      <form class="pa-row pa-mt-sm" data-role-add><input class="input" name="title" maxlength="60" required placeholder="Название новой роли" aria-label="Название новой роли" style="flex:1;min-width:200px"><button class="btn btn--primary" type="submit">Добавить роль</button></form>
    </section>
    <section class="card card--pad pa-mb"><h2 class="card__title">Кто видит разделы</h2><div class="table-scroll" data-matrix></div></section>
    <section class="card card--pad pa-mb"><h2 class="card__title">Сотрудники и уровни допуска</h2><div class="table-scroll" data-users></div></section>
    <section class="card card--pad"><h2 class="card__title">Журнал</h2><div class="table-scroll" data-log></div></section>`,

  mount(root, { me }) {
    const $ = (s) => root.querySelector(s);
    const fail = (err) => say($('[data-msg]'), err);
    const grid = MODULES.filter((m) => !OWNER_ONLY.includes(m.id)); // вкладки центра галочками не раздаются
    // Ключ поля, чтобы после перерисовки вернуть фокус туда же (иначе фокус и навигация с клавиатуры теряются)
    const keyOf = (el) => root.contains(el) && [el.closest('[data-role-id]')?.dataset.roleId, el.closest('tr[data-id]')?.dataset.id,
      el.dataset.roleField, el.dataset.role, el.dataset.module, el.dataset.field, 'roleDelete' in el.dataset ? 'del' : ''].join('|');
    let users = [];

    async function load() {
      const [ctl, list] = await Promise.all([api('/api/control'), api('/api/control/users')]);
      const focus = keyOf(document.activeElement);
      users = list;
      const all = ctl.roles, roles = all.map((r) => r.id), byId = Object.fromEntries(all.map((r) => [r.id, r]));
      const roleTitle = (id) => byId[id]?.title || id;
      const access = all.filter((r) => !r.seesAll).map((r) => r.id);
      const why = (r) => r.seesAll ? 'Видит всё — не удаляется' : r.isDefault ? 'Роль новых сотрудников' : r.pinned ? 'Закреплена' : r.users ? 'Есть сотрудники' : '';
      $('[data-roles]').innerHTML = `<table class="table table--compact"><thead><tr><th>Роль</th><th>Сотрудников</th><th>Закреплена</th><th></th></tr></thead><tbody>
        ${all.map((r) => `<tr data-role-id="${esc(r.id)}"><td><input class="input" data-role-field="title" value="${esc(r.title)}" maxlength="60" aria-label="Название роли ${esc(r.title)}" ${r.seesAll ? 'disabled' : ''}></td>
          <td class="tnum">${r.users}</td>
          <td><input type="checkbox" data-role-field="pinned" aria-label="Закрепить роль ${esc(r.title)}" ${r.pinned ? 'checked' : ''} ${r.seesAll ? 'disabled' : ''}></td>
          <td><button class="btn btn--ghost btn--sm" type="button" data-role-delete ${why(r) ? `disabled title="${esc(why(r))}"` : ''}>Удалить</button></td></tr>`).join('')}</tbody></table>`;
      const cell = (r, m) => byId[r].seesAll
        ? `<td><input type="checkbox" checked disabled aria-label="${esc(roleTitle(r))} видит все разделы"></td>`
        : `<td><input type="checkbox" data-role="${r}" data-module="${m.id}" aria-label="${esc(roleTitle(r))}: ${esc(m.title)}" ${ctl.access[r]?.includes(m.id) ? 'checked' : ''}></td>`;
      $('[data-matrix]').innerHTML = `<table class="table table--compact matrix"><thead><tr><th>Раздел</th>${roles.map((r) => `<th>${esc(roleTitle(r))}</th>`).join('')}</tr></thead><tbody>
        ${grid.map((m) => `<tr><td>${esc(m.title)}${access.every((r) => !ctl.access[r]?.includes(m.id)) ? `<div class="muted">только ${esc(all.filter((r) => r.seesAll).map((r) => r.title).join(', ').toLowerCase())}</div>` : ''}</td>${roles.map((r) => cell(r, m)).join('')}</tr>`).join('')}
        </tbody></table>`;
      $('[data-users]').innerHTML = `<table class="table table--compact"><thead><tr><th>Сотрудник</th><th>Допуск</th><th>Владелец</th><th>Доступ</th><th>Последний вход</th></tr></thead><tbody>
        ${users.map((u) => `<tr data-id="${u.id}"><td><b>${esc(u.name || '—')}</b><div class="muted">${esc(u.email)}</div></td>
          <td><select class="select" data-field="role" aria-label="Допуск: ${esc(u.email)}">${roles.map((r) => `<option value="${r}" ${u.role === r ? 'selected' : ''}>${esc(roleTitle(r))}</option>`).join('')}</select></td>
          <td><input type="checkbox" data-field="isOwner" aria-label="Владелец: ${esc(u.email)}" ${u.isOwner ? 'checked' : ''}></td>
          <td><input type="checkbox" data-field="active" aria-label="Доступ включён: ${esc(u.email)}" ${u.blocked ? '' : 'checked'}></td>
          <td class="muted">${esc(when(u.lastLogin))}</td></tr>`).join('')}</tbody></table>`;
      const name = (id) => { const u = users.find((x) => x.id === id); return u ? u.name || u.email : id || 'сервер'; };
      $('[data-log]').innerHTML = ctl.log.length ? `<table class="table table--compact"><tbody>${ctl.log.map((l) => `<tr><td class="muted">${esc(when(l.at))}</td><td>${esc(name(l.actor))}</td>
        <td>${esc(ACTIONS[l.action] || l.action)}</td><td>${esc(l.action.startsWith('access.') ? MODULES.find((m) => m.id === l.target)?.title || l.target : l.action.startsWith('feed.') ? l.target : l.action.startsWith('role.') || l.action.startsWith('tour.') || l.action.startsWith('fixation.') ? l.detail : name(l.target))}</td>
        <td class="muted">${esc(l.action === 'user.role' || l.action.startsWith('access.') ? roleTitle(l.detail) : '')}</td></tr>`).join('')}</tbody></table>`
        : '<div class="empty" style="margin:0 20px 20px">Пусто</div>';
      if (focus) [...root.querySelectorAll('input,select,button')].find((el) => keyOf(el) === focus)?.focus({ preventScroll: true });
    }

    root.addEventListener('change', async (e) => {
      const el = e.target;
      if (!el.dataset.roleField && !el.dataset.module && !el.dataset.field) return; // поле новой роли и прочее — не сохраняются сами
      $('[data-msg]').hidden = true;
      try {
        if (el.dataset.roleField) {
          const id = el.closest('tr').dataset.roleId;
          await api('/api/control/roles/' + encodeURIComponent(id), { method: 'PATCH', body: el.dataset.roleField === 'title' ? { title: el.value } : { pinned: el.checked } });
        } else if (el.dataset.module) {
          await api('/api/control/access', { method: 'PUT', body: { role: el.dataset.role, module: el.dataset.module, allowed: el.checked } });
        } else if (el.dataset.field) {
          const id = el.closest('tr').dataset.id;
          if (id === me.id && el.dataset.field !== 'role' && !(await ask('Это ваш аккаунт. Точно изменить?', { ok: 'Изменить' }))) { el.checked = !el.checked; return; }
          const body = el.dataset.field === 'role' ? { role: el.value } : el.dataset.field === 'isOwner' ? { isOwner: el.checked } : { blocked: !el.checked };
          await api('/api/control/users/' + encodeURIComponent(id), { method: 'PATCH', body });
          // Свой аккаунт: другая роль, снятый владелец или выключенный доступ меняют меню и права — заново с главной
          if (id === me.id && (el.dataset.field !== 'isOwner' || !el.checked)) return location.assign('/');
        }
      } catch (err) { fail(err); }
      load().catch(fail);
    });
    root.addEventListener('submit', async (e) => {
      if (!e.target.matches('[data-role-add]')) return;
      e.preventDefault();
      $('[data-msg]').hidden = true;
      try { await api('/api/control/roles', { method: 'POST', body: { title: e.target.title.value } }); e.target.reset(); say($('[data-msg]'), 'Роль добавлена. Отметьте ниже, какие разделы она видит.'); } catch (err) { fail(err); }
      load().catch(fail);
    });
    root.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-role-delete]');
      if (!b) return;
      const tr = b.closest('tr'), title = tr.querySelector('[data-role-field="title"]').value;
      if (!(await ask(`Удалить роль «${title}»? Её галочки разделов тоже удалятся.`, { ok: 'Удалить роль', danger: true }))) return;
      $('[data-msg]').hidden = true;
      try { await api('/api/control/roles/' + encodeURIComponent(tr.dataset.roleId), { method: 'DELETE', body: {} }); } catch (err) { fail(err); }
      load().catch(fail);
    });
    // Первый показ — каскадом уже с таблицами (см. enterWhen)
    enterWhen(root.firstElementChild, load().catch(fail));
  }
};
