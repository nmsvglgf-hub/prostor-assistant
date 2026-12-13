// Консоль разработчика: активность сотрудников, клики по модулям, последний вход, регистрация списком, новый пароль.
import { api, esc, errText, when, mskTime, mskDate, generatePassword, showPassword, notice, busy, ask, tell } from '../../core/ui.js';
import { MODULES } from '../../core/catalog.js';
import { icon } from '../../core/icons.js';
import { enterWhen, enter, appear, leave } from '../../core/drops.js';

// Разделы, убранные из ассистента, остаются в истории активности — подписываем их понятно
const title = (id) => MODULES.find((m) => m.id === id)?.title || `Удалённый раздел (${id})`;
const tile = (ic, label, value, sub = '', viz = '') =>
  `<div class="ig__tile"><span class="ig__label">${icon(ic, 14)}${esc(label)}</span><b class="ig__value tnum">${esc(value)}</b>${sub ? `<span class="ig__sub">${esc(sub)}</span>` : ''}${viz}</div>`;
const rows = (list) => `<div class="ig__viz"><ul class="ig-rows">${list.map(([name, v, max]) =>
  `<li title="${esc(name)}: ${v}"><span class="ig-rows__name">${esc(name)}</span><span class="ig-rows__bar"><i style="width:${max ? (v / max) * 100 : 0}%"></i></span><span class="ig-rows__val tnum">${v}</span></li>`).join('')}</ul></div>`;

