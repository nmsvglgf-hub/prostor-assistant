// Брокер-туры: план туров с записью на сервере. АУП, консультант и разработчик создают, правят и отменяют туры,
// видят телефоны записавшихся и отмечают явку. Остальные записываются сами: одна запись на сотрудника, при нехватке
// мест — лист ожидания, из которого сервер сам поднимает следующего. Старый план в Google-таблице — только для чтения.
import { api, esc, say, busy, mskDate } from '../../core/ui.js';
import { enterWhen } from '../../core/drops.js';

const SHEET = 'https://docs.google.com/spreadsheets/d/1L9WhfNccurYFQLSk2pkwr8vkIKsmjNGZ-HaJ8LFbrkY/edit#gid=1095435533';
const SHEET_CSV = 'https://docs.google.com/spreadsheets/d/1L9WhfNccurYFQLSk2pkwr8vkIKsmjNGZ-HaJ8LFbrkY/export?format=csv&gid=1095435533';

// CSV из Google-таблицы: поля в кавычках могут содержать запятые и переносы строк
function csv(s) {
  const rows = [[]];
  let f = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c !== '"') f += c; else if (s[i + 1] === '"') { f += '"'; i++; } else q = false; }
    else if (c === '"') q = true;
    else if (c === ',') { rows.at(-1).push(f); f = ''; }
    else if (c === '\n') { rows.at(-1).push(f); f = ''; rows.push([]); }
    else if (c !== '\r') f += c;
  }
  rows.at(-1).push(f);
  return rows;
}

// Строки плана (Дата, Время, Статус, ЖК, Застройщик, Лимит, Контакт организатора, Сопровождающий) → туры для /api/tours/import.
// Строки без даты (идеи на будущее) пропускаем. Опечатка в годе («0202») — берём год предыдущей строки: план идёт по порядку.
const fromSheet = (text) => { let year = ''; return csv(text).flatMap(([date, time = '', status = '', project = '', developer = '', seats = '', contact = '', responsible = '']) => {
  const d = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(date.trim());
  if (!d) return [];
  if (/^20\d\d$/.test(d[3])) year = d[3]; else if (year) d[3] = year; else return [];
  const t = /(\d{1,2}):(\d\d)/.exec(time);
  const notes = [time.trim() && t && time.trim() !== t[0] ? 'Время: ' + time.trim() : '', contact.trim() && 'Организатор: ' + contact.trim()].filter(Boolean).join('\n');
  return [{ date: `${d[3]}-${d[2].padStart(2, '0')}-${d[1].padStart(2, '0')}`, time: t ? `${t[1].padStart(2, '0')}:${t[2]}` : '', project, developer, responsible, notes,
    seats: parseInt(seats, 10) || 0, status: /отмен/i.test(status) ? 'cancelled' : 'open' }];
}); };
const WEEKDAY = (d) => new Date(d + 'T12:00:00+03:00').toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow', weekday: 'short' });
const phone = (p) => p && p.length === 11 ? `+7 ${p.slice(1, 4)} ${p.slice(4, 7)}-${p.slice(7, 9)}-${p.slice(9)}` : p ? '+' + p : '—';
const plural = (n, one, few, many) => { const a = n % 100, b = n % 10; return a > 10 && a < 20 ? many : b === 1 ? one : b >= 2 && b <= 4 ? few : many; };

function seats(t) {
  const taken = t.going.length, pct = Math.min(100, (taken / t.seats) * 100);
  const state = t.free === 0 ? 'full' : t.free <= Math.max(2, Math.round(t.seats * 0.2)) ? 'low' : 'ok';
  return `<span class="seats seats--${state}"><span class="seats__txt">${t.free ? `<b class="tnum">${t.free}</b> ${plural(t.free, 'место свободно', 'места свободно', 'мест свободно')}` : '<b>Мест нет</b>'}<em class="tnum"> · ${taken} из ${t.seats}</em>${t.waiting.length ? `<em> · в ожидании ${t.waiting.length}</em>` : ''}</span>
    <span class="seats__bar" aria-hidden="true"><i style="width:${pct}%"></i></span></span>`;
}

const form = (t = {}) => `<form class="card card--pad stack" data-form="${esc(t.id || '')}" style="margin-bottom:16px">
  <h2 class="card__title">${t.id ? 'Изменить тур' : 'Новый брокер-тур'}</h2>
  <div class="cols" style="margin:0">
    <label class="field"><span class="field__label">Дата</span><input class="input" type="date" name="date" required value="${esc(t.date || '')}"></label>
    <label class="field"><span class="field__label">Время сбора</span><input class="input" type="time" name="time" value="${esc(t.time || '')}"></label>
    <label class="field"><span class="field__label">Мест для агентов</span><input class="input" type="number" name="seats" min="1" max="500" required value="${esc(t.seats || '')}"></label>
  </div>
  <label class="field"><span class="field__label">Жилой комплекс</span><input class="input" name="project" maxlength="200" required value="${esc(t.project || '')}" placeholder="Несколько — через « + »"></label>
  <div class="cols" style="margin:0">
    <label class="field"><span class="field__label">Застройщик</span><input class="input" name="developer" maxlength="120" value="${esc(t.developer || '')}"></label>
    <label class="field"><span class="field__label">Ответственный от «Простора»</span><input class="input" name="responsible" maxlength="120" value="${esc(t.responsible || '')}"></label>
  </div>
  <label class="field"><span class="field__label">Адрес сбора</span><input class="input" name="address" maxlength="300" value="${esc(t.address || '')}"></label>
  <label class="field"><span class="field__label">Подробности</span><textarea class="input" name="notes" maxlength="2000" rows="3">${esc(t.notes || '')}</textarea></label>
  <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn--primary" type="submit">${t.id ? 'Сохранить' : 'Создать тур'}</button><button class="btn btn--ghost" type="button" data-close>Отмена</button></div>
</form>`;

