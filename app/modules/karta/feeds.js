/* «Карта новостроек» — блок «Квартиры в продаже» из фида застройщика (Р-115, вид — Р-117).
 * Подключается к странице карты при сборке (scripts/embed-karta.mjs), исходники карты не меняются.
 * Данные — karta/feeds/<id ЖК>.json (scripts/karta-feeds.mjs). Работает поверх openPage/select карты.
 * Вид как в кабинете застройщика: поиск по номеру, «Таблица» (группы по сроку сдачи → строки по типам
 * с диапазонами площади и цены, раскрываются в список квартир) и «Шахматка» (корпус → этажи → квартиры).
 */
(function () {
  const IDS = new Set(window.KARTA_FEEDS || []);
  // Р-158: «Корпус 2», но названия корпусов словами (ЛСР: «ЗИЛАРТ СПАРК (Дом 21)») — без слова «Корпус»
  const bLbl = (b) => (/^\d/.test(String(b)) || b === '—' ? 'Корпус ' + b : String(b));
  // Р-129: список ЖК с фидами читается и при открытии — новые фиды появляются без пересборки карты.
  fetch('feeds/index.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : [])).then((a) => a.forEach((x) => IDS.add(x))).catch(() => {});
  if (typeof openPage !== 'function') return;
  // Р-128: в полноэкранном режиме ассистента (?fs=1) слева сверху — его кнопка «←»; сдвигаем шапку карты, чтобы не перекрыть логотип.
  if (/[?&]fs=1/.test(location.search)) { const fs = document.createElement('style'); fs.textContent = 'header.top{padding-left:70px!important}.fp-top{padding-left:58px!important}@media (max-width:640px){header.top{padding-left:62px!important}.fp-top{padding-left:50px!important}}'; document.head.appendChild(fs); }
  // Р-124: пометку «Ко-эксклюзив» не показываем нигде — ни в карточке, ни в списке, ни на странице ЖК, ни в фильтрах.
  try {
    for (const x of ITEMS) if (x.tag === 'Ко-эксклюзив') x.tag = null;
    document.querySelectorAll('#tagChips button, #tagChips .chip').forEach((b) => { if (b.textContent.trim() === 'Ко-эксклюзив') b.remove(); });
    if (typeof F !== 'undefined' && F.tags) F.tags.delete('Ко-эксклюзив');
    if (typeof apply === 'function') apply(true);
  } catch (e) { console.warn('Ко-эксклюзив', e); }
  const TYPES = { st: 'Студии', sp: 'Свободная планировка', '1e': '1Е-к.кв', 1: '1-к.кв', '2e': '2Е-к.кв', 2: '2-к.кв', '3e': '3Е-к.кв', 3: '3-к.кв', '4e': '4Е-к.кв', 4: '4-к.кв', 5: '5-к.кв' };
  const SHORT = { st: 'Ст', sp: 'СП', '1e': '1Е', 1: '1', '2e': '2Е', 2: '2', '3e': '3Е', 3: '3', '4e': '4Е', 4: '4', 5: '5' };
  // 1e — евро-1 из фидов (в выгрузке TrendAgent такой комнатности нет)
  const ORDER = ['st', '1e', '1', '2e', '2', '3e', '3', '4e', '4', '5', 'sp'];
  const cache = {};
  // Фид — файл одного ЖК (несколько КБ; фото в нём — ссылки на media/, см. server/src/karta-sync.js).
  // no-cache: браузер сверяет файл с сервером (ETag) и берёт из кеша, если фид не менялся.
  const load = (id) => (cache[id] ||= fetch('feeds/' + id + '.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null));
  // Обложки ЖК с фидом для списка — один маленький файл вместо всех фидов разом
  let coversP = null;
  const covers = () => (coversP ||= fetch('feeds/covers.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : {})).catch(() => ({})));
  const rub = (n) => (n == null ? '—' : Math.round(n).toLocaleString('ru-RU') + ' ₽');
  const mln = (n) => (n / 1e6).toLocaleString('ru-RU', { maximumFractionDigits: 1 });
  const sq = (n) => (n == null ? '—' : String(n).replace('.', ',') + ' м²');
  const range = (a, b, f) => (a === b ? f(a) : f(a) + ' – ' + f(b));
  const plural = (n, a, b, c) => { const m = n % 10, h = n % 100; return m === 1 && h !== 11 ? a : m >= 2 && m <= 4 && (h < 12 || h > 14) ? b : c; };
  const kv = (n) => n + ' ' + plural(n, 'квартира', 'квартиры', 'квартир');
  const when = (s) => { const d = new Date(s); return isNaN(d) ? '' : d.toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }); };
  const byNum = (a, b) => String(a).localeCompare(String(b), 'ru', { numeric: true });

  const css = document.createElement('style');
  css.textContent = [
    '.fd{gap:16px!important}',
    '.fd-top{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between}',
    '.fd-q{flex:1 1 260px;display:flex;align-items:center;gap:8px;border:1px solid var(--line);border-radius:14px;padding:0 14px;height:46px;background:var(--panel)}',
    '.fd-q input{border:0;outline:0;background:none;font:inherit;font-size:15px;color:var(--ink);width:100%}',
    '.fd-q svg{width:18px;height:18px;stroke:var(--muted);flex:none}',
    '.fd-cnt{font-weight:600;font-size:15px;white-space:nowrap}',
    '.fd-tabs{display:inline-flex;background:var(--soft);border-radius:14px;padding:3px;gap:2px}',
    '.fd-tabs button{border:0;background:none;font:inherit;font-size:14.5px;font-weight:500;color:var(--ink);height:40px;padding:0 16px;border-radius:11px;cursor:pointer;display:inline-flex;align-items:center;gap:8px}',
    '.fd-tabs button svg{width:18px;height:18px;stroke:currentColor;fill:none;stroke-width:1.8}',
    '.fd-tabs button[aria-pressed="true"]{background:var(--accent);color:var(--accent-ink)}',
    '.fd-bar{display:flex;flex-wrap:wrap;gap:6px;align-items:center}',
    '.fd-bar select{height:36px;border:1px solid var(--line);border-radius:10px;background:var(--panel);color:var(--ink);padding:0 10px;font:inherit;font-size:14px}',
    '.fd-grp{display:grid;gap:10px}',
    '.fd-gh{display:flex;justify-content:space-between;gap:12px;align-items:baseline;margin:6px 0 0}',
    '.fd-gh h3{margin:0;font-size:18px;font-weight:600}.fd-gh b{font-size:16px;font-weight:600;white-space:nowrap}',
    '.fd-rows{border:1px solid var(--line);border-radius:16px;overflow:hidden;background:var(--panel)}',
    '.fd-row{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1.1fr) minmax(0,1.6fr) 130px 20px;gap:12px;align-items:center;width:100%;border:0;border-top:1px solid var(--line);background:none;font:inherit;font-size:15px;color:var(--ink);padding:16px 18px;text-align:left;cursor:pointer;font-variant-numeric:tabular-nums}',
    '.fd-rows>.fd-row:first-child{border-top:0}.fd-row:hover{background:var(--soft)}',
    '.fd-row .n{color:var(--muted);white-space:nowrap;text-align:right}.fd-row>span{min-width:0}@media (max-width:760px){.fd-row{grid-template-columns:minmax(0,1fr) minmax(0,1.4fr) 90px 16px}.fd-row>:nth-child(2){display:none}}.fd-row svg{width:16px;height:16px;stroke:var(--muted);fill:none;stroke-width:2;transition:transform .15s}',
    '.fd-row[aria-expanded="true"] svg{transform:rotate(180deg)}',
    '.fd-list{border-top:1px solid var(--line);background:var(--band);padding:6px 12px 12px}',
    '.fd-list table{width:100%;border-collapse:collapse;font-size:14px;font-variant-numeric:tabular-nums;min-width:560px}',
    '.fd-list th,.fd-list td{text-align:left;padding:9px 10px 9px 0;border-bottom:1px solid var(--line);white-space:nowrap}',
    '.fd-list thead th{color:var(--muted);font-weight:500;font-size:12.5px}.fd-list td small{color:var(--muted)}',
    '.fd-list .r{text-align:right;padding-right:0}.fd-list .more{margin-top:8px}',
    '.fd-ch{display:grid;gap:18px}',
    '.fd-b h3{margin:0 0 8px;font-size:16px;font-weight:600}.fd-b h3 span{color:var(--muted);font-weight:400;font-size:14px}',
    '.fd-fl{display:grid;grid-template-columns:44px 1fr;gap:8px;align-items:start;padding:4px 0;border-top:1px solid var(--line)}',
    '.fd-fl>span{color:var(--muted);font-size:13px;padding-top:9px;font-variant-numeric:tabular-nums}',
    '.fd-cells{display:flex;flex-wrap:wrap;gap:4px}',
    '.fd-cell{border:0;border-radius:8px;min-width:62px;padding:5px 7px;font:inherit;font-size:12px;line-height:1.25;text-align:left;cursor:default;font-variant-numeric:tabular-nums;color:var(--ink)}',
    '.fd-cell b{display:block;font-size:12.5px}',
    '.fd-cell.t-st{background:var(--accent-soft)}.fd-cell.t-1{background:var(--warn-soft)}.fd-cell.t-2e,.fd-cell.t-2,.fd-cell.t-3e,.fd-cell.t-3,.fd-cell.t-4e,.fd-cell.t-4{background:color-mix(in srgb,var(--green) 18%,var(--panel))}.fd-cell.t-sp{background:var(--soft)}',
    '.fd-cell.hit{outline:2px solid var(--accent)}',
    '.fd-leg{display:flex;flex-wrap:wrap;gap:10px;font-size:13px;color:var(--muted);margin-bottom:4px}.fd-leg i.fd-cell{display:inline-block;min-width:0;width:12px;height:12px;padding:0;border-radius:4px;margin-right:5px;vertical-align:-1px}',
    '.fd-empty{margin:0;color:var(--muted)}',
    '.fd-upd{margin:-6px 0 0;font-size:14px;color:var(--muted)}.fd-upd b{color:var(--green)}',
    '.fd-tr{cursor:pointer}.fd-tr:hover td{background:var(--soft)}.fd-cell{cursor:pointer!important}',
    '.fd-ch2{display:flex;flex-wrap:wrap;gap:10px;justify-content:space-between;align-items:center;margin-top:8px}.fd-ch2 h3{margin:0;font-size:18px}.fd-ch2 h3 span{color:var(--muted);font-weight:500}',
    '.fd-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:12px}',
    '.fd-card{background:var(--band);border:1px solid var(--line);border-radius:22px;padding:10px;display:flex;flex-direction:column;gap:10px;cursor:pointer;transition:border-color .15s,transform .15s;min-width:0}',
    '.fd-card:hover,.fd-card:focus-visible{border-color:var(--accent);transform:translateY(-2px);outline:none}',
    '.fd-plan{position:relative;aspect-ratio:4/3;background:#fff;border-radius:16px;display:grid;place-items:center;overflow:hidden}',
    '.fd-plan img{position:absolute;inset:5%;width:90%;height:90%;max-width:none;object-fit:contain}.fd-noplan{color:var(--muted);font-size:13px}',
    '.fd-sale{position:absolute;top:8px;left:8px;background:var(--orange);color:#fff;border-radius:999px;padding:3px 9px;font-size:12.5px;font-weight:700}',
    '.fd-cb{display:grid;gap:10px;padding:0 4px}.fd-ttl{display:flex;justify-content:space-between;gap:8px;align-items:baseline}.fd-ttl h4{margin:0;font-size:16.5px}.fd-ttl span{color:var(--accent);font-size:13px;white-space:nowrap}',
    '.fd-facts{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;font-variant-numeric:tabular-nums}.fd-facts div{background:var(--panel);border-radius:10px;padding:6px 8px;display:grid;gap:2px;min-width:0}.fd-facts small{color:var(--muted);font-size:11.5px}.fd-facts b{font-size:12.5px;line-height:1.25}',
    '.fd-prices{display:grid;gap:4px;font-variant-numeric:tabular-nums}.fd-pl{display:flex;justify-content:space-between;font-size:13px;color:var(--muted)}',
    '.fd-fin{display:grid;gap:1px}.fd-fin small{color:var(--muted);font-size:12px}.fd-fin b{font-size:20px}.fd-save{color:var(--green);font-size:13px;font-weight:600}',
    '.fd-meta{font-size:12.5px;color:var(--muted)}.fd-site{font-size:13px;color:var(--accent);text-decoration:none;padding:0 4px 4px}.fd-site:hover{text-decoration:underline}',
    '.fd-cmore{justify-self:start}',
    '.fd-hd{display:flex;align-items:center;justify-content:space-between;gap:10px 16px;flex-wrap:wrap;margin:0 0 10px}.fd-hd h2{margin:0;font-size:17px}',
    '.fd-dev{display:inline-flex;align-items:center;height:36px;padding:0 16px;text-decoration:none;white-space:nowrap}',
    '.fm-back{position:fixed;inset:0;z-index:3000;background:rgba(15,20,27,.45);display:grid;place-items:center;padding:16px}',
    '.fm-back.fp{background:var(--band);display:block;place-items:normal;overflow:auto;padding:0 max(16px,env(safe-area-inset-right,0px)) 40px max(16px,env(safe-area-inset-left,0px))}',
    '.fp-top{position:sticky;top:0;z-index:3;display:flex;align-items:center;gap:14px;max-width:1440px;margin:0 auto;padding:14px 0;background:var(--band)}',
    '.fp-top .fm-x{position:static;width:auto;height:auto;border-radius:12px;font-size:14px;background:var(--panel);border:1px solid var(--line);padding:8px 14px}',
    '.fp-crumb{color:var(--muted);font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.fp .fm{width:auto;max-width:1440px;margin:0 auto;max-height:none;overflow:visible;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);box-shadow:none;border:1px solid var(--line)}',
    '.fp .fm-plan{min-height:min(640px,72vh)}.fp .fm-plan img{max-height:66vh}',
    '.fp .fm-b{padding:28px}.fp .fm-b h2{font-size:30px}',
    '.fp-calc{grid-column:1/-1;border-top:1px solid var(--line);padding:22px 28px 26px;display:grid;gap:8px}.fp-calc h3{margin:0;font-size:20px}',
    '@media (max-width:760px){.fp .fm{grid-template-columns:1fr}.fp .fm-plan{min-height:300px;border-radius:24px 24px 0 0}.fp .fm-b{padding:18px}.fp .fm-b h2{font-size:24px}.fp-calc{padding:18px}}',
    '.fm{position:relative;background:var(--panel);border-radius:24px;width:min(980px,100%);max-height:calc(100vh - 32px);overflow:auto;display:grid;grid-template-columns:1.1fr 1fr;box-shadow:var(--shadow)}',
    '.fm-plan{background:#fff;display:grid;place-items:center;padding:20px;min-height:340px;border-radius:24px 0 0 24px}.fm-plan img{max-width:100%;max-height:70vh;object-fit:contain}',
    '.fm-b{padding:22px;display:grid;gap:12px;align-content:start}.fm-b h2{margin:0;font-size:24px}.fm-pm{display:flex;justify-content:space-between;gap:10px;align-items:baseline;border:1px solid var(--line);border-radius:12px;padding:8px 12px;font-variant-numeric:tabular-nums}.fm-pm span{color:var(--muted);font-size:13px}.fm-pm b{font-size:17px}.fm-prices{display:grid;grid-template-columns:1fr 1fr;gap:6px 14px;font-variant-numeric:tabular-nums;background:var(--soft);border-radius:16px;padding:12px 14px}.fm-prices>div{display:grid;gap:2px}.fm-prices small{color:var(--muted);font-size:12.5px}.fm-prices s{font-size:19px;color:var(--muted)}.fm-prices .fin b{font-size:26px;line-height:1.1}.fm-prices .fd-save,.fm-prices .fm-ppm{grid-column:1/-1}.fm-price{display:grid;gap:2px;font-variant-numeric:tabular-nums}.fm-price s{color:var(--muted)}.fm-price b{font-size:28px}.fm-price small{color:var(--muted)}',
    '.fm-plan{position:relative;flex-direction:column;gap:12px}.fm-tabs{display:flex;flex-wrap:wrap;gap:4px;justify-content:center}.fm-tabs button{border:1px solid var(--line);background:#fff;border-radius:999px;padding:5px 11px;font:inherit;font-size:13px;cursor:pointer;color:#1c1f24}.fm-tabs button[aria-pressed="true"]{background:var(--accent);border-color:var(--accent);color:#fff}',
    '.fm-desc{margin:0;font-size:14px;line-height:1.55;color:var(--ink)}.fm-x{position:absolute;top:12px;right:12px;width:38px;height:38px;border-radius:50%;border:0;background:var(--soft);font-size:22px;cursor:pointer;z-index:2}',
    '@media (max-width:760px){.fm{grid-template-columns:1fr}.fm-plan{border-radius:24px 24px 0 0;min-height:240px}}',
    '.fd-line{margin:10px 0 0;font-size:14px}.fd-line b{color:var(--accent)}',
    // Р-119: кнопка «Страница ЖК» закреплена внизу карточки — не уходит за край экрана при длинной карточке.
    '.card{padding-bottom:0!important}.card-foot{position:sticky;bottom:0;z-index:2;margin:14px -18px 0;padding:12px 18px 16px;background:var(--panel);box-shadow:0 -8px 14px -10px rgba(15,20,27,.25)}',
    '@media (max-width:640px){.fd-row{grid-template-columns:1fr auto 16px;grid-template-areas:"t c i" "a a a" "p p p";row-gap:4px}.fd-row .t{grid-area:t}.fd-row .a{grid-area:a;color:var(--muted)}.fd-row .p{grid-area:p}.fd-row .n{grid-area:c}.fd-row svg{grid-area:i}}',
  ].join('');
  document.head.appendChild(css);

  const ICON = {
    q: '<svg viewBox="0 0 24 24" fill="none" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    table: '<svg viewBox="0 0 24 24"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>',
    chess: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18"/></svg>',
    down: '<svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>',
  };

  const feedWhen = (d) => {
    const s = d.feedDate || d.fetchedAt; const t = new Date(s); if (isNaN(t)) return '—';
    const day = t.toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit', year: 'numeric' });
    const tm = t.toLocaleTimeString('ru-RU', { timeZone: 'Europe/Moscow', hour: '2-digit', minute: '2-digit' });
    return tm === '00:00' ? day : day + ', ' + tm;
  };
  const packCache = {};
  const loadPack = (name) => (packCache[name] ||= fetch('feeds/' + name + '.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : {})).catch(() => ({})));
  /** Фото ЖК из фида (Р-130): массив data-URL в порядке сайта застройщика. */
  const media = (zk) => loadPack('media-' + zk);
  // Фото ЖК: с сайта застройщика, если выгружены (server/src/karta-photos.js, крупнее и чётче), иначе — из фида
  let siteP = null;
  const sitePhotos = () => (siteP ||= fetch('feeds/site-photos.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : {})).catch(() => ({})));
  const loadZkPhotos = (zk) => sitePhotos().then((s) => (s[zk] && s[zk].length ? Object.assign(s[zk].slice(), { site: true }) : media(zk).then((m) => Object.values((m && m.z) || {}))));
  // ЖК без фида: фото, описание, характеристики и цены с сайта застройщика (karta-photos.js → feeds/site-data.json).
  // Грузится сразу при открытии карты: карточка ЖК рисуется без ожидания; не загрузилось — остаётся TrendAgent.
  let SD = {}, sdReady = false;
  const siteDataP = fetch('feeds/site-data.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : {})).catch(() => ({})).then((d) => { SD = d && typeof d === 'object' ? d : {}; sdReady = true; });
  // ЖК без фида с квартирами с сайта застройщика: feeds/s<id>.json (вид фида), см. server/src/karta-photos.js
  const SF = new Set();
  const sfP = fetch('feeds/site-flats.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : [])).then((a) => a.forEach((x) => SF.add(x))).catch(() => {});
  const isSite = (data) => data && data.source === 'site';
  const siteOf = (it) => (it && !IDS.has(it.i) && SD[it.i]) || null;
  const sdWhen = (sd) => (sd.at || '').split('-').reverse().join('.');
  const SD_MIN_PHOTOS = 4; // 1–3 фото с сайта беднее галереи TrendAgent — тогда остаётся она
  const sdPhotos = (sd) => (sd && sd.photos && sd.photos.length >= SD_MIN_PHOTOS ? sd.photos.slice() : null);
  const sdHost = (sd) => { try { return new URL(sd.src).host.replace(/^www\./, ''); } catch (e) { return 'сайт застройщика'; } };
  const planCache = {};
  // Планировки Брусники — исходный вектор с её CDN (ключ планировки = имя файла); в фиде лишь картинка 446 px.
  // Не загрузилась (у квартиры PNG, CDN недоступен) — подставляется копия из фида (см. обработчик error ниже).
  const BR_PLAN = 'https://cdn.brusnika.ru/media/flat/flat_image_file/', PLAN_LO = {};
  const loadPlans = (zk) => (planCache[zk] ||= Promise.all([media(zk), load(zk)]).then(([m, feed]) => {
    const p = (m && m.p) || {};
    if (!/brusnika\.ru/.test((feed && feed.meta && feed.meta.site) || '')) return p;
    const o = {};
    for (const [k, lo] of Object.entries(p)) { if (/^[0-9a-f]{32}$/.test(k)) { o[k] = BR_PLAN + k + '.svg'; PLAN_LO[o[k]] = lo; } else o[k] = lo; }
    return o;
  }));
  document.addEventListener('error', (e) => { const im = e.target; if (im.tagName === 'IMG' && PLAN_LO[im.src]) im.src = PLAN_LO[im.src]; }, true);
  /** Подробная карточка квартиры (Р-129): планировка, параметры, цены и скидка, особенности, ссылка на сайт. */
  // Р-141: новая вкладка — только на своём сайте. В превью claude.ai файлы страницы нельзя открыть отдельной вкладкой
  // (claude.ai отвечает ERR_BLOCKED_BY_RESPONSE), поэтому там ЖК и квартира открываются на месте.
  function canTab() {
    const re = /(^|\.)claude\.ai$|claudeusercontent|anthropic/i;
    try { if (re.test(location.hostname)) return false; } catch (e) {}
    try { if (location.ancestorOrigins && [...location.ancestorOrigins].some((o) => re.test(new URL(o).hostname))) return false; } catch (e) {}
    try { if (document.referrer && re.test(new URL(document.referrer).hostname)) return false; } catch (e) {}
    // Свой сайт: карта либо открыта сама, либо встроена в страницу того же сайта. Чужой (недоступный) родитель — значит
    // превью/встраивание на другом сайте: открываем на месте.
    try { if (window.top !== window && re.test(window.top.location.hostname)) return false; } catch (e) { return false; }
    return true;
  }

  // ——— Условия реализации и расчёты (Р-143) ———
  // Условия — scripts/karta-terms.json (сообщение заказчика), встраиваются в карту как window.KARTA_TERMS.
  // Обмен, коммерция, машино-места и комиссия сюда не входят.
  const TERMS = window.KARTA_TERMS || {};
  const termsOf = (zk) => TERMS[String(zk)] || null;
  const tApplies = (t, f) => {
    if (!f) return true;
    if (t.b && !t.b.includes(String(f.b))) return false;
    if (t.minArea && !(f.a >= t.minArea)) return false;
    const r = f.r === 'st' ? 0 : +f.r || 0;
    if (t.minRooms && r < t.minRooms) return false;
    if (t.areaByRooms) { if (!r) return false; const need = t.areaByRooms[String(Math.min(r, 3))]; if (!need || !(f.a >= need)) return false; }
    return true;
  };
  const KIND = { mortgage: 'Ипотека', install: 'Рассрочка', stages: 'Рассрочка', tranche: 'Траншевая ипотека' };
  const MON = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
  const ymLabel = (y, m) => MON[m - 1] + ' ' + y;
  const addMonths = (n) => { const d = new Date(); const t = d.getFullYear() * 12 + d.getMonth() + n; return ymLabel(Math.floor(t / 12), (t % 12) + 1); };
  const monthsUntil = (ym) => { const [y, m] = ym.split('-').map(Number); const d = new Date(); return Math.max(1, (y * 12 + m) - (d.getFullYear() * 12 + d.getMonth() + 1)); };
  const annuity = (L, rate, years) => { const m = rate / 1200, n = years * 12; return m ? L * m / (1 - Math.pow(1 + m, -n)) : L / n; };
  const pct = (x) => String(x).replace('.', ',') + ' %';
  const r0 = (x) => rub(Math.round(x / 10) * 10);
  const kvLine = (t) => t.noDiscount ? '<p class="tc-warn">Скидка не действует' + (typeof showFee !== 'undefined' && showFee && t.kvNote ? ' и повышенное КВ не работает' : '') + ' — расчёт от базовой цены.</p>' : '';
  const calcState = { pv: 20, term: 30 };
  // Заметка «есть условия с удорожанием — уточняйте у консультанта» — отдельной плашкой, остальные — мелким текстом.
  const isMore = (n) => /удорожан/i.test(n);
  const moreHtml = (T) => (T.notes || []).filter(isMore).map((n) => '<p class="tc-more">' + esc(n) + '</p>').join('');
  const restNotes = (T) => (T.notes || []).filter((n) => !isMore(n)).map(esc).join(' ');
  function calcHtml(f, zk) {
    const T = termsOf(zk);
    if (!T) return '<p class="zk-none">Условия реализации по этому ЖК ещё не переданы — расчётов нет.</p>';
    const list = T.list.filter((t) => tApplies(t, f));
    const skipped = T.list.length - list.length;
    const P = f.p, P0 = f.p0 || f.p;
    const needPv = list.some((t) => t.kind === 'mortgage' && t.pv == null), needTerm = list.some((t) => t.kind === 'mortgage' && t.term == null);
    let h = '<p class="tc-src">' + esc(T.source) + ' (переданы ' + esc(T.date) + '). ' + esc(T.base) + ' — ' + rub(P) + (f.p0 ? ' (базовая ' + rub(f.p0) + ')' : '') + '.</p>';
    if (needPv || needTerm) h += '<div class="tc-ctl">' + (needPv ? '<label>ПВ для семейной ипотеки <input type="number" min="0" max="90" step="1" data-c="pv" value="' + calcState.pv + '"> %</label>' : '') + (needTerm ? '<label>Срок субсидированной ипотеки <input type="number" min="1" max="30" step="1" data-c="term" value="' + calcState.term + '"> лет</label>' : '') + '<small>В условиях не указаны — значения можно изменить.</small></div>';
    h += '<div class="tc-grid">';
    for (const t of list) {
      let body = '';
      if (t.kind === 'mortgage') {
        const pv = t.pv != null ? t.pv : calcState.pv, years = t.term || calcState.term, L = P * (1 - pv / 100);
        body = '<dl class="tc-kv"><dt>ПВ ' + pct(pv) + '</dt><dd>' + r0(P * pv / 100) + '</dd><dt>Кредит</dt><dd>' + r0(L) + '</dd><dt>Срок</dt><dd>' + years + ' лет</dd></dl>'
          + '<table class="tc-t"><tbody>' + t.rates.map((x) => '<tr><th>' + esc(x[0]) + ' · ' + esc(x[2] || pct(x[1])) + '</th><td>' + r0(annuity(L, x[1], years)) + '<small>/мес</small></td></tr>').join('') + '</tbody></table>';
      } else if (t.kind === 'install') {
        const price = t.noDiscount ? P0 : P, pvA = price * t.pv / 100, rest = price - pvA;
        const n = t.months || monthsUntil(t.until), mp = Math.max(rest * t.pct / 100, t.minMonthly || 0);
        const k = Math.min(n, Math.ceil(rest / mp)), last = Math.max(0, rest - mp * n);
        body = kvLine(t) + '<dl class="tc-kv"><dt>Цена</dt><dd>' + rub(price) + '</dd><dt>ПВ ' + pct(t.pv) + '</dt><dd>' + r0(pvA) + '</dd><dt>Ежемесячно</dt><dd>' + r0(mp) + ' × ' + k + ' мес.</dd>'
          + (last > 0 ? '<dt>В конце срока</dt><dd>' + r0(last) + '</dd>' : '') + '<dt>Срок</dt><dd>' + (t.until ? 'до ' + ymLabel(...t.until.split('-').map(Number)) : n + ' мес.') + '</dd></dl>';
      } else if (t.kind === 'stages') {
        body = '<dl class="tc-kv">' + t.parts.map(([p, lbl, when]) => '<dt>' + pct(p) + ' — ' + esc(lbl) + (typeof when === 'number' ? ' (' + addMonths(when) + ')' : '') + '</dt><dd>' + r0(P * p / 100) + '</dd>').join('') + '</dl>';
      } else if (t.kind === 'tranche') {
        body = '<dl class="tc-kv"><dt>ПВ ' + pct(t.pv) + '</dt><dd>' + r0(P * t.pv / 100) + '</dd><dt>Кредит</dt><dd>' + r0(P * (1 - t.pv / 100)) + '</dd><dt>Первый транш</dt><dd>' + esc(t.first.replace(/ первый транш$/, '')) + '</dd>'
          + (t.minPay ? '<dt>Минимальный платёж</dt><dd>' + rub(t.minPay) + '</dd>' : '') + '<dt>Срок</dt><dd>' + (t.until ? 'до ' + ymLabel(...t.until.split('-').map(Number)) : t.months / 12 + ' ' + (t.months === 24 ? 'года' : 'года')) + '</dd></dl>';
      }
      h += '<article class="tc"><div class="tc-h"><small>' + KIND[t.kind] + (t.bank ? ' · ' + esc(t.bank) : '') + '</small><b>' + esc(t.name) + '</b></div><p class="tc-txt">' + esc(t.text) + '</p>' + body + '</article>';
    }
    h += '</div>';
    if (!list.length) h += '<p class="zk-none">Для этой квартиры подходящих форм оплаты в условиях нет.</p>';
    if (skipped) h += '<p class="tc-note">Ещё ' + skipped + ' ' + (skipped === 1 ? 'форма' : 'формы') + ' оплаты этого ЖК не подходят этой квартире (другой корпус, площадь или комнатность).</p>';
    h += moreHtml(T) + '<p class="tc-note">' + restNotes(T) + ' Расчёт ориентировочный: аннуитетный платёж; в рассрочке ежемесячный платёж считается от остатка после ПВ. Одобрение, лимит кредита и точный график — у банка и застройщика.</p>';
    return h;
  }
  // Условия на странице ЖК — в разделах «Ипотека» и «Рассрочка» (без расчёта по квартире)
  function zkTermsHtml(zk, kinds) {
    const T = termsOf(zk); if (!T) return '';
    const list = T.list.filter((t) => kinds.includes(t.kind)); if (!list.length) return '';
    const fee = typeof showFee !== 'undefined' && showFee;
    return '<div class="tc-grid tc-grid--zk">' + list.map((t) => '<article class="tc"><div class="tc-h"><small>' + KIND[t.kind] + (t.bank ? ' · ' + esc(t.bank) : '') + '</small><b>' + esc(t.name) + '</b></div>'
      + '<p class="tc-txt">' + esc(t.text) + '</p>'
      + (t.rates && t.rates.length > 1 ? '<table class="tc-t"><tbody>' + t.rates.map((x) => '<tr><th>' + esc(x[0]) + '</th><td>' + esc(x[2] || pct(x[1])) + '</td></tr>').join('') + '</tbody></table>' : '')
      + (t.noDiscount ? '<p class="tc-warn">Скидка не действует' + (fee && t.kvNote ? ' и повышенное КВ не работает' : '') + '</p>' : '') + '</article>').join('') + '</div>'
      + moreHtml(T) + '<p class="pg-src">' + esc(T.source) + ' (переданы ' + esc(T.date) + '). ' + esc(T.base) + '. ' + restNotes(T) + ' Расчёт по конкретной квартире — на её странице.</p>';
  }

  (function () {
    const st = document.createElement('style');
    st.textContent = [
      '.tc-src{margin:0;color:var(--muted);font-size:13.5px}.tc-note{margin:0;color:var(--muted);font-size:12.5px;line-height:1.5}',
      '.tc-ctl{display:flex;flex-wrap:wrap;gap:8px 18px;align-items:center;font-size:14px}.tc-ctl input{width:64px;height:32px;border:1px solid var(--line);border-radius:8px;padding:0 8px;font:inherit;background:var(--panel);color:var(--ink)}.tc-ctl small{color:var(--muted)}',
      '.tc-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px}',
      '.tc{border:1px solid var(--line);border-radius:16px;padding:14px 16px;display:grid;gap:8px;align-content:start;background:var(--panel)}',
      '.tc-h{display:grid;gap:2px}.tc-h small{color:var(--accent);font-weight:600;font-size:12px}.tc-h b{font-size:16px}.tc-txt{margin:0;color:var(--muted);font-size:13px;line-height:1.45}',
      '.tc-kv{display:grid;grid-template-columns:1fr auto;gap:4px 12px;margin:0;font-size:14px;font-variant-numeric:tabular-nums}.tc-kv dt{color:var(--muted)}.tc-kv dd{margin:0;font-weight:600;text-align:right}',
      '.tc-t{width:100%;border-collapse:collapse;font-size:14px;font-variant-numeric:tabular-nums}.tc-t th{text-align:left;font-weight:400;color:var(--muted);padding:5px 0;border-top:1px solid var(--line)}.tc-t td{text-align:right;font-weight:700;padding:5px 0;border-top:1px solid var(--line);white-space:nowrap}.tc-t small{font-weight:400;color:var(--muted)}',
      '.tc-more{margin:0 0 6px;background:var(--accent-soft);color:var(--accent);border-radius:12px;padding:10px 14px;font-size:14px;font-weight:600}',
      '.zk-mats{display:flex;flex-wrap:wrap;gap:10px}.zk-mat{display:flex;align-items:center;gap:10px;padding:12px 16px;border:1px solid var(--line);border-radius:14px;background:var(--band);color:var(--ink);text-decoration:none;font-weight:600;font-size:14.5px}.zk-mat:hover{border-color:var(--accent);color:var(--accent)}.zk-mat svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8}.zk-mat i{font-style:normal;color:var(--muted)}',
      '.tc-grid--zk{margin-bottom:10px}.tc-grid--zk .tc{background:var(--band)}',
      '.page .pg-in>section>h2:not(.zk-h){font-size:17px;margin:0 0 10px}',
      '.page .pg-in>h2.zk-h{font-size:22px;margin:14px 0 0}',
      '.tc-warn{margin:0;font-size:12.5px;color:var(--accent);font-weight:600}',
      '.tc-zk ul{margin:0 0 8px;padding-left:18px;display:grid;gap:8px;font-size:14px;line-height:1.45}.tc-zk span{color:var(--muted)}.tc-zk em{color:var(--accent);font-style:normal;font-size:13px}',
    ].join('');
    document.head.appendChild(st);
  })();

  // Лот для презентации клиенту (present.js): только то, что можно показать клиенту — без комиссии и ссылок застройщика.
  // Планировка — растровая копия из фида, если основная — вектор с CDN (сервер SVG не принимает).
  function lotOf(f, data, plan) {
    const it = ITEMS.find((x) => String(x.i) === String(data.zk)) || {}, s0 = it.t && it.t.sub && it.t.sub[0];
    const src = PLAN_LO[plan] || plan || '';
    return { key: data.zk + ':' + f.id, zk: data.name || it.n || '', dev: it.d || '', addr: [it.r, it.a].filter(Boolean).join(', '),
      metro: s0 ? s0[0] + (s0[1] ? ', ' + s0[1] + ' мин ' + (s0[2] === 1 ? 'пешком' : 'транспортом') : '') : (it.m || '').split('; ')[0] || '',
      type: f.r === 'st' ? 'Студия' : TYPES[f.r] || String(f.r), a: f.a ?? null, la: f.la ?? null, ka: f.ka ?? null, fl: f.fl ?? null, fls: f.fls ?? null,
      b: f.b ? bLbl(f.b) : '', sec: f.sec || '', no: f.no || '', q: f.q || '', done: !!f.done, d: f.d || '',
      p: f.p, p0: f.p0 || null, pe: f.pe || '', ppm: f.ppm || null, feat: f.feat || [], plan: /^data:image\/svg/.test(src) ? '' : src };
  }
  const addBtn = (key, short) => (window.KartaPresent && window.KartaPresent.has
    ? '<button type="button" class="' + (short ? 'fd-add' : 'btn wide fm-add') + '" data-pkey="' + esc(key) + '"' + (short ? ' data-short="1"' : '') + ' aria-pressed="false"></button>' : '');
  function flatModal(f, data, getPlans) {
    document.querySelector('.fm-back')?.remove();
    let pl = getPlans()[f.pk];
    const views = [['Планировка', pl || f.pk ? 'P' : ''], ['С мебелью', f.plan2], ['На этаже', f.pos], ['Вид из окна', f.view]].filter((x) => x[1]);
    const rows = [['ЖК', data.name], ['Корпус', f.b], ['Секция', f.sec], ['Квартира', f.no ? '№ ' + f.no : ''], ['Этаж', f.fl != null ? f.fl + (f.fls ? ' из ' + f.fls : '') : ''],
      ['Общая площадь', f.a != null ? sq(f.a) : ''], ['Жилая', f.la != null ? sq(f.la) : ''], ['Кухня', f.ka != null ? sq(f.ka) : ''], ['Отделка', f.d], ['Балкон / лоджия', f.bal || (f.lg ? f.lg + ' лодж.' : '')],
      ['Срок сдачи', f.done ? 'Сдан' : f.q], ['Потолки', f.ch ? String(f.ch).replace('.', ',') + ' м' : ''], ['Вид из окон', f.vw], ['Лот', f.lot]].filter((r) => r[1]);
    // Р-136: квартира — отдельная страница на весь экран (не всплывающее окно); внизу место под расчёты.
    const el = document.createElement('div'); el.className = 'fm-back fp';
    el.innerHTML = '<div class="fp-top"><button class="btn fm-x" type="button">← К ЖК ' + esc(data.name || '') + '</button><span class="fp-crumb">' + esc(data.name || '') + ' · ' + esc(TYPES[f.r] || f.r) + ', ' + sq(f.a) + (f.no ? ' · № ' + esc(f.no) : '') + '</span></div>'
      + '<div class="fm" role="dialog" aria-modal="true" aria-label="Квартира">'
      + '<div class="fm-plan">' + (pl ? '<img src="' + esc(pl) + '" alt="Планировка">' : '<span class="fd-noplan">' + (f.pk ? 'Планировка загружается…' : (isSite(data) ? 'Планировки нет на сайте' : 'Планировки нет в фиде')) + '</span>')
      + (views.length > 1 ? '<div class="fm-tabs">' + views.map((v, i) => '<button type="button" data-v="' + esc(v[1]) + '" aria-pressed="' + (i === 0) + '">' + v[0] + '</button>').join('') + '</div>' : '') + '</div>'
      + '<div class="fm-b"><div class="eyebrow">' + esc(data.name || '') + '</div><h2>' + esc(TYPES[f.r] || f.r) + ', ' + sq(f.a) + '</h2>'
      // Р-133: две цены с подписями — базовая и со скидкой
      + (f.p0 ? '<div class="fm-prices"><div><small>Базовая цена</small><s>' + rub(f.p0) + '</s></div><div class="fin"><small>Цена со скидкой' + (f.pe ? ' · до ' + f.pe.split('-').reverse().join('.') : '') + '</small><b>' + rub(f.p) + '</b></div>'
        + '<span class="fd-save">выгода ' + rub(f.p0 - f.p) + ' · −' + Math.round((1 - f.p / f.p0) * 100) + '%</span><small class="fm-ppm">' + rub(f.ppm) + ' за м² со скидкой</small></div>'
        : '<div class="fm-price"><b>' + rub(f.p) + '</b><small>' + rub(f.ppm) + ' за м²</small></div>')
      // Р-158: в фиде ЛСР есть отдельная цена при покупке в ипотеку
      + (f.pm && f.pm !== f.p ? '<div class="fm-pm"><span>Цена при ипотеке (по фиду)</span><b>' + rub(f.pm) + '</b></div>' : '')
      + addBtn(data.zk + ':' + f.id)
      + '<dl class="zk-kv">' + rows.map(([k, v]) => '<dt>' + k + '</dt><dd>' + esc(v) + '</dd>').join('') + '</dl>'
      + (f.feat && f.feat.length ? '<div class="toks">' + f.feat.map((x) => '<span class="tok">' + esc(x) + '</span>').join('') + '</div>' : '')
      + (f.desc ? '<p class="fm-desc">' + esc(f.desc) + '</p>' : '')
      + (f.url ? '<a class="btn pri wide" href="' + esc(f.url) + '" target="_blank" rel="noopener">Открыть на сайте застройщика ↗</a>' : '')
      + '<p class="pg-src">' + (isSite(data) ? 'С сайта застройщика, ' : 'По фиду застройщика от ') + esc(feedWhen(data)) + '.' + (f.pb === 'site' ? ' Базовая цена — с сайта застройщика.' : '') + ' Бронь и цену уточняйте у застройщика.</p></div>'
      + '<section class="fp-calc"><h3>Расчёты</h3><div class="fp-calc-b">' + calcHtml(f, data.zk) + '</div></section></div>';
    window.KARTA_FLAT = f.id; if (window.kartaSave) window.kartaSave();
    const back = document.activeElement; // фокус после закрытия — туда, откуда открыли
    const close = () => { dropEl(el); document.removeEventListener('keydown', onEsc, true); window.KARTA_FLAT = null; if (window.kartaSave) window.kartaSave(); if (back && back.isConnected) back.focus({ preventScroll: true }); };
    const onEsc = (e) => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) { e.stopImmediatePropagation(); e.preventDefault(); close(); } };
    el.addEventListener('change', (e) => {
      const c = e.target.closest('[data-c]'); if (!c) return;
      const v = Number(c.value); if (!(v >= 0)) return;
      calcState[c.dataset.c] = c.dataset.c === 'term' ? Math.min(30, Math.max(1, Math.round(v))) : Math.min(90, v);
      el.querySelector('.fp-calc-b').innerHTML = calcHtml(f, data.zk);
    });
    el.addEventListener('click', (e) => {
      if (e.target.closest('.fm-x')) return close();
      if (e.target.closest('.fm-add')) { window.KartaPresent.toggle(lotOf(f, data, pl)); return; }
      const b = e.target.closest('.fm-tabs button'); if (!b) return;
      el.querySelectorAll('.fm-tabs button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      const img = el.querySelector('.fm-plan img') || el.querySelector('.fm-plan').insertAdjacentElement('afterbegin', document.createElement('img'));
      el.querySelector('.fm-plan .fd-noplan')?.remove();
      if (b.dataset.v === 'P') img.src = pl; else media(data.zk).then((m) => { const k = b.dataset.v; if (!m) return; if (m.i) { if (m.i[k]) img.src = m.i[k]; return; } if (m.ix && m.ix[k] != null) loadPack('media-' + data.zk + '-i' + m.ix[k]).then((p) => { if (p[k]) img.src = p[k]; }); });
    });
    document.addEventListener('keydown', onEsc, true);
    // Планировки грузятся отдельным файлом: если окно открыли раньше — подставить, когда загрузятся.
    if (!pl && f.pk) loadPlans(data.zk).then((p) => {
      const src = p && p[f.pk]; const box = el.querySelector('.fm-plan'); if (!box) return;
      const ns = box.querySelector('.fd-noplan');
      if (!src) { if (ns) ns.textContent = 'Планировка не загрузилась'; return; }
      pl = src; if (ns) ns.remove();
      const cur = box.querySelector('.fm-tabs button[aria-pressed="true"]');
      if (!cur || cur.dataset.v === 'P') { const img = box.querySelector('img') || box.insertAdjacentElement('afterbegin', document.createElement('img')); img.alt = 'Планировка'; img.src = src; }
    });
    document.body.appendChild(el); el.scrollTop = 0; el.querySelector('.fm-x').focus({ preventScroll: true });
    window.KartaPresent?.sync?.();
    planZoom(el.querySelector('.fm-plan'));
  }

  // ——— Масштаб планировки: колесо мыши, кнопки «−» «+» «⤢», двойной щелчок; при увеличении — перетаскивание ———
  function planZoom(box) {
    if (!box) return;
    let s = 1, x = 0, y = 0, drag = null;
    const bar = document.createElement('div'); bar.className = 'pz'; bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', 'Масштаб планировки');
    bar.innerHTML = '<button type="button" data-z="out" aria-label="Уменьшить">−</button><output>100%</output><button type="button" data-z="in" aria-label="Увеличить">+</button><button type="button" data-z="fit" aria-label="Сбросить масштаб" title="Целиком">⤢</button>';
    box.appendChild(bar);
    const img = () => box.querySelector('img');
    const set = (ns, cx, cy, anim) => {
      const im = img(); if (!im) return;
      ns = Math.min(8, Math.max(1, ns));
      if (cx == null) { cx = im.offsetWidth / 2; cy = im.offsetHeight / 2; } // точка в координатах картинки до сдвига
      x = cx - (cx - x) * ns / s; y = cy - (cy - y) * ns / s; s = ns;
      if (s === 1) x = y = 0;
      else { const w = im.offsetWidth, h = im.offsetHeight; x = Math.min(0, Math.max(w - w * s, x)); y = Math.min(0, Math.max(h - h * s, y)); } // не уводить край внутрь
      im.style.transition = anim ? 'transform .22s cubic-bezier(.2,.8,.2,1)' : 'none';
      im.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + s + ')';
      bar.querySelector('output').textContent = Math.round(s * 100) + '%';
      box.classList.toggle('pz-on', s > 1);
    };
    const at = (e) => { const r = img().getBoundingClientRect(); return [e.clientX - r.left + x, e.clientY - r.top + y]; }; // курсор → координаты до сдвига
    bar.addEventListener('click', (e) => { const b = e.target.closest('[data-z]'); if (!b) return; const z = b.dataset.z; set(z === 'fit' ? 1 : z === 'in' ? s * 1.5 : s / 1.5, null, null, true); });
    box.addEventListener('wheel', (e) => {
      if (!img() || e.target.closest('.pz,.fm-tabs')) return;
      if (s === 1 && e.deltaY > 0 && !e.ctrlKey) return; // целиком и прокрутка вниз — листаем страницу
      e.preventDefault();
      const [cx, cy] = at(e); set(s * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018)), cx, cy, false);
    }, { passive: false });
    box.addEventListener('dblclick', (e) => { if (!img() || e.target.closest('.pz,.fm-tabs')) return; const [cx, cy] = at(e); set(s > 1 ? 1 : 2.5, cx, cy, true); });
    box.addEventListener('pointerdown', (e) => { if (s === 1 || e.button !== 0 || e.target.closest('.pz,.fm-tabs')) return; drag = [e.clientX - x, e.clientY - y]; box.setPointerCapture(e.pointerId); box.classList.add('pz-drag'); e.preventDefault(); });
    box.addEventListener('pointermove', (e) => { if (!drag) return; const sx = s; x = e.clientX - drag[0]; y = e.clientY - drag[1]; s = sx; set(s, img().offsetWidth / 2, img().offsetHeight / 2, false); });
    const up = () => { drag = null; box.classList.remove('pz-drag'); };
    box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up);
    box.addEventListener('load', () => { s = 1; set(1, null, null, false); }, true); // другая картинка (вкладки «С мебелью», «На этаже») — целиком
  }

  // Лоты под фильтры карты (flatOk в app.js: поля квартиры, комнатность, цена, отделка, срок сдачи)
  let layOpen = false; // «Варианты планировок» раскрыты — помнится между ЖК
  const lotsOf = (flats) => (typeof flatOk === 'function' ? flats.filter((f) => flatOk(f)) : flats);
  function devSite(data) {
    const u = (data.meta && data.meta.site) || ((data.flats || []).find((f) => f.url) || {}).url || '';
    try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? (data.meta && data.meta.site ? x.href : x.origin) : ''; } catch (e) { return ''; }
  }
  function section(data) {
    const sec = document.createElement('section'); sec.className = 'fd';
    let all = lotsOf(data.flats);
    const blds = [...new Set(data.flats.map((f) => f.b).filter(Boolean))].sort(byNum);
    const st = { q: '', b: '', view: 'table', open: {} };
    const qKey = (q) => { const m = /^(I{1,3}|IV)\s*кв\.\s*(\d{4})/.exec(q || ''); return m ? +m[2] * 10 + ['I', 'II', 'III', 'IV'].indexOf(m[1]) : q === 'Сдан' ? 0 : 1e6; };
    const qs = [...new Set(data.flats.map((f) => (f.done ? 'Сдан' : f.q)).filter(Boolean))].sort((a, b) => qKey(a) - qKey(b));
    // Сайт застройщика — из фида (meta.site, иначе сайт ссылки на квартиру). Блок есть только у ЖК с фидом: подключат фид — появится и кнопка
    const site = devSite(data);
    sec.innerHTML = '<div class="fd-hd"><h2>Квартиры в продаже</h2>' + (safeUrl(site) ? '<a class="btn fd-dev" href="' + safeUrl(site) + '" target="_blank" rel="noopener">Перейти на сайт застройщика ↗</a>' : '') + '</div>'
      + (isSite(data) ? '<p class="fd-upd">Обновлено с сайта застройщика <b>' + esc(feedWhen(data)) + '</b> · обновляется автоматически каждый час</p>'
        : '<p class="fd-upd">Обновлено по фиду застройщика от <b>' + esc(feedWhen(data)) + '</b> · обновляется автоматически каждый день</p>')
      + '<p class="fd-upd fd-note" hidden></p>'
      + '<div class="fd-top"><label class="fd-q">' + ICON.q + '<input type="search" placeholder="Поиск по номеру квартиры" aria-label="Поиск по номеру квартиры"></label><span class="fd-cnt"></span></div>'
      + '<div class="fd-top"><div class="fd-tabs" role="group" aria-label="Вид"><button type="button" data-view="table" aria-pressed="true">' + ICON.table + 'Таблица</button><button type="button" data-view="chess" aria-pressed="false">' + ICON.chess + 'Квартиры на шахматке</button></div>'
      + (blds.length > 1 ? '<div class="fd-bar"><select aria-label="Корпус"><option value="">Все корпуса</option>' + blds.map((b) => '<option value="' + esc(b) + '">' + esc(bLbl(b)) + '</option>').join('') + '</select></div>' : '') + '</div>'
      + '<div class="fd-body"></div>'
      + '<button class="btn fd-laybtn" type="button" aria-expanded="' + layOpen + '"></button><div class="fd-lay"' + (layOpen ? '' : ' hidden') + '>'
      + '<div class="fd-ch2"><h3>Все квартиры <span class="fd-n"></span></h3><div class="fd-bar"><span class="fd-types"></span>'
      // Р-135: выбор корпуса и срока сдачи для карточек (очередей в фиде нет — срок сдачи вместо них)
      + (blds.length > 1 ? '<select data-k="cb" aria-label="Корпус"><option value="">Все корпуса</option>' + blds.map((b) => { const q = (all.find((f) => f.b === b) || {}); return '<option value="' + esc(b) + '">' + esc(bLbl(b)) + (q.done ? ' · сдан' : q.q ? ' · ' + esc(q.q) : '') + '</option>'; }).join('') + '</select>' : '')
      + (qs.length > 1 ? '<select data-k="cq" aria-label="Срок сдачи"><option value="">Все сроки сдачи</option>' + qs.map((q) => '<option value="' + esc(q) + '">' + esc(q) + '</option>').join('') + '</select>' : '')
      + '<select data-k="sort" aria-label="Сортировка"><option value="p">Сначала дешевле</option><option value="-p">Сначала дороже</option><option value="a">По площади</option><option value="ppm">По цене за м²</option><option value="fl">По этажу</option>' + (all.some((f) => f.p0) ? '<option value="disc">Сначала со скидкой</option>' : '') + '</select></div></div>'
      + '<div class="fd-cards"></div><button class="btn fd-cmore" type="button" hidden></button></div>'
      + '<p class="pg-src">' + (isSite(data) ? 'Сайт застройщика, планировки — с его сайта' : 'Фид застройщика' + (data.source === 'file' ? ' (файл)' : '')) + '. Только свободные квартиры; бронь и цену уточняйте у застройщика.</p>';
    const body = sec.querySelector('.fd-body');

    let plans = {};
    const match = (f) => (!st.b || f.b === st.b) && (!st.q || String(f.no).includes(st.q) || String(f.id).includes(st.q));
    const flatRows = (list) => list.map((f) => '<tr class="fd-tr" data-fid="' + esc(f.id) + '"><td class="fd-pth">' + (f.pk && plans[f.pk] ? '<img src="' + esc(plans[f.pk]) + '" alt="Планировка" loading="lazy">' : '') + '</td><td>' + esc(f.b || '—') + (f.sec ? ' <small>с.' + esc(f.sec) + '</small>' : '') + '</td><td>№ ' + esc(f.no || '—') + '</td>'
      + '<td>' + esc(f.fl ?? '—') + (f.fls ? '<small>/' + esc(f.fls) + '</small>' : '') + '</td><td>' + sq(f.a) + (f.ka ? ' <small>кухня ' + String(f.ka).replace('.', ',') + '</small>' : '') + '</td>'
      + '<td>' + esc(f.d || '—') + '</td><td class="r"><b>' + rub(f.p) + '</b></td><td class="r">' + rub(f.ppm) + '</td></tr>').join('');

    function table(list) {
      // Р-161: группа — каждый корпус отдельно (раньше корпуса с одним сроком сдачи объединялись); в заголовке — корпус и срок.
      const groups = new Map();
      for (const f of list) { const k = (f.b || '') + '\u0001' + (f.done ? 'Сдан' : f.q || 'Срок не указан'); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(f); }
      const keyB = (k) => k.split('\u0001')[0];
      return [...groups].sort((x, y) => byNum(keyB(x[0]), keyB(y[0]))).map(([k, fl]) => { const g = k.split('\u0001')[1];
        const bs = [...new Set(fl.map((f) => f.b).filter(Boolean))].sort(byNum);
        const head = (bs.length ? (bs.every((x) => /^\d/.test(x)) ? (bs.length > 1 ? 'Корпуса ' : 'Корпус ') + bs.join(', ') : bs.join(', ')) + ' · ' : '') + g;
        const rows = ORDER.filter((t) => fl.some((f) => f.r === t)).map((t) => {
          const xs = fl.filter((f) => f.r === t).sort((a, b) => (a.p ?? 9e15) - (b.p ?? 9e15));
          const as = xs.map((f) => f.a).filter((x) => x != null), ps = xs.map((f) => f.p).filter((x) => x != null);
          const key = g + '|' + t, open = !!st.open[key] || !!st.q, shown = st.open[key + '#'] || 20;
          return '<button class="fd-row" type="button" data-key="' + esc(key) + '" aria-expanded="' + open + '"><span class="t">' + TYPES[t] + '</span>'
            + '<span class="a">' + (as.length ? range(Math.min(...as), Math.max(...as), sq) : '—') + '</span>'
            + '<span class="p">' + (ps.length ? range(Math.min(...ps), Math.max(...ps), rub) : '—') + '</span>'
            + '<span class="n">' + kv(xs.length) + '</span>' + ICON.down + '</button>'
            + (open ? '<div class="fd-list"><div class="tw"><table><thead><tr><th>План</th><th>Корпус</th><th>Квартира</th><th>Этаж</th><th>Площадь</th><th>Отделка</th><th class="r">Цена</th><th class="r">За м²</th></tr></thead><tbody>' + flatRows(xs.slice(0, shown)) + '</tbody></table></div>'
              + (xs.length > shown ? '<button class="btn more" type="button" data-more="' + esc(key) + '">Показать ещё · ' + (xs.length - shown) + '</button>' : '') + '</div>' : '');
        }).join('');
        return '<div class="fd-grp"><div class="fd-gh"><h3>' + esc(head) + '</h3><b>' + kv(fl.length) + '</b></div><div class="fd-rows">' + rows + '</div></div>';
      }).join('');
    }

    function chess(list) {
      // Шахматка: корпус → этажи сверху вниз → свободные квартиры по номерам. Занятые и проданные в фиде не приходят.
      const types = ORDER.filter((t) => list.some((f) => f.r === t));
      const leg = '<div class="fd-leg">' + types.map((t) => '<span><i class="fd-cell t-' + t + '"></i>' + TYPES[t] + '</span>').join('') + '<span>· в шахматке только свободные квартиры</span></div>';
      const bs = [...new Set(list.map((f) => f.b))].sort(byNum);
      return leg + '<div class="fd-ch">' + bs.map((b) => {
        const fl = list.filter((f) => f.b === b);
        const floors = [...new Set(fl.map((f) => f.fl))].sort((x, y) => (y ?? 0) - (x ?? 0));
        const fls = Math.max(0, ...fl.map((f) => f.fls || 0));
        return '<div class="fd-b"><h3>' + esc(bLbl(b || '—')) + ' <span>· ' + (fls ? esc(fls) + ' этажей · ' : '') + kv(fl.length) + '</span></h3>'
          + floors.map((n) => '<div class="fd-fl"><span>' + esc(n ?? '—') + ' эт.</span><div class="fd-cells">'
            + fl.filter((f) => f.fl === n).sort((x, y) => byNum(x.no, y.no)).map((f) => '<button class="fd-cell t-' + esc(f.r) + (st.q ? ' hit' : '') + '" type="button" data-fid="' + esc(f.id) + '" title="'
              + esc('Кв. ' + f.no + (f.sec ? ', секция ' + f.sec : '') + ' · ' + (TYPES[f.r] || f.r) + ' · ' + sq(f.a) + ' · ' + rub(f.p) + (f.ppm ? ' (' + rub(f.ppm) + '/м²)' : '') + ' · отделка ' + (f.d || '—')) + '">'
              + '<b>№' + esc(f.no) + ' · ' + esc(SHORT[f.r]) + '</b>' + sq(f.a).replace(' м²', '') + ' м² · ' + (f.p ? mln(f.p) + ' млн' : '—') + '</button>').join('')
            + '</div></div>').join('') + '</div>';
      }).join('') + '</div>';
    }

    // Карточки квартир, как на сайте trade-in-prostor/brusnika (Р-129)
    if (data.plans) loadPlans(data.zk).then((p) => { plans = p || {}; draw(); });
    st.ct = ''; st.cb = ''; st.cq = ''; st.sort = 'p'; st.shownC = 24;
    const planImg = (f) => (f.pk && plans[f.pk] ? '<img src="' + esc(plans[f.pk]) + '" alt="Планировка" loading="lazy">' : '<span class="fd-noplan">' + (data.plans && f.pk ? 'планировка загружается…' : 'Планировки нет в фиде') + '</span>');
    const cardHtml = (f) => '<article class="fd-card" data-fid="' + esc(f.id) + '" tabindex="0"><div class="fd-plan">' + planImg(f) + addBtn(data.zk + ':' + f.id, true) + (f.p0 ? '<span class="fd-sale">−' + Math.round((1 - f.p / f.p0) * 100) + '%</span>' : '') + '</div>'
      + '<div class="fd-cb"><div class="fd-ttl"><h4>' + esc(TYPES[f.r] || f.r) + ', ' + sq(f.a) + '</h4><span>Подробнее</span></div>'
      + '<div class="fd-facts"><div><small>Этаж</small><b>' + esc(f.fl ?? '—') + (f.fls ? ' из ' + esc(f.fls) : '') + '</b></div><div><small>Сдача</small><b>' + esc(f.done ? 'Сдан' : f.q || '—') + '</b></div><div><small>За м²</small><b>' + rub(f.ppm) + '</b></div></div>'
      + '<div class="fd-prices">' + (f.p0 ? '<div class="fd-pl"><span>Базовая цена</span><s>' + rub(f.p0) + '</s></div><div class="fd-fin"><small>Цена со скидкой' + (f.pe ? ' до ' + esc(String(f.pe).slice(8, 10) + '.' + String(f.pe).slice(5, 7)) : '') + '</small><b>' + rub(f.p) + '</b><span class="fd-save">выгода ' + rub(f.p0 - f.p) + '</span></div>'
        : '<div class="fd-fin"><small>Цена</small><b>' + rub(f.p) + '</b></div>') + '</div>'
      + '<div class="fd-meta">' + esc([bLbl(f.b || '—'), f.no ? '№ ' + f.no : '', f.d].filter(Boolean).join(' · ')) + '</div></div>'
      + (f.url ? '<a class="fd-site" href="' + esc(f.url) + '" target="_blank" rel="noopener">Открыть на сайте застройщика ↗</a>' : '') + '</article>';
    const cardsList = () => {
      let l = all.filter(match).filter((f) => (!st.ct || f.r === st.ct) && (!st.cb || f.b === st.cb) && (!st.cq || (f.done ? 'Сдан' : f.q) === st.cq));
      if (st.sort === 'disc') l = l.slice().sort((a, b) => (b.p0 ? b.p0 - b.p : 0) - (a.p0 ? a.p0 - a.p : 0) || a.p - b.p);
      else { const k = st.sort.replace('-', ''), d = st.sort[0] === '-' ? -1 : 1; l = l.slice().sort((a, b) => ((a[k] ?? 9e15) - (b[k] ?? 9e15)) * d); }
      return l;
    };
    function drawCards() {
      const l = cardsList();
      sec.querySelector('.fd-n').textContent = '· ' + l.length;
      sec.querySelector('.fd-laybtn').textContent = (layOpen ? 'Скрыть варианты планировок' : 'Показать варианты планировок') + ' · ' + l.length;
      const types = ORDER.filter((t) => all.some((f) => f.r === t));
      sec.querySelector('.fd-types').innerHTML = '<button class="chip" type="button" data-ct="" aria-pressed="' + !st.ct + '">Все</button>' + types.map((t) => '<button class="chip" type="button" data-ct="' + t + '" aria-pressed="' + (st.ct === t) + '">' + TYPES[t] + '</button>').join('');
      sec.querySelector('.fd-cards').innerHTML = l.slice(0, st.shownC).map(cardHtml).join('') || '<p class="fd-empty">Нет квартир с такими условиями</p>';
      window.KartaPresent?.sync?.();
      const more = sec.querySelector('.fd-cmore'); more.hidden = l.length <= st.shownC; more.textContent = 'Показать ещё · ' + (l.length - st.shownC);
    }
    const openFlat = (id) => { const f = all.find((x) => String(x.id) === String(id)); if (f) flatModal(f, data, () => plans); };
    // Р-137: квартира открывается в новой вкладке браузера — та же карта со ссылкой на состояние (ЖК + квартира).
    // Если браузер не дал открыть вкладку — открываем на месте.
    const openFlatTab = (id) => {
      if (!canTab()) { openFlat(id); return; }
      let w = null;
      try {
        const o = window.kartaState ? window.kartaState() : {};
        Object.assign(o, { sel: data.zk, pg: true, fl: id });
        w = window.open(location.pathname + '#s=' + encodeURIComponent(JSON.stringify(o)), '_blank');
      } catch (e) { w = null; }
      if (!w) openFlat(id);
    };
    const draw = () => {
      const list = all.filter(match);
      drawCards();
      sec.querySelector('.fd-cnt').textContent = kv(list.length);
      const note = sec.querySelector('.fd-note'); note.hidden = all.length >= data.flats.length;
      note.innerHTML = 'По фильтрам подходят <b>' + all.length + ' из ' + data.flats.length + '</b> лотов — остальные скрыты. Чтобы увидеть все, сбросьте фильтры.';
      body.innerHTML = list.length ? (st.view === 'table' ? table(list) : chess(list)) : '<p class="fd-empty">' + (st.q ? 'Квартира № ' + esc(st.q) + ' не найдена среди свободных' : 'Нет квартир') + '</p>';
    };
    sec.addEventListener('click', (e) => {
      if (e.target.closest('a')) return;
      const ad = e.target.closest('.fd-add'); if (ad) { const f = data.flats.find((x) => data.zk + ':' + x.id === ad.dataset.pkey); if (f) window.KartaPresent.toggle(lotOf(f, data, f.pk && plans[f.pk])); return; }
      const ct = e.target.closest('[data-ct]'); if (ct) { st.ct = ct.dataset.ct; st.shownC = 24; drawCards(); return; }
      const lb = e.target.closest('.fd-laybtn');
      if (lb) { layOpen = !layOpen; lb.setAttribute('aria-expanded', String(layOpen)); sec.querySelector('.fd-lay').hidden = !layOpen; drawCards(); return; }
      if (e.target.closest('.fd-cmore')) { st.shownC += 48; drawCards(); return; }
      const fl = e.target.closest('[data-fid]'); if (fl) { openFlatTab(fl.dataset.fid); return; }
      const v = e.target.closest('[data-view]');
      if (v) { st.view = v.dataset.view; sec.querySelectorAll('[data-view]').forEach((x) => x.setAttribute('aria-pressed', String(x === v))); draw(); return; }
      const m = e.target.closest('[data-more]'); if (m) { const k = m.dataset.more + '#'; st.open[k] = (st.open[k] || 20) + 60; draw(); return; }
      const r = e.target.closest('.fd-row'); if (r) { const k = r.dataset.key; st.open[k] = !st.open[k]; draw(); }
    });
    sec.querySelector('.fd-q input').addEventListener('input', (e) => { st.q = e.target.value.replace(/\D/g, ''); draw(); });
    sec.querySelector('select:not([data-k])')?.addEventListener('change', (e) => { st.b = e.target.value; draw(); });
    sec.querySelector('select[data-k="sort"]').addEventListener('change', (e) => { st.sort = e.target.value; st.shownC = 24; drawCards(); });
    for (const k of ['cb', 'cq']) sec.querySelector('select[data-k="' + k + '"]')?.addEventListener('change', (e) => { st[k] = e.target.value; st.shownC = 24; drawCards(); });
    sec.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('.fd-card')) openFlatTab(e.target.dataset.fid); });
    draw();
    // фильтры (строка фильтров стоит в этом блоке) — пересчёт на месте, без перестройки блока
    sec.refilter = () => { all = lotsOf(data.flats); draw(); };
    if (window.KARTA_PENDING_FLAT) { const id = window.KARTA_PENDING_FLAT; window.KARTA_PENDING_FLAT = null; setTimeout(() => openFlat(id)); }
    return sec;
  }

  // ——— Страница ЖК по разделам, как в кабинете застройщика (Р-120) ———
  // Вкладки сверху, ниже разделы. Только данные, которые есть (TrendAgent, фид застройщика); иначе «Нет информации».
  const TABS = [
    ['flats', 'Квартиры', '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 12h7v9M14 3v6h7"/>'],
    ['map', 'Карта', '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14"/>'],
    ['plan', 'План комплекса', '<path d="M4 21V7l8-4 8 4v14M9 21v-4h6v4M9 9h.01M15 9h.01M9 13h.01M15 13h.01"/>'],
    ['about', 'Об объекте', '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h6"/>'],
    ['promo', 'Акции', '<path d="M12 3c1 4 6 5 6 10a6 6 0 0 1-12 0c0-3 2-4 2-7 2 1 3 3 3 5 1-2 1-5 1-8z"/>'],
    ['mortgage', 'Ипотека', '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18"/>'],
    ['install', 'Рассрочка', '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'],
    ['files', 'Презентации', '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M9 15l2 2 4-4"/>'],
  ];
  const css2 = document.createElement('style');
  css2.textContent = [
    '.zk-nav{position:relative;z-index:2;background:var(--band);margin:0 -4px;padding:8px 4px 0;border-bottom:1px solid var(--line);display:flex;gap:4px;overflow-x:auto;scrollbar-width:none}',
    '.zk-nav::-webkit-scrollbar{display:none}',
    '.zk-nav a{flex:none;display:flex;flex-direction:column;align-items:center;gap:5px;padding:6px 7px 10px;color:var(--ink);text-decoration:none;font-size:13px;font-weight:500;border-bottom:2px solid transparent;white-space:nowrap}',
    '.zk-nav a svg{width:24px;height:24px;fill:none;stroke:var(--accent);stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}',
    '.zk-nav a.no{color:var(--muted)}.zk-nav a.no svg{stroke:var(--muted)}',
    '.zk-nav a.on{border-bottom-color:var(--accent)}',
    '.zk-h{margin:14px 0 -4px;font-size:22px;font-weight:700;scroll-margin-top:110px}',
    '.zk-none{color:var(--muted);margin:0}',
    '.zk-mini{height:360px;border-radius:18px;overflow:hidden;background:var(--map-out,var(--soft))}',
    '.zk-kv{margin:0;display:grid;grid-template-columns:minmax(140px,max-content) 1fr;gap:8px 16px;font-size:14.5px}.zk-kv dt{color:var(--muted)}.zk-kv dd{margin:0}',
    '.zk-files a{display:inline-flex;align-items:center;gap:8px;color:var(--accent);font-weight:500;text-decoration:none}.zk-files a:hover{text-decoration:underline}',
  ].join('');
  document.head.appendChild(css2);

  const none = '<p class="zk-none">Нет информации</p>';
  const kvs = (rows) => (rows.length ? '<dl class="zk-kv">' + rows.map(([k, v]) => '<dt>' + esc(k) + '</dt><dd>' + v + '</dd>').join('') + '</dl>' : '');
  const passOf = (it, re) => ((it.t && it.t.pass) || []).filter((p) => p[1] && re.test(p[0] + ' ' + p[1]));

  const cv = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  // Мини-карта на странице ЖК — та же открытая карта (basemap.js): сам ЖК и соседние ЖК. Прежняя карта уничтожается — иначе утекают WebGL-контексты.
  let mini = null;
  function miniMap(el, it) {
    if (mini) mini.destroy();
    mini = kmap(el, { center: [it.la, it.lo], zoom: 13, min: 9, wheel: false });
    // ширина раздела меняется после загрузки фида (сетка страницы) — карта подстраивается под рамку
    if (typeof ResizeObserver !== 'undefined') { const m0 = mini; new ResizeObserver((_, o) => { if (mini !== m0) o.disconnect(); else m0.gl.resize(); }).observe(el); }
    for (const x of ITEMS) if (x !== it && Math.abs(x.la - it.la) < 0.15 && Math.abs(x.lo - it.lo) < 0.25) {
      const d = document.createElement('div'); d.className = 'mm-dot'; d.title = x.n; mini.add(mini.marker([x.la, x.lo], d));
    }
    const me = document.createElement('div'); me.className = 'mm-me'; me.innerHTML = '<span>' + esc(it.n) + '</span>';
    mini.add(mini.marker([it.la, it.lo], me));
  }
  window.kartaMiniClose = () => { if (mini) { mini.destroy(); mini = null; } };

  function restructure(it) {
    const pg = document.getElementById('page'); const inn = pg.querySelector('.pg-in'); if (!inn || inn.querySelector('.zk-nav')) return;
    const secs = {}; inn.querySelectorAll(':scope > section').forEach((s) => { const h = s.querySelector('h2'); if (h) secs[h.textContent.trim()] = s; });
    const tail = inn.querySelector('.pg-src'), facts = inn.querySelector('.facts');
    const pay = (it.pay || '') + ' ' + passOf(it, /оплат/i).map((p) => p[1]).join(' ');
    const has = { flats: true, parking: passOf(it, /паркинг/i).length > 0, map: true, about: true, decor: !!(it.f || passOf(it, /отделк/i).length),
      mortgage: /ипотек/i.test(pay), install: /рассроч/i.test(pay) };
    const nav = document.createElement('nav'); nav.className = 'zk-nav'; nav.setAttribute('aria-label', 'Разделы ЖК');
    nav.innerHTML = TABS.map(([id, t, ic]) => '<a href="#zk-' + id + '" data-id="' + id + '" class="' + (has[id] ? '' : 'no') + '"><svg viewBox="0 0 24 24">' + ic + '</svg>' + t + '</a>').join('');
    const anchorNav = inn.querySelector('.badges') || inn.querySelector('.pg-addr') || facts || inn.firstChild; anchorNav.after(nav);
    const blocks = [];
    const head = (id, t) => { const h = document.createElement('h2'); h.className = 'zk-h'; h.id = 'zk-' + id; h.textContent = t; return h; };
    const box = (html) => { const s = document.createElement('section'); s.innerHTML = html; return s; };
    // Квартиры: цены по комнатности TrendAgent (+ фид застройщика, добавляется позже)
    blocks.push(head('flats', 'Квартиры'));
    if (secs['Квартиры']) { secs['Квартиры'].querySelector('h2').textContent = 'Цены по комнатности · TrendAgent'; blocks.push(secs['Квартиры']); }
    const mapSec = box('<div class="zk-mini"></div><p class="pg-src">Подложка © участники OpenStreetMap. Серые точки — другие ЖК рядом.</p>');
    blocks.push(head('map', 'Карта'), mapSec);
    // Р-155: пустые разделы («Нет информации») и повторы не показываем: «План комплекса», «Акции», «Файлы»,
    // «Характеристики», «Транспорт», «Оплата и документы», «Для агента» — эти данные есть в описании и сводке справа.
    blocks.push(head('about', 'Об объекте'));
    for (const k of ['Об объекте', 'Корпуса']) if (secs[k]) blocks.push(secs[k]);
    for (const k of ['Характеристики', 'Транспорт', 'Оплата и документы', 'Для агента']) if (secs[k]) secs[k].remove();
    if (secs['Расположение']) secs['Расположение'].remove(); // Р-154: регион, округ, район и адрес уже в шапке и сводке
    const decRows = passOf(it, /отделк/i);
    const bf = ((it.t && it.t.bld) || []).filter((b) => b[6]).map((b) => ['Корпус ' + b[0], esc(b[6])]);
    const decSec = box((decRows.length || it.f || bf.length) ? kvs([...(it.f ? [["По выгрузке", esc(it.f)]] : []), ...decRows.map((p) => [p[0], esc(p[1])]), ...bf]) : none);
    decSec.dataset.zk = 'decor';
    const mort = passOf(it, /ипотек|ПВ|эскроу/i), inst = passOf(it, /рассроч/i);
    const tz = termsOf(it.i); if (tz) { has.mortgage = has.mortgage || tz.list.some((t) => t.kind === 'mortgage' || t.kind === 'tranche'); has.install = has.install || tz.list.some((t) => t.kind === 'install' || t.kind === 'stages'); }
    const mortSec = box(tz ? (zkTermsHtml(it.i, ['mortgage', 'tranche']) || none) : (has.mortgage ? kvs([['Оплата', esc(it.pay || '—')], ...mort.filter((p) => !/^Оплата$/i.test(p[0])).map((p) => [p[0], esc(p[1])])]) + '<p class="zk-none">Банки и ставки — нет информации; уточняйте условия у застройщика.</p>' : none));
    mortSec.dataset.zk = 'mortgage';
    if (!mortSec.querySelector('.zk-none') || mortSec.textContent.trim() !== 'Нет информации') blocks.push(head('mortgage', 'Ипотека'), mortSec);
    const instSec = box(tz ? (zkTermsHtml(it.i, ['install', 'stages']) || none) : has.install ? kvs([['Оплата', esc(it.pay || '—')], ...inst.map((p) => [p[0], esc(p[1])])]) + '<p class="zk-none">Условия рассрочки — нет информации.</p>' : none); if (instSec.textContent.trim() !== 'Нет информации') blocks.push(head('install', 'Рассрочка'), instSec);
    // Р-157: презентации и материалы застройщика — ссылки (папки на Google Диске застройщика)
    const mats = (window.KARTA_MATS || {})[String(it.i)];
    if (mats) blocks.push(head('files', 'Презентации'), box('<div class="zk-mats">' + mats.links.map((l) => '<a class="zk-mat" href="' + esc(l.url) + '" target="_blank" rel="noopener"><svg viewBox="0 0 24 24"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/></svg><span>' + esc(l.title) + '</span><i>↗</i></a>').join('') + '</div><p class="pg-src">' + esc(mats.source) + '. Открывается на Google Диске; нужен доступ к папке.</p>'));
    blocks.forEach((b) => (tail ? tail.before(b) : inn.appendChild(b)));
    nav.querySelectorAll('a').forEach((a) => { if (!document.getElementById('zk-' + a.dataset.id)) a.remove(); });
    miniMap(mapSec.querySelector('.zk-mini'), it);
    nav.addEventListener('click', (e) => { const a = e.target.closest('a'); if (!a) return; e.preventDefault(); document.getElementById('zk-' + a.dataset.id).scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    // Прежний наблюдатель (страница другого ЖК) отключается — иначе копились бы с каждым открытием
    pg._navIO?.disconnect();
    const io = pg._navIO = new IntersectionObserver((es) => { for (const x of es) if (x.isIntersecting) nav.querySelectorAll('a').forEach((a) => a.classList.toggle('on', 'zk-' + a.dataset.id === x.target.id)); }, { root: pg, rootMargin: '-120px 0px -70% 0px' });
    inn.querySelectorAll('.zk-h').forEach((h) => io.observe(h));
  }

  // ——— Страница ЖК на широком экране: колонка справа с данными карточки (Р-132) ———
  // Справа от верха страницы (заголовок, разделы, фото) — сводка: метро, адрес, срок, цены по комнатности, оплата, выгода.
  // Р-134: сводка не закреплена; ниже неё квартиры и остальные разделы — на всю ширину.
  (function () {
    const st = document.createElement('style');
    st.textContent = [
      '.page .pg-in.zk-2 .facts{display:none}',
      '@media (max-width:1179px){.page .pg-in.zk-2>*{order:2}.page .pg-in.zk-2>.zk-t{order:0}.page .pg-in.zk-2>.zk-side{order:1}}',
      '@media (min-width:1180px){',
      '.page .pg-in.zk-2{max-width:1440px;grid-template-columns:minmax(0,1fr) 340px;column-gap:28px;align-items:start}',
      '.page .pg-in.zk-2>*{grid-column:1/-1;min-width:0}',
      '.page .pg-in.zk-2>.zk-t,.page .pg-in.zk-2>#zk-flats,.page .pg-in.zk-2>#zk-flats+*{grid-column:1}',
      '.page .pg-in.zk-2>.zk-side{display:block;grid-column:2;grid-row:var(--zr);align-self:start}',
      '.page .pg-in.zk-2 .fd-cards{grid-template-columns:repeat(auto-fill,minmax(300px,1fr))}',
      '.zk-side-in{background:var(--panel);border:1px solid var(--line);border-radius:20px;padding:4px 0 14px}',
      '.zk-side-in .zc-body h2{font-size:19px}',
      '.zk-side .zk-side-btn{margin:10px 0 0;width:100%}',
      '.page .gal[style*="--gh"] .g0{height:var(--gh)}',
      '.page .gal[style*="--gh"] .gth{max-height:var(--gh);grid-auto-rows:calc((var(--gh) - (var(--gr) - 1) * 10px) / var(--gr))}',
      '}',
    ].join('');
    document.head.appendChild(st);
  })();
  function pageSide(it) {
    const pg = document.getElementById('page'); const inn = pg && pg.querySelector('.pg-in'); if (!inn || inn.classList.contains('zk-2')) return inn && pg.querySelector('.zk-side');
    // Верх страницы — всё до заголовка «Квартиры»; сводка стоит рядом с ним, в тех же строках сетки.
    const kids = [...inn.children]; const stop = kids.findIndex((x) => x.id === 'zk-flats');
    const top = (stop > 0 ? kids.slice(0, stop) : kids.slice(0, 1)).filter((x) => !x.classList.contains('facts'));
    top.forEach((x) => x.classList.add('zk-t'));
    const side = document.createElement('aside'); side.className = 'zk-side'; side.setAttribute('aria-label', 'Кратко о ЖК');
    // Р-138: сводка начинается на уровне фото ЖК (строка галереи), а не с самого верха страницы.
    const gi = top.findIndex((x) => x.classList.contains('gal') || x.querySelector('.gal'));
    const from = gi > 0 ? gi : 0;
    // + 2 строки: заголовок «Квартиры» и блок квартир идут слева от сводки — под фото нет пустоты (фото не выше окна)
    side.style.setProperty('--zr', (from + 1) + ' / span ' + (Math.max(1, top.length - from) + 2)); // строки сетки — только на широком экране
    inn.prepend(side); inn.classList.add('zk-2');
    passport(it, null, side);
    fitGallery(side);
    return side;
  }
  // Р-170: шапка ЖК по инструкции (формат TrendAgent): цена и наличие, сводки условий со ссылками на разделы,
  // сроки сдачи по корпусам, паспорт проекта. Срок сдачи и срок ключей — разными строками. Паркинг не показываем (Р-151).
  const QN = ['I', 'II', 'III', 'IV'];
  const qtr = (d) => { const [y, m] = (d || '').split('-'); return y && m ? QN[Math.floor((m - 1) / 3)] + ' кв. ' + y : ''; };
  const PASS_LBL = { 'Класс недвижимости': 'Класс', 'Лифт': 'Лифты' };
  // Корпуса одной очереди с одним сроком — одной строкой: «1 очередь · корпуса 1, 2, 3, 4 — III кв. 2027»
  const byQueue = (bld) => { const m = new Map(); for (const b of bld) { const k = (b[1] || '') + '|' + (b[2] || ''); if (!m.has(k)) m.set(k, { q: b[1], d: b[2], bs: [] }); m.get(k).bs.push(b[0]); } return [...m.values()]; };
  const progs = (n) => n + ' ' + plural(n, 'программа', 'программы', 'программ');
  function passport(it, feed, side) {
    const t = it.t || {}, tz = termsOf(it.i), mt = (feed && feed.meta) || {};
    const flats = (feed && feed.flats) || [];
    const ps = flats.map((f) => f.p).filter((x) => x != null);
    const from = ps.length ? Math.min(...ps) : it.pmin, cnt = flats.length || it.c;
    // Сводки — только для разделов, которые есть на странице
    const sum = [];
    if (mt.discounts) sum.push(['flats', 'Акции', kv(mt.discounts) + ' со скидкой']);
    for (const [id, name, kinds] of [['mortgage', 'Ипотека', ['mortgage', 'tranche']], ['install', 'Рассрочка', ['install', 'stages']]]) {
      if (!document.getElementById('zk-' + id)) continue;
      const list = tz ? tz.list.filter((x) => kinds.includes(x.kind)) : [];
      const rates = list.flatMap((x) => (x.rates || []).map((r) => r[1])).filter((r) => typeof r === 'number');
      sum.push([id, name, list.length ? progs(list.length) + (id === 'mortgage' && rates.length ? ' · от ' + pct(Math.min(...rates)) : '') : 'условия в разделе']);
    }
    const today = new Date().toISOString().slice(0, 10);
    const bld = (t.bld || []).slice().sort((a, b) => (a[1] || 0) - (b[1] || 0) || String(a[0]).localeCompare(String(b[0]), 'ru', { numeric: true }));
    const term = (d) => (!d ? '—' : d <= today ? '<b class="zc-ok">Сдан</b>' : '<b>' + qtr(d) + '</b>');
    const decor = mt.decorTypes && mt.decorTypes.length ? mt.decorTypes.map((x) => x[0].toUpperCase() + x.slice(1)).join(', ') : '';
    const pass = (t.pass && t.pass.length ? t.pass.map((p) => [PASS_LBL[p[0]] || p[0], p[1]]) : [['Застройщик', it.d], ['Класс', it.cls], ['Отделка', it.f], ['Оплата', it.pay], ['Договор', it.dog]])
      .filter((p) => p[1] && !/паркинг|машино-?мест|коммерц/i.test(p[0])).map((p) => (p[0] === 'Отделка' && decor ? [p[0], decor] : p));
    if (!bld.length) pass.splice(Math.min(2, pass.length), 0, ['Срок сдачи', it.s || 'не указан']);
    side.innerHTML = '<div class="zp">'
      + '<div class="zp-price"><b>' + (typeof from === 'number' ? 'от ' + fmtM(from) + ' ₽' : 'Цена по запросу') + '</b>' + (cnt ? '<span>' + kv(cnt) + ' в продаже</span>' : '') + '</div>'
      + (sum.length ? '<div class="zp-sum">' + sum.map(([id, n, v]) => '<a href="#zk-' + id + '" data-go="' + id + '"><b>' + n + '</b><span>' + v + '</span><i>→</i></a>').join('') + '</div>' : '')
      + (bld.length ? '<div class="zp-sec"><h3>Срок сдачи</h3><ul class="zp-bl">' + byQueue(bld).map((g) => '<li><span>' + (g.q ? g.q + ' очередь · ' : '') + (g.bs.length > 1 ? 'корпуса ' : 'корпус ') + esc(g.bs.join(', ')) + '</span>' + term(g.d) + '</li>').join('') + '</ul></div>' : '')
      + '<div class="zp-sec"><h3>О проекте</h3><dl class="zp-pass">' + pass.map(([k, v]) => '<dt>' + esc(k) + '</dt><dd>' + esc(v) + '</dd>').join('') + '</dl></div>'
      + (typeof showFee !== 'undefined' && showFee && it.fee ? '<div class="zc-fee"><span>Выгода</span><span>' + esc(it.fee) + '</span></div>' : '')
      + '</div>';
    side.onclick = (e) => { const a = e.target.closest('[data-go]'); if (!a) return; e.preventDefault(); document.getElementById('zk-' + a.dataset.go)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  }
  (function () { const st = document.createElement('style'); st.textContent = [
    '.zp{background:var(--panel);border:1px solid var(--line);border-radius:20px;padding:18px;display:grid;gap:16px}',
    '.zp-price{display:grid;gap:2px}.zp-price b{font-size:24px;font-weight:700;line-height:1.2}.zp-price span{font-size:13.5px;color:var(--muted)}',
    '.zp-sum{display:grid;gap:8px}',
    '.zp-sum a{display:grid;grid-template-columns:1fr auto;align-items:center;gap:0 10px;padding:10px 12px;border-radius:12px;background:var(--soft);color:var(--ink);text-decoration:none}',
    '.zp-sum a b{font-size:14.5px}.zp-sum a span{grid-column:1;font-size:13px;color:var(--muted)}.zp-sum a i{grid-row:1/3;grid-column:2;font-style:normal;color:var(--accent)}',
    '.zp-sum a:hover b{color:var(--accent)}',
    '.zp-sec{display:grid;gap:8px;align-content:start;align-self:start;border-top:1px solid var(--line);padding-top:14px}',
    '.zp-sec h3{margin:0;font-size:12px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--muted)}',
    '.zp-bl{list-style:none;margin:0;padding:0;display:grid;gap:6px;font-size:14px}.zp-bl li{display:flex;justify-content:space-between;gap:10px}.zp-bl span{color:var(--muted)}.zp-bl b{font-weight:600;white-space:nowrap}',
    '.zp-pass{display:grid;grid-template-columns:minmax(110px,auto) 1fr;gap:8px 14px;margin:0;font-size:14px;line-height:1.35}.zp-pass dt{color:var(--muted)}.zp-pass dd{margin:0}',
    '@media (min-width:640px) and (max-width:1179px){.zp{grid-template-columns:1fr 1fr;column-gap:24px}.zp-price,.zp-sum,.zp .zc-fee{grid-column:1/-1}.zp-sum{grid-template-columns:repeat(auto-fit,minmax(200px,1fr))}}',
  ].join(''); document.head.appendChild(st); })();
  // Р-159: на широком экране высота галереи — по пропорциям фото 16:9 от ширины большого кадра.
  // Раньше подгонялась под сводку справа (до 560 px): кадр становился почти квадратным, cover растягивал фото ~760 px
  // в 1,3 раза и срезал бока — фото выглядело мыльным и «приближенным».
  function fitGallery(side) {
    if (typeof ResizeObserver === 'undefined') return;
    const fit = () => {
      const pg = document.getElementById('page'); const gal = pg && pg.querySelector('.gal');
      if (!side.isConnected) { ro.disconnect(); removeEventListener('resize', fit); return; }
      if (!gal || !matchMedia('(min-width:1180px)').matches) { if (gal) gal.style.removeProperty('--gh'); return; }
      const g0 = gal.querySelector('.g0'); if (!g0) return;
      // 16:9 от ширины кадра; не выше окна за вычетом шапки (на низком окне — лёгкая обрезка лучше фото выше экрана)
      const h = Math.round(Math.max(240, Math.min(g0.clientWidth * 9 / 16, innerHeight - 280)));
      gal.style.setProperty('--gh', h + 'px'); gal.style.setProperty('--gr', Math.max(3, Math.min(5, Math.floor((h + 10) / 140)))); // ряды миниатюр: сколько помещается
    };
    const ro = new ResizeObserver(fit); ro.observe(side); addEventListener('resize', fit);
    // галерея может появиться позже (фото из фида) — пересчитать
    const mo = new MutationObserver(() => { ro.unobserve(side); ro.observe(side); });
    const pg = document.getElementById('page'); if (pg) mo.observe(pg, { childList: true, subtree: true });
    setTimeout(() => mo.disconnect(), 8000);
  }

  // ——— Описание ЖК своими словами (Р-152) ———
  // Вместо текста TrendAgent слово в слово — описание собирается из фактов о ЖК (класс, расположение, корпуса, сроки,
  // дом, отделка, метро, виды, особенности). Ничего не придумываем: только поля выгрузки и фида.
  const OD_NOPARK = /паркинг|машино-?мест|коммерц|коммерч|valet/i;
  const odPl = (n, a, b, c) => { const m = n % 10, h = n % 100; return m === 1 && h !== 11 ? a : m >= 2 && m <= 4 && (h < 12 || h > 14) ? b : c; };
  const odLc = (x) => x ? x[0].toLowerCase() + x.slice(1) : x;
  const odCls = (c) => { if (!c) return ''; const x = c.trim();
    if (/ый$|ой$/i.test(x)) return odLc(x).replace(/(ый|ой)$/, 'ого') + ' класса';
    if (/ий$/i.test(x)) return odLc(x).replace(/ий$/, 'его') + ' класса';
    return /^[А-ЯЁа-яё]+$/.test(x) ? odLc(x) + '-класса' : 'класса ' + odLc(x); };
  const odAdv = (adv) => {
    if (!adv) return [];
    let items = adv.includes('\n') ? adv.split(/\n+/) : adv.split(/(?<=[а-яёa-z0-9»)%.])\s+(?=[А-ЯЁA-Z])/);
    return items.map((x) => x.replace(/^\s*\d+[.)]\s*/, '').replace(/[.;]\s*$/, '').trim()).filter((x) => x && x.length < 140 && !OD_NOPARK.test(x));
  };
  const odPick = (id, arr) => arr[Math.abs(Number(id) || 0) % arr.length];
  function ourDesc(it, feed) {
    const t = it.t || {}, P = Object.fromEntries((t.pass || []).map((p) => [p[0], p[1]]));
    const out = [];
    const kind = it.ap ? 'апартаменты' : 'жилой комплекс';
    // Адрес: в МО поле адреса уже полное; в Москве — «Москва, район …, улица»
    const full = it.a && /обл|МО\b|г\s|село|пос|д\.\s/i.test(it.a);
    const place = full ? it.a : [it.z, it.r && it.z === 'Москва' ? 'район ' + it.r : it.r, it.a].filter(Boolean).join(', ');
    const dev = (it.d || P['Застройщик'] || '').replace(/\.\s+/g, ' ');
    out.push(odPick(it.i, [
      '«' + it.n + '» — ' + kind + ' ' + odCls(t.cls || it.cls) + (dev ? ' от застройщика ' + dev : '') + '. Расположение: ' + place + '.',
      (it.ap ? 'Апартаменты' : 'Жилой комплекс') + ' «' + it.n + '» ' + odCls(t.cls || it.cls) + (dev ? ' строит ' + dev : '') + '. Адрес: ' + place + '.',
      'Проект ' + odCls(t.cls || it.cls) + ' «' + it.n + '»' + (dev ? ' (застройщик — ' + dev + ')' : '') + ' находится по адресу: ' + place + '.',
    ]).replace(/\s+\./g, '.').replace(/ {2,}/g, ' '));
    // Корпуса, очереди, этажность
    const bld = t.bld || [], nb = bld.length, nq = Math.max(0, ...bld.map((b) => +b[1] || 0));
    const fl = (t.desc || '').match(/от\s+(\d{1,2})\s+до\s+(\d{1,2})\s+этаж/i) || (t.desc || '').match(/(\d{1,2})\s*[-–]\s*(\d{1,2})\s+этаж/i);
    const fl1 = !fl && (t.desc || '').match(/(\d{1,2})[-\s]?этажн/i);
    const parts = [];
    if (nb) parts.push((nb === 1 ? 'Один корпус' : nb + ' ' + odPl(nb, 'корпус', 'корпуса', 'корпусов')) + (nq > 1 ? ', ' + nq + ' ' + odPl(nq, 'очередь', 'очереди', 'очередей') + ' строительства' : ''));
    if (fl) parts.push('этажность — от ' + fl[1] + ' до ' + fl[2]); else if (fl1) parts.push(fl1[1] + ' ' + odPl(+fl1[1], 'этаж', 'этажа', 'этажей'));
    if (P['Тип дома']) parts.push('дом ' + odLc(P['Тип дома']) + (/ый$/.test(P['Тип дома']) ? '' : ''));
    if (P['Фасад']) parts.push('фасад: ' + odLc(P['Фасад']));
    if (P['Лифт']) parts.push('лифты: ' + odLc(P['Лифт']));
    if (parts.length) out.push(parts.join('; ').replace(/^./, (c) => c.toUpperCase()) + '.');
    // Сроки, отделка
    const tm = [];
    if (P['Старт продаж']) tm.push('старт продаж — ' + odLc(P['Старт продаж'].split(/\s+-\s+/)[0]));
    if (it.s) tm.push(/^Сдан/.test(it.s) ? 'дом сдан' : 'сдача — ' + it.s);
    if (P['Срок передачи ключей']) tm.push('ключи — ' + odLc(P['Срок передачи ключей']));
    const fd = feed && feed.meta && feed.meta.decorTypes && feed.meta.decorTypes.length ? feed.meta.decorTypes.join(', ') : '';
    if (fd || P['Отделка'] || it.f) tm.push('отделка: ' + odLc(fd || P['Отделка'] || it.f));
    if (tm.length) out.push(tm.join(', ').replace(/^./, (c) => c.toUpperCase()) + '.');
    // Транспорт и виды
    const sub = (t.sub || []).filter((x) => x[0]);
    if (sub.length) out.push('Рядом ' + odPl(sub.length, 'станция', 'станции', 'станций') + ' ' + sub.slice(0, 3).map((x) => x[0] + (x[1] ? ' — ' + x[1] + ' мин ' + (x[2] === 1 ? 'пешком' : 'на транспорте') : '')).join('; ') + '.');
    if (P['Видовые квартиры']) out.push('Из части квартир открываются виды: ' + odLc(P['Видовые квартиры']) + '.');
    const cnt = feed && feed.flats ? feed.flats.length : it.c;
    if (cnt) out.push('Сейчас в продаже ' + cnt + ' ' + odPl(cnt, 'квартира', 'квартиры', 'квартир') + (feed && feed.flats ? ' (по фиду застройщика)' : '') + '.');
    const adv = odAdv(t.adv);
    return { paras: out, adv };
  }
  function applyOurDesc(it, feed) {
    const pg = document.getElementById('page'); if (!pg) return;
    const sec = [...pg.querySelectorAll('.pg-in section')].find((x) => { const h = x.querySelector('h2'); return h && h.textContent.trim() === 'Об объекте'; });
    if (!sec) return;
    const d = ourDesc(it, feed);
    sec.querySelectorAll('ul.adv, .txt, .ta-src, .od-h, .od-adv').forEach((x) => x.remove());
    const h2 = sec.querySelector('h2'); if (h2) h2.hidden = true; // заголовок «Об объекте» уже есть над разделом
    sec.insertAdjacentHTML('beforeend', '<div class="txt">' + d.paras.map((x) => '<p>' + esc(x) + '</p>').join('') + '</div>'
      + (d.adv.length ? '<h3 class="od-h">Особенности проекта</h3><ul class="od-adv">' + d.adv.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '')
      + '<p class="pg-src ta-src">Данные на 11.11.2026.</p>');
  }
  (function () { const st = document.createElement('style'); st.textContent = '.od-h{margin:6px 0 0;font-size:16px}.od-adv{margin:0;padding-left:18px;display:grid;gap:4px;font-size:14.5px;line-height:1.5;columns:2;column-gap:28px}.od-adv li{break-inside:avoid}@media (max-width:760px){.od-adv{columns:1}}'; document.head.appendChild(st); })();

  // ——— Компактная шапка страницы ЖК (Р-153) ———
  // Одна строка: «← К карте» · регион … «Показать на карте»; название с плашками класса/комиссии; адрес; разделы.
  function compactHead() {
    const pg = document.getElementById('page'); const inn = pg && pg.querySelector('.pg-in'); if (!inn || inn.querySelector('.zk-head')) return;
    const kids = [...inn.children]; const gi = kids.findIndex((x) => x.classList.contains('gal') || x.id === 'zk-flats');
    const top = (gi > 0 ? kids.slice(0, gi) : kids).filter((x) => !x.classList.contains('facts'));
    if (!top.length) return;
    const head = document.createElement('div'); head.className = 'zk-head';
    top[0].before(head); top.forEach((x) => head.appendChild(x));
    const bar = head.querySelector('.pg-top'), eb = head.querySelector('.eyebrow'), h1 = head.querySelector('h1'), bd = head.querySelector('.badges');
    if (bar && eb) { const back = bar.firstElementChild; eb.classList.add('zk-crumb'); back.after(eb); }
    // Р-166: панорама улиц в Яндекс Картах (новая вкладка; без ключа API — по ссылке)
    const it0 = window.KARTA_PAGE_IT;
    if (bar && it0 && it0.la && it0.lo && !bar.querySelector('.zk-pano')) {
      const a = document.createElement('a'); a.className = 'btn ghost zk-pano'; a.target = '_blank'; a.rel = 'noopener';
      a.href = 'https://yandex.ru/maps/?ll=' + it0.lo + '%2C' + it0.la + '&z=17&l=stv%2Csta&panorama%5Bpoint%5D=' + it0.lo + '%2C' + it0.la + '&panorama%5Bdirection%5D=0%2C0';
      a.textContent = 'Панорама ↗'; a.title = 'Панорама улиц в Яндекс Картах (откроется в новой вкладке)';
      (bar.querySelector('#pgMap') || bar.lastElementChild).before(a);
    }
    if (h1 && bd) { const row = document.createElement('div'); row.className = 'zk-title'; h1.before(row); row.append(h1, bd); }
    // Р-170: полоса разделов — прямо в странице, чтобы держалась сверху при прокрутке
    const nav = head.querySelector('.zk-nav'); if (nav) head.after(nav);
  }
  (function () { const st = document.createElement('style'); st.textContent = [
    '.zk-head{display:grid;gap:6px}',
    '.zk-head .pg-top{align-items:center;gap:12px;margin-bottom:6px}.zk-head .pg-top .btn{height:34px;padding:0 12px;font-size:13.5px}',
    '.zk-head .zk-pano{height:34px;padding:0 12px;font-size:13.5px;display:inline-flex;align-items:center;text-decoration:none;color:var(--muted)}.zk-head .zk-pano:hover{color:var(--accent)}',
    '.zk-head .zk-crumb{flex:1;min-width:0;padding:0;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.zk-title{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px}.zk-title h1{margin:0}.zk-title .badges{margin:0}',
    '.zk-head .pg-addr{margin:0}',
    '.pg-in>.zk-nav{position:sticky;top:0;z-index:5;margin-top:-8px}',
    // на телефоне шапка не шире экрана: колонка страницы не растягивается, кнопки переносятся
    '.page .pg-in{grid-template-columns:minmax(0,1fr)}.zk-head .pg-top{flex-wrap:wrap}',
  ].join(''); document.head.appendChild(st); })();

  // ——— Дата в шапке по открытому ЖК (Р-156) ———
  // Общая дата карты — выгрузка TrendAgent. Если открыт ЖК с фидом застройщика (ежедневное обновление) — дата фида.
  const pillEl = document.querySelector('header .pill.date');
  const pillText = pillEl ? [...pillEl.childNodes].find((n) => n.nodeType === 3 && /Данные/.test(n.textContent)) : null;
  const pillDefault = pillText ? pillText.textContent : '';
  function setPill(feed) {
    if (!pillText) return;
    if (feed && feed.flats && feed.flats.length) { pillText.textContent = 'Данные на ' + feedWhen(feed).split(',')[0] + ' · фид застройщика'; pillEl.title = 'По этому ЖК — фид застройщика, обновляется каждый день. Остальные ЖК на карте — ' + pillDefault.toLowerCase().replace('данные на', 'данные на'); }
    else { pillText.textContent = pillDefault; pillEl.title = ''; }
  }
  function pillFor(it) { setPill(null); if (it && IDS.has(it.i)) load(it.i).then((d) => { const pg = document.getElementById('page'); const cur = (pg && !pg.hidden && window.KARTA_PAGE_IT) || selected; if (cur === it) setPill(d); }); }

  // Галерея страницы ЖК: фото фида или сайта застройщика вместо фото TrendAgent
  function pageGal(pg, it, ph, srcText) {
    if (!ph.length || pg.hidden) return;
    let gal = pg.querySelector('#gal');
    if (!gal) { gal = document.createElement('div'); gal.className = 'gal'; gal.id = 'gal'; (pg.querySelector('.zk-nav') || pg.querySelector('.pg-addr')).after(gal); }
    gal.innerHTML = '<img class="g0" src="' + esc(ph[0]) + '" alt="' + esc(it.n) + '"><div class="gth">' + ph.map((src, k) => '<button type="button" data-k="' + k + '"' + (k ? '' : ' class="on"') + ' aria-label="Фото ' + (k + 1) + '"><img src="' + esc(src) + '" alt="" loading="lazy" decoding="async"></button>').join('') + '</div><p class="pg-src">' + srcText + '</p>';
    gal.querySelector('.gth').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; gal.querySelector('.g0').src = ph[+b.dataset.k]; gal.querySelectorAll('.gth button').forEach((x) => x.classList.toggle('on', x === b)); };
  }
  // ЖК без фида: данные с сайта застройщика — фото в галерею, описание, характеристики, особенности и цены — раздел после «Об объекте»
  function sitePage(it) {
    const sd = siteOf(it), pg = document.getElementById('page');
    if (!sd || !pg || pg.hidden || window.KARTA_PAGE_IT !== it || pg.querySelector('.zk-site')) return;
    const from = esc(sdHost(sd)) + ', ' + esc(sdWhen(sd));
    if (sdPhotos(sd)) pageGal(pg, it, sdPhotos(sd), 'Фото — с сайта застройщика (' + from + ').');
    const box = document.createElement('section'); box.className = 'zk-site';
    const rooms = sd.rooms || [], hasArea = rooms.some((r) => r[3]);
    box.innerHTML = '<h2>С сайта застройщика</h2>'
      + (sd.about ? '<div class="txt">' + sd.about.split('\n').filter(Boolean).map((x) => '<p>' + esc(x) + '</p>').join('') + '</div>' : '')
      + (sd.facts && sd.facts.length ? '<dl class="zk-kv">' + sd.facts.map(([k, v]) => '<dt>' + esc(k) + '</dt><dd>' + esc(v) + '</dd>').join('') + '</dl>' : '')
      + (sd.feats && sd.feats.length ? '<h3 class="od-h">Особенности</h3><ul class="od-adv">' + sd.feats.map(([h, x]) => '<li><b>' + esc(h) + '</b>' + (x ? ' — ' + esc(x) : '') + '</li>').join('') + '</ul>' : '')
      + (rooms.length ? '<div class="tw"><table class="bt"><thead><tr><th>Квартиры</th><th>В продаже</th>' + (hasArea ? '<th>Площадь</th>' : '') + '<th>Цена от</th></tr></thead><tbody>'
        + rooms.map(([k, p, n, a0, a1]) => '<tr><th>' + esc(KEYS[k] || k) + '</th><td>' + kv(n) + '</td>' + (hasArea ? '<td>' + (a0 ? esc(String(a0).replace('.', ',') + (a1 && a1 !== a0 ? '–' + String(a1).replace('.', ',') : '') + ' м²') : '—') + '</td>' : '') + '<td>' + (p == null ? 'по запросу' : rub(p)) + '</td></tr>').join('') + '</tbody></table></div>' : '')
      + '<p class="pg-src">' + (/^https:\/\//.test(sd.src || '') ? '<a href="' + esc(sd.src) + '" target="_blank" rel="noopener">' + esc(sdHost(sd)) + ' ↗</a>' : esc(sdHost(sd))) + ' · данные на ' + esc(sdWhen(sd)) + '.</p>';
    const about = [...pg.querySelectorAll('.pg-in section')].find((x) => x.querySelector('.od-adv, .ta-src'));
    const anchor = about || pg.querySelector('#zk-about') || pg.querySelector('.pg-in section');
    if (anchor) anchor.after(box);
    // Как с фидом (Р-150): есть цены с сайта — устаревшие цены по комнатности из TrendAgent не показываем
    if (rooms.length) pg.querySelectorAll('.pg-in section h2').forEach((h) => { if (/Цены по комнатности · TrendAgent/.test(h.textContent)) h.closest('section').remove(); });
  }

  const origPage = openPage;
  openPage = function (it) {
    window.KARTA_PAGE_IT = it; try { pillFor(it); } catch (e) {} // Р-149, Р-156: какой ЖК открыт на странице — для перерисовки по кнопке «Выгода»
    origPage.apply(this, arguments);
    try { restructure(it); } catch (e) { console.warn('Страница ЖК: разделы не построены', e); }
    // Р-151: паркинги и коммерцию не показываем нигде — убрать такие строки из характеристик TrendAgent.
    try {
      const RX = /паркинг|машино-?мест|коммерц|коммерч/i, pg0 = document.getElementById('page');
      pg0.querySelectorAll('dt').forEach((dt) => { if (RX.test(dt.textContent)) { const dd = dt.nextElementSibling; if (dd && dd.tagName === 'DD') dd.remove(); dt.remove(); } });
      pg0.querySelectorAll('tr').forEach((tr) => { const c = tr.firstElementChild; if (c && RX.test(c.textContent)) tr.remove(); });
      // Преимущества ЖК (TrendAgent): пункты про паркинг и коммерцию убрать
      pg0.querySelectorAll('ul.adv li').forEach((li) => { if (RX.test(li.textContent)) li.remove(); });
      // Р-152: описание ЖК своими словами (вместо текста TrendAgent)
      applyOurDesc(it);
    } catch (e) {}
    try { compactHead(); } catch (e) { console.warn('Шапка ЖК', e); }
    let side = null; try { side = pageSide(it); } catch (e) { console.warn('Страница ЖК: колонка справа', e); }
    if (!IDS.has(it.i)) {
      siteDataP.then(() => { try { sitePage(it); } catch (e) { console.warn('Страница ЖК: данные сайта', e); } });
      sfP.then(() => (SF.has(it.i) ? load('s' + it.i) : null)).then((data) => {
        const pg = document.getElementById('page');
        if (!data || !data.flats || !data.flats.length || pg.hidden || pg.querySelector('.fd') || window.KARTA_PAGE_IT !== it) return;
        data.name = it.n;
        const anchor = pg.querySelector('#zk-flats') || pg.querySelector('.pg-in section');
        anchor.after(section(data)); dockBar();
        pg.querySelectorAll('.pg-in section h2').forEach((h) => { if (/Цены по комнатности · TrendAgent/.test(h.textContent)) h.closest('section').remove(); });
      }).catch((e) => console.warn('Страница ЖК: квартиры с сайта', e));
      return;
    }
    load(it.i).then((data) => {
      const pg = document.getElementById('page');
      if (side && data && side.isConnected) try { passport(it, data, side); } catch (e) {}
      if (!data || !data.flats || !data.flats.length || pg.hidden || pg.querySelector('.fd')) return;
      const anchor = pg.querySelector('#zk-flats') || pg.querySelector('.pg-in section');
      const sec = section(data);
      anchor.after(sec); dockBar();
      // Р-150: есть фид застройщика — цены по комнатности из TrendAgent не показываем (актуальнее фид).
      pg.querySelectorAll('.pg-in section h2').forEach((h) => { if (/Цены по комнатности · TrendAgent/.test(h.textContent)) h.closest('section').remove(); });
      const mt = data.meta || {};
      const dsec = pg.querySelector('[data-zk="decor"]');
      if (dsec && mt.decor) dsec.insertAdjacentHTML('beforeend', '<div class="txt"><p>' + esc(mt.decor) + '</p></div><p class="pg-src">Из фида застройщика.</p>');
      const ms = pg.querySelector('[data-zk="mortgage"]');
      if (ms && data.flats.some((f) => f.mort)) ms.insertAdjacentHTML('afterbegin', '<p class="desc">По фиду застройщика ипотека доступна для квартир в продаже.</p>');
      // Р-130: фото ЖК из фида — в галерею страницы; сведения о ЖК — в «Об объекте».
      if (mt.photos) loadZkPhotos(it.i).then((ph) => pageGal(pg, it, ph, 'Фото — ' + (ph.site ? 'с сайта' : 'из фида') + ' застройщика.'));
      if (mt.houses && mt.houses.length) {
        const aboutH = pg.querySelector('#zk-about');
        const box = document.createElement('section');
        const kvRows = [['Адрес', (mt.addr || []).join('; ')], ['Район', mt.dist], ['Тип дома', mt.btype], ['Лифт', mt.lift], ['Отделка', (mt.decorTypes || []).join(', ')], ['Онлайн-показ', mt.os ? 'есть' : ''],
          ['Видео', (mt.yt || []).filter(safeUrl).map((u) => '<a href="' + safeUrl(u) + '" target="_blank" rel="noopener">смотреть ↗</a>').join(' ')], ['Со скидкой', mt.discounts ? kv(mt.discounts) : '']].filter((r) => r[1]);
        box.innerHTML = '<h2>По фиду застройщика</h2><dl class="zk-kv">' + kvRows.map(([k, v]) => '<dt>' + k + '</dt><dd>' + (k === 'Видео' ? v : esc(v)) + '</dd>').join('') + '</dl>'
          + '<div class="tw"><table class="bt"><thead><tr><th>Корпус</th><th>Сдача</th><th>Этажей</th><th>В продаже</th><th>Цена от</th></tr></thead><tbody>'
          + mt.houses.map((h) => '<tr><th>' + esc(h.b) + '</th><td>' + esc(h.done ? 'Сдан' : h.q || '—') + '</td><td>' + (h.fls || '—') + '</td><td>' + kv(h.n) + '</td><td>' + rub(h.from) + '</td></tr>').join('') + '</tbody></table></div>'
          + '<p class="pg-src">По фиду застройщика от ' + esc(feedWhen(data)) + '.</p>';
        const ours = [...pg.querySelectorAll('.pg-in section')].find((x) => x.querySelector('.od-adv, .ta-src'));
        if (ours) ours.after(box); else if (aboutH) aboutH.after(box);
        box.querySelector('h2').textContent = 'Дома и квартиры по фиду застройщика';
        // Корпуса из TrendAgent при фиде не показываем — в фиде актуальнее
        pg.querySelectorAll('.pg-in section h2').forEach((h) => { if (h.textContent.trim() === 'Корпуса') h.closest('section').remove(); });
      }
      try { applyOurDesc(it, data); } catch (e) {}
      const fs = pg.querySelector('[data-zk="files"]');
      if (fs && safeUrl(mt.declUrl)) fs.innerHTML = '<div class="zk-files"><a href="' + safeUrl(mt.declUrl) + '" target="_blank" rel="noopener">Проектная декларация — наш.дом.рф ↗</a></div>' + (mt.seller ? '<p class="pg-src">Продавец: ' + esc(mt.seller) + '.</p>' : '');
    });
  };

  // ——— Карточка ЖК на карте в формате «Простор» (эталон — trade-in-prostor/novostroyki, тестовый вид) ———
  // Галерея, адрес и метро, теги, факты, квартиры по типам (фид или TrendAgent), условия, выгода агента.
  const css3 = document.createElement('style');
  css3.textContent = [
    '.zc-ok{color:var(--green)!important;font-weight:600}',
    '.zc-fee{display:flex;align-items:center;justify-content:space-between;gap:8px;background:var(--accent-soft);color:var(--accent);border-radius:12px;padding:9px 12px;font-size:14px;font-weight:600}',
    '.zc-fee small{color:var(--muted);font-weight:500}',
    '.card.nc{width:380px;padding:0!important;overflow:auto;overscroll-behavior:contain;border-radius:22px;cursor:pointer}',
    '.card.nc .x{z-index:3;background:color-mix(in srgb,var(--panel) 88%,transparent)}',
    '.nc-gal{position:relative;aspect-ratio:16/10;background:var(--soft);overflow:hidden;border-radius:22px 22px 0 0}',
    '.nc-gal img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}',
    '.nc-dev{border:0;font:inherit;cursor:pointer;position:absolute;left:12px;top:12px;max-width:calc(100% - 70px);background:#fff;color:#1c1f24;border-radius:10px;padding:3px 10px;font-size:12.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.nc-nav{position:absolute;top:50%;transform:translateY(-50%);width:34px;height:34px;border-radius:50%;border:0;background:rgba(255,255,255,.92);color:#1c1f24;font-size:20px;font-weight:700;line-height:1;cursor:pointer;opacity:0;transition:opacity .15s}',
    '.nc-gal:hover .nc-nav,.nc-nav:focus-visible{opacity:1}@media (hover:none){.nc-nav{opacity:1}}.nc-nav.l{left:10px}.nc-nav.r{right:10px}',
    '.nc-cnt{position:absolute;left:12px;bottom:12px;background:rgba(10,18,28,.6);color:#fff;border-radius:10px;padding:3px 9px;font-size:12.5px;font-weight:700;font-variant-numeric:tabular-nums}',
    '.nc-full{position:absolute;right:12px;bottom:12px;border:0;background:rgba(255,255,255,.92);color:#1c1f24;border-radius:10px;padding:5px 10px;font-size:12.5px;font-weight:700;cursor:pointer}',
    '.nc-b{padding:14px 18px 4px;display:grid;gap:12px}',
    '.nc-addr{font-size:12.5px;color:var(--muted);line-height:1.35}',
    '.nc-b h2{margin:-8px 0 0!important;font-size:22px;font-weight:600;line-height:1.15;text-wrap:balance}.card.nc:hover .nc-b h2{color:var(--accent)}',
    '.nc-metro{display:flex;flex-wrap:wrap;gap:5px 12px;font-size:13px}.nc-metro span{display:inline-flex;align-items:center;gap:6px}.nc-metro i{width:9px;height:9px;border-radius:50%;flex:none}.nc-metro small{color:var(--muted)}',
    '.nc-tags{display:flex;flex-wrap:wrap;gap:6px}.nc-tg{border-radius:10px;padding:3px 9px;font-size:12.5px;font-weight:700;background:var(--soft)}',
    '.nc-tg.b{background:var(--accent-soft);color:var(--accent)}.nc-tg.g{background:color-mix(in srgb,var(--green) 16%,var(--panel));color:var(--green)}',
    '.nc-about{margin:0;font-size:13.5px;line-height:1.5;color:var(--muted);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}',
    '.nc-kv{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.nc-kv div{background:var(--soft);border-radius:14px;padding:8px 11px;min-width:0}.nc-kv .w{grid-column:1/-1}',
    '.nc-kv small{display:block;color:var(--muted);font-size:12px}.nc-kv b{font-size:14.5px;font-weight:600;font-variant-numeric:tabular-nums}',
    '.nc-sec{display:grid;gap:8px}.nc-sh{display:flex;align-items:baseline;gap:8px}.nc-sh h3{margin:0;font-size:16px;font-weight:600}.nc-sh span{margin-left:auto;font-size:12px;color:var(--muted);text-align:right}',
    '.nc-rooms{list-style:none;margin:0;padding:0;border:1px solid var(--line);border-radius:16px;overflow:hidden}',
    '.nc-rooms li{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:1px 10px;padding:8px 12px;border-top:1px solid var(--line);font-variant-numeric:tabular-nums}.nc-rooms li:first-child{border-top:0}.nc-rooms li.on{background:var(--accent-soft)}',
    '.nc-rooms span,.nc-rooms b{font-size:14px;font-weight:600}.nc-rooms b{white-space:nowrap;text-align:right}.nc-rooms small{grid-column:1/-1;color:var(--muted);font-size:12px}',
    '.nc-note{margin:0;font-size:12px;color:var(--muted)}',
    '.nc-terms{display:grid;gap:6px}.nc-term{background:var(--soft);border-radius:14px;padding:8px 11px;display:grid;gap:5px}.nc-term b{font-size:12px;color:var(--muted);font-weight:600}',
    '.nc-term div{display:flex;flex-wrap:wrap;gap:4px}.nc-term span{background:var(--panel);border-radius:8px;padding:2px 8px;font-size:13px}',
    '.nc-ag{display:flex;justify-content:space-between;align-items:center;gap:8px;border:1px solid var(--orange);background:var(--warn-soft);color:var(--warn);border-radius:14px;padding:8px 12px;font-weight:700;font-size:13.5px}',
    '.card.nc .card-foot{margin:6px 0 0;padding:12px 18px calc(16px + env(safe-area-inset-bottom,0px));display:flex;gap:8px}.card.nc .card-foot .pri{flex:1}.card.nc .card-foot a.btn{height:38px;text-decoration:none}',
    '@media (max-width:640px){.card.nc{width:auto;border-radius:22px 22px 0 0}}',
    '.nc-pv{position:fixed;inset:0;z-index:5000;background:rgba(1,20,32,.94);display:flex;align-items:center;justify-content:center}',
    '.nc-pv img{max-width:calc(100vw - 32px);max-height:calc(100vh - 96px);object-fit:contain;border-radius:12px}',
    '.nc-pv button{position:absolute;border:0;background:rgba(255,255,255,.92);color:#1c1f24;border-radius:50%;width:46px;height:46px;font-size:24px;font-weight:700;cursor:pointer}',
    '.nc-pv .x{right:16px;top:16px}.nc-pv .l{left:16px;top:50%;transform:translateY(-50%)}.nc-pv .r{right:16px;top:50%;transform:translateY(-50%)}',
    '.nc-pv span{position:absolute;left:50%;bottom:20px;transform:translateX(-50%);color:#fff;font-weight:700;font-variant-numeric:tabular-nums}',
  ].join('');
  document.head.appendChild(css3);
  const KEYS = { st: 'Студии', '1e': 'Евро-1', 1: '1-комн.', '2e': 'Евро-2', 2: '2-комн.', '3e': 'Евро-3', 3: '3-комн.', '4e': 'Евро-4', 4: '4-комн.', '5e': 'Евро-5', 5: '5-комн.', 6: '6-комн.', 7: '7-комн.', sp: 'Своб. планировка' };
  // Р-140: страница ЖК — в новой вкладке браузера (та же карта, ЖК передаётся в ссылке, как в Р-127/Р-137).
  // Если браузер не дал открыть вкладку — страница открывается на месте.
  function openZkTab(it) {
    if (!canTab()) { openPage(it); return; }
    let w = null;
    try {
      const o = window.kartaState ? window.kartaState() : {};
      Object.assign(o, { sel: it.i, pg: true, fl: null });
      w = window.open(location.pathname + '#s=' + encodeURIComponent(JSON.stringify(o)), '_blank');
    } catch (e) { w = null; }
    if (!w) openPage(it);
  }
  // Список «Найдено … ЖК»: нажатие на ЖК открывает его страницу в новой вкладке.
  (function listToTab() {
    const list = document.getElementById('list'); if (!list) return;
    const go = (e) => {
      const el = e.target.closest('.it[data-i]'); if (!el || e.target.closest('a')) return;
      const it = ITEMS.find((x) => String(x.i) === el.dataset.i); if (!it) return;
      e.stopImmediatePropagation(); e.preventDefault(); openZkTab(it);
    };
    list.addEventListener('click', go, true);
    list.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(e); }, true);
  })();

  const passVal = (it, re) => ((it.t && it.t.pass) || []).find((p) => re.test(p[0]) && p[1]);
  const tokens = (s) => (s || '').split(', ').filter(Boolean).map((x) => '<span>' + esc(x) + '</span>').join('');
  // Галерея карточки: список фото грузится после показа карточки (маленький JSON), в <img> — только текущее фото
  const galCache = {};
  const G = { id: null, list: [], i: 0 };
  const galList = (it, feed) => (feed && feed.meta && feed.meta.photos
    ? loadZkPhotos(it.i).then((ph) => ph.filter(Boolean))
    : siteDataP.then(() => sdPhotos(siteOf(it))).then((ph) => ph
      || (galCache[it.i] ||= fetch('gal/' + it.i + '.json').then((r) => (r.ok ? r.json() : [])).catch(() => [])).then((a) => [coverOf(it)].concat(a))));
  function galShow(c, k) {
    const n = G.list.length; if (!n) return;
    G.i = (k + n) % n;
    const src = G.list[G.i], img = c.querySelector('.nc-gal img'); if (!img) return;
    const pre = new Image(); pre.src = src;
    (pre.decode ? pre.decode() : Promise.resolve()).catch(() => {}).then(() => { if (img.isConnected && G.list[G.i] === src) img.src = src; });
    if (n > 1) new Image().src = G.list[(G.i + 1) % n]; // следующее — заранее, листается без паузы
    const cnt = c.querySelector('.nc-cnt'); if (cnt) { cnt.hidden = n < 2; cnt.textContent = (G.i + 1) + ' / ' + n; }
    c.querySelectorAll('.nc-nav').forEach((b) => { b.hidden = n < 2; });
  }
  function viewer(list, i) {
    const ov = document.createElement('div'); ov.className = 'nc-pv'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-label', 'Фото ЖК');
    const draw = () => {
      ov.innerHTML = '<img src="' + esc(list[i]) + '" alt=""><button class="x" type="button" aria-label="Закрыть">✕</button>'
        + (list.length > 1 ? '<button class="l" type="button" aria-label="Предыдущее фото">‹</button><button class="r" type="button" aria-label="Следующее фото">›</button><span>' + (i + 1) + ' / ' + list.length + '</span>' : '');
      ov.querySelector('.x').focus();
    };
    const go = (d) => { i = (i + d + list.length) % list.length; draw(); };
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } else if (e.key === 'ArrowLeft') go(-1); else if (e.key === 'ArrowRight') go(1); };
    const back = document.activeElement;
    const close = () => { dropEl(ov); document.removeEventListener('keydown', key, true); if (back && back.isConnected) back.focus({ preventScroll: true }); };
    ov.onclick = (e) => { const b = e.target.closest('button'); if (!b) { if (e.target === ov) close(); return; } if (b.classList.contains('x')) close(); else go(b.classList.contains('l') ? -1 : 1); };
    document.addEventListener('keydown', key, true); document.body.appendChild(ov); draw();
  }
  function renderCard(it, feed) {
    const c = document.getElementById('card'); if (!c) return;
    const t = it.t || {}, mt = (feed && feed.meta) || {}, sd = feed ? null : siteOf(it);
    const dd = (d) => (d || '').split('-').reverse().join('.');
    const start = passVal(it, /Старт продаж/i);
    const startTxt = start ? start[1] : it.ss ? it.ss.split('; ').map((x) => { const [k, d] = x.split(':'); return 'корп. ' + k + ' — ' + dd(d); }).join(', ') : '';
    const act = new Set(typeof activeKeys === 'function' ? activeKeys() : []);
    const label = (k) => KEYS[k] || (typeof ROOMKEYS !== 'undefined' && (ROOMKEYS.find((x) => x[0] === k) || [])[1]) || k;
    const status = it.s || '';
    // Квартиры по типам: из фида (с учётом фильтров карты) или из выгрузки TrendAgent
    let rows, note, priceFact, countFact;
    if (feed && feed.flats && feed.flats.length) {
      const lots = lotsOf(feed.flats), by = {}; for (const f of lots) (by[f.r] ||= []).push(f);
      rows = ORDER.filter((k) => by[k]).map((k) => {
        const L = by[k], ps = L.map((f) => f.p).filter((x) => x != null), as = L.map((f) => f.a).filter((x) => x != null), sale = L.filter((f) => f.p0).length;
        return [k, ps.length ? Math.min(...ps) : 'q', [kv(L.length), as.length ? range(Math.min(...as), Math.max(...as), (v) => String(v).replace('.', ',')).replace(' – ', '–') + ' м²' : '', sale ? 'скидка на ' + sale : ''].filter(Boolean).join(' · ')];
      });
      const ps = lots.map((f) => f.p).filter((x) => x != null);
      priceFact = ps.length ? 'от ' + mln(Math.min(...ps)) + ' млн ₽' : 'по запросу';
      countFact = lots.length < feed.flats.length ? lots.length + ' из ' + kv(feed.flats.length) : kv(feed.flats.length);
      note = 'По фиду застройщика от ' + esc(feedWhen(feed));
    } else if (sd && sd.rooms && sd.rooms.length) {
      // Нет фида, но сайт застройщика отдаёт цены по комнатам — они свежее выгрузки TrendAgent
      rows = sd.rooms.map(([k, p, n, a0, a1]) => [k, p == null ? 'q' : p, [kv(n), a0 ? range(a0, a1 || a0, (v) => String(v).replace('.', ',')).replace(' – ', '–') + ' м²' : ''].filter(Boolean).join(' · ')]);
      const ps = sd.rooms.map((r) => r[1]).filter((x) => x != null), n = sd.rooms.reduce((s, r) => s + r[2], 0);
      priceFact = ps.length ? 'от ' + mln(Math.min(...ps)) + ' млн ₽' : 'по запросу';
      countFact = kv(n);
      note = 'Сайт застройщика, ' + esc(sdWhen(sd));
    } else {
      rows = (typeof ROOMKEYS !== 'undefined' ? ROOMKEYS.map((x) => x[0]) : Object.keys(it.pr || {})).filter((k) => it.pr && it.pr[k] !== undefined).map((k) => [k, it.pr[k], '']);
      priceFact = typeof it.pmin === 'number' ? range(it.pmin, it.pmax, (v) => mln(v)) + ' млн ₽' : 'по запросу';
      countFact = it.c ? kv(it.c) + (it.v ? ', видовых ' + it.v : '') : '';
      note = 'TrendAgent, выгрузка 11.11.2026';
    }
    const price = (v) => (v === 'q' ? 'по запросу' : 'от ' + mln(v) + ' млн ₽');
    const metro = (t.sub && t.sub.length ? t.sub.slice(0, 3).map((x) => [x[0], x[3], x[1] ? x[1] + ' мин ' + (x[2] === 1 ? 'пешком' : 'транспортом') : ''])
      : (it.m || '').split('; ').filter(Boolean).slice(0, 2).map((m) => [m, '', '']))
      .map(([n, col, d]) => '<span><i style="background:' + esc(col || 'var(--muted)') + '"></i>' + esc(n) + (d ? ' <small>· ' + d + '</small>' : '') + '</span>').join('');
    const escrow = (passOf(it, /^Эскроу/i)[0] || [])[1] || ''; // Р-139: банк эскроу из паспорта TrendAgent
    const decor = mt.decorTypes && mt.decorTypes.length ? mt.decorTypes.map((x) => '<span>' + esc(x[0].toUpperCase() + x.slice(1)) + '</span>').join('') : tokens(it.f);
    const terms = [['Оплата', tokens(it.pay)], ['Договор', tokens(it.dog)], ['Эскроу', escrow ? '<span>' + esc(escrow) + '</span>' : ''], ['Отделка', decor]].filter((x) => x[1]);
    const facts = [['Цена', priceFact], ['В продаже', countFact],
      ['Сдача', (/^Сдан/.test(status) ? '<span class="zc-ok">' + esc(status) + '</span>' : esc(status || 'Срок не указан')) + (it.df && it.dt && it.df !== it.dt ? ' <small>(' + dd(it.df) + ' – ' + dd(it.dt) + ')</small>' : ''), true],
      ['Старт продаж', esc(startTxt), true]].filter((x) => x[1]);
    const site = /^https?:\/\//.test(mt.site || '') ? mt.site : sd && /^https:\/\//.test(sd.src || '') ? sd.src : '';
    const about = sd && sd.about ? (sd.about.split('\n')[0].length > 260 ? sd.about.slice(0, 250).replace(/\s+\S*$/, '') + '…' : sd.about.split('\n')[0]) : shortDesc(it);
    const same = G.id === it.i;
    if (!same) Object.assign(G, { id: it.i, list: [mt.cover || coverOf(it)], i: 0 });
    else if (mt.cover && G.list.length === 1) G.list[0] = mt.cover; // Р-162: обложка из фида
    c.classList.add('nc');
    c.innerHTML = '<button class="x" type="button" aria-label="Закрыть" id="cardX">×</button>'
      + '<div class="nc-gal"><img src="' + esc(G.list[G.i]) + '" alt="' + esc(it.n) + '" decoding="async" fetchpriority="high">'
      + (it.d ? '<button type="button" class="nc-dev" title="Все ЖК застройщика">' + esc(it.d) + ' →</button>' : '')
      + '<button class="nc-nav l" type="button" aria-label="Предыдущее фото" hidden>‹</button><button class="nc-nav r" type="button" aria-label="Следующее фото" hidden>›</button>'
      + '<span class="nc-cnt" hidden></span><button class="nc-full" type="button">⛶ Фото</button></div>'
      + '<div class="nc-b"><span class="nc-addr">' + esc([it.z, it.o && it.o !== it.r ? it.o : '', it.r, it.a].filter(Boolean).join(', ')) + '</span>'
      + '<h2>' + esc(it.n) + '</h2>'
      + (metro ? '<div class="nc-metro">' + metro + '</div>' : '')
      + ((it.cls || it.tag || it.ap) ? '<div class="nc-tags">' + (it.cls ? '<span class="nc-tg b">' + esc(it.cls) + '</span>' : '')
        + (it.tag ? '<span class="nc-tg g">' + esc(it.tag) + '</span>' : '') + (it.ap ? '<span class="nc-tg">Апартаменты</span>' : '') + '</div>' : '')
      + '<p class="nc-about">' + esc(about) + '</p>'
      + '<div class="nc-kv">' + facts.map(([k, v, w]) => '<div' + (w ? ' class="w"' : '') + '><small>' + k + '</small><b>' + (w ? v : esc(v)) + '</b></div>').join('') + '</div>'
      + '<section class="nc-sec"><div class="nc-sh"><h3>Квартиры</h3><span>' + note + '</span></div>'
        + (rows.length ? '<ul class="nc-rooms">' + rows.map(([k, v, sub]) => '<li class="' + (act.has(k) ? 'on' : '') + '"><span>' + esc(label(k)) + '</span><b>' + price(v) + '</b>' + (sub ? '<small>' + sub + '</small>' : '') + '</li>').join('') + '</ul>'
          : '<p class="nc-note">Цены по комнатности не указаны.</p>') + '</section>'
      + (terms.length ? '<section class="nc-sec"><div class="nc-sh"><h3>Условия</h3></div><div class="nc-terms">' + terms.map(([k, v]) => '<div class="nc-term"><b>' + k + '</b><div>' + v + '</div></div>').join('') + '</div></section>' : '')
      + (typeof showFee !== 'undefined' && showFee && it.fee ? '<div class="nc-ag"><span>Выгода агента</span><span>' + esc(it.fee) + '</span></div>' : '')
      + '</div><div class="card-foot"><button class="btn pri wide" type="button" id="openPage">Страница ЖК →</button>'
      + (site ? '<a class="btn" href="' + esc(site) + '" target="_blank" rel="noopener">Сайт ↗</a>' : '') + '</div>';
    if (!same) c.scrollTop = 0;
    galShow(c, G.i);
    // Данные сайтов ещё грузятся — карточку ЖК без фида перерисовать, когда придут
    if (!feed && !sdReady) siteDataP.then(() => { if (selected === it && siteOf(it) && document.getElementById('card') === c) renderCard(it, feed); });
    // Фото: у ЖК с фидом список выбирается по фиду — при первой (без фида) отрисовке не грузим
    if (feed || !IDS.has(it.i)) galList(it, feed).then((list) => { if (G.id !== it.i || !list.length || G.list.length > 1) return; G.list = list; if (selected === it) galShow(c, G.i); });
    c.querySelectorAll('.nc-nav').forEach((b) => { b.onclick = (e) => { e.stopPropagation(); galShow(c, G.i + (b.classList.contains('l') ? -1 : 1)); }; });
    const dv = c.querySelector('.nc-dev'); if (dv) dv.onclick = (e) => { e.stopPropagation(); openDev(it); };
    c.querySelector('.nc-full').onclick = (e) => { e.stopPropagation(); viewer(G.list.slice(), G.i); };
    c.querySelector('#cardX').onclick = closeCard;
    c.querySelector('#openPage').onclick = (e) => { e.stopPropagation(); openZkTab(it); };
    // Р-126: страница ЖК открывается нажатием на любое место карточки (кроме «×», кнопок и ссылок); Р-140 — в новой вкладке.
    c.onclick = (e) => { if (e.target.closest('#cardX, a, button:not(#openPage)')) return; if (getSelection && String(getSelection()).length) return; openZkTab(it); };
  }


  if (typeof select === 'function') {
    window.kartaCard = true;
    const origSelect = select;
    select = function (it) {
      origSelect.apply(this, arguments);
      try { const pg = document.getElementById('page'); if (!pg || pg.hidden) pillFor(it); } catch (e) {}
      try { renderCard(it, null); } catch (e) { console.warn('Карточка ЖК', e); }
      if (!IDS.has(it.i)) return;
      load(it.i).then((data) => { if (data && selected === it) try { renderCard(it, data); } catch (e) { console.warn('Карточка ЖК', e); } });
    };
  }

  if (typeof closePage === 'function') { const origClose = closePage; closePage = function () { const r = origClose.apply(this, arguments); window.KARTA_PAGE_IT = null; try { pillFor(selected); } catch (e) {} return r; }; }
  if (typeof closeCard === 'function') { const origCC = closeCard; closeCard = function () { const r = origCC.apply(this, arguments); G.id = null; try { const pg = document.getElementById('page'); if (!pg || pg.hidden) setPill(null); } catch (e) {} return r; }; }

  // ——— Р-162: в списке «Найдено … ЖК» у ЖК с фидом — фото из фида ———
  if (typeof renderList === 'function') {
    const origList = renderList;
    const patchList = () => covers().then((b) => {
      document.querySelectorAll('#list .it[data-i]').forEach((el) => {
        const c = b[el.dataset.i]; if (!c) return;
        let im = el.querySelector('img.th');
        if (!im) { im = document.createElement('img'); im.className = 'th'; im.alt = ''; el.prepend(im); el.classList.add('wimg'); }
        if (im.src !== c) im.src = c;
      });
    });
    renderList = function () { const r = origList.apply(this, arguments); try { patchList(); } catch (e) {} return r; };
  }

  // ——— «Выгода»: кнопка на карте прячет комиссию агента (Р-122) ———
  // Для встреч с клиентом: одним нажатием убрать вознаграждение из карточки и страницы ЖК. Состояние общее с галочкой
  // «Показывать вознаграждение агенту» в фильтрах и запоминается на устройстве.
  (function feeToggle() {
    // Р-123: кнопка в шапке, слева от «Данные на …», неброская — как обычный пункт шапки.
    const date = document.querySelector('header .pill.date'); const cb = document.getElementById('showFee');
    if (!date || typeof showFee === 'undefined') return;
    const st = document.createElement('style');
    st.textContent = '.fee-tg{border:0;background:none;font:inherit;cursor:pointer;color:var(--ink)}.fee-tg:hover{background:var(--soft)}'
      + '.fee-tg .sw{width:20px;height:20px;border-radius:50%;display:grid;place-items:center;background:var(--green);color:#fff;flex:none}'
      + '.fee-tg .sw svg{width:12px;height:12px;stroke:currentColor}'
      + '.fee-tg[aria-pressed="false"] .sw{background:var(--line);color:var(--muted)}.fee-tg[aria-pressed="false"]{color:var(--muted)}';
    document.head.appendChild(st);
    const b = document.createElement('button'); b.type = 'button'; b.className = 'pill fee-tg';
    const sync = () => {
      b.setAttribute('aria-pressed', String(showFee));
      b.innerHTML = '<span class="sw"><svg viewBox="0 0 24 24" fill="none" stroke-width="3">' + (showFee ? '<path d="m5 12 5 5 9-10"/>' : '<path d="M6 6l12 12M18 6 6 18"/>') + '</svg></span>Выгода';
      b.title = showFee ? 'Выгода видна — нажмите, чтобы скрыть (например, на встрече с клиентом)' : 'Выгода скрыта — нажмите, чтобы показать';
    };
    b.onclick = () => {
      showFee = !showFee; try { store.set('showFee', showFee ? '1' : '0'); } catch (e) {}
      if (cb) cb.checked = showFee; sync();
      // Р-149: перерисовать карточку на карте и открытую страницу ЖК (она могла открыться из списка без выбора на карте)
      if (selected) select(selected);
      const pg = document.getElementById('page'), cur = window.KARTA_PAGE_IT || selected;
      if (pg && !pg.hidden && cur) {
        const top = pg.scrollTop, fl = window.KARTA_FLAT, hadFlat = !!document.querySelector('.fp'), fpTop = document.querySelector('.fp')?.scrollTop || 0;
        if (hadFlat && fl) window.KARTA_PENDING_FLAT = fl;
        openPage(cur); pg.scrollTop = top;
        if (hadFlat) { document.querySelector('.fm-back')?.remove(); setTimeout(() => { const f2 = document.querySelector('.fp'); if (f2) f2.scrollTop = fpTop; }, 400); }
      }
    };
    if (cb) cb.addEventListener('change', () => setTimeout(sync));
    date.before(b); sync();
  })();

  // ——— «Срок сдачи»: свой срок вручную (Р-125) ———
  // Пишется год или квартал: «2031», «3 кв 2027», «III кв. 2028». Фильтр — сдан или срок не позже конца периода.
  (function srokInput() {
    const sl = document.getElementById('srokList'); if (!sl || typeof F === 'undefined' || typeof SROKSHORT === 'undefined') return;
    const ROM = { I: 1, II: 2, III: 3, IV: 4 }, END = ['03-31', '06-30', '09-30', '12-31'], RN = ['I', 'II', 'III', 'IV'];
    const parse = (v) => {
      const s = v.toUpperCase().replace(/Ё/g, 'Е'); const y = (s.match(/(20\d\d)/) || [])[1]; if (!y) return null;
      const rest = s.replace(y, ' ');
      let q = (rest.match(/\b([1-4])\s*(?:-?\s*(?:Й|ЫЙ|ИЙ))?\s*(?:КВ|КВАРТАЛ)/) || [])[1] || (rest.match(/\b(IV|III|II|I)\b/) || [])[1];
      q = q ? (ROM[q] || Number(q)) : null;
      return q ? { v: y + '-' + END[q - 1], label: 'до ' + RN[q - 1] + ' кв. ' + y } : { v: y, label: 'до ' + y };
    };
    const st = document.createElement('style');
    st.textContent = '.srok-own{border-top:1px solid var(--line);margin-top:6px;padding-top:10px;display:grid;gap:6px}'
      + '.srok-own label{font-size:12.5px;color:var(--muted)}.srok-own div{display:flex;gap:6px}'
      + '.srok-own input{flex:1;min-width:0;height:38px;border:1px solid var(--line);border-radius:10px;padding:0 10px;font:inherit;font-size:14px;background:var(--panel);color:var(--ink)}'
      + '.srok-own input:focus{outline:2px solid var(--accent);outline-offset:-1px}.srok-own .err{color:var(--warn);font-size:12.5px;margin:0}';
    document.head.appendChild(st);
    const box = document.createElement('div'); box.className = 'srok-own';
    box.innerHTML = '<label for="srokOwn">Свой срок — год или квартал</label><div><input id="srokOwn" type="text" inputmode="text" placeholder="например, 3 кв 2027" autocomplete="off"><button class="btn pri" type="button">Применить</button></div><p class="err" hidden>Укажите год, например «2031» или «2 кв 2028»</p>';
    sl.after(box);
    const inp = box.querySelector('input'), err = box.querySelector('.err');
    const go = () => {
      const r = parse(inp.value); err.hidden = !!r; if (!r) return;
      SROKSHORT[r.v] = r.label; F.srok = r.v;
      const sel = document.getElementById('srok2');
      if (sel && ![...sel.options].some((o) => o.value === r.v)) { const o = document.createElement('option'); o.value = r.v; o.textContent = 'Сдача ' + r.label; sel.appendChild(o); }
      apply(); if (typeof closePops === 'function') closePops();
    };
    box.querySelector('button').onclick = go;
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
    inp.addEventListener('click', (e) => e.stopPropagation());
  })();

  // ——— Страница ЖК по ссылке без карты под ней (page.html → html.zk-only) ———
  // Карта показывается, когда со страницы ушли («← К карте», «Показать на карте», Esc) или страница не открылась.
  // Обёртка ставится до восстановления состояния: кнопка «← К карте» запоминает closePage в момент открытия страницы.
  (function zkOnly() {
    const h = document.documentElement; if (!h.classList.contains('zk-only') || typeof closePage !== 'function') return;
    const off = () => { if (!h.classList.contains('zk-only')) return; h.classList.remove('zk-only'); dispatchEvent(new Event('resize')); };
    const cp = closePage; closePage = function () { off(); return cp.apply(this, arguments); };
    setTimeout(() => { if (document.getElementById('page').hidden) off(); }); // после восстановления (keepState ниже)
  })();

  // ——— Состояние карты не сбрасывается (Р-127) ———
  // Фильтры, поиск, положение карты, выбранный ЖК и открытая страница ЖК пишутся в адрес (#s=…) и в память браузера.
  // «Открыть отдельно» передаёт адрес с состоянием, а при повторном открытии раздела карта продолжает с того же места.
  (function keepState() {
    if (typeof F === 'undefined' || typeof apply !== 'function' || typeof map === 'undefined') return;
    const KEY = 'karta.state', SETS = typeof FSETS !== 'undefined' ? FSETS : ['cls', 'rooms', 'okrug', 'dist', 'dev', 'fin', 'pay', 'dog', 'tags'];
    let restoring = true, t = 0;
    const snap = () => {
      const c = map.getCenter(), pg = document.getElementById('page');
      const o = { q: F.q, zone: F.zone, pmin: F.pmin, pmax: F.pmax, srok: F.srok, type: F.type, views: F.views, ann: annMode,
        c: [+c.lat.toFixed(5), +c.lng.toFixed(5), map.getZoom()], sel: selected ? selected.i : null, pg: !!(selected && pg && !pg.hidden), fl: (selected && pg && !pg.hidden && window.KARTA_FLAT) || null };
      if (F.srok && typeof SROKSHORT !== 'undefined' && !/^(any|done|20\d\d|2030p)$/.test(F.srok)) o.srokL = SROKSHORT[F.srok];
      for (const k of SETS) if (F[k] && F[k].size) o[k] = [...F[k]];
      // Диапазоны по квартире (этаж, площадь…) — только заданные
      if (F.fr) for (const [k, r] of Object.entries(F.fr)) if (r[0] !== null || r[1] !== null) (o.fr ||= {})[k] = r;
      return o;
    };
    const save = () => {
      if (restoring) return; clearTimeout(t);
      t = setTimeout(() => {
        const str = JSON.stringify(snap());
        try { localStorage.setItem(KEY, str); } catch (e) {}
        try { history.replaceState(null, '', location.pathname + location.search + '#s=' + encodeURIComponent(str)); } catch (e) {}
      }, 250);
    };
    const read = () => {
      const m = location.hash.match(/#s=(.+)$/);
      try { if (m) return JSON.parse(decodeURIComponent(m[1])); } catch (e) {}
      try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; }
    };
    // Обёртки: после любого изменения — сохранить.
    const wrap = (name) => { const f = window[name]; if (typeof f !== 'function') return; window[name] = function () { const r = f.apply(this, arguments); save(); return r; }; };
    ['apply', 'select', 'openPage', 'closeCard', 'closePage'].forEach(wrap);
    map.on('moveend', save); window.kartaSave = save; window.kartaState = snap;
    ['modeSale', 'modeAnn'].forEach((id) => { const b = document.getElementById(id); if (b) b.addEventListener('click', save); });
    // Восстановление.
    const st = read();
    try {
      if (st) {
        for (const k of ['q', 'zone', 'pmin', 'pmax', 'srok', 'type', 'views']) if (k in st) F[k] = st[k];
        for (const k of SETS) { F[k].clear(); (st[k] || []).forEach((v) => F[k].add(v)); }
        if (F.fr) for (const k of Object.keys(F.fr)) F.fr[k] = (st.fr && st.fr[k]) || [null, null];
        if (st.srokL && typeof SROKSHORT !== 'undefined') SROKSHORT[st.srok] = st.srokL;
        const q = document.getElementById('q'); if (q) q.value = st.q || '';
        apply();
        if (st.c) map.setView([st.c[0], st.c[1]], st.c[2], { animate: false });
        if (st.ann) document.getElementById('modeAnn')?.click();
        const it = st.sel != null ? ITEMS.find((x) => x.i === st.sel) : null;
        if (it) { select(it); if (st.pg) { if (st.fl) window.KARTA_PENDING_FLAT = st.fl; openPage(it); } }
      }
    } catch (e) { console.warn('Состояние карты не восстановлено', e); }
    restoring = false; save();
  })();

  // ——— Поиск в неверной раскладке (Р-164) и с опечатками (Р-165) ———
  // Если набрано латиницей и ничего не найдено, а в русской раскладке находится («bplfybt» → «издание») — исправляем.
  (function wrongLayout() {
    const q = document.getElementById('q'); if (!q || typeof F === 'undefined' || typeof apply !== 'function') return;
    const EN = "qwertyuiop[]asdfghjkl;'zxcvbnm,.`", RU = 'йцукенгшщзхъфывапролджэячсмитьбюё';
    const conv = (t) => [...t].map((c) => { const lo = c.toLowerCase(), i = EN.indexOf(lo); if (i < 0) return c; const r = RU[i]; return c === lo ? r : r.toUpperCase(); }).join('');
    const norm = (t) => t.trim().toLowerCase().replace(/ё/g, 'е');
    const hits = (t) => { const ws = norm(t).split(/\s+/).filter(Boolean); return ws.length ? ITEMS.filter((it) => ws.every((w) => (it.hay || '').includes(w))).length : 0; };
    const fix = (from, to, why) => { q.value = to; F.q = norm(to); apply(); q.title = 'Исправлено (' + why + '): «' + from + '» → «' + to + '»'; };
    // Словарь: слова из названий ЖК, застройщиков, районов, метро
    let vocab = null;
    const words = () => vocab || (vocab = [...new Set(ITEMS.flatMap((it) => (it.hay || '').split(/[^a-zа-я0-9]+/i).filter((w) => w.length >= 3)))]);
    const lev = (a, b, max) => { if (Math.abs(a.length - b.length) > max) return max + 1; let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
      for (let i = 1; i <= a.length; i++) { const cur = [i]; let best = i; for (let j = 1; j <= b.length; j++) { cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); best = Math.min(best, cur[j]); } if (best > max) return max + 1; prev = cur; } return prev[b.length]; };
    const typo = (text) => {
      const ws = norm(text).split(/\s+/).filter(Boolean); if (!ws.length) return '';
      let changed = false;
      const out = ws.map((w) => {
        if (w.length < 3 || ITEMS.some((it) => (it.hay || '').includes(w))) return w;
        const max = w.length <= 5 ? 1 : 2; let best = null, bd = max + 1;
        for (const x of words()) { // сравниваем и со словом целиком, и с его началом той же длины (ввод не до конца)
          const d = Math.min(lev(w, x, max), x.length > w.length ? lev(w, x.slice(0, w.length), max) : max + 1);
          if (d < bd || (d === bd && best && x.length < best.length)) { bd = d; best = x; }
        }
        if (best && bd <= max) { changed = true; return best.length > w.length + 2 && !best.startsWith(w.slice(0, 2)) ? best : best; }
        return w;
      });
      return changed ? out.join(' ') : '';
    };
    let t = 0;
    q.addEventListener('input', () => {
      clearTimeout(t);
      t = setTimeout(() => {
        const v = q.value; if (!v.trim() || hits(v)) return;
        // 1) неверная раскладка
        const lat = /[a-z\[\];',.`]/i.test(v) && !/[а-яё]/i.test(v);
        if (lat) { const r = conv(v); if (hits(r)) { fix(v, r, 'раскладка'); return; } }
        // 2) опечатки: 1 ошибка в слове до 5 букв, до 2 — в длинном (Р-165)
        for (const cand of lat ? [conv(v), v] : [v]) { const r = typo(cand); if (r && hits(r)) { fix(v, r, 'опечатка'); return; } }
      }, 260);
    });
  })();

  // ——— Поиск со страницы ЖК (Р-145) ———
  // Ввод в строку поиска, когда открыта страница ЖК или квартиры, — закрыть их и показать список найденных ЖК.
  (function searchFromPage() {
    const q = document.getElementById('q'); if (!q || typeof closePage !== 'function') return;
    let t = 0;
    const go = () => {
      const pg = document.getElementById('page');
      const open = (pg && !pg.hidden) || document.querySelector('.fp');
      if (!open || !q.value.trim()) return;
      clearTimeout(t);
      t = setTimeout(() => {
        document.querySelector('.fm-back')?.remove(); window.KARTA_FLAT = null;
        closePage();
        if (typeof openList === 'function') openList(false);
      }, 260);
    };
    q.addEventListener('input', go);
    q.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  })();

  // ——— Верх страницы ЖК: компактная галерея (Р-131) ———
  // Главное фото слева (до 420 px), справа — сетка миниатюр; нажатие на главное фото — просмотр на весь экран.
  (function hero() {
    const st = document.createElement('style');
    st.textContent = [
      '.page .gal{display:grid;grid-template-columns:minmax(0,2.2fr) minmax(0,1fr);gap:10px;align-items:stretch}',
      '.page .gal .g0{height:clamp(240px,42vh,420px);aspect-ratio:auto;border-radius:20px;cursor:zoom-in}',
      '.page .gal .gth{display:grid;grid-template-columns:1fr 1fr;grid-auto-rows:calc((clamp(240px,42vh,420px) - 20px)/3);gap:10px;overflow-y:auto;overflow-x:hidden;max-height:clamp(240px,42vh,420px);padding:0;scrollbar-width:thin}',
      '.page .gal .gth button{border-radius:14px;border-width:2px;height:100%}',
      '.page .gal .gth img{width:100%;height:100%;object-fit:cover}',
      '.page .gal .gth:empty{display:none}.page .gal:has(.gth:empty){grid-template-columns:1fr}',
      '.page .gal .pg-src{grid-column:1/-1;margin-top:-2px}',
      '@media (max-width:760px){.page .gal{grid-template-columns:1fr}.page .gal .g0{height:240px}.page .gal .gth{display:flex;overflow-x:auto;max-height:none}.page .gal .gth button{flex:none;width:110px;height:72px}}',
      '.lb{position:fixed;inset:0;z-index:3100;background:rgba(8,12,18,.92);display:grid;place-items:center;padding:24px;cursor:zoom-out}',
      '.lb img{max-width:100%;max-height:100%;object-fit:contain;border-radius:12px}',
      '.lb button{position:absolute;top:50%;transform:translateY(-50%);width:48px;height:48px;border-radius:50%;border:0;background:rgba(255,255,255,.16);color:#fff;font-size:26px;cursor:pointer}',
      '.lb .pv{left:16px}.lb .nx{right:16px}.lb .cl{top:16px;right:16px;transform:none}',
    ].join('');
    document.head.appendChild(st);
    document.addEventListener('click', (e) => {
      const g0 = e.target.closest('.page .gal .g0'); if (!g0) return;
      const gal = g0.closest('.gal');
      const srcs = [...gal.querySelectorAll('.gth img')].map((x) => x.src); if (!srcs.length) srcs.push(g0.src);
      let k = Math.max(0, srcs.indexOf(g0.src));
      const lb = document.createElement('div'); lb.className = 'lb'; lb.setAttribute('role', 'dialog');
      lb.innerHTML = '<img alt=""><button class="cl" type="button" aria-label="Закрыть">×</button>' + (srcs.length > 1 ? '<button class="pv" type="button" aria-label="Назад">‹</button><button class="nx" type="button" aria-label="Вперёд">›</button>' : '');
      const show = () => { lb.querySelector('img').src = srcs[k]; };
      const back = document.activeElement;
      const close = () => { dropEl(lb); document.removeEventListener('keydown', key, true); if (back && back.isConnected) back.focus({ preventScroll: true }); };
      const key = (ev) => { if (ev.key === 'Escape') { ev.stopImmediatePropagation(); close(); } if (ev.key === 'ArrowRight') { k = (k + 1) % srcs.length; show(); } if (ev.key === 'ArrowLeft') { k = (k - 1 + srcs.length) % srcs.length; show(); } };
      lb.addEventListener('click', (ev) => {
        if (ev.target.closest('.nx')) { k = (k + 1) % srcs.length; show(); return; }
        if (ev.target.closest('.pv')) { k = (k - 1 + srcs.length) % srcs.length; show(); return; }
        close();
      });
      document.addEventListener('keydown', key, true);
      document.body.appendChild(lb); show(); lb.querySelector('.cl').focus();
    });
  })();
  // ——— Страница ЖК: строка фильтров карты — внутри блока квартир, перед вариантами планировок ———
  // Сверху (над страницей) её нет; при закрытии страницы строка возвращается на место. Фильтры пересчитывают квартиры сразу.
  const SB = document.getElementById('sbar'), SB_HOME = SB && SB.parentElement, SB_NEXT = SB && SB.nextSibling;
  // перенос элемента снимает фокус — вернуть его, чтобы ввод в поле не прерывался
  const keepFocus = (fn) => { const a = document.activeElement; fn(); if (a && SB.contains(a) && document.activeElement !== a) a.focus({ preventScroll: true }); };
  function undockBar() {
    if (!SB || SB.parentElement === SB_HOME) return;
    keepFocus(() => SB_HOME.insertBefore(SB, SB_NEXT)); SB.classList.remove('in-zk'); SB_HOME.style.display = '';
    dispatchEvent(new Event('resize')); // карта снова под строкой — пересчитать размер
  }
  function dockBar() {
    const pg = document.getElementById('page'); if (!SB || !pg || pg.hidden) return;
    const btn = pg.querySelector('.fd .fd-laybtn'), h = pg.querySelector('#zk-flats');
    if (btn) keepFocus(() => btn.before(SB)); else if (h) keepFocus(() => h.after(SB)); else return;
    SB.classList.add('in-zk'); if (!SB_HOME.children.length) SB_HOME.style.display = 'none';
  }
  if (SB) {
    const op = openPage; openPage = function () { undockBar(); const r = op.apply(this, arguments); dockBar(); return r; };
    const cp = closePage; closePage = function () { undockBar(); return cp.apply(this, arguments); };
    if (typeof apply === 'function') {
      let rf = 0; const ap = apply;
      apply = function () { const r = ap.apply(this, arguments); const s = document.querySelector('#page:not([hidden]) .fd'); if (s && s.refilter) { cancelAnimationFrame(rf); rf = requestAnimationFrame(() => {
        // строка фильтров остаётся под курсором: таблица над ней меняет высоту — компенсировать прокрутку
        const pg = document.getElementById('page'), y0 = SB.getBoundingClientRect().top; s.refilter();
        pg.style.scrollBehavior = 'auto'; pg.scrollTop += SB.getBoundingClientRect().top - y0; pg.style.scrollBehavior = '';
      }); } return r; };
    }
  }

  // ——— Планировка в строке квартиры: наведение 0,3 с — крупно рядом с курсором ———
  (function planPreview() {
    const pv = document.createElement('div'); pv.className = 'fd-pv'; pv.setAttribute('aria-hidden', 'true'); pv.innerHTML = '<img alt="">';
    document.body.appendChild(pv);
    let cell = null, timer = 0, x = 0, y = 0;
    const place = () => {
      const w = pv.offsetWidth, h = pv.offsetHeight, g = 18;
      const l = x + g + w > innerWidth - 8 ? x - g - w : x + g;
      pv.style.left = Math.max(8, l) + 'px'; pv.style.top = Math.max(8, Math.min(innerHeight - h - 8, y - h / 2)) + 'px';
    };
    const hide = () => { clearTimeout(timer); cell = null; pv.classList.remove('on'); };
    document.addEventListener('mouseover', (e) => {
      const c = e.target.closest && e.target.closest('.fd-pth'); if (c === cell) return;
      hide(); const img = c && c.querySelector('img'); if (!img) return;
      cell = c; timer = setTimeout(() => { pv.firstChild.src = img.src; place(); pv.classList.add('on'); }, 300);
    });
    document.addEventListener('mousemove', (e) => { x = e.clientX; y = e.clientY; if (pv.classList.contains('on')) place(); }, { passive: true });
    document.addEventListener('scroll', hide, true);
  })();

  (function () { const st = document.createElement('style'); st.textContent = [
    // строка фильтров в блоке квартир
    // масштаб планировки (вектор без своего размера — размер задаём явно)
    '.fm-plan{overflow:hidden;touch-action:pan-y}.fm-plan img{width:100%;height:min(62vh,560px);max-height:none;object-fit:contain;transform-origin:0 0;cursor:zoom-in;user-select:none;-webkit-user-drag:none}',
    '.fm-plan.pz-on img{cursor:grab}.fm-plan.pz-drag img{cursor:grabbing}.fm-plan.pz-on{touch-action:none}',
    '.fm-tabs{position:relative;z-index:2}',
    '.pz{position:absolute;right:12px;top:12px;z-index:3;display:flex;align-items:center;gap:2px;background:#fff;border:1px solid #e3e6ea;border-radius:12px;padding:3px;box-shadow:0 6px 16px -8px rgba(15,20,27,.3)}',
    '.pz button{width:34px;height:34px;border:0;border-radius:9px;background:none;font:inherit;font-size:19px;line-height:1;color:#1c1f24;cursor:pointer;transition:background-color .15s ease}.pz button:hover{background:#eef1f4}',
    '.pz output{min-width:46px;text-align:center;font-size:13px;font-variant-numeric:tabular-nums;color:#5b6470}',
    '@media (max-width:760px){.fm-plan img{height:min(52vh,420px)}}',
    '.sbar.in-zk{border:1px solid var(--line);box-shadow:none;background:var(--panel);min-height:46px;margin:2px 0}',
    '.sbar.in-zk .total{margin-left:auto}',
    '.fd-laybtn{justify-self:start}',
    // планировка в строке
    '.fd-list .fd-pth{width:52px;padding:4px 10px 4px 0}.fd-pth img{display:block;width:44px;height:34px;object-fit:contain;background:#fff;border-radius:6px;border:1px solid var(--line)}',
    '.fd-pv{position:fixed;left:0;top:0;z-index:3200;width:min(380px,60vw);aspect-ratio:4/3;background:#fff;border:1px solid var(--line);border-radius:16px;padding:12px;box-shadow:0 18px 40px -12px rgba(15,20,27,.35);pointer-events:none;opacity:0;transform:scale(.94);transform-origin:left center;transition:opacity .18s ease,transform .22s cubic-bezier(.2,.8,.2,1);visibility:hidden}',
    '.fd-pv.on{opacity:1;transform:none;visibility:visible}.fd-pv img{width:100%;height:100%;object-fit:contain}',
    // плавность: прокрутка по ссылкам, наведение (блоки при прокрутке не «заплывают» — убрано 09.12.2026 по просьбе)
    '#page,.fp{scroll-behavior:smooth}',
    '.zp-sum a,.fd-row,.fd-tr td,.zk-nav a,.btn,.chip,.fd-cell{transition:background-color .18s ease,color .18s ease,border-color .18s ease}',
    '.fd-card{transition:border-color .2s ease,transform .25s cubic-bezier(.2,.8,.2,1),box-shadow .25s ease}.fd-card:hover{box-shadow:0 10px 24px -14px rgba(15,20,27,.3)}',
    '.page .gal .g0{transition:opacity .25s ease}.page .gal .gth button{transition:border-color .18s ease,opacity .18s ease}.page .gal .gth button:hover{opacity:.85}',
    '@media (prefers-reduced-motion:reduce){#page,.fp{scroll-behavior:auto}.fd-pv{transition:none}}',
  ].join(''); document.head.appendChild(st); })();
  // ——— Страница застройщика в стандарте «Простор» (эталон — trade-in-prostor/novostroyki, тестовый вид) ———
  // Слева меню: карта, «Все ЖК застройщика», список его ЖК. Справа — открытый ЖК (прежняя страница со всеми данными и фидами)
  // или обзор: плитки и карточки всех ЖК застройщика. Застройщик — бренд до точки: «Брусника. Москва» → «Брусника».
  const devKey = (it) => String((it && it.d) || '').split('. ')[0].trim() || 'Застройщик не указан';
  const devItems = (k) => ITEMS.filter((x) => devKey(x) === k).sort((a, b) => a.n.localeCompare(b.n, 'ru', { numeric: true }));
  (function () { const st = document.createElement('style'); st.textContent = [
    ':root:not([data-theme="dark"]) .page.dv{--bg:#eef2f7;--band:#eef2f7;--panel:#fff;--soft:#f5f7fb;--ink:#012e45;--muted:#536774;--line:#dce5ec;--accent:#1879d4;--accent-soft:#ddebf8;--orange:#f89332;--warn-soft:#fee9d6;--warn:#8a4a0b}',
    '.page.dv{background:var(--band);font-family:"Lato","Trebuchet MS",Arial,sans-serif;font-size:15px}',
    '.page.dv h1,.page.dv h2,.page.dv h3{font-family:"Trebuchet MS","Lato",Arial,sans-serif;font-weight:400}',
    '.dv-shell{max-width:1480px;margin:0 auto;padding:16px max(16px,env(safe-area-inset-right,0px)) 48px max(16px,env(safe-area-inset-left,0px));display:grid;grid-template-columns:250px minmax(0,1fr);gap:18px;align-items:start}',
    '.dv-side{min-width:0;position:sticky;top:16px;display:flex;flex-direction:column;gap:12px;max-height:calc(100vh - 32px);z-index:6}',
    '.dv-brand{background:var(--panel);border-radius:26px;padding:16px 18px;display:flex;flex-direction:column;gap:10px}',
    '.dv-brand img{display:block;width:100%;max-width:190px;height:auto;background:#fff;border-radius:10px}',
    '.dv-badge{background:var(--warn-soft);color:var(--warn);border-radius:16px;padding:7px 12px;font-size:13px;font-weight:700}',
    '.dv-nav{position:relative;background:var(--panel);border-radius:26px;padding:10px;display:flex;flex-direction:column;gap:4px;overflow:auto;min-height:0;scrollbar-width:thin}',
    '.dv-nav button{all:unset;box-sizing:border-box;display:flex;justify-content:space-between;align-items:center;gap:8px;border-radius:18px;padding:10px 14px;font-weight:700;font-size:15px;cursor:pointer;color:var(--ink)}',
    '.dv-nav button:hover{background:var(--soft)}.dv-nav button:focus-visible{outline:2px solid var(--accent)}.dv-nav button.on{background:var(--accent);color:#fff}',
    '.dv-nav button.sub{font-weight:400;font-size:14px;padding:7px 14px}.dv-nav button i{font-style:normal;font-size:12px;background:var(--accent-soft);color:var(--ink);border-radius:10px;padding:1px 8px;flex:none}',
    '.dv-nav button.on i{background:#fff}.dv-nav hr{border:0;border-top:1px solid var(--line);margin:6px 8px}.dv-nav .cap{font-size:12px;color:var(--muted);padding:4px 14px 0}',
    '.dv-main{min-width:0;display:grid;gap:18px}',
    '.page.dv .pg-in{padding:0;max-width:none;margin:0}',
    '.page.dv .pg-in>section,.page.dv .zk-side-in,.page.dv .facts div{border-radius:26px;border:0}',
    '.page.dv .pg-in>section{padding:20px 22px}.page.dv .gal .g0{border-radius:26px}',
    '.page.dv h1{font-size:clamp(26px,3.2vw,34px)}.page.dv .eyebrow,.page.dv .zk-crumb{color:var(--accent);font-weight:700}',
    '.page.dv .btn{border:0;border-radius:16px;background:var(--accent-soft);color:var(--accent);font-weight:700}.page.dv .btn:hover{background:var(--accent);color:#fff}',
    '.page.dv .btn.pri{background:var(--orange);color:#fff}.page.dv .btn.pri:hover{background:#e7801f}',
    '.dv-hero{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:18px}',
    '.dv-card{background:var(--panel);border-radius:26px;padding:20px 22px;display:flex;flex-direction:column;gap:10px}.dv-card p{margin:0;color:var(--muted)}',
    '.dv-ey{color:var(--accent);font-weight:700;font-size:14px}.dv-card h1{margin:0;line-height:1.15}',
    '.dv-tiles{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}',
    '.dv-tile{border-radius:22px;padding:16px 18px;display:flex;flex-direction:column;justify-content:space-between;gap:6px;min-height:96px;background:var(--accent-soft);color:var(--ink)}',
    '.dv-tile b{font-family:"Trebuchet MS","Lato",Arial,sans-serif;font-size:30px;font-weight:400;line-height:1}',
    '.dv-tile.t1{background:var(--accent);color:#fff}.dv-tile.t2{background:var(--warn-soft)}.dv-tile.t4{background:color-mix(in srgb,var(--green) 16%,var(--panel))}',
    '.dv-sh{display:flex;align-items:baseline;gap:12px;flex-wrap:wrap;padding:4px 4px 0}.dv-sh h2{margin:0;font-size:clamp(20px,2.4vw,26px)}.dv-sh span{margin-left:auto;font-size:13px;color:var(--muted)}',
    '.dv-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:18px}',
    '.dv-pc{all:unset;box-sizing:border-box;background:var(--panel);border-radius:26px;overflow:hidden;display:flex;flex-direction:column;cursor:pointer;border:1px solid transparent;transition:border-color .15s,transform .15s}',
    '.dv-pc:hover,.dv-pc:focus-visible{border-color:var(--accent);transform:translateY(-2px)}',
    '.dv-ph{aspect-ratio:16/9;background:var(--soft);position:relative}.dv-ph img{width:100%;height:100%;object-fit:cover;display:block}',
    '.dv-ph span{position:absolute;left:12px;top:12px;background:#fff;color:#012e45;border-radius:10px;padding:3px 10px;font-size:13px;font-weight:700}',
    '.dv-bd{padding:16px 18px 18px;display:flex;flex-direction:column;gap:8px}.dv-bd h3{margin:0;font-size:21px}.dv-fine{font-size:13px;color:var(--muted)}',
    '.dv-metro{display:flex;flex-wrap:wrap;gap:6px 12px;font-size:13.5px}.dv-metro span{display:inline-flex;align-items:center;gap:6px}.dv-metro i{width:9px;height:9px;border-radius:50%}',
    '.dv-kv{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 16px}.dv-kv small{display:block;color:var(--muted);font-size:13px}.dv-kv b{font-size:16px;font-variant-numeric:tabular-nums}',
    '.dv-ag{align-self:flex-start;border-radius:10px;padding:4px 10px;font-size:13px;font-weight:700;background:var(--warn-soft);color:var(--warn);border:1px solid var(--orange)}',
    // Подложка всех страниц ЖК и застройщика: мягкое свечение фирменных цветов по углам поверх фона, не уезжает при прокрутке
    '.page.dv{background:radial-gradient(1100px 560px at 0 0,color-mix(in srgb,var(--accent) 11%,transparent),transparent 70%),radial-gradient(900px 520px at 100% 0,color-mix(in srgb,var(--orange) 9%,transparent),transparent 70%),radial-gradient(1000px 700px at 60% 110%,color-mix(in srgb,var(--accent) 7%,transparent),transparent 70%),var(--band);background-attachment:fixed}',
    // Панели — одна карточка: белая, скругление 24, мягкая тень вместо рамки
    '.page.dv .pg-in>section,.page.dv .zk-side-in,.page.dv .dv-brand,.page.dv .dv-nav,.page.dv .dv-card,.page.dv .dv-pc{border-radius:24px;box-shadow:0 1px 2px rgba(1,46,69,.05),0 12px 32px -18px rgba(1,46,69,.28)}',
    // Разделы ЖК — узкая закреплённая шапка: модули в ряд с разделителями, выбранный — плашкой; справа «Презентация»
    '.page.dv .pg-in>.zk-nav{position:sticky;top:16px;z-index:7;margin:0;padding:5px;gap:2px;align-items:center;background:color-mix(in srgb,var(--panel) 86%,transparent);-webkit-backdrop-filter:blur(14px) saturate(1.4);backdrop-filter:blur(14px) saturate(1.4);border:1px solid color-mix(in srgb,var(--line) 70%,transparent);border-radius:18px;box-shadow:0 1px 2px rgba(1,46,69,.05),0 10px 28px -16px rgba(1,46,69,.3)}',
    '.page.dv .zk-nav a{position:relative;flex-direction:row;gap:8px;height:38px;padding:0 14px;border:0;border-radius:13px;font-size:14px;font-weight:600;color:var(--ink)}',
    '.page.dv .zk-nav a svg{width:18px;height:18px;stroke-width:1.8;flex:none}',
    '.page.dv .zk-nav a+a::before{content:"";position:absolute;left:-1px;top:11px;bottom:11px;width:1px;background:var(--line);transition:opacity .18s ease}',
    '.page.dv .zk-nav a:hover{background:var(--soft)}',
    '.page.dv .zk-nav a.on{background:var(--accent-soft);color:var(--accent)}',
    '.page.dv .zk-nav a:is(.on,:hover)::before,.page.dv .zk-nav a:is(.on,:hover)+a::before{opacity:0}',
    '.page.dv .zk-nav a.no{color:var(--muted)}',
    '.page.dv .zk-nav .pr-top{position:sticky;right:0;margin-left:auto;height:38px;padding:0 16px;border-radius:13px;box-shadow:0 0 0 5px color-mix(in srgb,var(--panel) 86%,transparent)}',
    '.page.dv .zk-h{scroll-margin-top:88px}',
    // Центр узкий (меню и сводка рядом) — у вкладок остаются подписи без значков, ещё уже — меньше отступы; шапка листается вбок
    '.page.dv .zk-nav{container-type:inline-size}',
    '@container (max-width:860px){.page.dv .zk-nav a{padding:0 11px}.page.dv .zk-nav a svg{display:none}}',
    '@container (max-width:640px){.page.dv .zk-nav a{padding:0 9px;font-size:13.5px}.page.dv .zk-nav .pr-top{padding:0 10px;gap:6px;font-size:13px}}',
    // Три колонки на широком экране: меню и сводка закреплены, центр — во всё оставшееся место
    '@media (min-width:1180px){.page.dv .dv-shell{max-width:1920px}.page.dv .dv-shell:has(>.zk-side){grid-template-columns:250px minmax(0,1fr) 340px}',
    '.page.dv .dv-shell>.zk-side{display:block;position:sticky;top:16px;max-height:calc(100vh - 32px);overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;min-width:0;border-radius:24px}',
    '.page.dv .pg-in.zk-2{grid-template-columns:minmax(0,1fr)}.page.dv .pg-in.zk-2>*{grid-column:1}}',
    '@media (max-width:1100px){.dv-hero{grid-template-columns:1fr}}',
    '@media (max-width:860px){.dv-shell{grid-template-columns:1fr}.dv-side{position:static;max-height:none}.dv-brand{flex-direction:row;align-items:center;justify-content:space-between}.dv-brand img{max-width:130px}',
    '.dv-nav{flex-direction:row;overflow-x:auto;border-radius:22px}.dv-nav button{flex:none}.dv-nav hr,.dv-nav .cap{display:none}}',
  ].join(''); document.head.appendChild(st); })();
  const LOGO = (document.querySelector('header .logo img.full') || {}).src || '';
  // Широкий экран: сводка ЖК — третья закреплённая колонка каркаса (меню | страница | сводка), центр занимает всё место между ними.
  // Уже — сводка возвращается в поток страницы под фото, как раньше.
  const WIDE = matchMedia('(min-width:1180px)');
  function dockSide(sh) {
    const side = sh && sh.parentElement && sh.parentElement.querySelector('.zk-side'), inn = sh && sh.querySelector('.pg-in');
    if (!side || !inn) return;
    if (WIDE.matches) { if (side.parentElement !== sh) sh.appendChild(side); }
    else if (side.parentElement !== inn) inn.prepend(side);
  }
  WIDE.addEventListener('change', () => dockSide(document.querySelector('#page .dv-shell')));
  // Каркас: меню слева, справа — содержимое (страница ЖК .pg-in или обзор застройщика)
  function devShell(k, cur) {
    const pg = document.getElementById('page'); if (!pg) return null;
    pg.classList.add('dv');
    const list = devItems(k), inn = pg.querySelector(':scope > .pg-in');
    const sh = document.createElement('div'); sh.className = 'dv-shell';
    sh.innerHTML = '<aside class="dv-side"><div class="dv-brand">' + (LOGO ? '<img src="' + LOGO + '" alt="Простор недвижимость — к карте" title="К карте" data-home style="cursor:pointer">' : '') + '<span class="dv-badge">' + esc(k) + '</span></div>'
      + '<nav class="dv-nav" aria-label="ЖК застройщика"><button type="button" data-go="map">← Карта новостроек</button>'
      + '<button type="button" data-go="dev" class="' + (cur ? '' : 'on') + '">Все ЖК застройщика <i>' + list.length + '</i></button><hr><span class="cap">' + esc(k) + '</span>'
      + list.map((x) => '<button type="button" class="sub' + (x === cur ? ' on' : '') + '" data-i="' + esc(x.i) + '"' + (x === cur ? ' aria-current="page"' : '') + '>' + esc(x.n) + (x.c ? '<i>' + esc(x.c) + '</i>' : '') + '</button>').join('')
      + '</nav></aside><div class="dv-main"></div>';
    pg.prepend(sh);
    if (inn) sh.querySelector('.dv-main').appendChild(inn);
    dockSide(sh);
    const home = sh.querySelector('[data-home]'); if (home) home.onclick = () => window.kartaHome?.();
    sh.querySelector('.dv-nav').onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.go === 'map') closePage();
      else if (b.dataset.go === 'dev') openDev(list[0] || cur);
      else { const x = ITEMS.find((y) => String(y.i) === b.dataset.i); if (x) { openPage(x); document.getElementById('page').scrollTop = 0; } }
    };
    // текущий ЖК виден в меню: прокручивается только само меню (scrollIntoView сдвигал бы и страницу)
    const nav = sh.querySelector('.dv-nav'), on = nav.querySelector('.on'); if (on) { nav.scrollTop = on.offsetTop - nav.clientHeight / 2; nav.scrollLeft = on.offsetLeft - 16; }
    return sh;
  }
  const metroOf = (x) => ((x.t && x.t.sub && x.t.sub.length) ? x.t.sub.slice(0, 2).map((s) => [s[0], s[3]]) : (x.m || '').split('; ').filter(Boolean).slice(0, 2).map((m) => [m, '']))
    .map(([n, c]) => '<span><i style="background:' + esc(c || 'var(--muted)') + '"></i>' + esc(n) + '</span>').join('');
  // Обзор застройщика: плитки и карточки всех его ЖК; нажатие открывает ЖК в этом же каркасе
  function openDev(it) {
    if (!it) return;
    const pg = document.getElementById('page'), k = devKey(it), list = devItems(k);
    undockBar(); window.kartaMiniClose && window.kartaMiniClose(); pg._navIO?.disconnect();
    window.KARTA_PAGE_IT = null;
    pg.innerHTML = ''; pg.hidden = false; pg.scrollTop = 0;
    const sh = devShell(k, null), main = sh.querySelector('.dv-main');
    const cnt = list.reduce((s, x) => s + (x.c || 0), 0), ps = list.map((x) => x.pmin).filter((v) => typeof v === 'number');
    const done = list.filter((x) => /^Сдан/.test(x.s || '')).length;
    const fee = typeof showFee !== 'undefined' && showFee;
    main.innerHTML = '<section class="dv-hero"><div class="dv-card"><span class="dv-ey">Застройщик</span><h1>' + esc(k) + '</h1>'
      + '<p>Выберите ЖК в меню слева или в списке ниже — откроется его страница с квартирами из фида, условиями и описанием.</p></div>'
      + '<div class="dv-tiles"><div class="dv-tile t1"><b>' + list.length + '</b><span>ЖК на карте</span></div><div class="dv-tile t2"><b>' + (cnt || '—') + '</b><span>квартир в продаже</span></div>'
      + '<div class="dv-tile"><b>' + (ps.length ? mln(Math.min(...ps)) : '—') + '</b><span>млн ₽ — цена от</span></div><div class="dv-tile t4"><b>' + done + '</b><span>' + plural(done, 'ЖК сдан', 'ЖК сданы', 'ЖК сданы') + '</span></div></div></section>'
      + '<div class="dv-sh"><h2>Жилые комплексы</h2><span>Нажмите на карточку, чтобы открыть ЖК</span></div>'
      + '<section class="dv-grid">' + list.map((x) => '<button type="button" class="dv-pc" data-i="' + x.i + '"><div class="dv-ph"><img src="' + esc(coverOf(x)) + '" alt="" loading="lazy" decoding="async" onerror="this.remove()"><span>' + esc(x.s || 'Срок не указан') + '</span></div>'
        + '<div class="dv-bd"><span class="dv-fine">' + esc([x.o && x.o !== x.r ? x.o : '', x.r, x.a].filter(Boolean).join(', ')) + '</span><h3>' + esc(x.n) + '</h3>'
        + (metroOf(x) ? '<div class="dv-metro">' + metroOf(x) + '</div>' : '')
        + '<div class="dv-kv"><div><small>В продаже</small><b>' + (x.c ? x.c + ' кв.' : '—') + '</b></div><div><small>Цена от</small><b>' + (typeof x.pmin === 'number' ? mln(x.pmin) + ' млн ₽' : 'по запросу') + '</b></div>'
        + '<div><small>Класс</small><b>' + esc(x.cls || '—') + '</b></div><div><small>Регион</small><b>' + esc(x.z || '—') + '</b></div></div>'
        + (fee && x.fee ? '<span class="dv-ag">Выгода агента ' + esc(x.fee) + '</span>' : '') + '</div></button>').join('') + '</section>';
    main.querySelector('.dv-grid').onclick = (e) => { const b = e.target.closest('.dv-pc'); if (!b) return; const x = ITEMS.find((y) => String(y.i) === b.dataset.i); if (x) { openPage(x); pg.scrollTop = 0; } };
    (sh.querySelector('.dv-nav .on') || sh).focus?.();
  }
  window.kartaOpenDev = openDev;
  // Страница ЖК открывается в каркасе своего застройщика (каждый раз: openPage пересобирает #page целиком)
  { const op = openPage; openPage = function (it) { const r = op.apply(this, arguments); try { devShell(devKey(it), it); } catch (e) { console.warn('Страница застройщика', e); } return r; }; }
  // Страница, восстановленная из ссылки (новая вкладка «Страница ЖК»), открылась раньше этой обёртки — обернуть её сейчас
  { const pg = document.getElementById('page'), it = window.KARTA_PAGE_IT; if (pg && !pg.hidden && it && !pg.querySelector('.dv-shell')) try { devShell(devKey(it), it); } catch (e) { console.warn('Страница застройщика', e); } }
  { const cp = closePage; closePage = function () { const pg = document.getElementById('page'); const r = cp.apply(this, arguments); if (pg) pg.classList.remove('dv'); return r; }; }
})();
