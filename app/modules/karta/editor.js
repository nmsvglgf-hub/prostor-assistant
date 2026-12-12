// Редактор карточек ЖК (сервер — server/src/modules/karta-edits.js). Грузится последним в page.html.
// Всем: правки поверх выгрузки — it.hot («Выгодно»: оранжевый ценник, кнопка режима), it.edit (тексты для
// shortDesc в app.js и ourDesc в feeds.js), it.tag, it.fee. «Разработчику» — кнопка «Править» в карточке и окно правки.
// Фиды застройщиков (квартиры, цены, фото) здесь не меняются.
(async () => {
  // Окна ассистента вместо браузерных alert / confirm (core/ui.js; скрипт обычный — модуль берём динамически)
  const ui = () => import('/core/ui.js');
  const tell = (t) => ui().then((m) => m.tell(t));
  const res = await fetch('/api/karta/edits', { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!res) return;
  const orig = new Map(); // tag/fee из выгрузки — чтобы пустое поле возвращало исходное
  const put = (it, e) => {
    if (!orig.has(it.i)) orig.set(it.i, { tag: it.tag, fee: it.fee });
    const o = orig.get(it.i);
    it.edit = e; it.hot = !!e.hot; it.tag = e.tag || o.tag; it.fee = e.fee || o.fee;
  };
  const byId = (id) => BYID.get(+id) || BYID.get(String(id));
  for (const [id, e] of Object.entries(res.edits)) { const it = byId(id); if (it) put(it, e); }
  if (Object.keys(res.edits).length) apply(true);
  if (!res.canEdit) return;
  const meta = res.meta || {}; // номер ЖК → { at, by }: для списка правок

  // Исходный текст (без наших правок): с ним сравниваем, чтобы не сохранять неизменённое
  const base = (it) => {
    const d = window.kartaOurDesc ? window.kartaOurDesc({ ...it, edit: null }, null) : { paras: [], adv: [] };
    return { about: shortDesc({ ...it, edit: null }), desc: d.paras.join('\n\n'), adv: d.adv.join('\n'), tag: orig.get(it.i)?.tag ?? it.tag ?? '', fee: orig.get(it.i)?.fee ?? it.fee ?? '' };
  };
  const TAGS = [...new Set(ITEMS.map((x) => x.tag).filter(Boolean).concat(['Эксклюзив', 'Равная комиссия', 'Выгода клиенту']))];
  const dlg = document.createElement('dialog');
  dlg.className = 'ked';
  dlg.innerHTML = '<form method="dialog">'
    + '<div class="ked-h"><div><small>Редактор ЖК</small><h3 id="kedT"></h3></div><button class="x" value="cancel" aria-label="Закрыть">×</button></div>'
    + '<label class="ked-hot"><input type="checkbox" name="hot"><span><b>Выгодно</b><small>Оранжевый ценник на карте и в списке, кнопка «Выгодно»</small></span></label>'
    + '<div class="ked-2"><label>Плашка<input name="tag" list="kedTags" maxlength="40"></label><label>Выгода агента<input name="fee" maxlength="80"></label></div>'
    + '<label>Коротко (в карточке на карте)<textarea name="about" rows="3" maxlength="400"></textarea></label>'
    + '<label>Описание «Об объекте» — абзацы через пустую строку<textarea name="desc" rows="8" maxlength="4000"></textarea></label>'
    + '<label>Особенности проекта — по одной в строке<textarea name="adv" rows="5" maxlength="3000"></textarea></label>'
    + '<p class="ked-note">Поля заполнены текстом из выгрузки. Оставьте как есть — будет обновляться с выгрузкой; очистите — вернётся исходный.</p>'
    + '<p class="ked-err" role="alert" hidden></p>'
    + '<div class="ked-f"><button class="btn" type="button" id="kedReset">Вернуть всё из выгрузки</button><span></span>'
    + '<button class="btn" value="cancel">Отмена</button><button class="btn pri" type="submit" value="save" id="kedSave">Сохранить</button></div>'
    + '<datalist id="kedTags">' + TAGS.map((t) => '<option value="' + esc(t) + '">').join('') + '</datalist></form>';
  document.body.append(dlg);
  const form = dlg.querySelector('form'), err = dlg.querySelector('.ked-err');
  let cur = null;

  const save = async (it, data) => {
    const r = await fetch('/api/karta/edits/' + encodeURIComponent(it.i), { method: 'PUT', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
    if (!r.ok) throw new Error(r.status === 403 ? 'Нет прав на правку. Войдите заново.' : 'Не сохранилось. Проверьте связь и повторите.');
    const { _meta, ...e } = await r.json();
    put(it, e);
    if (Object.keys(e).length) meta[it.i] = _meta; else delete meta[it.i];
    listRefresh();
    apply(true);
    if (selected === it) select(it, false);
    const pg = document.getElementById('page');
    if (pg && !pg.hidden && window.KARTA_PAGE_IT === it && typeof openPage === 'function') openPage(it);
  };
  const open = (it) => {
    cur = it;
    const b = base(it), e = it.edit || {};
    dlg.querySelector('#kedT').textContent = it.n;
    form.hot.checked = !!it.hot;
    for (const k of ['tag', 'fee', 'about', 'desc', 'adv']) form[k].value = e[k] || b[k] || '';
    err.hidden = true;
    dlg.showModal();
  };
  form.onsubmit = async (ev) => {
    if (ev.submitter?.value !== 'save') return;
    ev.preventDefault();
    const b = base(cur), data = { hot: form.hot.checked };
    for (const k of ['tag', 'fee', 'about', 'desc', 'adv']) { const v = form[k].value.trim(); data[k] = v && v !== String(b[k]).trim() ? v : ''; }
    const btn = dlg.querySelector('#kedSave'); btn.disabled = true;
    try { await save(cur, data); dlg.close(); } catch (x) { err.textContent = x.message; err.hidden = false; } finally { btn.disabled = false; }
  };
  dlg.querySelector('#kedReset').onclick = () => {
    const b = base(cur); form.hot.checked = false;
    for (const k of ['tag', 'fee', 'about', 'desc', 'adv']) form[k].value = b[k] || '';
  };

  // Кнопки в карточке: «Выгодно» одним нажатием и «Править». Карточку перерисовывает feeds.js — добавляем после каждой отрисовки.
  const card = document.getElementById('card');
  const addBtns = () => {
    const foot = card.querySelector('.card-foot'), it = selected;
    if (!foot || !it || card.querySelector('.ked-btns')) return;
    foot.insertAdjacentHTML('beforebegin', '<div class="ked-btns"><button class="btn" type="button" data-k="hot" aria-pressed="' + !!it.hot + '">'
      + (it.hot ? '★ Выгодно' : '☆ Отметить «Выгодно»') + '</button><button class="btn" type="button" data-k="edit">✎ Править карточку</button></div>');
    card.querySelector('.ked-btns').onclick = async (ev) => {
      const k = ev.target.closest('button')?.dataset.k; if (!k) return;
      ev.stopPropagation();
      if (k === 'edit') return open(it);
      try { await save(it, { ...(it.edit || {}), hot: !it.hot }); } catch (x) { tell(x.message); }
    };
  };
  new MutationObserver(addBtns).observe(card, { childList: true });
  addBtns();

  // Список правок: кнопка «Правки N» под «Списком» → окно со всеми исправленными ЖК (новые сверху)
  const FL = { hot: 'Выгодно', tag: 'Плашка', fee: 'Выгода агента', about: 'Коротко', desc: 'Описание', adv: 'Особенности' };
  document.getElementById('listBtn').insertAdjacentHTML('afterend', '<button class="fab ked-open" type="button" aria-haspopup="dialog">✎ Правки <b></b></button>');
  const openBtn = document.querySelector('.ked-open');
  const ldlg = document.createElement('dialog');
  ldlg.className = 'ked ked-list';
  ldlg.setAttribute('aria-labelledby', 'kedLT');
  document.body.append(ldlg);
  const when = (t) => (t ? new Date(t).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
  const rows = () => Object.keys(meta).map((id) => [byId(id), meta[id]]).filter(([it]) => it).sort((a, b) => b[1].at - a[1].at);
  function listRefresh() {
    const L = rows();
    openBtn.querySelector('b').textContent = L.length;
    if (!ldlg.open) return;
    ldlg.innerHTML = '<div class="ked-in"><div class="ked-h"><div><small>Редактор ЖК</small><h3 id="kedLT">Правки · ' + L.length + '</h3></div>'
      + '<button class="x" type="button" data-a="close" aria-label="Закрыть">×</button></div>'
      + (L.length ? '<ul class="kl">' + L.map(([it, m]) => '<li data-i="' + esc(it.i) + '"><div class="kl-b">'
        + '<button type="button" class="kl-n" data-a="show">' + esc(it.n) + '</button>'
        + '<div class="kl-f">' + Object.keys(it.edit || {}).map((k) => '<span class="' + (k === 'hot' ? 'badge hot' : 'badge ap') + '">' + esc(FL[k] || k) + '</span>').join('') + '</div>'
        + '<small>' + esc([it.d, when(m.at), m.by].filter(Boolean).join(' · ')) + '</small></div>'
        + '<div class="kl-a"><button class="btn" type="button" data-a="edit">Править</button><button class="btn" type="button" data-a="reset">Сбросить</button></div></li>').join('') + '</ul>'
        : '<p class="ked-note">Правок пока нет. Откройте карточку ЖК и нажмите «Править карточку» или «Отметить „Выгодно“».</p>')
      + '</div>';
  }
  openBtn.onclick = () => { ldlg.showModal(); listRefresh(); };
  ldlg.onclick = async (ev) => {
    if (ev.target === ldlg) return ldlg.close(); // нажатие по затемнению
    const b = ev.target.closest('button[data-a]'); if (!b) return;
    if (b.dataset.a === 'close') return ldlg.close();
    const it = byId(b.closest('li').dataset.i);
    if (b.dataset.a === 'show') {
      ldlg.close();
      const pg = document.getElementById('page');
      if (pg && !pg.hidden && typeof closePage === 'function') closePage();
      select(it, true);
    } else if (b.dataset.a === 'edit') { ldlg.close(); open(it); }
    else if (await (await ui()).ask('Вернуть «' + it.n + '» к данным выгрузки? Пометка «Выгодно» и наши тексты будут удалены.', { ok: 'Вернуть', danger: true })) {
      try { await save(it, {}); } catch (x) { tell(x.message); }
    }
  };
  listRefresh();
})();