function people(t, boss, today) {
  if (!boss) {
    const names = [...t.going, ...t.waiting].map((p, i) => `${esc(p.name)}${p.mine ? ' (вы)' : ''}${i >= t.going.length ? ' — ожидание' : ''}`);
    return names.length ? `<p class="muted" style="margin:8px 0 0">Едут: ${names.join(', ')}</p>` : '';
  }
  if (!t.going.length && !t.waiting.length) return '<p class="muted" style="margin:8px 0 0">Пока никто не записался.</p>';
  const mark = t.date <= today;
  const row = (p, wait) => `<tr data-user="${esc(p.id)}"><td>${esc(p.name)}${wait ? ' <span class="badge badge--mo">ожидание</span>' : ''}</td><td class="tnum">${esc(phone(p.phone))}</td>
    <td>${!wait && mark ? `<select class="select" data-attend aria-label="Явка: ${esc(p.name)}">
      ${[['', 'не отмечено'], ['1', 'был'], ['0', 'не приехал']].map(([v, l]) => `<option value="${v}" ${String(p.attended === null ? '' : +p.attended) === v ? 'selected' : ''}>${l}</option>`).join('')}</select>` : ''}</td></tr>`;
  return `<div class="table-scroll" style="margin:12px 0 0"><table class="table table--compact"><thead><tr><th>Агент</th><th>Телефон</th><th>${mark ? 'Явка' : ''}</th></tr></thead><tbody>
    ${t.going.map((p) => row(p, false)).join('')}${t.waiting.map((p) => row(p, true)).join('')}</tbody></table></div>`;
}

