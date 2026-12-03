// Центр управления: галочки «какая роль видит раздел» (разработчик видит всё), роли сотрудников,
// владельцы, журнал. Только для владельцев.
import { api, esc, errText, when } from '../../core/ui.js';
import { MODULES, ROLES, ROLE_IDS, ACCESS_ROLES, roleTitle } from '../../core/catalog.js';

const ACTIONS = {
  'user.create': 'создан аккаунт', 'user.role': 'новая роль', 'user.block': 'отключён', 'user.unblock': 'включён',
  'user.reset': 'новый пароль', 'user.locked': 'блок за перебор', 'owner.grant': 'стал владельцем', 'owner.revoke': 'больше не владелец',
  'access.grant': 'открыт раздел для роли', 'access.revoke': 'закрыт раздел для роли', 'user.phone': 'сменил телефон'
};

export default {
  id: 'control',
  title: 'Центр управления',
  render: () => `<div class="page-head"><div class="page-head__text"><span class="eyebrow">Управление</span><h1 class="h1">Центр управления</h1>
      <p class="lead">Отметьте, какая роль видит какой раздел. ${esc(ROLE_IDS.filter((r) => ROLES[r].seesAll).map(roleTitle).join(', '))} видит все разделы всегда. Изменения действуют сразу и записываются в журнал.</p></div></div>
    <div class="notice notice--warn" data-msg hidden role="alert" style="margin-bottom:16px"></div>
    <section class="card card--pad" style="margin-bottom:16px"><h2 class="card__title">Кто видит разделы</h2><div class="table-scroll" data-matrix></div></section>
    <section class="card card--pad" style="margin-bottom:16px"><h2 class="card__title">Сотрудники и уровни допуска</h2><div class="table-scroll" data-users></div></section>
    <section class="card card--pad"><h2 class="card__title">Журнал</h2><div class="table-scroll" data-log></div></section>`,

  mount(root, { me }) {
    const $ = (s) => root.querySelector(s);
    const fail = (err) => { $('[data-msg]').hidden = false; $('[data-msg]').textContent = errText(err); };
    let users = [];

    async function load() {
      const [ctl, list] = await Promise.all([api('/api/control'), api('/api/dev/users')]);
      users = list;
      const roles = ROLE_IDS;
      const cell = (r, m) => ROLES[r].seesAll
        ? `<td><input type="checkbox" checked disabled aria-label="${esc(roleTitle(r))} видит все разделы"></td>`
        : `<td><input type="checkbox" data-role="${r}" data-module="${m.id}" aria-label="${esc(roleTitle(r))}: ${esc(m.title)}" ${ctl.access[r].includes(m.id) ? 'checked' : ''}></td>`;
      $('[data-matrix]').innerHTML = `<table class="table table--compact matrix"><thead><tr><th>Раздел</th>${roles.map((r) => `<th>${esc(roleTitle(r))}</th>`).join('')}</tr></thead><tbody>
        ${MODULES.map((m) => `<tr><td>${esc(m.title)}${ACCESS_ROLES.every((r) => !ctl.access[r].includes(m.id)) ? `<div class="muted">только ${esc(roles.filter((r) => ROLES[r].seesAll).map(roleTitle).join(', ').toLowerCase())}</div>` : ''}</td>${roles.map((r) => cell(r, m)).join('')}</tr>`).join('')}
        </tbody></table>`;
      $('[data-users]').innerHTML = `<table class="table table--compact"><thead><tr><th>Сотрудник</th><th>Допуск</th><th>Владелец</th><th>Доступ</th><th>Последний вход</th></tr></thead><tbody>
        ${users.map((u) => `<tr data-id="${u.id}"><td><b>${esc(u.name || '—')}</b><div class="muted">${esc(u.email)}</div></td>
          <td><select class="select" data-field="role" aria-label="Допуск: ${esc(u.email)}">${roles.map((r) => `<option value="${r}" ${u.role === r ? 'selected' : ''}>${esc(roleTitle(r))}</option>`).join('')}</select></td>
          <td><input type="checkbox" data-field="isOwner" aria-label="Владелец: ${esc(u.email)}" ${u.isOwner ? 'checked' : ''}></td>
          <td><input type="checkbox" data-field="active" aria-label="Доступ включён: ${esc(u.email)}" ${u.blocked ? '' : 'checked'}></td>
          <td class="muted">${esc(when(u.lastLogin))}</td></tr>`).join('')}</tbody></table>`;
      const name = (id) => { const u = users.find((x) => x.id === id); return u ? u.name || u.email : id || 'сервер'; };
      $('[data-log]').innerHTML = ctl.log.length ? `<table class="table table--compact"><tbody>${ctl.log.map((l) => `<tr><td class="muted">${esc(when(l.at))}</td><td>${esc(name(l.actor))}</td>
        <td>${esc(ACTIONS[l.action] || l.action)}</td><td>${esc(l.action.startsWith('access.') ? MODULES.find((m) => m.id === l.target)?.title || l.target : name(l.target))}</td>
        <td class="muted">${esc(l.action === 'user.role' || l.action.startsWith('access.') ? roleTitle(l.detail) : '')}</td></tr>`).join('')}</tbody></table>`
        : '<div class="empty" style="margin:0 20px 20px">Пусто</div>';
    }

    root.addEventListener('change', async (e) => {
      const el = e.target;
      $('[data-msg]').hidden = true;
      try {
        if (el.dataset.module) {
          await api('/api/control/access', { method: 'PUT', body: { role: el.dataset.role, module: el.dataset.module, allowed: el.checked } });
        } else if (el.dataset.field) {
          const id = el.closest('tr').dataset.id;
          if (id === me.id && el.dataset.field !== 'role' && !confirm('Это ваш аккаунт. Точно изменить?')) { el.checked = !el.checked; return; }
          const body = el.dataset.field === 'role' ? { role: el.value } : el.dataset.field === 'isOwner' ? { isOwner: el.checked } : { blocked: !el.checked };
          await api('/api/control/users/' + encodeURIComponent(id), { method: 'PATCH', body });
        }
      } catch (err) { fail(err); }
      load().catch(fail);
    });
    load().catch(fail);
  }
};