export default {
  id: 'dev-console',
  title: 'Консоль разработчика',
  render: () => `<div class="page-head">
      <div class="page-head__text"><span class="eyebrow">Разработчик</span><h1 class="h1">Консоль разработчика</h1>
        <p class="lead">Кто пользуется ассистентом, какие разделы открывают и на что нажимают. Здесь же — регистрация сотрудников и новые пароли.</p></div>
      <div class="pa-row">
        <span class="field__hint" data-updated aria-live="polite"></span>
        <button class="btn btn--ghost btn--sm" type="button" data-refresh>Обновить</button>
        <div class="seg" role="group" aria-label="Период">${[7, 30, 90].map((d) => `<button class="seg__btn" type="button" data-days="${d}" aria-pressed="${d === 30}">${d} дней</button>`).join('')}</div>
      </div>
    </div>
    <section class="ig" aria-label="Сводка" data-kpis></section>
    <div class="cols">
      <section class="card card--pad"><h2 class="card__title">Разделы</h2><div class="table-scroll" data-modules></div></section>
      <section class="card card--pad"><h2 class="card__title">Активность по дням</h2><div data-daily></div></section>
    </div>
    <section class="card card--pad pa-mb"><h2 class="card__title">Сотрудники</h2><div class="table-scroll" data-users></div></section>
    <section class="card card--pad pa-mb" data-detail hidden></section>
    <section class="card card--pad pa-mb">
      <h2 class="card__title">Новый сотрудник</h2>
      <form class="stack" data-add autocomplete="off">
        <div class="cols pa-m0">
          <label class="field"><span class="field__label">Корпоративная почта</span><input class="input" name="email" type="email" required></label>
          <label class="field"><span class="field__label">Имя и фамилия</span><input class="input" name="name"></label>
          <label class="field"><span class="field__label">Уровень допуска</span><select class="select" name="role" data-roles></select></label>
        </div>
        <label class="field"><span class="field__label">Пароль</span>
          <div class="pa-row"><input class="input" name="password" type="password" autocomplete="new-password" minlength="10" placeholder="Пусто — система придумает сама" data-pass>
          <button class="btn btn--ghost" type="button" data-gen>Сгенерировать</button></div></label>
        <label class="pa-row"><input type="checkbox" name="sendMail" checked> Отправить логин и пароль на почту</label>
        <div><button class="btn btn--primary" type="submit">Добавить</button></div>
        <div class="stack" data-add-out></div>
      </form>
    </section>
    <section class="card card--pad">
      <h2 class="card__title">Регистрация списком</h2>
      <div class="stack">
        <p class="field__hint">Строка — один сотрудник: <code>почта; имя; роль</code>. Роль — её название из центра управления, например «агент» или «АУП» (по умолчанию агент). Пароль каждому уйдёт на почту. Роль «Разработчик» и владельца выдаёт только центр управления.</p>
        <textarea class="textarea" data-lines aria-label="Список сотрудников" placeholder="ivanov@naprostore.ru; Иван Иванов; агент"></textarea>
        <div><button class="btn btn--primary" type="button" data-bulk>Зарегистрировать</button></div>
        <div class="stack" data-bulk-out></div>
      </div>
    </section>`,

  mount(root, { me } = {}) {
    let days = 30;
    const $ = (s) => root.querySelector(s);
    // Роли — из базы (центр управления); «Разработчик» в списке, только если его может выдать этот сотрудник
    $('[data-roles]').innerHTML = (me?.roles || []).filter((r) => !r.ownerGrants || me.isOwner).map((r) => `<option value="${esc(r.id)}">${esc(r.title)}</option>`).join('');

    async function load() {
      const [users, s] = await Promise.all([api('/api/dev/users'), api('/api/dev/stats?days=' + days)]);
      $('[data-updated]').textContent = `Обновлено в ${mskTime(s.now)} МСК`;
      const byUser = Object.fromEntries(s.users.map((u) => [u.id, u]));
      const total = s.modules.reduce((a, m) => a + m.opens + m.clicks, 0);
      const top = s.modules.slice(0, 5);
      const topMax = Math.max(0, ...top.map((m) => m.opens + m.clicks));
      $('[data-kpis]').innerHTML =
        tile('users', 'Сотрудников', users.length, `${users.filter((u) => u.isOwner).length} владельцев · ${users.filter((u) => u.blocked).length} отключено`) +
        tile('activity', 'В сети сейчас', s.active, 'действовали за 15 минут') +
        tile('click', 'Действий за период', total, `${s.users.length} активных за ${days} дн.`) +
        tile('stats', 'Популярные разделы', '', '', top.length ? rows(top.map((m) => [title(m.module), m.opens + m.clicks, topMax])) : '<span class="ig__sub">Пока нет действий</span>');

      $('[data-modules]').innerHTML = s.modules.length ? `<table class="table table--compact"><thead><tr><th>Раздел</th><th class="num">Открытий</th><th class="num">Кликов</th><th class="num">Людей</th></tr></thead><tbody>
        ${s.modules.map((m) => `<tr><td>${esc(title(m.module))}</td><td class="num tnum">${m.opens}</td><td class="num tnum">${m.clicks}</td><td class="num tnum">${m.users}</td></tr>`).join('')}
        </tbody></table>` : '<div class="empty" style="margin:0 20px 20px">За период действий нет.</div>';

      const maxD = Math.max(0, ...s.daily.map((d) => d.events));
      $('[data-daily]').innerHTML = s.daily.length
        ? `<div class="daybars">${s.daily.map((d) => `<i title="${esc(mskDate(d.day))}: ${d.events} действий, ${d.users} чел." style="height:${Math.round((d.events / maxD) * 100)}%"></i>`).join('')}</div>
           <p class="field__hint">${esc(mskDate(s.daily[0].day))} — ${esc(mskDate(s.daily.at(-1).day))}, дни по Москве</p>`
        : '<div class="empty">Нет данных.</div>';

      // Сводка обновляется раз в минуту — фокус клавиатуры остаётся на той же кнопке
      const f = document.activeElement, fKey = $('[data-users]').contains(f) && (f.dataset.detailId ? 'd' + f.dataset.detailId : f.dataset.reset ? 'r' + f.dataset.reset : '');
      $('[data-users]').innerHTML = `<table class="table table--compact"><thead><tr><th>Сотрудник</th><th>Допуск</th><th>Последний вход</th><th>Последнее действие</th><th class="num">Открытий</th><th class="num">Кликов</th><th>Статус</th><th></th></tr></thead><tbody>
        ${users.map((u) => {
          const a = byUser[u.id] || { opens: 0, clicks: 0 };
          const status = u.blocked ? '<span class="badge badge--bad">отключён</span>' : u.locked ? '<span class="badge badge--bad">блок за перебор</span>' : '<span class="badge badge--ok">активен</span>';
          return `<tr><td><b>${esc(u.name || '—')}</b><div class="muted">${esc(u.email)}</div></td>
            <td>${esc(u.roleTitle)}${u.isOwner ? '<div class="muted">владелец</div>' : ''}</td><td>${esc(when(u.lastLogin))}</td><td>${esc(when(a.lastAction || u.lastSeen))}</td>
            <td class="num tnum">${a.opens}</td><td class="num tnum">${a.clicks}</td><td>${status}</td>
            <td><div class="pa-row"><button class="btn btn--ghost btn--sm" type="button" data-detail-id="${u.id}">Активность</button>
            <button class="btn btn--ghost btn--sm" type="button" data-reset="${u.id}" data-email="${esc(u.email)}">Новый пароль</button></div></td></tr>`;
        }).join('')}</tbody></table>`;
      if (fKey) $(fKey[0] === 'd' ? `[data-detail-id="${CSS.escape(fKey.slice(1))}"]` : `[data-reset="${CSS.escape(fKey.slice(1))}"]`)?.focus({ preventScroll: true });
    }

    async function detail(id) {
      const d = await api('/api/dev/users/' + encodeURIComponent(id));
      const box = $('[data-detail]');
      const list = (head, items, empty) => `<div><h3 class="field__label pa-m0 pa-mb-sm">${head}</h3>${items.length ? `<table class="table table--compact"><tbody>${items.join('')}</tbody></table>` : `<div class="empty">${empty}</div>`}</div>`;
      const opening = box.hidden;
      appear(box);
      box.innerHTML = `<div class="pa-row pa-row--wide pa-row--split"><h2 class="card__title">${esc(d.user.name || d.user.email)}</h2><button class="btn btn--ghost btn--sm" type="button" data-close>Закрыть</button></div>
        <div class="cols pa-m0">
          ${list('По разделам', d.modules.map((m) => `<tr><td>${esc(title(m.module))}</td><td class="num tnum">${m.opens} откр.</td><td class="num tnum">${m.clicks} кл.</td><td class="muted">${esc(when(m.lastAction))}</td></tr>`), 'Нет действий')}
          ${list('Частые клики', d.top.map((t) => `<tr><td class="muted">${esc(title(t.module))}</td><td>${esc(t.label)}</td><td class="num tnum">${t.n}</td></tr>`), 'Нет кликов')}
          ${list('Последние действия', d.recent.slice(0, 15).map((r) => `<tr><td class="muted">${esc(when(r.at))}</td><td>${esc(title(r.module))}</td><td>${r.action === 'open' ? 'открыл раздел' : esc(r.label)}</td></tr>`), 'Пусто')}
        </div>`;
      if (opening) enter(box);
      box.querySelector('[data-close]').onclick = () => { leave(box, { to: { translate: '0 8px' } }); $(`[data-detail-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true }); };
      box.querySelector('[data-close]').focus({ preventScroll: true });
      box.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    }

    // Ошибка обновления — плашкой над сводкой, а не тихий сбой в консоли браузера
    const reload = () => load().catch((err) => ($('[data-updated]').textContent = errText(err)));
    root.addEventListener('click', async (e) => {
      const t = e.target.closest('button');
      if (!t || !root.contains(t)) return;
      if (t.hasAttribute('data-refresh')) reload();
      else if (t.hasAttribute('data-gen')) { $('[data-pass]').value = generatePassword(); showPassword($('[data-pass]'), true); }
      else if (t.dataset.days) {
        days = +t.dataset.days;
        root.querySelectorAll('[data-days]').forEach((b) => b.setAttribute('aria-pressed', b === t));
        reload();
      } else if (t.dataset.detailId) detail(t.dataset.detailId).catch((err) => tell(errText(err)));
      else if (t.dataset.reset) {
        if (!(await ask(`Выслать новый пароль на ${t.dataset.email}? Старый перестанет работать, блокировка за перебор снимется.`, { ok: 'Выслать пароль' }))) return;
        await busy(t, () => api(`/api/dev/users/${encodeURIComponent(t.dataset.reset)}/reset`, { method: 'POST', body: {} }).then(() => { tell(`Новый пароль отправлен на ${t.dataset.email}.`); reload(); }, (err) => tell(errText(err))));
      } else if (t.hasAttribute('data-bulk')) {
        const out = $('[data-bulk-out]');
        await busy(t, async () => {
          try {
            const { job, total } = await api('/api/dev/users/bulk', { method: 'POST', body: { lines: $('[data-lines]').value } });
            $('[data-lines]').value = '';
            // Аккаунты создаются в фоне: можно уйти со страницы, регистрация продолжится на сервере
            while (alive) {
              const j = await api('/api/dev/bulk/' + job);
              const ok = j.results.filter((r) => r.ok).length;
              out.innerHTML = notice(j.done ? `Готово. Создано: ${ok} из ${total}.` : `Идёт регистрация: ${j.results.length} из ${total}… Можно уйти со страницы — она продолжится.`) +
                j.results.filter((r) => !r.ok).map((r) => notice(`${r.email || '(пусто)'}: ${errText({ code: r.error })}`, true)).join('');
              if (j.done) break;
              await new Promise((r) => setTimeout(r, 2000));
            }
            if (alive) reload();
          } catch (err) { out.innerHTML = notice(errText(err), true); }
        });
      }
    });
    // busy: двойной клик не отправит вторую заявку — её ответ «уже есть» затёр бы единственный показ пароля
    $('[data-add]').onsubmit = (e) => { e.preventDefault(); busy(e.target.querySelector('[type=submit]'), () => addUser(e.target)); };
    const addUser = async (f) => {
      const b = Object.fromEntries(new FormData(f));
      const out = $('[data-add-out]');
      try {
        const r = await api('/api/dev/users', { method: 'POST', body: { ...b, sendMail: !!b.sendMail } });
        const pass = b.password || r.password;
        out.innerHTML = notice(`Сотрудник ${b.email} добавлен.${b.sendMail ? ' Логин и пароль ушли на почту.' : ''}`) +
          (pass && !b.sendMail ? `<div class="notice">Пароль для передачи: <b class="tnum">${esc(pass)}</b> — больше он нигде не показывается.</div>` : '');
        f.reset();
        reload();
      } catch (err) { out.innerHTML = notice(errText(err), true); }
    };

    let alive = true; // опрос фоновой регистрации останавливается при уходе с раздела
    // Сводка обновляется сама раз в минуту, пока вкладка открыта
    const timer = setInterval(() => document.visibilityState === 'visible' && load().catch(() => {}), 60000);
    // Первый показ — каскадом уже с цифрами и таблицами
    enterWhen(root.firstElementChild, load().catch((err) => ($('[data-kpis]').innerHTML = notice(errText(err), true))));
    return () => { clearInterval(timer); alive = false; }; // оболочка зовёт при уходе с раздела
  }
};