function card(t, boss, today) {
  const past = t.date < today, cancelled = t.status === 'cancelled';
  const action = cancelled || past ? ''
    : t.mine ? `<button class="btn btn--ghost" type="button" data-leave>${t.mine === 'wait' ? 'Выйти из листа ожидания' : 'Отменить запись'}</button>`
    : `<button class="btn btn--primary" type="button" data-signup>${t.free ? 'Записаться' : 'Встать в лист ожидания'}</button>`;
  const mine = t.mine === 'going' ? '<span class="badge badge--ok">Вы едете</span>' : t.mine === 'wait' ? '<span class="badge badge--mo">Вы в листе ожидания</span>' : '';
  return `<article class="card card--pad" data-id="${esc(t.id)}" style="margin-bottom:12px${cancelled ? ';opacity:.6' : ''}">
    <div style="display:flex;gap:16px;align-items:flex-start;flex-wrap:wrap">
      <div style="min-width:72px"><b class="tnum" style="font-size:20px">${esc(mskDate(t.date))}</b><div class="muted">${esc(WEEKDAY(t.date))}${t.time ? ', ' + esc(t.time) : ''}</div></div>
      <div style="flex:1;min-width:220px">
        <h2 class="card__title" style="margin:0 0 4px">${esc(t.project)}</h2>
        <div class="muted">${[t.developer, t.address].filter(Boolean).map(esc).join(' · ')}</div>
        ${t.responsible ? `<div class="muted">Ответственный: ${esc(t.responsible)}</div>` : ''}
        ${t.notes ? `<p style="margin:8px 0 0;white-space:pre-line">${esc(t.notes)}</p>` : ''}
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">${cancelled ? '<span class="badge badge--bad">Отменён</span>' : ''}${mine}</div>
      </div>
      <div style="min-width:220px;display:flex;flex-direction:column;gap:10px;align-items:flex-start">${seats(t)}${action}</div>
    </div>
    ${people(t, boss, today)}
    ${boss ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px"><button class="btn btn--ghost btn--sm" type="button" data-edit>Изменить</button>
      <button class="btn btn--ghost btn--sm" type="button" data-status="${cancelled ? 'open' : 'cancelled'}">${cancelled ? 'Вернуть тур' : 'Отменить тур'}</button>
      ${t.createdBy ? `<span class="muted" style="align-self:center">Создал: ${esc(t.createdBy)}</span>` : ''}</div>` : ''}
  </article>`;
}

export default {
  id: 'tours',
  title: 'Брокер-туры',
  render: () => `<div class="page-head"><div class="page-head__text"><span class="eyebrow">Брокер-туры</span><h1 class="h1">План брокер-туров</h1>
      <p class="lead" data-lead>Выберите тур и запишитесь — видно, сколько мест осталось. Мест нет — встанете в лист ожидания и поедете, если кто-то откажется.</p></div></div>
    <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center;margin-bottom:16px">
      <nav class="seg" aria-label="Какие туры показать"><button class="seg__btn" type="button" data-tab="upcoming" aria-pressed="true">Предстоящие</button><button class="seg__btn" type="button" data-tab="past" aria-pressed="false">Прошедшие</button></nav>
      <button class="btn btn--primary" type="button" data-create hidden>Создать тур</button>
      <button class="btn btn--ghost" type="button" data-import hidden>Перенести из Google-таблицы</button>
      <a class="muted" href="${SHEET}" target="_blank" rel="noopener">Старый план в Google-таблице (только чтение)</a>
    </div>
    <div class="notice" data-msg hidden role="status" style="margin-bottom:16px"></div>
    <div data-editor></div>
    <div data-list></div>`,

  mount(root) {
    const $ = (s) => root.querySelector(s);
    const msg = (m) => say($('[data-msg]'), m);
    let data = { tours: [], today: '', canManage: false }, tab = 'upcoming';

    function draw() {
      const { tours, today, canManage } = data;
      $('[data-create]').hidden = $('[data-import]').hidden = !canManage;
      if (canManage) $('[data-lead]').textContent = 'Создайте тур — агенты увидят его и запишутся сами. Здесь же телефоны записавшихся и отметка явки.';
      root.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tab === tab));
      const list = tab === 'past' ? tours.filter((t) => t.date < today).reverse() : tours.filter((t) => t.date >= today);
      $('[data-list]').innerHTML = list.length ? list.map((t) => card(t, canManage, today)).join('')
        : `<div class="empty">${tab === 'past' ? 'Прошедших туров пока нет.' : canManage ? 'Предстоящих туров нет — создайте первый.' : 'Предстоящих туров пока нет.'}</div>`;
    }
    const load = async () => { data = await api('/api/tours'); draw(); };
    const fail = (e) => msg(e);
    const tourOf = (el) => data.tours.find((t) => t.id === el.closest('[data-id]')?.dataset.id);

    root.addEventListener('click', async (e) => {
      const el = e.target.closest('button');
      if (!el) return;
      $('[data-msg]').hidden = true;
      if (el.dataset.tab) { tab = el.dataset.tab; return draw(); }
      if (el.matches('[data-create]')) { $('[data-editor]').innerHTML = form(); return $('[data-editor] input').focus(); }
      if (el.matches('[data-close]')) { $('[data-editor]').innerHTML = ''; return; }
      if (el.matches('[data-import]')) {
        try {
          await busy(el, async () => {
            const r = await fetch(SHEET_CSV);
            if (!r.ok) throw new Error('sheet_' + r.status);
            const { added, skipped } = await api('/api/tours/import', { method: 'POST', body: { tours: fromSheet(await r.text()) } });
            msg(`Перенесено туров: ${added}.${skipped ? ` Пропущено ${skipped} — уже есть или без даты и мест.` : ''}`);
          });
        } catch (err) { fail(err); }
        return load().catch(fail);
      }
      const t = tourOf(el);
      if (!t) return;
      if (el.matches('[data-edit]')) { $('[data-editor]').innerHTML = form(t); $('[data-editor]').scrollIntoView({ behavior: 'smooth', block: 'start' }); return $('[data-editor] input').focus(); }
      try {
        await busy(el, async () => {
          if (el.matches('[data-signup]')) {
            const { status } = await api(`/api/tours/${encodeURIComponent(t.id)}/signup`, { method: 'POST', body: {} });
            msg(status === 'going' ? `Вы записаны: ${t.project}, ${mskDate(t.date)}.` : `Мест нет — вы в листе ожидания: ${t.project}. Если кто-то откажется, поедете вы.`);
          } else if (el.matches('[data-leave]')) {
            if (!confirm(`Отменить запись на тур «${t.project}»?`)) return;
            await api(`/api/tours/${encodeURIComponent(t.id)}/signup`, { method: 'DELETE', body: {} });
            msg('Запись отменена.');
          } else if (el.dataset.status) {
            const off = el.dataset.status === 'cancelled';
            if (off && !confirm(`Отменить тур «${t.project}» ${mskDate(t.date)}? Записавшиеся увидят, что он отменён.`)) return;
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
      body.seats = Number(body.seats);
      const id = f.dataset.form;
      try {
        await busy(f.querySelector('[type=submit]'), () => id
          ? api(`/api/tours/${encodeURIComponent(id)}`, { method: 'PATCH', body })
          : api('/api/tours', { method: 'POST', body }));
        $('[data-editor]').innerHTML = '';
        msg(id ? 'Тур сохранён.' : `Тур создан: ${body.project}. Агенты уже видят его в плане.`);
      } catch (err) { fail(err); }
      load().catch(fail);
    });

    enterWhen(root.firstElementChild, load().catch(fail));
  }
};
