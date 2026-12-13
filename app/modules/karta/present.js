/* Презентация для клиента из лотов «Карты ЖК» (классический скрипт).
 * Общая часть — вёрстка подборки в стиле «Простор» (KartaPresent.docHtml): её показывает страница по ссылке share.html
 * и из неё же собирается PDF. В карте (после feeds.js) ещё подборка: лоты копятся на устройстве (localStorage),
 * «Ссылка для клиента» сохраняет снимок на сервере (server/src/modules/presentations.js), «Скачать PDF» — без окна печати:
 * страницы A4 → картинка через SVG foreignObject → JPEG → PDF (тот же приём, что у калькулятора), без библиотек.
 */
(function () {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const rub = (n) => (n == null ? '—' : Math.round(n).toLocaleString('ru-RU') + ' ₽');
  const sq = (n) => (n == null ? '' : String(n).replace('.', ',') + ' м²');
  const tel = (p) => { const d = String(p || '').replace(/\D/g, ''); return d.length === 11 && /^[78]/.test(d) ? '+7 ' + d.slice(1, 4) + ' ' + d.slice(4, 7) + '-' + d.slice(7, 9) + '-' + d.slice(9) : String(p || ''); };
  const day = (ts) => new Date(ts).toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow', day: 'numeric', month: 'long', year: 'numeric' });
  const LOGO = '/legacy/assets/logo-CWH-um2M.png'; // тот же логотип, что в оболочке (открыт без входа)

  const CSS = [
    '.kp{--blue:#1879d4;--blue-soft:#ddebf8;--orange:#f89332;--ink:#012e45;--muted:#536774;--line:#dce5ec;--bg:#eef2f7;color:var(--ink);font:15px/1.4 "Lato","Trebuchet MS",Arial,sans-serif;font-variant-numeric:tabular-nums}',
    '.kp,.kp *{box-sizing:border-box}.kp h1,.kp h3{font-family:"Trebuchet MS","Lato",Arial,sans-serif;font-weight:400;margin:0}',
    '.kp-head{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;padding-bottom:12px;border-bottom:3px solid var(--orange)}',
    '.kp-head img{height:42px;width:auto;display:block}.kp-logo{font:700 20px "Trebuchet MS",Arial,sans-serif;color:var(--blue)}',
    '.kp-head .m{text-align:right;color:var(--muted);font-size:13px}.kp-head h1{color:var(--ink);font-size:24px;line-height:1.15}',
    '.kp-lots{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:18px;margin-top:18px}',
    '.kp-lot{background:#fff;border-radius:22px;border:1px solid var(--line);padding:12px;display:flex;flex-direction:column;gap:10px;min-width:0}',
    '.kp-plan{position:relative;aspect-ratio:4/3;border:1px solid var(--line);border-radius:16px;display:flex;align-items:center;justify-content:center;overflow:hidden;background:#fff;color:var(--muted);font-size:13px}',
    '.kp-plan img{width:100%;height:100%;object-fit:contain;padding:10px}',
    '.kp-s{position:absolute;right:10px;top:10px;background:#d6153c;color:#fff;border-radius:12px;padding:4px 10px;font-weight:900;font-size:14px}',
    '.kp-b{padding:0 6px 6px;display:flex;flex-direction:column;gap:8px;min-width:0}',
    '.kp-ey{color:var(--blue);font-weight:700;font-size:13px}.kp-b h3{font-size:20px;line-height:1.2}.kp-ad{font-size:13px;color:var(--muted)}',
    '.kp-kv{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}.kp-kv div{background:var(--bg);border-radius:10px;padding:6px 8px;min-width:0}',
    '.kp-kv small{display:block;color:var(--muted);font-size:11.5px}.kp-kv b{font-size:13px}',
    '.kp-pr{background:var(--bg);border-radius:14px;padding:10px 12px}.kp-pr small{display:block;color:var(--muted);font-size:12.5px}',
    '.kp-pr b{font-family:"Trebuchet MS",Arial,sans-serif;font-size:24px;font-weight:400}.kp-pr s{color:var(--muted);font-size:13px;margin-left:8px}',
    '.kp-ft{display:flex;flex-wrap:wrap;gap:4px}.kp-ft span{background:var(--blue-soft);color:var(--blue);border-radius:8px;padding:2px 8px;font-size:12px;font-weight:700}',
    '.kp-ag{margin-top:18px;display:flex;justify-content:space-between;gap:16px;align-items:center;padding:14px 18px;border-radius:18px;border-left:5px solid var(--orange);background:#fff}',
    '.kp-ag span{display:block;color:var(--muted);font-size:13px}.kp-ag b{font-size:17px}.kp-ag a{color:var(--blue);font-weight:700;font-size:17px;text-decoration:none;white-space:nowrap}',
    '.kp-foot{margin-top:14px;font-size:12px;color:var(--muted)}',
    // Лист PDF: A4 в CSS-пикселях, по три лота горизонтальными карточками
    '.kp.pdf{width:794px;height:1123px;padding:40px 45px 30px;background:#fff;display:flex;flex-direction:column}',
    '.kp.pdf .kp-lots{grid-template-columns:1fr;gap:12px;margin-top:14px}.kp.pdf .kp-lot{flex-direction:row;height:282px;padding:10px}',
    '.kp.pdf .kp-lot{overflow:hidden}.kp.pdf .kp-ft{max-height:21px;overflow:hidden}.kp.pdf .kp-plan{width:262px;flex:none;aspect-ratio:auto}.kp.pdf .kp-b{flex:1;padding:4px 4px 0;gap:7px}',
    '.kp.pdf .kp-ag{margin-top:12px;border:1px solid var(--line);border-left:5px solid var(--orange)}.kp-pn{margin-top:auto;display:flex;justify-content:space-between;font-size:11px;color:var(--muted)}',
  ].join('\n');

  function lotHtml(l) {
    const kv = [['Этаж', l.fl != null ? l.fl + (l.fls ? ' из ' + l.fls : '') : ''], ['Срок сдачи', l.done ? 'Сдан' : l.q], ['Корпус', [l.b, l.sec ? 'секция ' + l.sec : ''].filter(Boolean).join(', ')],
      ['Отделка', l.d], ['Кухня', sq(l.ka)], ['За м²', l.ppm ? rub(l.ppm) : '']].filter((x) => x[1]).slice(0, 6);
    return '<article class="kp-lot"><div class="kp-plan">' + (l.plan ? '<img src="' + esc(l.plan) + '" alt="Планировка">' : 'Планировка у застройщика')
      + (l.p0 && l.p0 > l.p ? '<span class="kp-s">−' + Math.round((1 - l.p / l.p0) * 100) + '%</span>' : '') + '</div>'
      + '<div class="kp-b"><span class="kp-ey">' + esc(l.zk) + (l.dev ? ' · ' + esc(l.dev) : '') + '</span>'
      + '<h3>' + esc(l.type) + (l.a ? ', ' + sq(l.a) : '') + (l.no ? ' · № ' + esc(l.no) : '') + '</h3>'
      + ((l.addr || l.metro) ? '<span class="kp-ad">' + esc([l.addr, l.metro].filter(Boolean).join(' · ')) + '</span>' : '')
      + (kv.length ? '<div class="kp-kv">' + kv.map(([k, v]) => '<div><small>' + k + '</small><b>' + esc(v) + '</b></div>').join('') + '</div>' : '')
      + '<div class="kp-pr"><small>' + (l.p0 && l.p0 > l.p ? 'Цена со скидкой' + (l.pe ? ' до ' + l.pe.split('-').reverse().join('.') : '') : 'Цена') + '</small><b>' + rub(l.p) + '</b>'
      + (l.p0 && l.p0 > l.p ? '<s>' + rub(l.p0) + '</s>' : '') + '</div>'
      + (l.feat && l.feat.length ? '<div class="kp-ft">' + l.feat.slice(0, 4).map((x) => '<span>' + esc(x) + '</span>').join('') + '</div>' : '')
      + '</div></article>';
  }
  const headHtml = (d, logo) => '<header class="kp-head">' + (logo ? '<img src="' + esc(logo) + '" alt="ПРОСТОР недвижимость">' : '<span class="kp-logo">ПРОСТОР недвижимость</span>')
    + '<div class="m"><h1>' + esc(d.title || 'Подборка квартир') + '</h1>' + (d.client ? 'Для: ' + esc(d.client) + ' · ' : '') + day(d.createdAt || Date.now()) + '</div></header>';
  const agentHtml = (d) => (d.agent && (d.agent.name || d.agent.phone) ? '<section class="kp-ag"><div><span>Ваш специалист · ПРОСТОР недвижимость</span><b>' + esc(d.agent.name) + '</b></div>'
    + (d.agent.phone ? '<a href="tel:' + esc(String(d.agent.phone).replace(/[^\d+]/g, '')) + '">' + esc(tel(d.agent.phone)) + '</a>' : '') + '</section>' : '');
  const FOOT = '<p class="kp-foot">Цены и наличие — по данным застройщика на дату подборки и могут измениться. Не является офертой; бронь и окончательную цену уточняйте у специалиста.</p>';
  // Подборка целиком (страница по ссылке)
  const docHtml = (d, logo = LOGO) => '<div class="kp">' + headHtml(d, logo) + '<section class="kp-lots">' + d.lots.map(lotHtml).join('') + '</section>' + agentHtml(d) + FOOT + '</div>';
  window.KartaPresent = { CSS, docHtml, esc };

  // ——— Дальше — только в карте ———
  if (typeof ITEMS === 'undefined') return;
  const KEY = 'karta.present';
  let L = []; try { L = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) {}
  // Окна подтверждения и сообщений ассистента (core/ui.js → ask / tell): карта — обычные скрипты, берём модуль динамически
  const ui = () => import('/core/ui.js');
  const say = (text) => ui().then((m) => m.tell(text), () => alert(text));
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(L)); } catch (e) { say('Не хватило места на устройстве для подборки — уберите часть лотов.'); } sync(); };
  const MAX = 30;
  const P = window.KartaPresent;
  P.has = (key) => L.some((x) => x.key === key);
  P.toggle = (lot) => {
    if (P.has(lot.key)) L = L.filter((x) => x.key !== lot.key);
    else { if (L.length >= MAX) { say('В подборке уже ' + MAX + ' лотов — это максимум.'); return; } L.push(lot); }
    link = ''; // прежняя ссылка — уже не эта подборка
    save();
  };

  const st = document.createElement('style');
  st.textContent = [
    '.pr-fab{position:fixed;left:max(12px,env(safe-area-inset-left,0px));bottom:max(16px,env(safe-area-inset-bottom,0px));z-index:3100;border:0;border-radius:999px;background:var(--orange);color:#fff;font:inherit;font-weight:700;font-size:14px;padding:10px 16px;box-shadow:var(--shadow);cursor:pointer;display:inline-flex;gap:8px;align-items:center}',
    // Кнопка в шапке карты — видна всегда; плавающая остаётся только на телефоне поверх страницы ЖК (она закрывает шапку)
    '.pr-top{position:static;box-shadow:none;height:32px;padding:0 12px;font-size:13px;flex:none}.pr-pan.at-top{bottom:auto;left:auto;right:max(12px,env(safe-area-inset-right,0px))}',
    '.pr-fab i{font-style:normal;background:#fff;color:var(--ink);border-radius:999px;padding:0 8px;font-size:12.5px}',
    '.pr-pan{position:fixed;left:max(12px,env(safe-area-inset-left,0px));bottom:calc(64px + env(safe-area-inset-bottom,0px));z-index:3100;width:min(400px,calc(100vw - 24px));max-height:min(72vh,640px);overflow:auto;background:var(--panel);color:var(--ink);border-radius:22px;box-shadow:var(--shadow);padding:16px;display:grid;gap:10px}',
    '.pr-pan h3{margin:0;font-size:17px}.pr-pan p{margin:0;font-size:12.5px;color:var(--muted)}',
    '.pr-row{display:grid;grid-template-columns:56px minmax(0,1fr) auto;gap:10px;align-items:center;border:1px solid var(--line);border-radius:14px;padding:6px}',
    '.pr-row img,.pr-row .ph{width:56px;height:44px;object-fit:contain;background:#fff;border-radius:8px}.pr-row b{display:block;font-size:13.5px}.pr-row span{font-size:12.5px;color:var(--muted)}',
    '.pr-row button{border:0;background:var(--soft);border-radius:50%;width:28px;height:28px;cursor:pointer;color:var(--ink)}',
    '.pr-pan label{display:grid;gap:4px;font-size:12.5px;color:var(--muted)}.pr-pan input[type=text]{height:36px;border:1px solid var(--line);border-radius:10px;padding:0 10px;background:var(--panel);color:var(--ink);font:inherit}',
    '.pr-pan .ck{display:flex;align-items:center;gap:8px;color:var(--ink)}.pr-acts{display:flex;flex-wrap:wrap;gap:8px}.pr-acts .btn{height:38px;flex:1}',
    '.pr-link{display:flex;gap:6px}.pr-link input{flex:1;min-width:0}',
    // Кнопки «В презентацию» у лотов (feeds.js)
    '.fd-add{position:absolute;right:8px;top:8px;z-index:1;border:0;border-radius:999px;background:rgba(255,255,255,.95);color:#1c1f24;font:inherit;font-size:12.5px;font-weight:700;padding:4px 10px;cursor:pointer;box-shadow:0 1px 4px rgba(0,0,0,.15)}',
    '.fd-add[aria-pressed="true"],.fm-add[aria-pressed="true"]{background:var(--orange);color:#fff;border-color:var(--orange)}',
  ].join('');
  document.head.appendChild(st);

  const fab = document.createElement('button'); fab.type = 'button'; fab.className = 'pr-fab'; fab.hidden = true;
  const pan = document.createElement('div'); pan.className = 'pr-pan'; pan.hidden = true; pan.tabIndex = -1; pan.setAttribute('role', 'dialog'); pan.setAttribute('aria-label', 'Презентация для клиента');
  document.body.append(pan, fab);
  const top = document.createElement('button'); top.type = 'button'; top.className = 'pr-fab pr-top';
  const sp = document.querySelector('header.top .sp'); if (sp) sp.after(top); else top.hidden = true;
  const phonePage = () => matchMedia('(max-width:640px)').matches && document.getElementById('page')?.hidden === false;
  let link = '';
  // Открыта страница ЖК — кнопка «Презентация» стоит в шапке её разделов (feeds.js, .zk-nav); закрыта — в шапке карты
  const zkNav = () => document.querySelector('#page:not([hidden]) .zk-nav');
  function place() {
    if (!sp) return;
    const nav = zkNav();
    if (nav) { if (top.parentElement !== nav) nav.append(top); }
    else if (top.previousElementSibling !== sp) sp.after(top);
  }
  function sync() {
    place();
    fab.hidden = sp ? !phonePage() || !!zkNav() : !L.length && pan.hidden;
    fab.innerHTML = top.innerHTML = 'Презентация <i>' + L.length + '</i>';
    document.querySelectorAll('[data-pkey]').forEach((b) => { const on = P.has(b.dataset.pkey); b.setAttribute('aria-pressed', String(on)); b.textContent = on ? (b.dataset.short ? '✓' : '✓ В презентации') : (b.dataset.short ? '+ В презентацию' : '+ Добавить в презентацию'); });
    if (!pan.hidden) draw();
  }
  P.sync = sync;
  const form = { title: '', client: '', contacts: true };
  function draw() {
    pan.innerHTML = '<h3>Презентация для клиента · ' + L.length + '</h3>'
      + (L.length ? L.map((l, i) => '<div class="pr-row">' + (l.plan ? '<img src="' + esc(l.plan) + '" alt="">' : '<span class="ph"></span>')
        + '<div><b>' + esc(l.type) + (l.a ? ', ' + sq(l.a) : '') + ' · ' + rub(l.p) + '</b><span>' + esc(l.zk) + (l.no ? ', № ' + esc(l.no) : '') + '</span></div>'
        + '<button type="button" data-del="' + i + '" aria-label="Убрать из презентации">×</button></div>').join('')
        : '<p>Добавляйте квартиры кнопкой «+ В презентацию» в карточках квартир на странице ЖК.</p>')
      + '<label>Название<input type="text" data-f="title" maxlength="120" placeholder="Подборка квартир" value="' + esc(form.title) + '"></label>'
      + '<label>Для клиента (необязательно)<input type="text" data-f="client" maxlength="120" value="' + esc(form.client) + '"></label>'
      + '<label class="ck"><input type="checkbox" data-f="contacts"' + (form.contacts ? ' checked' : '') + '> Мои имя и телефон в презентации</label>'
      + '<div class="pr-acts"><button class="btn pri" type="button" data-act="link"' + (L.length ? '' : ' disabled') + '>Ссылка для клиента</button><button class="btn" type="button" data-act="pdf"' + (L.length ? '' : ' disabled') + '>Скачать PDF</button></div>'
      + (link ? '<div class="pr-link"><input type="text" readonly value="' + esc(link) + '" aria-label="Ссылка для клиента"><a class="btn" href="' + esc(link) + '" target="_blank" rel="noopener">Открыть</a></div><p>Ссылка скопирована. Открывается без входа, действует 90 дней; комиссия и пометки для агентов в неё не попадают.</p>' : '')
      + '<div class="pr-acts"><button class="btn ghost" type="button" data-act="clear"' + (L.length ? '' : ' disabled') + '>Очистить</button><button class="btn ghost" type="button" data-act="close">Свернуть</button></div>';
  }
  // Из шапки панель открывается под ней справа, с плавающей кнопки — над ней слева
  // Вход и уход — style.css (.pr-pan, .out) через hideEl/showEl карты; фокус — в панель и обратно на кнопку
  let opener = null;
  const shut = () => { hideEl(pan); sync(); if (opener && opener.isConnected && !opener.hidden) opener.focus({ preventScroll: true }); };
  const open = (b) => { if (isOpen(pan)) return shut(); opener = b; showEl(pan); const atTop = b === top; pan.classList.toggle('at-top', atTop);
    pan.style.top = atTop ? top.getBoundingClientRect().bottom + 8 + 'px' : ''; sync(); pan.focus({ preventScroll: true }); };
  fab.onclick = () => open(fab); top.onclick = () => open(top);
  // Страница ЖК открылась/закрылась — на телефоне показать/убрать плавающую кнопку
  const pg = document.getElementById('page'); if (pg) new MutationObserver(() => sync()).observe(pg, { attributes: true, attributeFilter: ['hidden'] });
  // Страница ЖК пересобирается целиком (другой ЖК, фид) — вернуть кнопку в новую шапку разделов; проверка дешёвая, без перерисовки панели
  let pq = 0; if (pg) new MutationObserver(() => { if (!pq) pq = requestAnimationFrame(() => { pq = 0; place(); }); }).observe(pg, { childList: true, subtree: true });
  pan.addEventListener('input', (e) => { const f = e.target.dataset.f; if (f) { form[f] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; link = ''; } });
  pan.addEventListener('click', async (e) => {
    const del = e.target.closest('[data-del]'); if (del) { L.splice(+del.dataset.del, 1); link = ''; save(); return; }
    const b = e.target.closest('[data-act]'); if (!b) return;
    const act = b.dataset.act;
    if (act === 'close') { shut(); return; }
    if (act === 'clear') {
      const yes = await ui().then((m) => m.ask('Убрать все лоты из презентации?', { ok: 'Убрать все', danger: true }), () => confirm('Убрать все лоты из презентации?'));
      if (yes) { L = []; link = ''; save(); }
      return;
    }
    const label = b.textContent; b.disabled = true;
    try {
      if (act === 'link') {
        // Демо на GitHub Pages: сервера нет, ссылку сохранить негде
        if (location.hostname.endsWith('.github.io')) throw new Error('В демо-версии ссылку для клиента сохранить негде — она создаётся в рабочем ассистенте. Здесь можно скачать PDF.');
        b.textContent = 'Сохраняем…';
        const r = await fetch('/api/karta/presentations', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ title: form.title, client: form.client, contacts: form.contacts,
            // Планировка с нашего сервера (/modules/karta/media/…) клиенту без входа недоступна — отправляем её самой картинкой; внешние https — как есть
            lots: await Promise.all(L.map(async ({ key, ...l }) => ({ ...l, plan: /^https:/.test(l.plan || '') ? l.plan : await toData(l.plan) }))) }) });
        if (!r.ok) throw new Error(r.status === 401 ? 'Войдите в ассистент заново' : r.status === 413 ? 'Слишком много картинок — уберите часть лотов' : r.status === 429 ? 'На сегодня ссылок достаточно — попробуйте завтра' : 'Не удалось сохранить ссылку. Попробуйте ещё раз.');
        const { id } = await r.json();
        link = location.origin + '/modules/karta/share.html#' + id;
        try { await navigator.clipboard.writeText(link); } catch (err) {}
        draw(); pan.querySelector('.pr-link input')?.select();
      } else {
        b.textContent = 'Готовим PDF…';
        // Контакты — как в ссылке: имя и телефон того, кто вошёл (если не сняли галочку)
        const me = form.contacts ? await fetch('/api/me', { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).catch(() => null) : null;
        await downloadPdf({ title: form.title || 'Подборка квартир', client: form.client, agent: me && { name: me.name, phone: me.phone }, lots: L, createdAt: Date.now() });
        b.textContent = label; b.disabled = false;
      }
    } catch (err) { console.error(err); say(err.message || 'Не получилось'); b.textContent = label; b.disabled = false; }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && isOpen(pan) && !document.querySelector('dialog[open]')) { e.stopImmediatePropagation(); shut(); } }, true);

  // ——— PDF ———
  const W = 794, H = 1123, PER = 3;
  const toData = (src) => (!src || src.startsWith('data:') ? Promise.resolve(src) : fetch(src).then((r) => (r.ok ? r.blob() : null))
    .then((b) => b && new Promise((ok) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = () => ok(''); f.readAsDataURL(b); })).catch(() => ''));
  const loadImg = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
  function pdfBlob(jpegs) {
    const enc = new TextEncoder(), parts = [], offsets = [];
    let size = 0;
    const put = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); size += b.length; };
    const obj = (n, body, stream) => { offsets[n] = size; put(n + ' 0 obj\n' + body + '\n'); if (stream) { put('stream\n'); put(stream); put('\nendstream\n'); } put('endobj\n'); };
    const n = jpegs.length, kids = jpegs.map((_, i) => (3 + i * 3) + ' 0 R').join(' ');
    put('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, '<< /Type /Pages /Kids [' + kids + '] /Count ' + n + ' >>');
    jpegs.forEach(({ bytes, w, h }, i) => {
      const p = 3 + i * 3, draw = enc.encode('q 595.28 0 0 841.89 0 0 cm /Im0 Do Q');
      obj(p, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 ' + (p + 2) + ' 0 R >> >> /Contents ' + (p + 1) + ' 0 R >>');
      obj(p + 1, '<< /Length ' + draw.length + ' >>', draw);
      obj(p + 2, '<< /Type /XObject /Subtype /Image /Width ' + w + ' /Height ' + h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + bytes.length + ' >>', bytes);
    });
    const xref = size, count = 3 + n * 3;
    put('xref\n0 ' + count + '\n0000000000 65535 f \n' + offsets.slice(1).map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join(''));
    put('trailer\n<< /Size ' + count + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF');
    return new Blob(parts, { type: 'application/pdf' });
  }
  async function downloadPdf(d) {
    const logo = (document.querySelector('header .logo img.full') || {}).src || '';
    // В картинку SVG внешние адреса не попадают — планировки переводим в data-URL; не вышло — карточка без планировки
    const lots = await Promise.all(d.lots.map(async (l) => ({ ...l, plan: await toData(l.plan) })));
    const pages = []; for (let i = 0; i < lots.length; i += PER) pages.push(lots.slice(i, i + PER));
    const jpegs = [], k = 2; // 2 пикселя на CSS-пиксель ≈ 190 dpi
    for (const [i, part] of pages.entries()) {
      const html = '<div class="kp pdf">' + headHtml(d, logo) + '<section class="kp-lots">' + part.map(lotHtml).join('') + '</section>'
        + (i === pages.length - 1 ? agentHtml(d) + FOOT : '') + '<div class="kp-pn"><span>ПРОСТОР недвижимость</span><span>стр. ' + (i + 1) + ' из ' + pages.length + '</span></div></div>';
      const doc = new DOMParser().parseFromString('<!doctype html><html><head><style>' + CSS + 'body{margin:0}</style></head><body>' + html + '</body></html>', 'text/html');
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '"><foreignObject width="100%" height="100%">' + new XMLSerializer().serializeToString(doc.documentElement) + '</foreignObject></svg>';
      const im = await loadImg('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
      const c = Object.assign(document.createElement('canvas'), { width: W * k, height: H * k }), g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
      const bytes = new Uint8Array(await (await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.88))).arrayBuffer());
      jpegs.push({ bytes, w: c.width, h: c.height });
    }
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(pdfBlob(jpegs)), download: (d.client ? d.title + ' — ' + d.client : d.title) + '.pdf' });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
  P.downloadPdf = downloadPdf;
  sync();
})();
