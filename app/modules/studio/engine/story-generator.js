import { FONTS, TEMPLATES, TOPICS, TONES, TEXTS, COLORS, BRAND, CALC_DEFAULTS, PRESETS } from './story-config.js';
import { mortgage, installment, discount, rub, plural, parseApartments } from './story-calc.js';
import { runAudit as auditStory } from './story-audit.js';
import { trackGeneration, isOwner, readMetrics, FORMATS } from './story-metrics.js';
import { makeZip } from './story-zip.js';

const MODERN_SCREENSHOT = './modern-screenshot.js';
const STORAGE_KEY = 'sg-project-v3';
const PRESETS_KEY = 'sg-user-presets-v1';

/* ============================================================================
   Утилиты
   ========================================================================== */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// В заголовках из разметки разрешён только <i> (акцентное слово).
const accent = (s) => esc(s).replace(/&lt;(\/?)i&gt;/g, '<$1i>');
// Загруженные фото храним как файлы (Blob) в одном месте, а в истории — короткий ключ «asset:…».
// Так история отмены и автосохранение не копируют мегабайты текста на каждое действие.
export const ASSETS = new Map(); // id → { blob, url }
export const resolveSrc = (src) => (typeof src === 'string' && src.startsWith('asset:') ? ASSETS.get(src.slice(6))?.url ?? '' : src ?? '');
export function addAsset(blob, id = Math.random().toString(36).slice(2, 11)) {
  if (!ASSETS.has(id)) ASSETS.set(id, { blob, url: URL.createObjectURL(blob) });
  return `asset:${id}`;
}
const imgSrc = (src) => esc(resolveSrc(src));
// В url('…') апостроф из адреса закрыл бы строку CSS — кодируем его.
const cssUrl = (src) => esc(resolveSrc(src)).replace(/&#39;/g, '%27');
const onlyItalic = (html) => html.replace(/<(?!\/?i>)[^>]*>/g, '').replace(/&nbsp;/g, ' ');
export const uid = () => Math.random().toString(36).slice(2, 9);
const clone = (o) => JSON.parse(JSON.stringify(o));
const lsGet = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
// IndexedDB для проекта и шаблонов: в localStorage (~5 МБ) не помещаются фото в высоком разрешении.
const idb = (() => {
  let db;
  const open = () => (db ??= new Promise((res, rej) => {
    const r = indexedDB.open('story-generator', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); res(r.result); }; // не блокировать обновление/очистку базы
    r.onerror = () => rej(r.error);
  }));
  const run = async (mode, fn) => {
    const d = await open();
    return new Promise((res, rej) => {
      const t = d.transaction('kv', mode);
      const req = fn(t.objectStore('kv'));
      t.oncomplete = () => res(req.result);
      t.onerror = () => rej(t.error);
    });
  };
  return { get: (k) => run('readonly', (o) => o.get(k)).catch(() => null), set: (k, v) => run('readwrite', (o) => o.put(v, k)) };
})();

const ICONS = {
  plus: 'M12 5v14M5 12h14', undo: 'M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3', redo: 'm15 14 5-5-5-5M20 9H9a5 5 0 0 0 0 10h3',
  up: 'm18 15-6-6-6 6', down: 'm6 9 6 6 6-6', copy: 'M8 8h11v11H8zM5 16V5h11', trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  spark: 'M12 3c.5 4.5 4 8 8.5 8.5-4.5.5-8 4-8.5 8.5-.5-4.5-4-8-8.5-8.5C8 11 11.5 7.5 12 3z', image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01',
  download: 'M12 4v11m0 0-4-4m4 4 4-4M5 20h14', search: 'm21 21-4.3-4.3M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14z', layers: 'm12 3 9 5-9 5-9-5 9-5zM3 13l9 5 9-5',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', sliders: 'M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4',
  calc: 'M6 3h12v18H6zM9 7h6M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01', x: 'M6 6l12 12M18 6 6 18', save: 'M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6',
  title: 'M5 6h14M12 6v13', text: 'M5 7h14M5 12h14M5 17h9', list: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01', button: 'M4 8h16v8H4zM9 12h6',
  gallery: 'M3 4h18v9H3zM3 16h8v4H3zM13 16h8v4h-8z', wand: 'm15 4 5 5L9 20H4v-5L15 4z',
  plan: 'M4 4h16v16H4zM4 12h7M11 4v5M11 12v8M15 12h5M15 12v3',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  eyeOff: 'M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3.2 3.9M6.6 6.6C3.9 8.3 2 12 2 12s4 7 10 7c1.8 0 3.4-.5 4.8-1.3M9.9 9.9a3 3 0 0 0 4.2 4.2',
  lock: 'M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4', unlock: 'M6 11h12v10H6zM8 11V7a4 4 0 0 1 7.5-2', check: 'm5 12 5 5 9-10', bg: 'M3 5h18v14H3zM3 15l5-4 4 3 3-2 6 5',
};
const icon = (n, s = 18) => `<svg class="sg-i" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${ICONS[n]}"/></svg>`;
// Маркер списка — дуга эмблемы ПРОСТОРа: бледное кольцо и яркий сегмент (цвет — currentColor, задаёт CSS).
const STAR = '<svg class="ui-list__icon" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="3"><circle cx="8" cy="8" r="5.5" stroke-opacity=".22"/><path d="M8 2.5a5.5 5.5 0 0 1 5.5 5.5" stroke-linecap="round"/></svg>';
const ARROW = '<svg class="ui-footer__arrow" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';

/* ============================================================================
   Оформление слайда
   ========================================================================== */
const GLOWS = [[15, 10, 85, 80], [90, 25, 5, 90], [50, -5, 60, 105], [5, 55, 95, 35], [75, 90, 20, 5]];
const brandVars = `--brand-primary:${BRAND.primary};--brand-accent:${BRAND.accent}`;

// Фирменный фон «Простора»: синий градиент + дуга-кольцо как в эмблеме (оранжевый сегмент + полупрозрачный белый).
// Рисуется SVG в data URI — в экспорт попадает без потери качества (вектор).
const ARCS = [
  { cx: 330, cy: 80, r: 150, rot: 110 }, { cx: 20, cy: 600, r: 170, rot: -70 }, { cx: 350, cy: 560, r: 140, rot: 200 },
  { cx: 0, cy: 70, r: 135, rot: 20 }, { cx: 190, cy: -30, r: 210, rot: 60 },
];
// Фактура «чертёж»: сетка 24 px и зерно бумаги поверх любого не-фото фона (DESIGN.md). ink — цвет линий.
const svgUrl = (svg) => `url('data:image/svg+xml,${encodeURIComponent(svg)}')`;
const GRAIN = '<filter id="n"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 .5 0 0 0 0 .5 0 0 0 0 .5 0 0 0 .55 0"/></filter>';
export function texture(ink = '#fff', grid = 0.06, grain = 0.07) {
  return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 640" preserveAspectRatio="xMidYMid slice"><defs>${GRAIN}`
    + `<pattern id="p" width="24" height="24" patternUnits="userSpaceOnUse"><path d="M24 0H0V24" fill="none" stroke="${ink}" stroke-opacity="${grid}" stroke-width=".6"/></pattern></defs>`
    + `<rect width="360" height="640" fill="url(#p)"/><rect width="360" height="640" filter="url(#n)" opacity="${grain}"/></svg>`) + ' center/cover no-repeat';
}

export function brandBackground(theme, idx) {
  const a = ARCS[idx % ARCS.length];
  const C = 2 * Math.PI * a.r;
  const dark = theme === 'dark';
  const [c1, c2, c3] = dark ? ['#0B4469', '#022E47', '#011C2C'] : ['#2A8DE6', '#0059A3', '#003E73'];
  const white = dark ? 0.1 : 0.16;
  // Мотив эмблемы: широкое кольцо с оранжевым сегментом + тонкая концентрическая линия «чертежа».
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 640" preserveAspectRatio="xMidYMid slice">`
    + `<defs><linearGradient id="g" x1="0" y1="0" x2=".55" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset=".55" stop-color="${c2}"/><stop offset="1" stop-color="${c3}"/></linearGradient>`
    + `<radialGradient id="h" cx="${(a.cx / 360).toFixed(2)}" cy="${(a.cy / 640).toFixed(2)}" r=".7"><stop offset="0" stop-color="#fff" stop-opacity="${dark ? 0.1 : 0.2}"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>`
    + `<rect width="360" height="640" fill="url(#g)"/><rect width="360" height="640" fill="url(#h)"/>`
    + `<g transform="rotate(${a.rot} ${a.cx} ${a.cy})" fill="none" stroke-linecap="round">`
    + `<circle cx="${a.cx}" cy="${a.cy}" r="${a.r}" stroke="#fff" stroke-width="24" stroke-opacity="${white}" stroke-dasharray="${(C * 0.62).toFixed(1)} ${C.toFixed(1)}" stroke-dashoffset="${(-C * 0.36).toFixed(1)}"/>`
    + `<circle cx="${a.cx}" cy="${a.cy}" r="${a.r}" stroke="${BRAND.accent}" stroke-width="24" stroke-dasharray="${(C * 0.3).toFixed(1)} ${C.toFixed(1)}"/>`
    + `<circle cx="${a.cx}" cy="${a.cy}" r="${a.r + 34}" stroke="#fff" stroke-opacity="${(white * 0.7).toFixed(2)}" stroke-width="1" stroke-dasharray="2 6"/></g></svg>`;
  return `${texture('#fff', dark ? 0.05 : 0.07)},${svgUrl(svg)} center/cover no-repeat,${c2}`;
}

function backgroundStyle(tpl, theme, color, idx, photo) {
  if (tpl.background === 'flat') return `background:${brandBackground(theme, idx)}`;
  if (tpl.background === 'photo' && photo) {
    const veil = theme === 'dark' ? 'rgba(0,0,0,.2)' : 'rgba(255,255,255,.15)';
    return `background-image:linear-gradient(${veil},${veil}),url('${cssUrl(photo)}')`;
  }
  const [x1, y1, x2, y2] = GLOWS[idx % GLOWS.length];
  const base = tpl.bases?.[theme] ?? (theme === 'dark' ? '#011C2C' : '#F3F6FA');
  const a = theme === 'dark' ? 85 : 45;
  // Второе пятно — другим фирменным цветом.
  const second = color === BRAND.primary ? BRAND.accent : BRAND.primary;
  const glow = (c, x, y, w, h, al) => `radial-gradient(${w}% ${h}% at ${x}% ${y}%, color-mix(in srgb, ${c} ${al}%, transparent), transparent 70%)`;
  const ink = theme === 'dark' ? '#fff' : '#012E45';
  return `background:${texture(ink, theme === 'dark' ? 0.05 : 0.045, 0.06)},${glow(color, x1, y1, 60, 38, a)},${glow(second, x2, y2, 50, 32, a - 30)},${base}`;
}

// Сплошные фоны — только фирменные цвета и нейтральные тона темы.
export const SOLIDS = { primary: BRAND.primary, accent: BRAND.accent, dark: '#011C2C', light: '#F3F6FA' };

/* Фон слайда: slide.background = { mode, variant, color, src, photo, dim, blur }
   mode: 'auto' — как задаёт шаблон; 'gradient' — фирменные пятна; 'photo' — фото с затемнением под тему; 'solid' — цвет. */
export function slideBackground(slide, idx, style, tpl, photos) {
  const b = slide.background ?? {};
  const photoAt = (i) => photos[i % Math.max(photos.length, 1)];
  const variant = b.variant ?? slide.bg ?? idx;
  if (b.mode === 'gradient') return { css: backgroundStyle({ ...tpl, background: 'gradient' }, style.theme, b.color in SOLIDS ? SOLIDS[b.color] : style.color, variant) };
  if (b.mode === 'photo') {
    const src = b.src || photoAt(b.photo ?? idx);
    const d = (b.dim ?? 35) / 100;
    const c = style.theme === 'dark' ? '0,0,0' : '255,255,255';
    // Сверху светлее, к низу плотнее — там обычно текст и кнопка.
    const veil = `linear-gradient(180deg, rgba(${c},${(d * 0.55).toFixed(2)}) 0%, rgba(${c},${d.toFixed(2)}) 100%)`;
    const blur = b.blur ?? 0;
    return { css: `background-image:${veil},url('${cssUrl(src)}')${blur ? `;filter:blur(${blur}px);transform:scale(1.08)` : ''}` };
  }
  if (b.mode === 'solid') {
    const c = SOLIDS[b.color] ?? SOLIDS.primary;
    const ink = b.color === 'light' ? '#012E45' : '#fff';
    return { css: `background:${texture(ink, 0.05, 0.06)},radial-gradient(90% 55% at 50% 0%, rgba(255,255,255,.14), transparent 70%),${c}` };
  }
  return { css: backgroundStyle(tpl, style.theme, style.color, variant, photoAt(idx)) };
}

function fontVars(key) {
  const f = FONTS.font_map[key];
  const af = FONTS.font_map[FONTS.accent_map[key].font];
  const s = FONTS.title_sizes;
  const fb = ", 'Helvetica Neue', Arial, sans-serif"; // пока шрифт грузится — без засечек, а не Times
  return [`--font-primary:${f.family}${fb}`, `--font-primary-weight:${f.weight}`, `--font-accent:${af.family}${af.style === 'italic' ? ', Georgia, serif' : fb}`,
    `--font-accent-weight:${af.weight}`, `--font-accent-style:${af.style || 'normal'}`, `--font-body:${FONTS.common_text_map[key]}${fb}`,
    `--title-bottom-space:${f.bottom_space_em}em`, `--title-size-h1:${s.h1}px`, `--title-size-h2:${s.h2}px`,
    `--title-size-h3:${s.h3}px`, `--title-size-h4:${s.h4}px`].join(';');
}

/* ============================================================================
   Модель: история = слайды, слайд = модули.
   Модуль может быть привязан к данным (bind). Пока поле не правили руками (edited),
   оно обновляется при смене тона, варианта текста или данных объекта.
   ========================================================================== */
const M = (type, props = {}) => ({ id: uid(), type, edited: {}, ...props });
const S = (name, header, align, modules) => ({ id: uid(), name, header, align, modules });

export const MODULE_TYPES = {
  title:   { label: 'Заголовок', icon: 'title',   make: () => M('title', { text: 'Новый <i>заголовок</i>', size: 'h2', rows: 3 }) },
  text:    { label: 'Текст',     icon: 'text',    make: () => M('text', { text: 'Текст блока', rows: 4 }) },
  list:    { label: 'Список',    icon: 'list',    make: () => M('list', { heading: 'Заголовок', items: ['Первый пункт', 'Второй пункт'] }) },
  image:   { label: 'Фото',      icon: 'image',   make: () => M('image', { src: '', height: 204 }) },
  gallery: { label: 'Галерея',   icon: 'gallery', make: () => M('gallery', { srcs: ['', '', ''] }) },
  plan:    { label: 'Планировка', icon: 'plan',   make: () => M('plan', { planIndex: 0, src: '', rooms: '', area: 0, floor: 0, price: 0, meta: true, height: 300,
    bind: { src: 'plan.src', rooms: 'plan.type', area: 'plan.area', floor: 'plan.floor', price: 'plan.price' } }) },
  button:  { label: 'Кнопка',    icon: 'button',  make: () => M('button', { text: 'Написать' }) },
  calc_mortgage:    { label: 'Калькулятор ипотеки',   icon: 'calc', make: () => calcModule('mortgage') },
  calc_installment: { label: 'Калькулятор рассрочки', icon: 'calc', make: () => calcModule('installment') },
  calc_discount:    { label: 'Калькулятор скидки',    icon: 'calc', make: () => calcModule('discount') },
};
// Допустимые значения полей калькулятора — те же, что в story-calc.js, чтобы на слайде и в поле были одинаковые цифры.
const CALC_LIMITS = { down: [0, 100], rate: [0, 100], discount: [0, 100], markup: [0, 100], years: [1, 50], months: [1, 600], price: [0, Infinity] };
export const clampCalc = (k, v) => { const [lo, hi] = CALC_LIMITS[k] ?? [0, Infinity]; return Math.min(hi, Math.max(lo, Number(v) || 0)); };
const calcModule = (kind) => M('calc', { kind, price: 0, heading: '', ...CALC_DEFAULTS[kind], bind: { price: 'price_from', heading: 'calc_heading' } });

export const LAYOUTS = {
  intro: () => S('intro', 'logo', 'center', [
    M('title', { size: 'h2', rows: 5, bind: { text: 'intro_title' } }),
    M('text', { rows: 6, bind: { text: 'intro_text' } })]),
  about_block: () => S('about_block', 'empty', 'center', [
    M('image', { height: 204, bind: { src: 'photo:0' } }),
    M('list', { bind: { heading: 'about_title', items: 'about_items' } })]),
  advantages_block: () => S('advantages_block', 'empty', 'center', [
    M('gallery', { bind: { srcs: 'gallery' } }),
    M('text', { rows: 6, bind: { text: 'advantages_text' } })]),
  block_apartments: () => S('block_apartments', 'empty', 'center', [
    M('title', { size: 'h1', rows: 2, bind: { text: 'apartments_title' } }),
    M('list', { bind: { items: 'apartments_items' } }),
    M('image', { height: 204, bind: { src: 'photo:3' } })]),
  exclusive_block: () => S('exclusive_block', 'empty', 'center', [
    M('title', { size: 'h1', rows: 3, bind: { text: 'exclusive_title' } }),
    M('list', { bind: { items: 'exclusive_items' } }),
    M('image', { height: 204, bind: { src: 'photo:4' } })]),
  discount: () => S('discount', 'empty', 'center', [calcModule('discount'), M('image', { height: 204, bind: { src: 'photo:2' } })]),
  mortgage_block: () => S('mortgage_block', 'empty', 'center', [calcModule('mortgage'), M('image', { height: 204, bind: { src: 'photo:2' } })]),
  installment: () => S('installment', 'empty', 'center', [calcModule('installment'), M('image', { height: 204, bind: { src: 'photo:2' } })]),
  outro: () => S('outro', 'logo', 'spread', [
    M('title', { size: 'h2', rows: 5, bind: { text: 'outro_title' } }),
    M('text', { rows: 4, bind: { text: 'outro_text' } }),
    M('button', { bind: { text: 'outro_cta' } })]),
  plan_slide: () => S('plan_slide', 'empty', 'center', [
    M('title', { size: 'h2', rows: 2, bind: { text: 'plan_title' } }),
    MODULE_TYPES.plan.make()]),
  blank: () => S('blank', 'empty', 'center', [MODULE_TYPES.title.make(), MODULE_TYPES.text.make()]),
};
const LAYOUT_TITLES = {
  intro: 'Обложка', about_block: 'Об объекте', advantages_block: 'Преимущества', block_apartments: 'Квартиры', exclusive_block: 'Эксклюзив',
  discount: 'Акция', mortgage_block: 'Ипотека', installment: 'Рассрочка', outro: 'Призыв', plan_slide: 'Планировка', blank: 'Пустой',
};

function resolver(data, style) {
  const b = data.block ?? {};
  const photos = b.photos ?? [];
  const photo = (i) => photos[i % Math.max(photos.length, 1)] ?? '';
  const list = TEXTS[style.topic][style.tone];
  const t = list[style.variant % list.length];
  const adv = (b.advantages ?? []).map((a, i) => (i ? a.charAt(0).toLowerCase() + a.slice(1) : a)).join(', ');
  const fixed = {
    about_title: TOPICS[style.topic].title,
    advantages_text: adv,
    apartments_title: 'Квартиры в ЖК',
    exclusive_title: `Почему <i>${b.name ?? 'этот ЖК'}</i>`,
    about_items: [b.deadline && `Ключи: ${b.deadline}`, [b.district, b.address].filter(Boolean).join(', '),
      b.subway && `Метро ${b.subway.name}, ${b.subway.time} минут пешком`, b.finishing && `Отделка: ${b.finishing}`,
      b.price_from && `Цена от ${rub(b.price_from)}`].filter(Boolean),
    apartments_items: (b.apartments ?? []).map((a) => `${a.type} от ${rub(a.price)}`),
    exclusive_items: [b.level_type && `Класс: ${b.level_type}`, ...(b.advantages ?? []).slice(0, 4)].filter(Boolean),
    price_from: b.price_from ?? 10_000_000,
    gallery: [1, 2, 3].map(photo),
  };
  return (key, m, slide) => {
    if (key.startsWith('photo:')) return photo(+key.slice(6));
    if (key.startsWith('plan.')) return (b.plans ?? [])[m.planIndex ?? 0]?.[key.slice(5)] ?? (key === 'plan.src' || key === 'plan.type' ? '' : 0);
    if (key === 'plan_title') {
      const pi = slide?.modules.find((x) => x.type === 'plan')?.planIndex ?? 0; // заголовок следует за планировкой на этом слайде
      return `Планировка <i>${(b.plans ?? [])[pi]?.type ?? 'квартиры'}</i>`;
    }
    if (key === 'calc_heading') {
      if (m.kind === 'mortgage') return `Ипотека <i>от ${m.rate}%</i>`;
      if (m.kind === 'installment') return `Рассрочка <i>на ${m.months} мес.</i>`;
      return `Скидка <i>${m.discount}%</i>`;
    }
    return t[key] ?? fixed[key] ?? '';
  };
}

// Обновить все незафиксированные привязанные поля. Порядок важен: цена калькулятора раньше заголовка.
export function refreshBindings(story, data, style) {
  const r = resolver(data, style);
  for (const s of story.slides) for (const m of s.modules) {
    if (s.locked) continue; // закреплённый слайд не меняется при смене тона, текстов и данных
    for (const [field, key] of Object.entries(m.bind ?? {})) if (!m.edited[field]) m[field] = r(key, m, s);
  }
  return story;
}

export function buildStory(data, style) {
  const story = { slides: TOPICS[style.topic].slides.map((n) => LAYOUTS[n]()) };
  return refreshBindings(story, data, style);
}

/* ============================================================================
   Рендер модулей и слайда
   ========================================================================== */
function calcView(m) {
  if (m.kind === 'mortgage') {
    const r = mortgage(m);
    return { value: rub(r.payment), caption: 'платёж в месяц', rows: [
      ['Первый взнос', `${m.down}% · ${rub(r.downAmt)}`], ['Срок', `${m.years} ${plural(m.years, 'год', 'года', 'лет')}`],
      ['Ставка', `${m.rate}%`], ['Стоимость', rub(m.price)]] };
  }
  if (m.kind === 'installment') {
    const r = installment(m);
    return { value: rub(r.payment), caption: 'платёж в месяц', rows: [
      ['Первый взнос', `${m.down}% · ${rub(r.downAmt)}`], ['Срок', `${m.months} мес.`],
      ['Удорожание', m.markup ? `${m.markup}%` : 'без удорожания'], ['Стоимость', rub(r.total)]] };
  }
  const r = discount(m);
  return { value: rub(r.newPrice), caption: `вместо ${rub(m.price)}`, rows: [['Выгода', rub(r.saving)], ['Скидка', `${m.discount}%`]] };
}

function renderModule(m, c) {
  const a = `data-mid="${m.id}"`;
  const box = `ui-container ui-container_${c.tpl.text_background} ui-container_${c.theme}`;
  const av = ''; // фото агента убрано по решению заказчика: на слайдах только ЖК и бренд
  const img = (src, hint = 'Перетащите фото') => (src ? `<img src="${imgSrc(src)}" alt="">` : c.exporting ? '' : `<div class="ui-empty">${icon('image', 22)}<span>${hint}</span></div>`);
  switch (m.type) {
    case 'title':
      return `<div ${a} class="${box} ui-title-formatted sg-${m.size} title-dynamic-font"><span class="sg-clamp" data-edit="text" style="--rows:${m.rows}">${accent(m.text)}</span>${av}</div>`;
    case 'text':
      return `<div ${a} class="${box} ui-text"><span class="sg-clamp" data-edit="text" style="-webkit-line-clamp:${m.rows}">${esc(m.text)}</span>${av}</div>`;
    case 'list':
      return `<div ${a} class="${box} ui-list ui-list_${c.tpl.list_icon_type}">${m.heading
        ? `<span class="ui-list__title sg-h4 title-dynamic-font sg-ellipsis" data-edit="heading">${esc(m.heading)}</span>` : ''}
        <ul class="ui-list__items${m.heading ? ' ui-list__items_space-top' : ''}">${(m.items ?? []).map((i, n) =>
          `<li class="ui-list__item"><div class="ui-list__icon-wrapper">${STAR}</div><span class="sg-clamp" data-edit="items.${n}" style="-webkit-line-clamp:2">${esc(i)}</span></li>`).join('')}</ul>${av}</div>`;
    case 'image':
      return `<div ${a} class="ui-container ui-image" data-drop="src" style="height:${m.height}px">${img(m.src)}</div>`;
    case 'plan': {
      // Чертёж всегда на белой подложке (как у застройщиков), характеристики — плашкой в стиле шаблона.
      const facts = [m.rooms, m.area && `${String(m.area).replace('.', ',')} м²`, m.floor && `${m.floor} этаж`].filter(Boolean).join(' · ');
      const meta = m.meta && (facts || m.price)
        ? `<div class="${box} ui-plan__meta"><span>${esc(facts)}</span>${m.price ? `<b>${rub(m.price)}</b>` : ''}</div>` : '';
      return `<div ${a} class="ui-plan"><div class="ui-container ui-plan__img" data-drop="src" style="height:${m.height}px">${img(m.src, 'Перетащите планировку')}</div>${meta}</div>`;
    }
    case 'gallery':
      return `<div ${a} class="ui-container ui-multi-image">${m.srcs.map((s, i) => `<div class="ui-multi-image__cell" data-drop="srcs.${i}">${img(s)}</div>`).join('')}</div>`;
    case 'button':
      return `<div ${a} class="${box} ui-footer title-dynamic-font"><span class="sg-ellipsis" data-edit="text">${esc(m.text)}</span>${ARROW}</div>`;
    case 'headline':
      // Заголовок и подзаголовок одной карточкой — экономит место на плотном промо-слайде
      return `<div ${a} class="${box} ui-headline"><span class="ui-headline__title sg-h3 title-dynamic-font">${accent(m.title)}</span>${m.subtitle ? `<span class="ui-headline__sub">${esc(m.subtitle)}</span>` : ''}</div>`;
    case 'chips':
      return `<div ${a} class="ui-chips">${m.items.map((t) => `<span class="${box} ui-chip"><span class="ui-list__icon-wrapper">${STAR}</span>${esc(t)}</span>`).join('')}</div>`;
    case 'agent': {
      const initials = (m.name || '').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
      return `<div ${a} class="${box} ui-agent"><span class="ui-agent__photo">${m.photo ? `<img src="${imgSrc(m.photo)}" alt="">` : esc(initials || '·')}</span>
        <span class="ui-agent__text"><b>${esc(m.name)}</b>${m.phone ? `<span class="ui-agent__phone">${esc(m.phone)}</span>` : ''}${m.role ? `<em>${esc(m.role)}</em>` : ''}</span></div>`;
    }
    case 'calc': {
      const v = calcView(m);
      if (m.compact) {
        // Компактный расчёт: платёж крупно, условия одной строкой
        return `<div ${a} class="${box} ui-calc ui-calc_compact"><span class="ui-calc__heading title-dynamic-font">${accent(m.heading)}</span>
          <div class="ui-calc__line"><span class="ui-calc__value title-dynamic-font">${v.value}</span><span class="ui-calc__caption">${esc(v.caption)}</span></div>
          <div class="ui-calc__summary">${esc(v.rows.filter(([k]) => k !== 'Стоимость').map(([k, val]) => `${k.toLowerCase()} ${val}`).join(' · '))}</div></div>`;
      }
      return `<div ${a} class="${box} ui-calc"><span class="ui-calc__heading sg-h3 title-dynamic-font" data-edit="heading">${accent(m.heading)}</span>
        <div class="ui-calc__value title-dynamic-font">${v.value}</div><div class="ui-calc__caption">${esc(v.caption)}</div>
        <ul class="ui-calc__rows">${v.rows.map(([k, val]) => `<li><span>${esc(k)}</span><b>${esc(val)}</b></li>`).join('')}</ul></div>`;
    }
    default: return '';
  }
}

export function renderSlide(slide, idx, ctx) {
  const tpl = TEMPLATES.find((t) => t.name === ctx.style.template);
  const photos = ctx.data.block?.photos ?? [];
  const c = { tpl, theme: ctx.style.theme, exporting: ctx.exporting };
  const head = slide.header === 'logo'
    ? `<div class="ui-header-agency"><div class="ui-header-agency__content"><img src="${imgSrc(BRAND.logo)}" alt="${esc(BRAND.name)}"></div></div>`
    : slide.header === 'empty' ? '<div class="ui-header"></div>' : '';
  return `<div class="slide slide_${FONTS.accent_map[ctx.style.font].type} slide_tpl-${tpl.name} slide_${slide.name}" data-sid="${slide.id}" style="${fontVars(ctx.style.font)};${brandVars}">
    <div class="slide__background" style="${slideBackground(slide, idx, ctx.style, tpl, photos).css}"></div>
    ${head}<div class="slide__content slide__content_${slide.align}">${slide.modules.map((m) => renderModule(m, c)).join('')}</div></div>`;
}

/* ============================================================================
   Экспорт: modern-screenshot ×3 → canvas 1080×1920 → JPEG 0.8.
   Слайд рендерится заново вне редактора, чтобы рамки выделения не попали в картинку.
   Шрифты должны быть подключены с того же домена (fonts.css), иначе в JPEG будет Times.
   ========================================================================== */
// Full HD для сторис: 1080×1920 (9:16). Слайд 360×640 снимается сразу с коэффициентом 3,
// без промежуточного масштабирования — иначе текст и линии «мылятся».
export const EXPORT_SIZE = { width: 1080, height: 1920 };
export const EXPORT_FORMATS = { png: { mime: 'image/png', ext: 'png', label: 'PNG без потерь' }, jpg: { mime: 'image/jpeg', ext: 'jpg', label: 'JPEG 95%' } };

export async function slideToImage(el, format = 'png') {
  const { domToCanvas } = await import(MODERN_SCREENSHOT);
  await document.fonts.ready;
  // decode() может «замереть» во вкладке в фоне — ждём не дольше 4 с, дальше библиотека дочитает картинки сама.
  await Promise.race([Promise.all([...el.querySelectorAll('img')].map((i) => i.decode().catch(() => {}))), new Promise((r) => setTimeout(r, 4000))]);
  const scale = EXPORT_SIZE.width / el.offsetWidth;
  let canvas = await domToCanvas(el, { scale, backgroundColor: '#000' });
  if (canvas.width !== EXPORT_SIZE.width || canvas.height !== EXPORT_SIZE.height) {
    // Страховка на случай нестандартного devicePixelRatio: приводим к точному Full HD.
    const fixed = document.createElement('canvas');
    fixed.width = EXPORT_SIZE.width;
    fixed.height = EXPORT_SIZE.height;
    const g = fixed.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(canvas, 0, 0, fixed.width, fixed.height);
    canvas = fixed;
  }
  const f = EXPORT_FORMATS[format] ?? EXPORT_FORMATS.png;
  return new Promise((resolve) => canvas.toBlob(resolve, f.mime, 0.95));
}

function saveBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// Лимиты хранения: картинка модуля — 2160 px (2× ширины Full HD), фон — 3072 px (cover на 1920 по высоте).
export const IMG_MAX = 2160;
export const BG_MAX = 3072;

// Картинки не пережимаем без нужды: SVG и файлы в пределах лимита сохраняем как есть.
// Крупные уменьшаем ступенями по ½ — так меньше потерь резкости, чем одним шагом.
async function fileToAsset(file, max = IMG_MAX) {
  if (!file?.type.startsWith('image/')) throw new Error('Это не изображение');
  if (file.type === 'image/svg+xml') return addAsset(file);
  const bmp = await createImageBitmap(file);
  if (Math.max(bmp.width, bmp.height) <= max) return addAsset(file);
  const k = max / Math.max(bmp.width, bmp.height);
  const tw = Math.round(bmp.width * k);
  const th = Math.round(bmp.height * k);
  let src = bmp;
  let w = bmp.width;
  let h = bmp.height;
  while (w / 2 > tw) {
    w = Math.round(w / 2); h = Math.round(h / 2);
    const step = document.createElement('canvas');
    step.width = w; step.height = h;
    const sg = step.getContext('2d');
    sg.imageSmoothingQuality = 'high';
    sg.drawImage(src, 0, 0, w, h);
    src = step;
  }
  const cv = document.createElement('canvas');
  cv.width = tw; cv.height = th;
  const g = cv.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, tw, th);
  const blob = await new Promise((r) => cv.toBlob(r, file.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.93));
  return addAsset(blob);
}

/* ============================================================================
   Редактор
   ========================================================================== */
export function createStoryGenerator(root, data, options = {}) {
  const style = { topic: 'sales_start', tone: 'guide', variant: 0, template: 'Prostor', theme: 'light', color: BRAND.primary, font: 'Lato', format: 'png', ...options.style };
  const st = {
    style,
    story: buildStory(data, style),
    sel: { slide: 0, module: null },
    left: 'slides', right: 'story', addMenu: false,
    mode: lsGet('sg-mode') ?? 'simple', pop: null, hinted: false, auditCount: null,
    custom: { block: {} }, done: [], step: 'topic', issues: null,
    view: 'calc', calc: null, // страница всегда открывается на «Калькуляторе»
    past: [], future: [],
    userPresets: [],
  };
  // Данные ЖК: то, что пришло из бэкенда (baseData), плюс то, что агент ввёл сам в шагах (st.custom).
  let baseData = data;
  function applyCustom() { data = { ...baseData, block: { ...baseData.block, ...(st.custom?.block ?? {}) } }; }
  // У каждого ЖК свой проект: данные, введённые для одного ЖК, не попадают в историю другого.
  const projectKey = () => `${STORAGE_KEY}:${baseData.block?.id ?? baseData.block?.name ?? 'default'}`;
  const assetIds = (obj) => [...new Set([...JSON.stringify(obj).matchAll(/asset:([a-z0-9]+)/g)].map((m) => m[1]))];
  const pickAssets = (ids) => Object.fromEntries(ids.filter((id) => ASSETS.has(id)).map((id) => [id, ASSETS.get(id).blob]));
  let loaded = options.persist === false; // пока проект не подгрузился — не сохраняем, чтобы не затереть его
  let savedAssets = '';

  const ctx = (exporting = false) => ({ data, style: st.style, exporting });
  const curSlide = () => st.story.slides[st.sel.slide];
  const curModule = () => curSlide()?.modules.find((m) => m.id === st.sel.module);
  const tplOf = (n) => TEMPLATES.find((t) => t.name === n);

  // --- История изменений ---
  const snapshot = () => clone({ style: st.style, story: st.story, custom: st.custom, done: st.done });
  function commit(fn, { rebind = false } = {}) {
    st.past.push(snapshot());
    if (st.past.length > 60) st.past.shift();
    st.future = [];
    fn();
    if (rebind) refreshBindings(st.story, data, st.style);
    persist();
    render();
  }
  function travel(from, to) {
    if (!from.length) return;
    to.push(snapshot());
    Object.assign(st, from.pop());
    applyCustom();
    st.sel.slide = Math.min(st.sel.slide, st.story.slides.length - 1);
    if (!curModule()) st.sel.module = null;
    persist();
    render();
  }
  const undo = () => travel(st.past, st.future);
  const redo = () => travel(st.future, st.past);
  let saveTimer;
  function persist() {
    if (options.persist === false || !loaded) return;
    clearTimeout(saveTimer);
    const key = projectKey();
    saveTimer = setTimeout(() => {
      const proj = clone({ style: st.style, story: st.story, custom: st.custom, done: st.done, step: st.step, calc: st.calc });
      // Фото пишем отдельно и только когда их набор поменялся — это самые тяжёлые данные.
      const ids = assetIds(proj);
      const sig = `${key}|${ids.join(',')}`;
      const jobs = [idb.set(key, proj)];
      if (sig !== savedAssets) { jobs.push(idb.set(`${key}:assets`, pickAssets(ids))); savedAssets = sig; }
      Promise.all(jobs).catch(() => toast('Не удалось сохранить проект в браузере — скачайте слайды, чтобы не потерять работу'));
    }, 400);
  }
  async function loadProject() {
    const key = projectKey();
    const [proj, assets, presets] = await Promise.all([idb.get(key), idb.get(`${key}:assets`), idb.get(PRESETS_KEY)]);
    Object.entries(assets ?? {}).forEach(([id, blob]) => addAsset(blob, id));
    (presets ?? []).forEach((pr) => Object.entries(pr.assets ?? {}).forEach(([id, blob]) => addAsset(blob, id)));
    if (presets?.length) st.userPresets = presets;
    if (proj) {
      // Сохранённая работа важнее случайного клика, сделанного за долю секунды до загрузки.
      Object.assign(st.style, proj.style);
      st.story = proj.story;
      st.custom = proj.custom ?? { block: {} };
      st.done = proj.done ?? [];
      st.step = proj.step ?? 'topic';
      st.calc = proj.calc ?? null;
      st.past = [];
      st.future = [];
      st.sel = { slide: 0, module: null };
      applyCustom();
      refreshBindings(st.story, data, st.style);
      savedAssets = `${key}|${assetIds(proj).join(',')}`;
    }
    loaded = true;
    if (!proj) persist();
    render();
  }

  // --- Действия ---
  const setStyle = (patch) => {
    const topicChanged = patch.topic && patch.topic !== st.style.topic;
    commit(() => {
      Object.assign(st.style, patch);
      if (patch.template && !patch.font) st.style.font = tplOf(st.style.template).title_font;
      if (patch.topic || patch.tone) st.style.variant = patch.variant ?? 0;
      if (topicChanged) { st.story = buildStory(data, st.style); st.sel = { slide: 0, module: null }; }
    }, { rebind: true });
    if (topicChanged) toast('Структура истории пересобрана', { undo: true });
  };
  const applyPreset = (p) => {
    commit(() => {
      Object.assign(st.style, { topic: p.topic, template: p.template, theme: p.theme, color: p.color, font: p.font, tone: p.tone, variant: 0 });
      st.story = p.story ? clone(p.story) : buildStory(data, st.style);
      st.sel = { slide: 0, module: null };
    }, { rebind: true });
    toast(`Применён шаблон «${p.title}»`, { undo: true });
  };
  // Название берём из поля на вкладке «Шаблоны» (window.prompt во встраиваниях не работает).
  const savePreset = (name) => {
    const title = (name ?? '').trim() || `${TOPICS[st.style.topic].title} · мой`;
    st.userPresets.push({ id: uid(), title, ...st.style, story: clone(st.story), assets: pickAssets(assetIds(st.story)) });
    idb.set(PRESETS_KEY, st.userPresets).catch(() => { st.userPresets.pop(); toast('Не хватает места для шаблона в браузере'); render(); });
    toast('Шаблон сохранён в «Мои шаблоны»');
    render();
  };
  // Калькулятор из командной строки, подсказки или палитры ставим отдельным слайдом, если на текущем уже есть контент:
  // он занимает ~60% высоты и вытолкнул бы фото за край. Из инспектора добавляем туда, куда попросили.
  const CALC_SLIDES = { calc_mortgage: 'mortgage_block', calc_installment: 'installment', calc_discount: 'discount' };
  const addModule = (type, { smart = false } = {}) => {
    if (smart && CALC_SLIDES[type] && curSlide().modules.length) {
      addSlide(CALC_SLIDES[type]);
      toast(`${MODULE_TYPES[type].label} добавлен отдельным слайдом`, { undo: true });
      return;
    }
    addModuleHere(type);
  };
  const addModuleHere = (type) => commit(() => {
    const s = curSlide();
    const m = MODULE_TYPES[type].make();
    const i = s.modules.findIndex((x) => x.id === st.sel.module);
    s.modules.splice(i < 0 ? s.modules.length : i + 1, 0, m);
    st.sel.module = m.id;
    st.right = 'module';
  }, { rebind: true });
  const moveModule = (d) => commit(() => {
    const ms = curSlide().modules;
    const i = ms.findIndex((x) => x.id === st.sel.module);
    const j = i + d;
    if (i < 0 || j < 0 || j >= ms.length) return;
    [ms[i], ms[j]] = [ms[j], ms[i]];
  });
  const dupModule = () => commit(() => {
    const ms = curSlide().modules;
    const i = ms.findIndex((x) => x.id === st.sel.module);
    if (i < 0) return;
    const m = { ...clone(ms[i]), id: uid() };
    ms.splice(i + 1, 0, m);
    st.sel.module = m.id;
  });
  const delModule = () => commit(() => {
    const s = curSlide();
    s.modules = s.modules.filter((x) => x.id !== st.sel.module);
    st.sel.module = null;
    st.right = 'slide';
  });
  const addSlide = (layout) => commit(() => {
    const s = LAYOUTS[layout]();
    st.story.slides.splice(st.sel.slide + 1, 0, s);
    st.sel = { slide: st.sel.slide + 1, module: null };
    st.right = 'slide';
  }, { rebind: true });
  const dupSlide = () => commit(() => {
    const s = clone(curSlide());
    s.id = uid();
    s.modules.forEach((m) => { m.id = uid(); });
    st.story.slides.splice(st.sel.slide + 1, 0, s);
    st.sel = { slide: st.sel.slide + 1, module: null };
  });
  const delSlide = () => {
    if (curSlide().locked) return toast('Слайд закреплён — снимите замок, чтобы удалить');
    if (st.story.slides.length < 2) return toast('В истории должен остаться хотя бы один слайд');
    commit(() => {
      st.story.slides.splice(st.sel.slide, 1);
      st.sel = { slide: Math.max(0, st.sel.slide - 1), module: null };
    });
  };
  const moveSlide = (from, to) => commit(() => {
    const [s] = st.story.slides.splice(from, 1);
    st.story.slides.splice(to, 0, s);
    st.sel = { slide: to, module: null };
  });
  // Поле модуля. path: 'text' | 'srcs.1' | 'items'
  const setModuleField = (m, path, value) => commit(() => {
    const [k, i] = path.split('.');
    if (i !== undefined) { m[k] = [...m[k]]; m[k][+i] = value; } else m[k] = value;
    m.edited[k] = true;
  }, { rebind: true });
  const resetField = (m, k) => commit(() => { delete m.edited[k]; }, { rebind: true });

  async function putBg(file) {
    try { setBg({ mode: 'photo', src: await fileToAsset(file, BG_MAX) }); toast('Фото поставлено на фон'); } catch (e) { toast(e.message); }
  }
  async function putImage(m, path, file) {
    try { setModuleField(m, path, await fileToAsset(file)); toast('Фото вставлено'); } catch (e) { toast(e.message); }
  }

  async function exportSlides(indexes) {
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-10000px;top:0;pointer-events:none';
    document.body.append(host);
    setBusy(true);
    try {
      const files = [];
      for (const i of indexes) {
        host.innerHTML = renderSlide(st.story.slides[i], i, ctx(true));
        const blob = await slideToImage(host.firstElementChild, st.style.format);
        const name = `${data.block?.name ?? 'story'}-${st.style.topic}-${i + 1}.${(EXPORT_FORMATS[st.style.format] ?? EXPORT_FORMATS.png).ext}`;
        files.push({ blob, name });
      }
      trackGeneration(st.mode === 'simple' ? 'simple' : 'pro', files.length);
      await deliver(files, `${data.block?.name ?? 'story'}-${st.style.topic}`);
    } catch (e) {
      toast(`Не удалось скачать: ${e.message}`);
    } finally {
      host.remove();
      setBusy(false);
    }
  }

  // --- Подсказки-команды. Без options.ai это правила по ключевым словам, а не нейросеть. ---
  const RULES = [
    [/светл/, 'светлая тема', () => ({ theme: 'light' })], [/т[её]мн/, 'тёмная тема', () => ({ theme: 'dark' })],
    [/оранж/, 'оранжевый фон', () => ({ color: BRAND.accent })], [/син/, 'синий фон', () => ({ color: BRAND.primary })],
    [/мотив/, 'тон «Мотивирующий»', () => ({ tone: 'insider' })], [/рацион|цифр/, 'тон «Рациональный»', () => ({ tone: 'strategist' })],
    [/эксперт/, 'тон «Экспертный»', () => ({ tone: 'guide' })],
    [/стекл/, 'шаблон «Стекло»', () => ({ template: 'Illuminate' })], [/рендер/, 'шаблон «Рендер»', () => ({ template: 'Render' })],
    [/крафт/, 'шаблон «Крафт»', () => ({ template: 'Craft' })], [/основн/, 'шаблон «Основной»', () => ({ template: 'Main' })],
    [/(про|о|тема) ипотек/, 'история про ипотеку', () => ({ topic: 'mortgage' })], [/(про|о|тема) рассроч/, 'история про рассрочку', () => ({ topic: 'installment' })],
    [/(про|о|тема) (акци|скидк)/, 'история про акцию', () => ({ topic: 'discount' })], [/старт/, 'история про старт продаж', () => ({ topic: 'sales_start' })],
    [/эксклюзив/, 'эксклюзивное предложение', () => ({ topic: 'exclusive' })],
    ...Object.keys(FONTS.font_map).filter((k) => k !== 'InterBold').map((k) => [new RegExp(`шрифт.*${k}`, 'i'), `шрифт ${k}`, () => ({ font: k })]),
  ];
  const ADD_RULES = [[/планировк/, 'plan'], [/калькулятор ипотек|посчитай ипотек/, 'calc_mortgage'], [/калькулятор рассроч/, 'calc_installment'], [/калькулятор скид|посчитай скид/, 'calc_discount'],
    [/добав\S* фото/, 'image'], [/добав\S* галере/, 'gallery'], [/добав\S* список/, 'list'], [/добав\S* кнопк/, 'button'], [/добав\S* заголов/, 'title'], [/добав\S* текст/, 'text']];

  async function runPrompt(text) {
    const q = text.trim().toLowerCase();
    if (!q) return;
    if (options.ai) {
      setBusy(true);
      try {
        const patch = await options.ai(text, { style: clone(st.style), story: clone(st.story), data });
        if (patch) commit(() => { if (patch.style) Object.assign(st.style, patch.style); if (patch.story) st.story = patch.story; }, { rebind: true });
        toast('Готово', { undo: true });
      } catch (e) { toast(`Ошибка: ${e.message}`); } finally { setBusy(false); }
      return;
    }
    const done = [];
    const patch = {};
    for (const [re, label, fn] of RULES) if (re.test(q)) { Object.assign(patch, fn()); done.push(label); }
    if (/обнов|друг\S* текст|вариант|перепиш/.test(q)) { patch.variant = st.style.variant + 1; done.push('новый вариант текстов'); }
    const adds = ADD_RULES.filter(([re]) => re.test(q)).map(([, t]) => t);
    if (!done.length && !adds.length) {
      toast('Не распознал команду. Пример: «светлая тема, мотивирующий тон, добавь калькулятор ипотеки»');
      return;
    }
    if (Object.keys(patch).length) setStyle(patch);
    for (const t of adds) { addModule(t, { smart: true }); done.push(`+ ${MODULE_TYPES[t].label.toLowerCase()}`); }
    toast(`Применено: ${done.join(', ')}`, { undo: true });
  }

  /* --------------------------- Разметка приложения --------------------------- */
  root.classList.add('sg');
  root.style.cssText += `;${brandVars}`;
  root.innerHTML = `
    <div class="sg-app">
      <header class="sg-top">
        <div class="sg-top__brand"><img src="${imgSrc(BRAND.logo)}" alt="${esc(BRAND.name)}">
          <div class="sg-top__label"><b>Конструктор историй</b><span data-r="title"></span></div></div>
        <div class="sg-seg sg-views" role="tablist" aria-label="Разделы">
          <button type="button" role="tab" data-view="stories">История</button>
          <button type="button" role="tab" data-view="calc">Калькулятор</button>
        </div>
        <div class="sg-top__spacer"></div>
        <div class="sg-top__actions">
          <button class="sg-btn sg-btn_ghost" data-act="new-story" title="Начать новую историю по шагам">${icon('plus', 16)} Новая история</button>
          <div class="sg-seg sg-mode" role="group" aria-label="Режим редактора">
            <button type="button" data-mode="simple" title="Создание истории по шагам">Пошагово</button>
            <button type="button" data-mode="pro" title="Все настройки в боковых панелях">Подробно</button>
          </div>
          <button class="sg-icon-btn" data-act="undo" title="Отменить (⌘Z)">${icon('undo')}</button>
          <button class="sg-icon-btn" data-act="redo" title="Повторить (⇧⌘Z)">${icon('redo')}</button>
          <button class="sg-btn sg-btn_ghost" data-act="metrics" hidden title="Видно только вам">${icon('grid', 16)} Метрика</button>
          <button class="sg-icon-btn" data-act="palette" title="Команды (⌘K)">${icon('search', 18)}</button>
          <button class="sg-btn sg-btn_ghost" data-act="audit" title="Проверить историю перед публикацией">${icon('check', 16)} Проверить <span class="sg-count" data-r="audit-count" hidden></span></button>
          <button class="sg-btn sg-btn_primary" data-act="export-all">${icon('download', 16)} <span data-r="export"></span></button>
        </div>
      </header>
      <aside class="sg-guide" data-r="guide" aria-label="Шаги создания истории"></aside>
      <aside class="sg-left">
        <div class="sg-tabs" role="tablist">
          <button role="tab" data-left="slides">${icon('layers', 16)} Слайды</button>
          <button role="tab" data-left="presets">${icon('grid', 16)} Готовые</button>
        </div>
        <div class="sg-left__body" data-r="left"></div>
      </aside>
      <section class="sg-calcpage" data-r="calcpage" aria-label="Калькулятор: один промо-слайд"></section>
      <main class="sg-stage">
        ${options.ai ? `<form class="sg-prompt" data-r="prompt">
          <span class="sg-prompt__icon">${icon('spark')}</span>
          <input name="q" autocomplete="off" placeholder="Опишите, что изменить в истории">
          <button class="sg-btn sg-btn_primary sg-btn_sm" type="submit">Применить</button>
        </form>` : ''}
        <div class="sg-suggest" data-r="suggest"></div>
        <div class="sg-canvas-wrap" data-r="canvas"></div>
        <div class="sg-busy" data-r="busy" hidden><span class="sg-spinner"></span> Готовим изображения…</div>
      </main>
      <aside class="sg-right">
        <div class="sg-tabs" role="tablist">
          <button role="tab" data-right="story">${icon('sliders', 16)} История</button>
          <button role="tab" data-right="slide">${icon('layers', 16)} Слайд</button>
          <button role="tab" data-right="module">${icon('wand', 16)} Блок</button>
        </div>
        <div class="sg-right__body" data-r="right"></div>
      </aside>
    </div>
    <div class="sg-toasts" data-r="toasts"></div>
    <input type="file" accept="image/*" hidden data-r="file">
    <input type="file" accept="image/*" multiple hidden data-r="files">`;
  const $ = (s) => root.querySelector(s);
  const R = (n) => root.querySelector(`[data-r="${n}"]`);

  const narrow = () => root.clientWidth < 1180;
  function setBusy(on) { R('busy').hidden = !on; }
  function toast(msg, { undo: withUndo = false } = {}) {
    const el = document.createElement('div');
    el.className = 'sg-toast';
    el.innerHTML = `<span>${esc(msg)}</span>${withUndo ? '<button data-act="undo">Отменить</button>' : ''}`;
    R('toasts').append(el);
    setTimeout(() => el.classList.add('sg-toast_out'), 3800);
    setTimeout(() => el.remove(), 4200);
  }

  const select = (name, cur, entries) => `<select data-style="${name}">${entries.map(([v, l]) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  // div, а не label: label «нажимает» первую кнопку внутри при клике по подписи.
  const field = (label, control, hint = '') => `<div class="sg-field"><span class="sg-field__label">${label}${hint ? `<em>${hint}</em>` : ''}</span>${control}</div>`;
  const seg = (attr, cur, entries) => `<div class="sg-seg">${entries.map(([v, l]) => `<button type="button" ${attr}="${v}" aria-pressed="${v === cur}">${l}</button>`).join('')}</div>`;
  const thumb = (s, i, cls = 'sg-thumb') => `<div class="${cls}"><div class="sg-thumb__inner">${renderSlide(s, i, ctx(true))}</div></div>`;

  /* ------------------------------ Левая панель ------------------------------ */
  function renderLeft() {
    root.querySelectorAll('[data-left]').forEach((b) => b.setAttribute('aria-selected', b.dataset.left === st.left));
    if (st.left === 'slides') {
      R('left').innerHTML = `<ol class="sg-slide-list">${st.story.slides.map((s, i) => `
        <li class="sg-slide-item${i === st.sel.slide ? ' is-active' : ''}${s.off ? ' is-off' : ''}${s.locked ? ' is-locked' : ''}" draggable="true" data-slide="${i}">
          <span class="sg-slide-item__num">${i + 1}</span>${thumb(s, i)}
          <span class="sg-slide-item__info"><span class="sg-slide-item__name">${esc(LAYOUT_TITLES[s.name] ?? 'Слайд')}</span>
            <span class="sg-slide-item__state">${s.off ? 'Не в истории' : s.locked ? 'Закреплён' : 'В работе'}</span>
            <span class="sg-slide-item__tools">
              <button type="button" class="sg-mini" data-toggle-off="${i}" aria-pressed="${!s.off}" title="${s.off ? 'Вернуть в историю' : 'Исключить из истории и выгрузки'}">${icon(s.off ? 'eyeOff' : 'eye', 15)}</button>
              <button type="button" class="sg-mini" data-toggle-lock="${i}" aria-pressed="${!!s.locked}" title="${s.locked ? 'Разрешить редактирование' : 'Закрепить: запретить изменения'}">${icon(s.locked ? 'lock' : 'unlock', 15)}</button>
              <button type="button" class="sg-mini" data-slide-dup="${i}" title="Дублировать слайд">${icon('copy', 15)}</button>
              <button type="button" class="sg-mini" data-slide-del="${i}" title="Удалить слайд">${icon('trash', 15)}</button>
            </span></span>
        </li>`).join('')}</ol>
        <div class="sg-add">
          <button type="button" class="sg-btn sg-btn_ghost sg-btn_block" data-act="add-menu" aria-expanded="${st.addMenu}">${icon('plus', 16)} Добавить слайд</button>
          <div class="sg-add__menu" ${st.addMenu ? '' : 'hidden'}>${Object.entries(LAYOUT_TITLES).map(([k, l]) => `<button type="button" data-add-slide="${k}">${esc(l)}</button>`).join('')}</div>
        </div>`;
    } else {
      const card = (p, user) => {
        const sty = { ...st.style, ...p, variant: 0 };
        const story = p.story ?? buildStory(data, sty);
        const html = renderSlide(story.slides[0], 0, { data, style: sty, exporting: true });
        return `<button class="sg-preset" data-preset="${esc(p.id)}" data-user="${user ? 1 : ''}">
          <div class="sg-thumb sg-thumb_lg"><div class="sg-thumb__inner">${html}</div></div>
          <span class="sg-preset__title">${esc(p.title)}</span>
          <span class="sg-preset__meta">${esc(TOPICS[p.topic].title)} · ${story.slides.length} слайдов</span></button>`;
      };
      R('left').innerHTML = `
        <form class="sg-save-preset" data-r="save-preset">
          <input class="sg-input" name="title" id="sg-preset-title" placeholder="Название шаблона" aria-label="Название шаблона">
          <button class="sg-btn sg-btn_ghost" type="submit" title="Сохранить текущую историю как шаблон">${icon('save', 16)}</button>
        </form>
        ${st.userPresets.length ? `<h4 class="sg-h">Мои шаблоны</h4><div class="sg-presets">${st.userPresets.map((p) => card(p, true)).join('')}</div>` : ''}
        <h4 class="sg-h">Готовые шаблоны</h4><div class="sg-presets">${PRESETS.map((p) => card(p, false)).join('')}</div>`;
    }
  }

  /* ------------------------------ Холст ------------------------------ */
  function renderCanvas() {
    const s = curSlide();
    R('canvas').innerHTML = `
      <div class="sg-canvas" style="--scale:1">
        <div class="sg-canvas__frame">${renderSlide(s, st.sel.slide, ctx())}</div>
        ${s.off || s.locked ? `<div class="sg-slide-flag">${s.off ? `${icon('eyeOff', 14)} Не в истории — не выгружается` : `${icon('lock', 14)} Закреплён`}</div>` : ''}
        <div class="sg-overflow" hidden>Не помещается — уберите блок или сократите текст</div>
      </div>
      <div class="sg-floatbar" hidden>${contextButtons()}</div>
      ${st.pop ? `<div class="sg-pop" role="dialog" aria-label="${st.pop === 'bg' ? 'Фон слайда' : 'Добавить блок'}">${st.pop === 'bg' ? bgPop() : addPop()}</div>` : ''}
      <div class="sg-canvas__nav">
        <button class="sg-icon-btn" data-act="prev" title="Предыдущий слайд" ${st.sel.slide ? '' : 'disabled'}>${icon('up', 16)}</button>
        <span>${st.sel.slide + 1} / ${st.story.slides.length}</span>
        <button class="sg-icon-btn" data-act="next" title="Следующий слайд" ${st.sel.slide < st.story.slides.length - 1 ? '' : 'disabled'}>${icon('down', 16)}</button>
        ${curSlide().locked ? '' : `<button class="sg-btn sg-btn_ghost sg-btn_sm${st.pop === 'bg' ? ' is-on' : ''}" data-act="pop-bg">${icon('bg', 14)} Фон</button>
        <button class="sg-btn sg-btn_ghost sg-btn_sm${st.pop === 'add' ? ' is-on' : ''}" data-act="pop-add">${icon('plus', 14)} Блок</button>`}
        <button class="sg-btn sg-btn_ghost sg-btn_sm" data-act="export-one" title="Скачать этот слайд">${icon('download', 14)}</button>
      </div>
      ${st.mode === 'simple' ? `<div class="sg-film" aria-label="Слайды истории">${st.story.slides.map((x, i) => `<button type="button" class="sg-film__item${i === st.sel.slide ? ' is-on' : ''}${x.off ? ' is-off' : ''}" data-slide="${i}" title="Слайд ${i + 1}: ${esc(LAYOUT_TITLES[x.name] ?? 'Слайд')}">
        <div class="sg-thumb sg-thumb_film"><div class="sg-thumb__inner">${renderSlide(x, i, ctx(true))}</div></div><span>${i + 1}</span></button>`).join('')}</div>` : ''}`;
    fitCanvas();
    if (st.sel.module) R('canvas').querySelector(`[data-mid="${st.sel.module}"]`)?.classList.add('is-selected');
    requestAnimationFrame(() => {
      // При выравнивании по центру лишнее уходит вверх, scrollHeight это не ловит — сверяем края модулей.
      const content = R('canvas').querySelector('.slide__content');
      const box = content?.closest('.slide').getBoundingClientRect(); // контент растягивается, сверяем с самим слайдом
      const kids = content ? [...content.children] : [];
      const over = kids.length && (kids[0].getBoundingClientRect().top < box.top - 2 || kids.at(-1).getBoundingClientRect().bottom > box.bottom + 2);
      R('canvas').querySelector('.sg-overflow').hidden = !over;
      placeFloatbar();
      placePop();
    });
  }
  function fitCanvas() {
    const wrap = R('canvas');
    const cv = wrap.querySelector('.sg-canvas');
    if (!cv) return;
    // В узкой раскладке высота блока зависит от самого масштаба — берём высоту окна, иначе слайд «прыгает» между перерисовками.
    const h = Math.min(wrap.clientHeight, window.innerHeight - 140) - (st.mode === 'simple' ? 96 : 0); // место под ленту слайдов
    const scale = Math.max(0.55, Math.min(1.2, (h - 70) / 640, (wrap.clientWidth - 40) / 360));
    cv.style.setProperty('--scale', scale.toFixed(3));
  }
  // Кнопки над выбранным блоком: главное действие для этого типа + порядок/копия/удаление.
  function contextButtons() {
    const m = curModule();
    if (!m) return '';
    const b = (act, ic, label, title = label) => `<button data-act="${act}" title="${esc(title)}"${label ? ' class="is-text"' : ''}>${icon(ic, 15)}${label ? `<span>${esc(label)}</span>` : ''}</button>`;
    let main = '';
    if (['title', 'text', 'button', 'list'].includes(m.type)) main = b('m-edit', 'text', 'Изменить текст');
    if (m.type === 'calc') main = b('m-edit', 'text', 'Заголовок') + b('m-more', 'calc', 'Параметры', 'Цена, взнос, ставка, срок');
    if (m.type === 'image') main = b('m-photo', 'image', 'Заменить фото') + (m.bind?.src && m.edited.src ? b('m-photo-reset', 'undo', '', 'Вернуть фото ЖК') : '');
    if (m.type === 'gallery') main = m.srcs.map((_, i) => `<button data-act="m-photo" data-path="srcs.${i}" class="is-text" title="Заменить фото ${i + 1}">${icon('image', 15)}<span>${i + 1}</span></button>`).join('');
    if (m.type === 'plan') main = ((data.block?.plans ?? []).length > 1 ? b('m-plan-next', 'plan', 'Другая планировка') : '') + b('m-photo', 'image', 'Своя', 'Загрузить свою планировку');
    return `${main}<i class="sg-floatbar__sep"></i>${b('m-up', 'up', '', 'Выше (⌥↑)')}${b('m-down', 'down', '', 'Ниже (⌥↓)')}${b('m-dup', 'copy', '', 'Дублировать')}${b('m-del', 'trash', '', 'Удалить (Del)')}${st.mode === 'simple' ? b('m-more', 'sliders', '', 'Все настройки блока') : ''}`;
  }
  // Быстрый фон: самые частые варианты одним нажатием, тонкие настройки — в режиме «Подробно».
  function bgPop() {
    const sl = curSlide();
    const b = sl.background ?? {};
    const mode = b.mode ?? 'auto';
    const photos = data.block?.photos ?? [];
    const nextPhoto = ((b.photo ?? st.sel.slide) + (mode === 'photo' && !b.src ? 1 : 0)) % Math.max(photos.length, 1);
    const tile = (attrs, on, preview, label) => `<button type="button" class="sg-tile${on ? ' is-on' : ''}" ${attrs}><span class="sg-tile__pv" style="${preview}"></span><span>${label}</span></button>`;
    const tpl = tplOf(st.style.template);
    return `<div class="sg-pop__head"><b>Фон слайда</b><button class="sg-icon-btn" data-act="pop-close" title="Закрыть">${icon('x', 16)}</button></div>
      <div class="sg-tiles">
        ${tile('data-bg-mode="auto"', mode === 'auto', backgroundStyle(tpl, st.style.theme, st.style.color, st.sel.slide, photos[0]), 'Фирменный')}
        ${tile('data-bg-solid="primary"', mode === 'solid' && (b.color ?? 'primary') === 'primary', `background:${SOLIDS.primary}`, 'Синий')}
        ${tile('data-bg-solid="accent"', mode === 'solid' && b.color === 'accent', `background:${SOLIDS.accent}`, 'Оранжевый')}
        ${tile('data-bg-solid="dark"', mode === 'solid' && b.color === 'dark', `background:${SOLIDS.dark}`, 'Тёмный')}
        ${photos.length ? tile(`data-bg-photo="${nextPhoto}"`, mode === 'photo' && !b.src, `background:url('${cssUrl(photos[nextPhoto])}') center/cover`, mode === 'photo' && !b.src ? 'Другое фото ЖК' : 'Фото ЖК') : ''}
        ${tile('data-bg-upload', mode === 'photo' && !!b.src, b.src ? `background:url('${cssUrl(b.src)}') center/cover` : 'background:var(--hover)', 'Своё фото')}
      </div>
      ${mode === 'photo' ? `<div class="sg-pop__row"><span>Затемнение</span><div class="sg-range"><input type="range" min="0" max="85" step="5" value="${b.dim ?? 35}" data-bg-field="dim" aria-label="Затемнение фона"><output>${b.dim ?? 35}%</output></div></div>
        <div class="sg-pop__row"><span>Размытие</span><div class="sg-range"><input type="range" min="0" max="20" step="1" value="${b.blur ?? 0}" data-bg-field="blur" aria-label="Размытие фона"><output>${b.blur ?? 0} px</output></div></div>` : ''}
      <div class="sg-pop__foot"><button type="button" class="sg-link" data-act="bg-all">Применить ко всем слайдам</button>
        <span class="sg-note">или перетащите фото прямо на слайд</span></div>`;
  }
  function addPop() {
    return `<div class="sg-pop__head"><b>Добавить блок</b><button class="sg-icon-btn" data-act="pop-close" title="Закрыть">${icon('x', 16)}</button></div>
      <div class="sg-module-grid">${Object.entries(MODULE_TYPES).map(([k, t]) => `<button type="button" data-add-module="${k}">${icon(t.icon, 18)}<span>${esc(t.label)}</span></button>`).join('')}</div>
      <p class="sg-note" style="margin:8px 0 0">Калькулятор на заполненном слайде добавится отдельным слайдом.</p>`;
  }
  // Панель фона/блоков — сбоку от слайда, если есть место, чтобы изменения было видно сразу.
  function placePop() {
    const pop = R('canvas').querySelector('.sg-pop');
    const cv = R('canvas').querySelector('.sg-canvas');
    if (!pop || !cv) return;
    const w = R('canvas').getBoundingClientRect();
    const c = cv.getBoundingClientRect();
    const side = w.right - c.right - 20 >= 300;
    pop.classList.toggle('is-side', side);
    if (side) { pop.style.left = `${c.right - w.left + 20}px`; pop.style.top = `${Math.max(12, c.top - w.top)}px`; } else { pop.style.left = ''; pop.style.top = ''; }
  }
  function placeFloatbar() {
    const bar = R('canvas').querySelector('.sg-floatbar');
    const el = st.sel.module && R('canvas').querySelector(`[data-mid="${st.sel.module}"]`);
    if (!bar) return;
    bar.hidden = !el;
    if (!el) return;
    const w = R('canvas').getBoundingClientRect();
    const r = el.getBoundingClientRect();
    bar.style.top = `${Math.max(4, r.top - w.top - 44)}px`;
    bar.style.left = `${r.right - w.left - bar.offsetWidth}px`;
  }

  /* ------------------------------ Инспектор ------------------------------ */
  function renderRight() {
    root.querySelectorAll('[data-right]').forEach((b) => b.setAttribute('aria-selected', b.dataset.right === st.right));
    const s = st.style;
    if (st.right === 'story') {
      const tpl = tplOf(s.template);
      R('right').innerHTML = `
        ${field('Тема истории', select('topic', s.topic, Object.entries(TOPICS).map(([k, t]) => [k, t.title])))}
        ${field('Тон текста', seg('data-tone', s.tone, Object.entries(TONES)))}
        <button class="sg-btn sg-btn_ghost sg-btn_block" data-act="variant">${icon('spark', 16)} Другой вариант текстов</button>
        <hr>
        ${field('Оформление', `<div class="sg-tpls">${TEMPLATES.map((t) => `<button type="button" data-tpl="${t.name}" aria-pressed="${t.name === s.template}">${esc(t.title)}</button>`).join('')}</div>`)}
        ${field('Светлое или тёмное', seg('data-theme', s.theme, [['light', 'Светлое'], ['dark', 'Тёмное']]))}
        ${tpl.colors ? field('Фирменный цвет', `<div class="sg-swatches">${COLORS.map((c) => `<button type="button" class="sg-swatch" data-color="${c}" style="background:${c}" aria-pressed="${c === s.color}" title="${c}"></button>`).join('')}</div>`) : ''}
        ${field('Шрифт заголовков', select('font', s.font, Object.entries(FONTS.font_map).map(([k, f]) => [k, f.title])))}
        <hr>
        <p class="sg-note">Логотип «${esc(BRAND.name)}» закреплён и не редактируется.</p>
        <hr>
        ${field('Выгрузка · Full HD 1080×1920', seg('data-format', s.format ?? 'png', Object.entries(EXPORT_FORMATS).map(([k, f]) => [k, f.label])))}
        <p class="sg-note">PNG — без потерь, максимальная чёткость текста. JPEG 95% — файл в 3–5 раз легче, разница почти незаметна.</p>`;
    } else if (curSlide().locked) {
      R('right').innerHTML = `<div class="sg-empty-state">${icon('lock', 28)}<p><b>Слайд закреплён</b><br>Его тексты и блоки не меняются — даже при смене тона и данных объекта.</p>
        <button type="button" class="sg-btn sg-btn_ghost sg-btn_sm" data-toggle-lock="${st.sel.slide}">${icon('unlock', 14)} Разрешить редактирование</button></div>`;
    } else if (st.right === 'slide') {
      const sl = curSlide();
      R('right').innerHTML = `
        ${field('Шапка', seg('data-slide-header', sl.header, [['logo', 'Логотип'], ['empty', 'Отступ'], ['none', 'Нет']]))}
        ${field('Выравнивание', seg('data-slide-align', sl.align, [['top', 'Верх'], ['center', 'Центр'], ['bottom', 'Низ'], ['spread', 'Края']]))}
        <hr>
        ${bgInspector(sl)}
        <hr>
        <h4 class="sg-h">Добавить блок</h4>
        <div class="sg-module-grid">${Object.entries(MODULE_TYPES).map(([k, t]) => `<button type="button" data-add-module="${k}">${icon(t.icon, 18)}<span>${esc(t.label)}</span></button>`).join('')}</div>
        <hr>
        <h4 class="sg-h">Блоки слайда</h4>
        <ol class="sg-module-list">${sl.modules.map((m) => `<li><button type="button" data-pick="${m.id}" aria-pressed="${m.id === st.sel.module}">${icon(m.type === 'calc' ? 'calc' : MODULE_TYPES[m.type]?.icon ?? 'text', 16)} ${esc(moduleTitle(m))}</button></li>`).join('')}</ol>
        <div class="sg-row"><button type="button" class="sg-btn sg-btn_ghost sg-btn_sm" data-act="s-dup">${icon('copy', 14)} Дублировать слайд</button>
        <button type="button" class="sg-btn sg-btn_danger sg-btn_sm" data-act="s-del">${icon('trash', 14)} Удалить</button></div>`;
    } else {
      const m = curModule();
      R('right').innerHTML = m ? moduleInspector(m) : `<div class="sg-empty-state">${icon('wand', 28)}<p>Нажмите на любой блок на слайде,<br>чтобы его настроить</p><button class="sg-btn sg-btn_ghost sg-btn_sm" data-right-go="slide">Добавить блок</button></div>`;
    }
  }
  /* Индикатор качества: хватает ли пикселей картинки для её места в Full HD (слайд ×3).
     fit: 'cover' — картинка заполняет блок с обрезкой, 'contain' — вписывается целиком. */
  const sizeCache = new Map();
  const naturalSize = (key) => {
    const src = resolveSrc(key);
    if (!sizeCache.has(src)) {
      sizeCache.set(src, new Promise((res) => {
        const asset = [...ASSETS.values()].find((x) => x.url === src);
        if (asset?.blob.type === 'image/svg+xml' || /^data:image\/svg|\.svg(\?|#|$)/i.test(src)) return res({ vector: true });
        const i = new Image();
        i.onload = () => res({ w: i.naturalWidth, h: i.naturalHeight });
        i.onerror = () => res(null);
        i.src = src;
      }));
    }
    return sizeCache.get(src);
  };
  const quality = (src, w, h, fit = 'cover', note = '') => (src
    ? `<div class="sg-quality" data-q="${esc(src)}" data-w="${w}" data-h="${h}" data-fit="${fit}" data-note="${esc(note)}">Проверяем качество…</div>` : '');
  async function checkQuality() {
    const k = EXPORT_SIZE.width / 360;
    for (const el of root.querySelectorAll('.sg-right [data-q], .sg-guide [data-q]')) {
      const n = await naturalSize(el.dataset.q);
      if (!el.isConnected) continue;
      const set = (cls, txt) => { el.className = `sg-quality ${cls}`; el.textContent = txt; };
      if (!n) { set('is-bad', 'Не удалось загрузить картинку'); continue; }
      if (n.vector) { set('is-good', 'Вектор (SVG) — идеально чётко в Full HD'); continue; }
      const w = +el.dataset.w * k;
      const h = +el.dataset.h * k;
      const up = el.dataset.fit === 'contain' ? Math.min(w / n.w, h / n.h) : Math.max(w / n.w, h / n.h);
      const need = `${Math.ceil(n.w * up)}×${Math.ceil(n.h * up)}`;
      if (up <= 1.05) set('is-good', `Отлично для Full HD · ${n.w}×${n.h}`);
      else if (up <= 1.5 || el.dataset.note === 'blur') set('is-warn', `Допустимо · ${n.w}×${n.h}. Для идеальной чёткости — от ${need}`);
      else set('is-bad', `Будет нечётко · ${n.w}×${n.h}. Загрузите от ${need}`);
    }
  }

  function bgInspector(sl) {
    const b = sl.background ?? {};
    const mode = b.mode ?? 'auto';
    const variant = String(b.variant ?? sl.bg ?? st.sel.slide % GLOWS.length);
    const photos = data.block?.photos ?? [];
    const swatch = (key, title) => `<button type="button" class="sg-swatch" data-bg-color="${key}" style="background:${SOLIDS[key]}" aria-pressed="${(b.color ?? (mode === 'solid' ? 'primary' : '')) === key}" title="${title}"></button>`;
    let body = '';
    if (mode === 'auto' || mode === 'gradient') body += field('Расположение пятен', seg('data-bg-variant', variant, GLOWS.map((_, i) => [String(i), String(i + 1)])));
    if (mode === 'gradient') body += field('Цвет', `<div class="sg-swatches">${swatch('primary', 'Синий')}${swatch('accent', 'Оранжевый')}</div>`);
    if (mode === 'solid') body += field('Цвет', `<div class="sg-swatches">${swatch('primary', 'Синий')}${swatch('accent', 'Оранжевый')}${swatch('dark', 'Тёмный')}${swatch('light', 'Светлый')}</div>`);
    if (mode === 'photo') {
      body += (photos.length ? field('Фото объекта', `<div class="sg-bg-photos">${photos.map((p, i) => `<button type="button" data-bg-photo="${i}" aria-pressed="${!b.src && (b.photo ?? st.sel.slide % photos.length) === i}"><img src="${imgSrc(p)}" alt="Фото ${i + 1}"></button>`).join('')}</div>`) : '')
        + field('Своё фото', `<div class="sg-img-ctl" data-drop-bg>
            ${b.src ? `<img src="${imgSrc(b.src)}" alt="">` : `<div class="sg-img-ctl__empty">${icon('image', 20)}</div>`}
            <div class="sg-img-ctl__actions"><button type="button" class="sg-btn sg-btn_ghost sg-btn_sm" data-bg-upload>Загрузить</button>
            <input class="sg-input sg-input_sm" placeholder="или вставьте ссылку" data-bg-url></div></div>`)
        + quality(b.src || photos[(b.photo ?? st.sel.slide) % Math.max(photos.length, 1)], 360, 640, 'cover', (b.blur ?? 0) >= 4 ? 'blur' : '')
        + field('Затемнение', `<div class="sg-range"><input type="range" min="0" max="85" step="5" value="${b.dim ?? 35}" data-bg-field="dim" aria-label="Затемнение фона"><output>${b.dim ?? 35}%</output></div>`)
        + field('Размытие', `<div class="sg-range"><input type="range" min="0" max="20" step="1" value="${b.blur ?? 0}" data-bg-field="blur" aria-label="Размытие фона"><output>${b.blur ?? 0} px</output></div>`);
    }
    return `<h4 class="sg-h">Фон слайда</h4>
      ${field('Тип', seg('data-bg-mode', mode, [['auto', 'Шаблон'], ['gradient', 'Градиент'], ['photo', 'Фото'], ['solid', 'Цвет']]))}
      ${body}
      <p class="sg-note">Совет: перетащите фото на пустое место слайда — оно станет фоном.</p>
      <button type="button" class="sg-btn sg-btn_ghost sg-btn_sm" data-act="bg-all">${icon('bg', 14)} Применить фон ко всем слайдам</button>`;
  }
  const setBg = (patch) => commit(() => {
    const s = curSlide();
    s.background = { mode: 'auto', ...s.background, ...patch };
    if (patch.mode === 'solid' && !(s.background.color in SOLIDS)) s.background.color = 'primary';
  });

  const moduleTitle = (m) => (m.type === 'calc' ? MODULE_TYPES[`calc_${m.kind}`].label : MODULE_TYPES[m.type].label);
  const bound = (m, k) => (m.bind?.[k] && m.edited[k] ? `<button type="button" class="sg-link" data-reset="${k}">вернуть данные ЖК</button>` : m.bind?.[k] ? '<em class="sg-badge" title="Заполняется автоматически из данных ЖК, пока вы не измените вручную">из данных ЖК</em>' : '');

  function imageControl(m, path, src) {
    return `<div class="sg-img-ctl" data-drop-path="${path}">
      ${src ? `<img src="${imgSrc(src)}" alt="">` : `<div class="sg-img-ctl__empty">${icon('image', 20)}</div>`}
      <div class="sg-img-ctl__actions">
        <button type="button" class="sg-btn sg-btn_ghost sg-btn_sm" data-upload="${path}">Загрузить</button>
        <input class="sg-input sg-input_sm" placeholder="или вставьте ссылку" data-url="${path}">
      </div></div>`;
  }

  function moduleInspector(m) {
    const t = (k, label, rows = 3) => field(label, `<textarea class="sg-input" rows="${rows}" data-mfield="${k}">${esc(m[k])}</textarea>`, bound(m, k));
    const num = (k, label, step = 1, suffix = '') => field(label, `<div class="sg-num"><input class="sg-input" type="number" step="${step}" min="0" data-mfield="${k}" data-num value="${m[k]}"><span>${suffix}</span></div>`, bound(m, k));
    let body = '';
    if (m.type === 'title') body = t('text', 'Текст', 3) + `<p class="sg-note">Слово в &lt;i&gt;…&lt;/i&gt; — акцент. На слайде: выделите слово и нажмите ⌘I.</p>`
      + field('Размер', seg('data-msize', m.size, [['h1', 'XL'], ['h2', 'L'], ['h3', 'M'], ['h4', 'S']])) + num('rows', 'Максимум строк');
    if (m.type === 'text') body = t('text', 'Текст', 5) + num('rows', 'Максимум строк');
    if (m.type === 'button') body = t('text', 'Текст кнопки', 1);
    if (m.type === 'list') body = t('heading', 'Заголовок (пусто — без заголовка)', 1)
      + field('Пункты — по одному на строку', `<textarea class="sg-input" rows="6" data-mfield="items" data-lines>${esc((m.items ?? []).join('\n'))}</textarea>`, bound(m, 'items'));
    if (m.type === 'image') body = field('Фото', imageControl(m, 'src', m.src), bound(m, 'src')) + quality(m.src, 330, m.height) + num('height', 'Высота', 10, 'px');
    if (m.type === 'plan') {
      const plans = data.block?.plans ?? [];
      body = (plans.length ? field('Планировки объекта', `<div class="sg-plan-picks">${plans.map((p, i) => `<button type="button" data-plan-pick="${i}" aria-pressed="${i === (m.planIndex ?? 0) && !m.edited.src}">
          <img src="${imgSrc(p.src)}" alt=""><span>${esc(p.type)} · ${String(p.area).replace('.', ',')} м²</span></button>`).join('')}</div>`) : '')
        + field('Своя планировка', imageControl(m, 'src', m.src), bound(m, 'src')) + quality(m.src, 306, m.height - 24, 'contain')
        + t('rooms', 'Тип квартиры', 1) + num('area', 'Площадь', 0.1, 'м²') + num('floor', 'Этаж', 1, '') + num('price', 'Цена', 100000, '₽')
        + field('Характеристики под чертежом', seg('data-mmeta', m.meta ? '1' : '0', [['1', 'Показывать'], ['0', 'Скрыть']]))
        + num('height', 'Высота чертежа', 10, 'px');
    }
    if (m.type === 'gallery') body = m.srcs.map((s, i) => field(`Фото ${i + 1}`, imageControl(m, `srcs.${i}`, s)) + (i ? quality(s, 160, 99) : quality(s, 330, 204))).join('') + (m.bind?.srcs && m.edited.srcs ? `<button type="button" class="sg-link" data-reset="srcs">вернуть фото объекта</button>` : '');
    if (m.type === 'calc') {
      body = t('heading', 'Заголовок', 2) + num('price', 'Стоимость квартиры', 100000, '₽');
      if (m.kind === 'mortgage') body += num('down', 'Первый взнос', 1, '%') + num('rate', 'Ставка', 0.1, '%') + num('years', 'Срок', 1, 'лет');
      if (m.kind === 'installment') body += num('down', 'Первый взнос', 1, '%') + num('months', 'Срок', 1, 'мес.') + num('markup', 'Удорожание', 0.5, '%');
      if (m.kind === 'discount') body += num('discount', 'Скидка', 0.5, '%');
      const v = calcView(m);
      body += `<div class="sg-calc-result"><span>Итог на слайде</span><b>${esc(v.value)}</b><em>${esc(v.caption)}</em></div>`;
    }
    return `<div class="sg-inspector-head">${icon(m.type === 'calc' ? 'calc' : MODULE_TYPES[m.type].icon, 18)}<b>${esc(moduleTitle(m))}</b></div>
      ${body}
      <div class="sg-row"><button type="button" class="sg-btn sg-btn_ghost sg-btn_sm" data-act="m-dup">${icon('copy', 14)} Дублировать</button>
      <button type="button" class="sg-btn sg-btn_danger sg-btn_sm" data-act="m-del">${icon('trash', 14)} Удалить</button></div>`;
  }

  function renderSuggest() {
    const chips = [
      ['Мотивирующий тон', 'мотивирующий тон'], [st.style.theme === 'dark' ? 'Светлая тема' : 'Тёмная тема', st.style.theme === 'dark' ? 'светлая тема' : 'тёмная тема'],
      ['+ Планировка', 'добавь планировку'], ['+ Калькулятор ипотеки', 'калькулятор ипотеки'], ['Другие тексты', 'обнови тексты'],
    ];
    R('suggest').innerHTML = chips.map(([l, q]) => `<button type="button" class="sg-chip" data-prompt="${esc(q)}">${esc(l)}</button>`).join('');
  }

  function render() {
    $('.sg-app').classList.toggle('is-calc', st.view === 'calc');
    root.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-selected', b.dataset.view === st.view));
    if (st.view === 'calc') return renderCalcPage();
    $('.sg-app').classList.toggle('is-simple', st.mode === 'simple');
    root.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.mode === st.mode));
    const ac = R('audit-count');
    ac.hidden = !st.auditCount;
    ac.textContent = st.auditCount ?? '';
    R('title').textContent = `${data.block?.name ?? ''} · ${TOPICS[st.style.topic].title}`;
    R('export').textContent = 'Скачать';
    $('[data-act="undo"]').disabled = !st.past.length;
    $('[data-act="redo"]').disabled = !st.future.length;
    if (st.mode === 'simple') renderGuide(); else renderLeft();
    renderCanvas();
    if (st.mode !== 'simple') renderRight(); // в «Пошагово» правая панель скрыта
    checkQuality(); // значки качества есть и в шагах, и в инспекторе
    renderSuggest();
  }

  /* ------------------------------ Вкладка «Калькулятор»: один промо-слайд ------------------------------
     Одна страница: слева условия и оформление, справа живое превью и скачивание. Использует те же блоки и расчёт, что и истории. */
  const CALC_KINDS = { mortgage: 'Ипотека', installment: 'Рассрочка', discount: 'Скидка' };
  // Порядок промо-слайда: заголовок · подзаголовок · фото или планировка · УТП · расчёт (по желанию) · агент
  function calcState() {
    const b = data.block ?? {};
    const defaults = {
      title: `Квартиры в <i>${b.name ?? 'ЖК'}</i>`,
      subtitle: [b.district, b.subway && `${b.subway.time} мин до м. ${b.subway.name}`].filter(Boolean).join(' · '),
      media: 'photo', photo: 0, src: '', plan: 0, planSrc: '',
      usp: (b.advantages ?? []).slice(0, 3).join('\n'),
      calcOn: true, kind: 'mortgage', price: b.price_from ?? 0, down: 20, rate: 6, years: 30, months: 24, markup: 0, discount: 7,
      agentName: '', agentRole: 'Агент «Простор Недвижимость»', agentPhone: '', agentPhoto: '',
      bg: 'auto', theme: st.style.theme,
    };
    st.calc = { ...defaults, ...st.calc };
    return st.calc;
  }
  function calcSlide() {
    const c = calcState();
    const photos = data.block?.photos ?? [];
    const plans = data.block?.plans ?? [];
    const photo = c.src || photos[c.photo % Math.max(photos.length, 1)] || '';
    const plan = c.planSrc || plans[c.plan]?.src || '';
    const mods = [];
    if (c.title.trim() || c.subtitle.trim()) mods.push(M('headline', { title: c.title.trim(), subtitle: c.subtitle.trim() }));
    if (c.media === 'plan' && plan) mods.push(M('plan', { src: plan, meta: false, height: 220 }));
    else if (c.media === 'photo' && photo && c.bg !== 'photo') mods.push(M('image', { height: 204, src: photo }));
    const usp = c.usp.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 4);
    if (usp.length) mods.push(M('chips', { items: usp }));
    if (c.calcOn) {
      const m = calcModule(c.kind);
      for (const k of ['price', 'down', 'rate', 'years', 'months', 'markup', 'discount']) m[k] = clampCalc(k, c[k]);
      m.edited.price = true;
      m.compact = true;
      mods.push(m);
    }
    if (c.agentName.trim() || c.agentPhone.trim()) {
      mods.push(M('agent', { name: c.agentName.trim(), role: c.agentRole.trim(), phone: c.agentPhone.trim(), photo: c.agentPhoto }));
    }
    const slide = S('calc_promo', 'logo', 'center', mods);
    slide.background = c.bg === 'auto' ? { mode: 'auto' } : c.bg === 'photo' ? { mode: 'photo', src: photo, dim: 40 } : { mode: 'solid', color: c.bg };
    const style = { ...st.style, theme: c.theme };
    refreshBindings({ slides: [slide] }, data, style); // заголовок расчёта «Ипотека от 6%» — из условий
    return { slide, style };
  }
  function renderCalcPage() {
    const c = calcState();
    const { slide, style } = calcSlide();
    const m = slide.modules.find((x) => x.type === 'calc');
    const v = m && calcView(m);
    const photos = data.block?.photos ?? [];
    const plans = data.block?.plans ?? [];
    const inp = (k, ph = '', type = 'text', extra = '') => `<input class="sg-input" type="${type}" data-c="${k}" value="${esc(c[k])}" placeholder="${esc(ph)}"${extra}>`;
    const num = (k, label, step, suf) => field(label, `<div class="sg-num"><input class="sg-input" type="number" min="0" step="${step}" data-c="${k}" value="${esc(c[k])}"><span>${suf}</span></div>`);
    const terms = c.kind === 'mortgage' ? num('down', 'Взнос', 1, '%') + num('rate', 'Ставка', 0.1, '%') + num('years', 'Срок', 1, 'лет')
      : c.kind === 'installment' ? num('down', 'Взнос', 1, '%') + num('months', 'Срок', 1, 'мес.') + num('markup', 'Удорожание', 0.5, '%')
        : num('discount', 'Скидка', 0.5, '%');
    const tile = (k, pv, label) => `<button type="button" class="sg-tile${c.bg === k ? ' is-on' : ''}" data-c-bg="${k}"><span class="sg-tile__pv" style="${pv}"></span><span>${label}</span></button>`;
    const fmt = EXPORT_FORMATS[st.style.format] ?? EXPORT_FORMATS.png;
    const step = (n, title, body) => `<section class="sg-cp-step"><h3><span>${n}</span>${title}</h3>${body}</section>`;
    const refs = c.media === 'plan'
      ? `${plans.map((p, i) => `<button type="button" class="sg-cp-ref sg-cp-ref_plan${!c.planSrc && c.plan === i ? ' is-on' : ''}" data-c-plan="${i}" title="${esc(p.type ?? '')}"><img src="${imgSrc(p.src)}" alt="Планировка ${i + 1}"></button>`).join('')}
         ${c.planSrc ? `<button type="button" class="sg-cp-ref sg-cp-ref_plan is-on" title="Своя планировка"><img src="${imgSrc(c.planSrc)}" alt=""></button>` : ''}
         <button type="button" class="sg-cp-ref sg-cp-ref_add" data-c-upload="planSrc">${icon('plus', 20)}<span>Своя</span></button>`
      : `${photos.map((p, i) => `<button type="button" class="sg-cp-ref${!c.src && c.photo === i ? ' is-on' : ''}" data-c-photo="${i}" title="Фото ${i + 1}"><img src="${imgSrc(p)}" alt="Фото ${i + 1}"></button>`).join('')}
         ${c.src ? `<button type="button" class="sg-cp-ref is-on" title="Своё фото"><img src="${imgSrc(c.src)}" alt=""></button>` : ''}
         <button type="button" class="sg-cp-ref sg-cp-ref_add" data-c-upload="src">${icon('plus', 20)}<span>Своё</span></button>`;
    R('calcpage').innerHTML = `
      <div class="sg-cp-form">
        <h2 class="sg-cp-title">Промо-слайд</h2>
        <p class="sg-g-lead">Заполните блоки сверху вниз — слайд справа обновится сразу. Пустой блок на слайд не попадает.</p>
        ${step(1, 'Заголовок', field('Заголовок', inp('title', 'Квартиры в <i>ЖК Муза</i>')) + '<p class="sg-note" style="margin-top:-8px">Слово в &lt;i&gt;…&lt;/i&gt; выделится цветом</p>' + field('Подзаголовок', inp('subtitle', 'Аэропорт · 7 мин до метро')))}
        ${step(2, 'Фото или планировка', seg('data-c-media', c.media, [['photo', 'Фото'], ['plan', 'Планировка'], ['none', 'Без картинки']]) + (c.media === 'none' ? '' : `<div class="sg-cp-refs" style="margin-top:10px">${refs}</div>`))}
        ${step(3, 'УТП', field('Преимущества — по одному на строку, до 4', `<textarea class="sg-input" rows="4" data-c="usp" placeholder="Двор без машин&#10;Подземный паркинг">${esc(c.usp)}</textarea>`))}
        ${step(4, 'Расчёт', `<button type="button" class="sg-btn ${c.calcOn ? 'sg-btn_ghost' : 'sg-btn_primary'} sg-btn_sm" data-c-toggle="calcOn">${icon(c.calcOn ? 'trash' : 'plus', 14)} ${c.calcOn ? 'Убрать расчёт' : 'Добавить расчёт'}</button>`
          + (c.calcOn ? `<div style="margin-top:12px">${field('Что считаем', seg('data-c-kind', c.kind, Object.entries(CALC_KINDS)))}${num('price', 'Стоимость квартиры', 100000, '₽')}<div class="sg-cp-row">${terms}</div></div>` : ''))}
        ${step(5, 'Агент', `<div class="sg-cp-agent"><button type="button" class="sg-cp-agent__photo" data-c-upload="agentPhoto" title="Загрузить фото агента">${c.agentPhoto ? `<img src="${imgSrc(c.agentPhoto)}" alt="">` : `${icon('plus', 18)}<span>Фото</span>`}</button>
          <div class="sg-cp-agent__fields">${field('Имя', inp('agentName', 'Анна Иванова'))}${field('Телефон', inp('agentPhone', '+7 900 000-00-00', 'tel'))}</div></div>
          ${c.agentPhoto ? '<button type="button" class="sg-link" data-c-clear="agentPhoto">Убрать фото</button>' : ''}${field('Подпись', inp('agentRole', 'Агент «Простор Недвижимость»'))}`)}
        ${step(6, 'Оформление', `<div class="sg-tiles">
          ${tile('auto', backgroundStyle(tplOf(st.style.template), c.theme, st.style.color, 0, ''), 'Фирменный')}
          ${tile('photo', `background:url('${cssUrl(c.src || photos[c.photo] || '')}') center/cover`, 'Фото ЖК')}
          ${tile('primary', `background:${SOLIDS.primary}`, 'Синий')}
          ${tile('accent', `background:${SOLIDS.accent}`, 'Оранжевый')}
          ${tile('dark', `background:${SOLIDS.dark}`, 'Тёмный')}
          ${tile('light', `background:${SOLIDS.light}`, 'Светлый')}
        </div><div style="margin-top:12px">${field('Блоки', seg('data-c-theme', c.theme, [['light', 'Светлые'], ['dark', 'Тёмные']]))}</div>`)}
      </div>
      <div class="sg-cp-preview">
        <div class="sg-canvas sg-cp-canvas"><div class="sg-canvas__frame">${renderSlide(slide, 0, { data, style, exporting: false })}</div></div>
        <div class="sg-cp-warn" hidden>Не помещается — сократите УТП, подзаголовок или уберите расчёт</div>
        ${v ? `<div class="sg-cp-result"><span>${esc(CALC_KINDS[c.kind])}</span><b>${esc(v.value)}</b><em>${esc(v.caption)}</em></div>` : ''}
        <button type="button" class="sg-btn sg-btn_primary sg-btn_lg sg-btn_cta" data-act="calc-export">${icon('download', 18)} Скачать слайд</button>
        <p class="sg-note">Full HD 1080×1920 · ${fmt.label}</p>
      </div>`;
    // Проверка, помещается ли всё на слайд (фото уже сжато до минимума)
    requestAnimationFrame(() => {
      const sl = R('calcpage').querySelector('.sg-cp-canvas .slide');
      if (!sl) return;
      const r = sl.getBoundingClientRect();
      const k = [...sl.querySelector('.slide__content').children];
      const pad = (15 * r.height) / 640;
      R('calcpage').querySelector('.sg-cp-warn').hidden = !(k.length && (k[0].getBoundingClientRect().top < (sl.querySelector('.ui-header-agency')?.getBoundingClientRect().bottom ?? r.top) || k.at(-1).getBoundingClientRect().bottom > r.bottom - pad + 1));
    });
  }
  async function exportCalc() {
    const { slide, style } = calcSlide();
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-10000px;top:0;pointer-events:none';
    document.body.append(host);
    setBusy(true);
    try {
      host.innerHTML = renderSlide(slide, 0, { data, style, exporting: true });
      const blob = await slideToImage(host.firstElementChild, st.style.format);
      const base = (data.block?.name || 'promo').trim();
      const name = `${base}-promo.${(EXPORT_FORMATS[st.style.format] ?? EXPORT_FORMATS.png).ext}`;
      trackGeneration('calc', 1);
      await deliver([{ blob, name }], name.replace(/\.\w+$/, ''));
    } catch (e) {
      toast(`Не удалось скачать: ${e.message}`);
    } finally {
      host.remove();
      setBusy(false);
    }
  }
  const setCalc = (patch) => { Object.assign(calcState(), patch); persist(); renderCalcPage(); };

  /* ------------------------------ Метрика (только владелец) ------------------------------ */
  async function openMetrics() {
    const dlg = document.createElement('div');
    dlg.className = 'sg-palette sg-metrics';
    dlg.innerHTML = `<div class="sg-palette__box sg-metrics__box"><div class="sg-results__head"><b>Генерации по форматам</b><button class="sg-icon-btn" data-close title="Закрыть">${icon('x')}</button></div><p class="sg-note">Считаем…</p></div>`;
    dlg.addEventListener('click', (e) => { if (e.target === dlg || e.target.closest('[data-close]')) dlg.remove(); });
    root.append(dlg);
    const m = await readMetrics().catch(() => null);
    const box = dlg.querySelector('.sg-metrics__box');
    if (!m) { box.querySelector('.sg-note').textContent = 'Не удалось прочитать данные. Метрика работает только на странице claude.ai.'; return; }
    const rows = Object.entries(FORMATS).map(([k, label]) => ({ label, ...m[k], people: m[k].people.size }));
    const max = Math.max(1, ...rows.map((r) => r.gens));
    const total = rows.reduce((a, r) => a + r.gens, 0);
    const leader = total ? rows.reduce((a, r) => (r.gens > a.gens ? r : a)).label : null;
    box.innerHTML = `<div class="sg-results__head"><b>Генерации по форматам</b><button class="sg-icon-btn" data-close title="Закрыть">${icon('x')}</button></div>
      <p class="sg-note">${total ? `Больше всего генераций — <b>${esc(leader)}</b>. Всего скачиваний: ${total}.` : 'Пока ни одной генерации.'} Видно только вам.</p>
      <table class="sg-metrics__table"><thead><tr><th>Формат</th><th>Генерации</th><th class="sg-metrics__bar-h"></th><th>Слайдов</th><th>За 7 дней</th><th>Людей</th></tr></thead>
      <tbody>${rows.map((r) => `<tr><td>${esc(r.label)}</td><td class="num">${r.gens}</td><td><span class="sg-metrics__bar" style="width:${Math.round((r.gens / max) * 100)}%"></span></td><td class="num">${r.slides}</td><td class="num">${r.week}</td><td class="num">${r.people}</td></tr>`).join('')}</tbody></table>
      <p class="sg-note">Генерация — одно нажатие «Скачать». Считаются люди с доступом «Участник» и выше (вы, коллеги из вашей организации, приглашённые с правом редактирования). Сторонние зрители по публичной ссылке и гости без входа не учитываются: им запись в общую базу недоступна.</p>`;
  }

  /* ------------------------------ Сохранение файлов ------------------------------
     На claude.ai страница не может скачивать сама — только через возможность `downloads` с подтверждением.
     Один слайд — PNG, несколько — один ZIP (одно подтверждение вместо N). Локально — обычное скачивание. */
  async function deliver(files, base) {
    const dl = window.claude?.use ? await window.claude.use('downloads').catch(() => null) : null;
    if (!dl) { files.forEach((f) => saveBlob(f.blob, f.name)); return showResults(files); }
    try {
      if (files.length === 1) await dl.save({ filename: files[0].name, data: files[0].blob });
      else {
        const entries = await Promise.all(files.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.blob.arrayBuffer()) })));
        await dl.save({ filename: `${base}.zip`, data: new Blob([makeZip(entries)]) });
      }
      toast(files.length === 1 ? 'Слайд сохранён' : `Сохранён архив: ${files.length} ${plural(files.length, 'слайд', 'слайда', 'слайдов')}`);
    } catch (e) {
      if (e?.code === 'declined') return toast('Скачивание отменено');
      if (e?.code === 'rate_limited') return toast('Окно сохранения уже открыто — подтвердите его или подождите');
      // скачивание здесь недоступно — показываем картинки, их можно сохранить правым кликом или долгим нажатием
      toast('Скачивание здесь недоступно — сохраните картинки из окна');
      showResults(files);
    }
  }

  /* ------------------------------ Готовые изображения ------------------------------ */
  function showResults(files) {
    const urls = files.map((f) => URL.createObjectURL(f.blob));
    const dlg = document.createElement('div');
    dlg.className = 'sg-palette sg-results';
    dlg.innerHTML = `<div class="sg-palette__box sg-results__box" role="dialog" aria-label="Готовые изображения">
      <div class="sg-results__head"><b>Готово: ${files.length} ${plural(files.length, 'изображение', 'изображения', 'изображений')} · Full HD 1080×1920</b>
        <button class="sg-icon-btn" data-close title="Закрыть">${icon('x')}</button></div>
      <p class="sg-note">Если загрузка не началась сама, сохраните картинку правым кликом («Сохранить изображение как…») или долгим нажатием на телефоне.</p>
      <div class="sg-results__grid">${files.map((f, i) => `<figure><img src="${urls[i]}" alt="${esc(f.name)}"><figcaption>${esc(f.name)}</figcaption></figure>`).join('')}</div></div>`;
    root.append(dlg);
    const close = () => { dlg.remove(); urls.forEach((u) => URL.revokeObjectURL(u)); };
    dlg.addEventListener('click', (e) => { if (e.target === dlg || e.target.closest('[data-close]')) close(); });
  }

  /* ------------------------------ Пошаговый режим ------------------------------
     Новичок идёт по шагам слева: каждый шаг говорит, что сделать, показывает нужный слайд
     и даёт поля прямо здесь — без перехода в «Подробно». */
  const TOPIC_ICONS = { sales_start: 'spark', exclusive: 'wand', discount: 'calc', mortgage: 'calc', installment: 'calc' };
  const hasType = (t) => st.story.slides.some((s) => s.modules.some((m) => m.type === t));
  function guideSteps() {
    return [
      { key: 'topic', title: 'Тема истории', hint: 'О чём рассказываем' },
      { key: 'style', title: 'Стиль', hint: 'Как будут выглядеть слайды' },
      { key: 'object', title: 'Данные ЖК', hint: 'Название, адрес, сроки, цены' },
      { key: 'photos', title: 'Фото ЖК', hint: 'Рендеры и фотографии комплекса' },
      { key: 'plans', title: 'Планировка', hint: 'Чертёж квартиры — по желанию' },
      hasType('calc') && { key: 'terms', title: 'Условия', hint: 'Цифры для калькулятора' },
      { key: 'texts', title: 'Тексты', hint: 'Проверьте формулировки' },
      { key: 'look', title: 'Фон', hint: 'Цвет или фото за блоками' },
      { key: 'finish', title: 'Проверка и скачивание', hint: 'Финальный шаг' },
    ].filter(Boolean);
  }
  // Каждый шаг показывает на холсте тот слайд, который он меняет.
  function focusSlideFor(key) {
    const find = (pred) => st.story.slides.findIndex((s) => s.modules.some(pred));
    const i = { object: find((m) => m.bind?.items === 'about_items'), photos: find((m) => m.type === 'image' || m.type === 'gallery'),
      plans: find((m) => m.type === 'plan'), terms: find((m) => m.type === 'calc') }[key] ?? 0;
    st.sel = { slide: Math.max(0, i), module: null };
  }
  function gotoStep(key) {
    const list = guideSteps().map((x) => x.key);
    if (!list.includes(key)) key = list[0];
    st.step = key;
    st.pop = null;
    focusSlideFor(key);
    persist();
    render();
    R('guide')?.scrollTo({ top: 0 });
  }
  function stepNext(skip = false) {
    const list = guideSteps().map((x) => x.key);
    if (!skip && !st.done.includes(st.step)) st.done = [...st.done, st.step];
    const next = list[list.indexOf(st.step) + 1];
    if (next) gotoStep(next);
  }
  const gIn = (path, val, ph = '', type = 'text', extra = '') => `<input class="sg-input" data-g-field="${path}" type="${type}" value="${esc(val ?? '')}" placeholder="${esc(ph)}"${extra}>`;
  const need = (v) => (v === undefined || v === null || v === '' || v === 0 ? ' <em class="sg-need">не заполнено</em>' : '');
  const fmtArea = (a) => String(a).replace('.', ',');

  function guideBody(key) {
    const b = data.block ?? {};
    if (key === 'topic') {
      return `<p class="sg-g-lead">Выберите, о чём история. Слайды, тексты и порядок подберутся сами.</p>
        <div class="sg-g-topics">${Object.entries(TOPICS).map(([k, t]) => `<button type="button" class="sg-g-topic${k === st.style.topic ? ' is-on' : ''}" data-g-topic="${k}">
          <span class="sg-g-topic__icon">${icon(TOPIC_ICONS[k] ?? 'spark', 18)}</span><span><b>${esc(t.title)}</b><small>${esc(t.hint)}</small></span></button>`).join('')}</div>`;
    }
    if (key === 'style') {
      const list = [...PRESETS.filter((p) => p.template === 'Prostor'), ...PRESETS.filter((p) => p.template !== 'Prostor')];
      return `<p class="sg-g-lead">Все варианты — в цветах «Простора». Первый — фирменный, рекомендуем его.</p>
        <div class="sg-g-styles">${list.map((p, n) => {
          const sty = { ...st.style, template: p.template, theme: p.theme, color: p.color, font: p.font };
          const on = st.style.template === p.template && st.style.theme === p.theme && st.style.font === p.font && st.style.color === p.color;
          return `<button type="button" class="sg-g-style${on ? ' is-on' : ''}" data-g-style="${esc(p.id)}">${n === 0 ? '<em>Рекомендуем</em>' : ''}
            <div class="sg-thumb sg-thumb_lg"><div class="sg-thumb__inner">${renderSlide(st.story.slides[0], 0, { data, style: sty, exporting: true })}</div></div>
            <span>${esc(p.title.replace(/^.*· /, ''))}</span></button>`;
        }).join('')}</div>`;
    }
    if (key === 'object') {
      const apt = (b.apartments ?? []).map((a) => `${a.type} — ${Number(a.price).toLocaleString('ru-RU')}`).join('\n');
      return `<p class="sg-g-lead">Эти данные попадут на слайды автоматически. Заполните то, что знаете, — пустое просто не покажется.</p>
        ${field(`Название ЖК${need(b.name)}`, gIn('name', b.name, 'Например, ЖК Муза'))}
        <div class="sg-g-row">${field('Район', gIn('district', b.district, 'Аэропорт'))}${field('Адрес', gIn('address', b.address, 'ул. Красноармейская'))}</div>
        <div class="sg-g-row">${field('Метро', gIn('subway.name', b.subway?.name, 'Аэропорт'))}${field('Минут пешком', gIn('subway.time', b.subway?.time, '10', 'number', ' min="0"'))}</div>
        <div class="sg-g-row">${field(`Срок сдачи${need(b.deadline)}`, gIn('deadline', b.deadline, '4 кв. 2027'))}${field('Отделка', gIn('finishing', b.finishing, 'Без отделки'))}</div>
        ${field(`Цена от, ₽${need(b.price_from)}`, gIn('price_from', b.price_from, '18500000', 'number', ' min="0" step="10000"'))}
        ${st.style.topic === 'exclusive' ? field('Класс жилья', gIn('level_type', b.level_type, 'Бизнес')) : ''}
        ${field('Преимущества — по одному на строку', `<textarea class="sg-input" rows="4" data-g-field="advantages" placeholder="Двор без машин&#10;Подземный паркинг">${esc((b.advantages ?? []).join('\n'))}</textarea>`)}
        ${field('Квартиры и цены — «тип — цена», по одной на строку', `<textarea class="sg-input" rows="3" data-g-field="apartments" placeholder="1-к.кв — 18 500 000&#10;2-к.кв — 26 900 000">${esc(apt)}</textarea>`)}`;
    }
    if (key === 'photos') {
      const photos = b.photos ?? [];
      const own = !!st.custom.block.photos;
      // Какие фото уже стоят на открытом слайде — подсвечиваем
      const sl = curSlide();
      const used = new Set([...sl.modules.flatMap((m) => (m.type === 'image' ? [m.src] : m.type === 'gallery' ? m.srcs : [])),
        sl.background?.mode === 'photo' ? (sl.background.src || photos[(sl.background.photo ?? st.sel.slide) % Math.max(photos.length, 1)]) : null].filter(Boolean));
      const target = sl.modules.some((m) => m.type === 'image') ? 'в фото-блок' : sl.modules.some((m) => m.type === 'gallery') ? 'в галерею' : 'на фон';
      return `<p class="sg-g-lead">Загрузите рендеры и фото комплекса. <b>Нажмите на фото — оно встанет на слайд ${st.sel.slide + 1}</b> (${target}). Другой слайд выбирайте в ленте под превью.</p>
        <div class="sg-g-drop" data-g-drop="photos">${icon('image', 26)}<b>Перетащите фото сюда</b><span>или</span>
          <button type="button" class="sg-btn sg-btn_primary sg-btn_sm" data-g-upload="photos">Выбрать файлы</button><small>JPG или PNG, лучше от 2000 px по длинной стороне. Можно сразу несколько.</small></div>
        ${photos.length ? `<div class="sg-g-photos">${photos.map((p, i) => `<figure class="${i === 0 ? 'is-main' : ''}${used.has(p) ? ' is-used' : ''}">
            <button type="button" class="sg-g-photos__pick" data-g-photo-use="${i}" title="Поставить на слайд ${st.sel.slide + 1}"><img src="${imgSrc(p)}" alt="Фото ${i + 1}">${used.has(p) ? `<span class="sg-g-photos__on">${icon('check', 12)} На слайде</span>` : ''}</button>
            <figcaption>${i === 0 ? 'Главное фото' : `Фото ${i + 1}`}${i ? ` · <button type="button" class="sg-link" data-g-photo-main="${i}">сделать главным</button>` : ''}</figcaption>
            <div class="sg-g-photos__tools"><button type="button" data-g-photo-del="${i}" title="Убрать фото">${icon('x', 13)}</button></div>
            ${quality(p, 330, 204)}</figure>`).join('')}</div>` : ''}
        ${!own && photos.length ? '<p class="sg-note">Сейчас стоят фото из данных ЖК. Загрузите свои — они заменят эти.</p>' : ''}
        ${photos.length < 3 ? `<p class="sg-g-tip">${icon('spark', 14)} Для галереи нужно минимум 3 фото — сейчас ${photos.length}.</p>` : ''}`;
    }
    if (key === 'plans') {
      const plans = b.plans ?? [];
      const has = hasType('plan');
      return `<p class="sg-g-lead">Планировка повышает доверие и количество заявок. Если её нет — шаг можно пропустить.</p>
        ${has ? '' : `<button type="button" class="sg-btn sg-btn_primary" data-g-add-plan>${icon('plus', 16)} Добавить слайд с планировкой</button>`}
        ${plans.map((pl, i) => `<div class="sg-g-plan"><img src="${imgSrc(pl.src)}" alt="Планировка ${i + 1}">
          <div class="sg-g-plan__fields">
            <div class="sg-g-row">${field('Тип', `<input class="sg-input" data-g-plan="${i}.type" value="${esc(pl.type ?? '')}" placeholder="2-к.кв">`)}${field('Площадь, м²', `<input class="sg-input" type="number" step="0.1" min="0" data-g-plan="${i}.area" value="${esc(pl.area ?? '')}">`)}</div>
            <div class="sg-g-row">${field('Этаж', `<input class="sg-input" type="number" min="0" data-g-plan="${i}.floor" value="${esc(pl.floor ?? '')}">`)}${field('Цена, ₽', `<input class="sg-input" type="number" step="10000" min="0" data-g-plan="${i}.price" value="${esc(pl.price ?? '')}">`)}</div>
            <button type="button" class="sg-link" data-g-plan-del="${i}">Убрать планировку</button></div></div>`).join('')}
        <div class="sg-g-drop sg-g-drop_sm" data-g-drop="plan">${icon('plan', 22)}<span>Перетащите чертёж сюда или</span>
          <button type="button" class="sg-btn sg-btn_ghost sg-btn_sm" data-g-upload="plan">Загрузить планировку</button><small>Лучше SVG или PNG на белом фоне</small></div>
        ${has && plans.length > 1 ? '<p class="sg-note">На слайде показывается одна планировка — переключить можно кнопкой «Другая планировка» над ней.</p>' : ''}`;
    }
    if (key === 'terms') {
      const calcs = st.story.slides.flatMap((s, i) => s.modules.filter((m) => m.type === 'calc').map((m) => ({ m, i })));
      return `<p class="sg-g-lead">Укажите условия — платёж посчитается сам и появится на слайде.</p>
        ${calcs.map(({ m, i }) => {
          const n = (k, label, step, suf) => field(label, `<div class="sg-num"><input class="sg-input" type="number" min="0" step="${step}" data-g-calc="${m.id}.${k}" value="${m[k]}"><span>${suf}</span></div>`);
          const v = calcView(m);
          return `<div class="sg-g-card"><h4 class="sg-h">Слайд ${i + 1} · ${esc(moduleTitle(m))}</h4>
            ${n('price', 'Стоимость квартиры', 100000, '₽')}
            <div class="sg-g-row">${m.kind === 'mortgage' ? n('down', 'Взнос', 1, '%') + n('rate', 'Ставка', 0.1, '%') : m.kind === 'installment' ? n('down', 'Взнос', 1, '%') + n('months', 'Срок', 1, 'мес.') : n('discount', 'Скидка', 0.5, '%')}</div>
            ${m.kind === 'mortgage' ? n('years', 'Срок', 1, 'лет') : m.kind === 'installment' ? n('markup', 'Удорожание', 0.5, '%') : ''}
            <div class="sg-calc-result"><span>На слайде</span><b>${esc(v.value)}</b><em>${esc(v.caption)}</em></div></div>`;
        }).join('')}`;
    }
    if (key === 'texts') {
      const rows = [];
      st.story.slides.forEach((sl, i) => {
        if (sl.locked) return;
        sl.modules.forEach((m) => {
          const f = { title: ['text', 'Заголовок'], text: ['text', 'Текст'], button: ['text', 'Кнопка'], list: ['heading', 'Заголовок списка'], calc: ['heading', 'Заголовок'] }[m.type];
          if (!f || (m.type === 'list' && !m.heading)) return;
          rows.push(`<div class="sg-field"><span class="sg-field__label">Слайд ${i + 1} · ${f[1]}${m.bind?.[f[0]] && m.edited[f[0]] ? `<button type="button" class="sg-link" data-g-text-reset="${sl.id}.${m.id}.${f[0]}">вернуть</button>` : ''}</span>
            <textarea class="sg-input" rows="${m.type === 'text' ? 3 : m.type === 'button' ? 1 : 2}" data-g-text="${sl.id}.${m.id}.${f[0]}">${esc(m[f[0]])}</textarea></div>`);
        });
      });
      return `<p class="sg-g-lead">Тексты уже написаны. Выберите тон или поправьте любую строку.</p>
        ${field('Тон', seg('data-tone', st.style.tone, Object.entries(TONES)))}
        <button type="button" class="sg-btn sg-btn_ghost sg-btn_sm" data-act="variant">${icon('spark', 14)} Другой вариант текстов</button>
        <p class="sg-note" style="margin-top:12px">Слово в &lt;i&gt;…&lt;/i&gt; выделяется цветом, например: Старт &lt;i&gt;продаж&lt;/i&gt;</p>
        ${rows.join('')}`;
    }
    if (key === 'look') {
      const modes = st.story.slides.map((x) => (x.background?.mode === 'solid' ? x.background.color : x.background?.mode ?? 'auto'));
      const all = modes.every((x) => x === modes[0]) ? modes[0] : null;
      const photos = b.photos ?? [];
      const tile = (k, pv, label) => `<button type="button" class="sg-tile${all === k ? ' is-on' : ''}" data-g-bg="${k}"><span class="sg-tile__pv" style="${pv}"></span><span>${label}</span></button>`;
      return `<p class="sg-g-lead">Фон применится ко всем слайдам. Отдельный слайд можно поменять кнопкой «Фон» под ним.</p>
        ${field('Светлое или тёмное', seg('data-theme', st.style.theme, [['light', 'Светлое'], ['dark', 'Тёмное']]))}
        <div class="sg-tiles">
          ${tile('auto', backgroundStyle(tplOf(st.style.template), st.style.theme, st.style.color, 0, photos[0]), 'Фирменный')}
          ${photos.length ? tile('photo', `background:url('${cssUrl(photos[0])}') center/cover`, 'Фото ЖК') : ''}
          ${tile('primary', `background:${SOLIDS.primary}`, 'Синий')}
          ${tile('accent', `background:${SOLIDS.accent}`, 'Оранжевый')}
          ${tile('dark', `background:${SOLIDS.dark}`, 'Тёмный')}
          ${tile('light', `background:${SOLIDS.light}`, 'Светлый')}
        </div>
        ${all === 'photo' ? '<p class="sg-note" style="margin-top:10px">На каждом слайде — своё фото ЖК, с затемнением для читаемости текста.</p>' : ''}`;
    }
    // finish
    const live = st.story.slides.filter((x) => !x.off).length;
    return `<p class="sg-g-lead">Проверяем историю перед публикацией.</p>
      <div class="sg-g-audit" data-g-audit><span class="sg-spinner"></span> Проверяем слайды…</div>
      <div class="sg-g-final">
        <button type="button" class="sg-btn sg-btn_ghost" data-act="preview">${icon('eye', 16)} Посмотреть как в соцсетях</button>
        <button type="button" class="sg-btn sg-btn_primary sg-btn_lg sg-btn_cta" data-act="export-all">${icon('download', 18)} Скачать ${live} ${plural(live, 'слайд', 'слайда', 'слайдов')}</button>
        <p class="sg-note">Full HD 1080×1920 · ${(EXPORT_FORMATS[st.style.format] ?? EXPORT_FORMATS.png).label}. Нужен отдельный слайд — выберите его в окне скачивания.</p>
      </div>`;
  }

  function renderGuide() {
    const list = guideSteps();
    if (!list.some((x) => x.key === st.step)) st.step = list[0].key;
    const idx = list.findIndex((x) => x.key === st.step);
    R('guide').innerHTML = `
      <div class="sg-g-head"><span>Шаг ${idx + 1} из ${list.length}</span><div class="sg-g-progress"><i style="width:${Math.round(((idx + 1) / list.length) * 100)}%"></i></div></div>
      <ol class="sg-g-steps">${list.map((x, n) => {
        const on = x.key === st.step;
        const done = st.done.includes(x.key);
        return `<li class="sg-g-step${on ? ' is-on' : ''}${done ? ' is-done' : ''}">
          <button type="button" class="sg-g-step__head" data-g-step="${x.key}" aria-expanded="${on}">
            <span class="sg-g-step__num">${done && !on ? icon('check', 13) : n + 1}</span>
            <span class="sg-g-step__title"><b>${esc(x.title)}</b><small>${esc(x.hint)}</small></span></button>
          ${on ? `<div class="sg-g-step__body">${guideBody(x.key)}
            <div class="sg-g-nav">${n ? '<button type="button" class="sg-btn sg-btn_ghost sg-btn_sm" data-g-prev>Назад</button>' : '<span></span>'}
              ${x.key === 'plans' && !hasType('plan') ? '<button type="button" class="sg-link" data-g-skip>Пропустить</button>' : ''}
              ${n < list.length - 1 ? `<button type="button" class="sg-btn sg-btn_primary" data-g-next>Далее: ${esc(list[n + 1].title)} →</button>` : ''}</div></div>` : ''}
        </li>`;
      }).join('')}</ol>`;
    if (st.step === 'finish') fillGuideAudit();
  }
  async function fillGuideAudit() {
    const issues = await runAudit(st.story, st.style);
    st.issues = issues;
    st.auditCount = issues.length;
    const box = R('guide').querySelector('[data-g-audit]');
    if (!box) return;
    const ac = R('audit-count');
    ac.hidden = !issues.length;
    ac.textContent = issues.length;
    box.className = `sg-g-audit ${issues.length ? 'is-warn' : 'is-good'}`;
    box.innerHTML = issues.length
      ? `<b>${icon('spark', 15)} Замечаний: ${issues.length}</b><ul>${issues.map((it, n) => `<li><span>Слайд ${it.slide + 1} · ${esc(it.text)}</span>
          <button type="button" class="sg-link" data-g-fix="${n}">${esc(it.label)}</button></li>`).join('')}</ul>
        ${issues.some((x) => !x.editOnly) ? '<button type="button" class="sg-btn sg-btn_primary sg-btn_sm" data-g-fix-all>Исправить всё автоматически</button>' : ''}`
      : `<b>${icon('check', 15)} Всё в порядке</b><span>Всё помещается, фото чёткие, есть призыв к действию.</span>`;
  }

  // Изменение данных ЖК из шагов: пишем в st.custom и пересобираем привязанные поля слайдов.
  function setCustom(key, value) {
    commit(() => { st.custom.block = { ...st.custom.block, [key]: value }; applyCustom(); }, { rebind: true });
  }
  function readField(path, raw) {
    const b = data.block ?? {};
    if (path.startsWith('subway.')) {
      const k = path.slice(7);
      return ['subway', { name: '', time: 0, ...b.subway, [k]: k === 'time' ? Math.max(0, +raw || 0) : raw.trim() }];
    }
    if (path === 'price_from') return [path, Math.max(0, +raw || 0)];
    if (path === 'advantages') return [path, raw.split('\n').map((x) => x.trim()).filter(Boolean)];
    if (path === 'apartments') {
      const { ok, bad } = parseApartments(raw);
      if (bad.length) toast(`Не понял строку: «${bad[0]}». Пишите так: 2-к.кв — 26 900 000`);
      return [path, ok];
    }
    return [path, raw.trim()];
  }
  async function addPhotos(files) {
    const list = [...files].filter((f) => f.type.startsWith('image/'));
    if (!list.length) return toast('Это не изображения');
    setBusy(true);
    try {
      const urls = [];
      for (const f of list) urls.push(await fileToAsset(f, BG_MAX));
      const cur = st.custom.block.photos ?? [];
      setCustom('photos', [...cur, ...urls]);
      toast(`Добавлено фото: ${urls.length}`);
    } catch (e) { toast(e.message); } finally { setBusy(false); }
  }
  async function addPlans(files) {
    const list = [...files].filter((f) => f.type.startsWith('image/'));
    if (!list.length) return toast('Это не изображения');
    const urls = [];
    for (const f of list) urls.push(await fileToAsset(f, IMG_MAX));
    const cur = st.custom.block.plans ?? clone(data.block?.plans ?? []);
    setCustom('plans', [...cur, ...urls.map((src) => ({ type: '', area: 0, floor: 0, price: 0, src }))]);
    if (!hasType('plan')) commit(() => { insertPlanSlide(); }, { rebind: true });
    toast('Планировка добавлена — заполните тип, площадь и цену');
  }
  function insertPlanSlide() {
    const outro = st.story.slides.findIndex((x) => x.name === 'outro');
    const at = outro < 0 ? st.story.slides.length : outro;
    st.story.slides.splice(at, 0, LAYOUTS.plan_slide());
    st.sel = { slide: at, module: null };
  }

  // Просмотр «как в соцсетях»
  function openPreview() {
    const sl = st.story.slides.filter((x) => !x.off);
    let i = 0;
    let timer;
    const dlg = document.createElement('div');
    dlg.className = 'sg-palette sg-preview';
    const draw = () => {
      clearTimeout(timer);
      dlg.innerHTML = `<div class="sg-preview__box"><button class="sg-icon-btn sg-preview__close" data-close title="Закрыть">${icon('x')}</button>
        <div class="sg-player"><div class="sg-player__bars">${sl.map((_, n) => `<i class="${n < i ? 'is-done' : n === i ? 'is-on' : ''}"></i>`).join('')}</div>
          <div class="sg-player__slide">${renderSlide(sl[i], st.story.slides.indexOf(sl[i]), ctx(true))}</div>
          <button type="button" class="sg-player__nav is-prev" data-prev aria-label="Назад"></button><button type="button" class="sg-player__nav is-next" data-next aria-label="Дальше"></button></div>
        <p>Нажмите справа — дальше, слева — назад</p></div>`;
      timer = setTimeout(() => { i = (i + 1) % sl.length; draw(); }, 4500);
    };
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg || e.target.closest('[data-close]')) { clearTimeout(timer); return dlg.remove(); }
      if (e.target.closest('[data-next]')) { i = (i + 1) % sl.length; draw(); }
      if (e.target.closest('[data-prev]')) { i = (i - 1 + sl.length) % sl.length; draw(); }
    });
    root.append(dlg);
    draw();
  }

  /* ------------------------------ Проверка истории — в story-audit.js ------------------------------ */
  const runAudit = (story, style) => auditStory(story, style, { data, naturalSize });

  async function openAudit() {
    const dlg = document.createElement('div');
    dlg.className = 'sg-palette sg-audit';
    root.append(dlg);
    const draw = async () => {
      dlg.innerHTML = `<div class="sg-palette__box sg-audit__box"><div class="sg-results__head"><b>Проверка истории</b><button class="sg-icon-btn" data-close title="Закрыть">${icon('x')}</button></div><p class="sg-note">Проверяем слайды…</p></div>`;
      const issues = await runAudit(st.story, st.style);
      st.auditCount = issues.length;
      render();
      if (!dlg.isConnected) return;
      dlg.querySelector('.sg-audit__box').innerHTML = `<div class="sg-results__head"><b>Проверка истории</b><button class="sg-icon-btn" data-close title="Закрыть">${icon('x')}</button></div>
        ${issues.length ? `<p class="sg-note">Найдено замечаний: ${issues.length}. Нажмите «Исправить» — редактор сделает это сам.</p>
          <ul class="sg-audit__list">${issues.map((it, n) => `<li class="is-${it.level}"><span class="sg-audit__dot"></span>
            <span class="sg-audit__text"><b>Слайд ${it.slide + 1}</b> · ${esc(it.text)}</span>
            <button type="button" class="sg-btn sg-btn_sm ${it.editOnly ? 'sg-btn_ghost' : 'sg-btn_primary'}" data-fix="${n}">${esc(it.label)}</button></li>`).join('')}</ul>
          ${issues.some((x) => !x.editOnly) ? '<button type="button" class="sg-btn sg-btn_primary" data-fix-all>Исправить всё автоматически</button>' : ''}`
        : `<div class="sg-empty-state">${icon('check', 32)}<p><b>Всё в порядке</b><br>История готова к публикации.</p><button type="button" class="sg-btn sg-btn_primary" data-close-export>${icon('download', 16)} Скачать</button></div>`}`;
      dlg.issues = issues;
    };
    dlg.addEventListener('click', async (e) => {
      const t = e.target;
      if (t === dlg || t.closest('[data-close]')) return dlg.remove();
      if (t.closest('[data-close-export]')) { dlg.remove(); return openExport(); }
      const f = t.closest('[data-fix]');
      if (f) {
        const it = dlg.issues[+f.dataset.fix];
        if (it.editOnly) {
          dlg.remove();
          st.sel = { slide: it.slide, module: it.mid ?? null };
          render();
          if (it.label === 'Заменить фото') return pickFile({ m: curModule(), path: curModule()?.type === 'gallery' ? 'srcs.0' : 'src' });
          const ed = R('canvas').querySelector(`[data-mid="${it.mid}"] [data-edit]`);
          if (ed) startEdit(ed);
          return;
        }
        commit(() => it.fix(st.story), { rebind: true });
        return draw();
      }
      if (t.closest('[data-fix-all]')) {
        commit(() => dlg.issues.filter((x) => !x.editOnly).forEach((x) => x.fix(st.story)), { rebind: true });
        toast('Исправления применены', { undo: true });
        return draw();
      }
    });
    draw();
  }

  /* ------------------------------ Выбор слайдов для выгрузки ------------------------------ */
  function openExport() {
    const pick = new Set(st.story.slides.map((_, i) => i)); // по умолчанию выбраны все слайды
    const dlg = document.createElement('div');
    dlg.className = 'sg-palette sg-export';
    let draw = () => {
      const fmt = EXPORT_FORMATS[st.style.format] ?? EXPORT_FORMATS.png;
      dlg.innerHTML = `<div class="sg-palette__box sg-export__box" role="dialog" aria-label="Выгрузка слайдов">
        <div class="sg-results__head"><b>Какие слайды выгрузить</b><button class="sg-icon-btn" data-close title="Закрыть">${icon('x')}</button></div>
        <div class="sg-export__audit" data-export-audit><span class="sg-spinner"></span> Проверяем историю…</div>
        <div class="sg-export__bar">
          <button type="button" class="sg-link" data-pick-all>Выбрать все</button>
          <button type="button" class="sg-link" data-pick-story>Только «в истории»</button>
          <button type="button" class="sg-link" data-pick-none>Снять выбор</button>
        </div>
        <div class="sg-export__grid">${st.story.slides.map((s, i) => `
          <button type="button" class="sg-export__item${pick.has(i) ? ' is-on' : ''}${s.off ? ' is-off' : ''}" data-export-pick="${i}" aria-pressed="${pick.has(i)}">
            <span class="sg-export__check">${icon('check', 14)}</span>
            <div class="sg-thumb sg-thumb_lg"><div class="sg-thumb__inner">${renderSlide(s, i, ctx(true))}</div></div>
            <span class="sg-export__name">${i + 1}. ${esc(LAYOUT_TITLES[s.name] ?? 'Слайд')}${s.off ? ' · не в истории' : ''}</span>
          </button>`).join('')}</div>
        <div class="sg-export__foot"><span>Full HD 1080×1920 · ${fmt.label}</span>
          <button type="button" class="sg-btn sg-btn_primary" data-export-go ${pick.size ? '' : 'disabled'}>${icon('download', 16)} Скачать ${pick.size} ${plural(pick.size, 'слайд', 'слайда', 'слайдов')}</button></div></div>`;
    };
    draw();
    root.append(dlg);
    let auditHtml = null;
    const showAudit = () => { const a = dlg.querySelector('[data-export-audit]'); if (a && auditHtml) { a.outerHTML = auditHtml; } };
    runAudit(st.story, st.style).then((issues) => {
      st.auditCount = issues.length;
      R('audit-count').hidden = !issues.length;
      R('audit-count').textContent = issues.length;
      auditHtml = issues.length
        ? `<div class="sg-export__audit is-warn">${icon('spark', 16)} <span>Перед выгрузкой стоит поправить: ${issues.length} ${plural(issues.length, 'замечание', 'замечания', 'замечаний')}</span><button type="button" class="sg-link" data-export-fix>Посмотреть и исправить</button></div>`
        : `<div class="sg-export__audit is-good">${icon('check', 16)} <span>Проверка пройдена — можно публиковать</span></div>`;
      showAudit();
    });
    const redraw = draw;
    draw = () => { redraw(); showAudit(); };
    dlg.addEventListener('click', (e) => {
      const t = e.target;
      if (t === dlg || t.closest('[data-close]')) return dlg.remove();
      if (t.closest('[data-export-fix]')) { dlg.remove(); return openAudit(); }
      const it = t.closest('[data-export-pick]');
      if (it) { const i = +it.dataset.exportPick; pick.has(i) ? pick.delete(i) : pick.add(i); return draw(); }
      if (t.closest('[data-pick-all]')) { st.story.slides.forEach((_, i) => pick.add(i)); return draw(); }
      if (t.closest('[data-pick-none]')) { pick.clear(); return draw(); }
      if (t.closest('[data-pick-story]')) { pick.clear(); st.story.slides.forEach((s, i) => !s.off && pick.add(i)); return draw(); }
      if (t.closest('[data-export-go]')) { dlg.remove(); exportSlides([...pick].sort((a, b) => a - b)); }
    });
  }

  /* ------------------------------ Палитра команд ------------------------------ */
  function commands() {
    return [
      ...Object.entries(TOPICS).map(([k, t]) => ({ label: `История: ${t.title}`, run: () => setStyle({ topic: k }) })),
      ...Object.entries(TONES).map(([k, l]) => ({ label: `Тон: ${l}`, run: () => setStyle({ tone: k }) })),
      ...TEMPLATES.map((t) => ({ label: `Шаблон: ${t.title}`, run: () => setStyle({ template: t.name }) })),
      { label: 'Тема: тёмная', run: () => setStyle({ theme: 'dark' }) }, { label: 'Тема: светлая', run: () => setStyle({ theme: 'light' }) },
      ...Object.entries(MODULE_TYPES).map(([k, t]) => ({ label: `Добавить блок: ${t.label}`, run: () => addModule(k, { smart: true }) })),
      ...Object.entries(LAYOUT_TITLES).map(([k, l]) => ({ label: `Добавить слайд: ${l}`, run: () => addSlide(k) })),
      ...[...st.userPresets, ...PRESETS].map((p) => ({ label: `Применить шаблон: ${p.title}`, run: () => applyPreset(p) })),
      { label: 'Другой вариант текстов', run: () => setStyle({ variant: st.style.variant + 1 }) },
      { label: 'Сохранить как шаблон', run: () => savePreset() },
      { label: 'Скачать слайды…', run: openExport },
      { label: 'Сбросить историю к исходной', run: () => { commit(() => { st.story = buildStory(data, st.style); st.sel = { slide: 0, module: null }; }); toast('История сброшена', { undo: true }); } },
    ];
  }
  function openPalette() {
    const dlg = document.createElement('div');
    dlg.className = 'sg-palette';
    dlg.innerHTML = `<div class="sg-palette__box" role="dialog" aria-label="Команды">
      <div class="sg-palette__search">${icon('search', 18)}<input placeholder="Найти команду или описать изменение…"></div>
      <ul class="sg-palette__list"></ul><div class="sg-palette__foot">↑↓ выбрать · Enter применить · Esc закрыть</div></div>`;
    root.append(dlg);
    const input = dlg.querySelector('input');
    const ul = dlg.querySelector('ul');
    let items = [];
    let active = 0;
    const draw = () => {
      const q = input.value.trim().toLowerCase();
      items = commands().filter((c) => c.label.toLowerCase().includes(q)).slice(0, 12);
      if (q && !items.length && options.ai) items = [{ label: `✦ Применить: «${input.value}»`, run: () => runPrompt(input.value) }];
      active = Math.min(active, items.length - 1);
      ul.innerHTML = items.map((c, i) => `<li data-i="${i}" class="${i === active ? 'is-active' : ''}">${esc(c.label)}</li>`).join('');
    };
    const close = () => dlg.remove();
    const run = (i) => { const c = items[i]; close(); c?.run(); };
    input.addEventListener('input', () => { active = 0; draw(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { active = (active + 1) % items.length; draw(); e.preventDefault(); }
      if (e.key === 'ArrowUp') { active = (active - 1 + items.length) % items.length; draw(); e.preventDefault(); }
      if (e.key === 'Enter') run(active);
      if (e.key === 'Escape') close();
    });
    ul.addEventListener('click', (e) => { const li = e.target.closest('li'); if (li) run(+li.dataset.i); });
    dlg.addEventListener('mousedown', (e) => { if (e.target === dlg) close(); });
    draw();
    input.focus();
  }

  /* ------------------------------ События ------------------------------ */
  let pendingUpload = null;
  const fileInput = R('file');
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files[0];
    fileInput.value = '';
    if (!f || !pendingUpload) return;
    const job = pendingUpload;
    pendingUpload = null;
    if (job?.calc) { try { setCalc({ [job.calc]: await fileToAsset(f, job.calc === 'agentPhoto' ? 600 : BG_MAX) }); } catch (e) { toast(e.message); } return; }
    if (job === 'bg') putBg(f);
    else putImage(job.m, job.path, f);
  });
  const pickFile = (job) => { pendingUpload = job; fileInput.click(); };
  const filesInput = R('files');
  let pendingMulti = null;
  filesInput.addEventListener('change', () => {
    const files = [...filesInput.files];
    filesInput.value = '';
    if (!files.length) return;
    if (pendingMulti === 'photos') addPhotos(files);
    if (pendingMulti === 'plan') addPlans(files);
  });
  const pickFiles = (job) => { pendingMulti = job; filesInput.click(); };

  root.addEventListener('click', (e) => {
    const t = e.target;
    const q = (s) => t.closest(s);
    let el;
    if (q('.sg-wizard, .sg-audit, .sg-export, .sg-results')) return; // у окон свои обработчики
    // Клик мимо всплывающей панели фона/блоков закрывает её
    if (st.pop && !q('.sg-pop') && !q('[data-act="pop-bg"],[data-act="pop-add"]')) { st.pop = null; if (!q('[data-act],[data-mid],[data-slide]')) return renderCanvas(); }
    // ---- шаги ----
    if ((el = q('[data-g-step]'))) return gotoStep(el.dataset.gStep);
    if (q('[data-g-next]')) return stepNext();
    if (q('[data-g-skip]')) return stepNext(true);
    if (q('[data-g-prev]')) { const l = guideSteps().map((x) => x.key); return gotoStep(l[Math.max(0, l.indexOf(st.step) - 1)]); }
    // Тема только пересобирает историю и показывает её; на следующий шаг ведёт кнопка «Далее».
    if ((el = q('[data-g-topic]'))) { if (el.dataset.gTopic !== st.style.topic) setStyle({ topic: el.dataset.gTopic }); return; }
    if ((el = q('[data-g-style]'))) { const p = PRESETS.find((x) => x.id === el.dataset.gStyle); setStyle({ template: p.template, theme: p.theme, color: p.color, font: p.font }); return; }
    if ((el = q('[data-g-upload]'))) return pickFiles(el.dataset.gUpload);
    if ((el = q('[data-g-photo-use]'))) {
      const i = +el.dataset.gPhotoUse;
      const src = data.block.photos[i];
      const s = curSlide();
      if (s.locked) return toast('Слайд закреплён — снимите замок, чтобы менять фото');
      const img = s.modules.find((m) => m.type === 'image');
      const gal = s.modules.find((m) => m.type === 'gallery');
      if (img) { setModuleField(img, 'src', src); return toast(`Фото ${i + 1} поставлено на слайд ${st.sel.slide + 1}`, { undo: true }); }
      if (gal) {
        // по очереди заполняем ячейки галереи: сначала пустые, потом по кругу
        st.galNext = gal.srcs.includes('') ? gal.srcs.indexOf('') : ((st.galNext ?? -1) + 1) % gal.srcs.length;
        setModuleField(gal, `srcs.${st.galNext}`, src);
        return toast(`Фото ${i + 1} поставлено в галерею, ячейка ${st.galNext + 1}`, { undo: true });
      }
      setBg({ mode: 'photo', src: '', photo: i });
      return toast(`Фото ${i + 1} стало фоном слайда ${st.sel.slide + 1}`, { undo: true });
    }
    if ((el = q('[data-g-photo-main]'))) { const ph = clone(data.block.photos); ph.unshift(...ph.splice(+el.dataset.gPhotoMain, 1)); return setCustom('photos', ph); }
    if ((el = q('[data-g-photo-del]'))) { const ph = clone(data.block.photos); ph.splice(+el.dataset.gPhotoDel, 1); return setCustom('photos', ph); }
    if (q('[data-g-add-plan]')) { commit(() => insertPlanSlide(), { rebind: true }); return toast('Слайд с планировкой добавлен перед призывом'); }
    if ((el = q('[data-g-plan-del]'))) { const pl = clone(data.block.plans ?? []); pl.splice(+el.dataset.gPlanDel, 1); return setCustom('plans', pl); }
    if ((el = q('[data-g-bg]'))) {
      const k = el.dataset.gBg;
      commit(() => st.story.slides.forEach((x, i) => { if (x.locked) return; x.background = k === 'auto' ? { mode: 'auto' } : k === 'photo' ? { mode: 'photo', photo: i, dim: 35 } : { mode: 'solid', color: k }; }));
      return toast('Фон применён ко всем слайдам', { undo: true });
    }
    if ((el = q('[data-g-text-reset]'))) { const [sid, mid, f] = el.dataset.gTextReset.split('.'); return resetField(st.story.slides.find((x) => x.id === sid).modules.find((x) => x.id === mid), f); }
    if ((el = q('[data-g-fix]'))) {
      const it = st.issues?.[+el.dataset.gFix];
      if (!it) return;
      if (it.editOnly) { st.done = st.done.filter((x) => x !== 'texts'); return gotoStep(it.label === 'Заменить фото' ? 'photos' : 'texts'); }
      commit(() => it.fix(st.story), { rebind: true });
      return toast('Исправлено', { undo: true });
    }
    if (q('[data-g-fix-all]')) { commit(() => (st.issues ?? []).filter((x) => !x.editOnly).forEach((x) => x.fix(st.story)), { rebind: true }); return toast('Исправления применены', { undo: true }); }
    // ---- вкладка «Калькулятор» ----
    if ((el = q('[data-view]'))) { st.view = el.dataset.view; return render(); }
    if ((el = q('[data-c-kind]'))) return setCalc({ kind: el.dataset.cKind });
    if ((el = q('[data-c-theme]'))) return setCalc({ theme: el.dataset.cTheme });
    if ((el = q('[data-c-bg]'))) return setCalc({ bg: el.dataset.cBg });
    if ((el = q('[data-c-photo]'))) return setCalc({ photo: +el.dataset.cPhoto, src: '' });
    if ((el = q('[data-c-plan]'))) return setCalc({ plan: +el.dataset.cPlan, planSrc: '' });
    if ((el = q('[data-c-media]'))) return setCalc({ media: el.dataset.cMedia });
    if ((el = q('[data-c-toggle]'))) return setCalc({ [el.dataset.cToggle]: !calcState()[el.dataset.cToggle] });
    if ((el = q('[data-c-clear]'))) return setCalc({ [el.dataset.cClear]: '' });
    if ((el = q('[data-c-upload]'))) return pickFile({ calc: el.dataset.cUpload });
    if ((el = q('[data-mode]'))) { st.mode = el.dataset.mode; lsSet('sg-mode', st.mode); st.pop = null; if (st.mode === 'simple') focusSlideFor(st.step); return render(); }
    if ((el = q('[data-slide-dup]'))) { st.sel = { slide: +el.dataset.slideDup, module: null }; return dupSlide(); }
    if ((el = q('[data-slide-del]'))) { st.sel = { slide: +el.dataset.slideDel, module: null }; return delSlide(); }
    if ((el = q('[data-bg-solid]'))) return setBg({ mode: 'solid', color: el.dataset.bgSolid });
    if ((el = q('[data-toggle-off]'))) {
      const s = st.story.slides[+el.dataset.toggleOff];
      if (!s.off && st.story.slides.filter((x) => !x.off).length < 2) return toast('В истории должен остаться хотя бы один слайд');
      return commit(() => { s.off = !s.off; });
    }
    if ((el = q('[data-toggle-lock]'))) {
      const s = st.story.slides[+el.dataset.toggleLock];
      commit(() => { s.locked = !s.locked; if (s.locked && st.sel.slide === +el.dataset.toggleLock) { st.sel.module = null; if (st.right === 'module') st.right = 'slide'; } }, { rebind: true });
      return toast(s.locked ? 'Слайд закреплён: изменения запрещены' : 'Слайд снова можно редактировать');
    }
    if ((el = q('[data-export-pick]'))) return;
    if ((el = q('[data-left]'))) { st.left = el.dataset.left; return renderLeft(); }
    if ((el = q('[data-right]'))) { st.right = el.dataset.right; renderRight(); return checkQuality(); }
    if ((el = q('[data-right-go]'))) { st.right = el.dataset.rightGo; renderRight(); return checkQuality(); }
    if ((el = q('[data-slide]')) && !q('.sg-canvas')) { st.sel = { slide: +el.dataset.slide, module: null }; if (st.right === 'module') st.right = 'slide'; return render(); }
    if ((el = q('[data-add-slide]'))) { st.addMenu = false; return addSlide(el.dataset.addSlide); }
    if ((el = q('[data-preset]'))) return applyPreset((el.dataset.user ? st.userPresets : PRESETS).find((p) => p.id === el.dataset.preset));
    if ((el = q('[data-add-module]'))) { const fromPop = !!q('.sg-pop'); st.pop = null; return addModule(el.dataset.addModule, { smart: fromPop }); }
    if ((el = q('[data-pick]'))) { st.sel.module = el.dataset.pick; st.right = 'module'; return render(); }
    if ((el = q('[data-prompt]'))) return runPrompt(el.dataset.prompt);
    if ((el = q('[data-tone]'))) return setStyle({ tone: el.dataset.tone });
    if ((el = q('[data-theme]'))) return setStyle({ theme: el.dataset.theme });
    if ((el = q('[data-tpl]'))) return setStyle({ template: el.dataset.tpl });
    if ((el = q('[data-color]'))) return setStyle({ color: el.dataset.color });
    if ((el = q('[data-slide-header]'))) return commit(() => { curSlide().header = el.dataset.slideHeader; });
    if ((el = q('[data-slide-align]'))) return commit(() => { curSlide().align = el.dataset.slideAlign; });
    if ((el = q('[data-plan-pick]'))) {
      const m = curModule();
      return commit(() => { m.planIndex = +el.dataset.planPick; Object.keys(m.bind ?? {}).forEach((k) => delete m.edited[k]); }, { rebind: true });
    }
    if ((el = q('[data-format]'))) return commit(() => { st.style.format = el.dataset.format; });
    if ((el = q('[data-mmeta]'))) return commit(() => { curModule().meta = el.dataset.mmeta === '1'; });
    if ((el = q('[data-bg-mode]'))) return setBg({ mode: el.dataset.bgMode });
    if ((el = q('[data-bg-variant]'))) return setBg({ variant: +el.dataset.bgVariant });
    if ((el = q('[data-bg-color]'))) return setBg({ color: el.dataset.bgColor });
    if ((el = q('[data-bg-photo]'))) return setBg({ mode: 'photo', src: '', photo: +el.dataset.bgPhoto });
    if ((el = q('[data-bg-upload]'))) return pickFile('bg');
    if ((el = q('[data-msize]'))) return commit(() => { curModule().size = el.dataset.msize; });
    if ((el = q('[data-reset]'))) return resetField(curModule(), el.dataset.reset);
    if ((el = q('[data-upload]'))) return pickFile({ m: curModule(), path: el.dataset.upload });
    if ((el = q('.sg-canvas [data-drop]')) && !el.querySelector('img')) {
      const m = curSlide().modules.find((x) => x.id === el.closest('[data-mid]').dataset.mid);
      st.sel.module = m.id;
      return pickFile({ m, path: el.dataset.drop });
    }
    if (q('.sg-canvas [data-mid]') && curSlide().locked) return toast('Слайд закреплён. Снимите замок в списке слайдов, чтобы редактировать');
    if ((el = q('.sg-canvas [data-mid]'))) {
      if (q('[contenteditable="true"]')) return;
      // Первый клик выбирает модуль, второй клик по тексту — редактирует (работает и на тачскрине, где нет dblclick).
      if (st.sel.module === el.dataset.mid) { const ed = q('[data-edit]') ?? el.querySelector('[data-edit]'); if (ed) startEdit(ed); return; }
      st.sel.module = el.dataset.mid;
      st.right = 'module';
      render();
      if (!st.hinted) { st.hinted = true; toast('Блок выбран. Нажмите на текст ещё раз, чтобы изменить его, или используйте кнопки над блоком'); }
      return;
    }
    if (q('.sg-canvas') && !q('[data-act]')) { st.sel.module = null; st.right = st.right === 'module' ? 'slide' : st.right; return render(); }
    const act = q('[data-act]')?.dataset.act;
    const A = {
      'calc-export': exportCalc, metrics: openMetrics,
      'bg-all': () => {
        const bgd = clone(curSlide().background ?? { mode: 'auto' });
        commit(() => st.story.slides.forEach((s) => { s.background = clone(bgd); }));
        toast('Фон применён ко всем слайдам', { undo: true });
      },
      audit: openAudit, preview: openPreview,
      'new-story': () => {
        commit(() => { st.story = buildStory(data, st.style); st.done = []; st.sel = { slide: 0, module: null }; });
        st.mode = 'simple'; lsSet('sg-mode', st.mode); gotoStep('topic');
        toast('Новая история: пройдите шаги слева', { undo: true });
      },
      'pop-bg': () => { st.pop = st.pop === 'bg' ? null : 'bg'; st.sel.module = null; renderCanvas(); },
      'pop-add': () => { st.pop = st.pop === 'add' ? null : 'add'; renderCanvas(); },
      'pop-close': () => { st.pop = null; renderCanvas(); },
      'm-edit': () => { const ed = R('canvas').querySelector(`[data-mid="${st.sel.module}"] [data-edit]`); if (ed) startEdit(ed); },
      'm-photo': () => { const m = curModule(); if (m) pickFile({ m, path: q('[data-path]')?.dataset.path ?? 'src' }); },
      'm-photo-reset': () => resetField(curModule(), 'src'),
      'm-plan-next': () => { const m = curModule(); const n = (data.block?.plans ?? []).length; commit(() => { m.planIndex = ((m.planIndex ?? 0) + 1) % n; Object.keys(m.bind ?? {}).forEach((k) => delete m.edited[k]); }, { rebind: true }); },
      'm-more': () => { st.mode = 'pro'; lsSet('sg-mode', st.mode); st.right = 'module'; render(); },
      undo, redo, palette: openPalette, 'add-menu': () => { st.addMenu = !st.addMenu; renderLeft(); },
      'export-all': openExport, 'export-one': () => exportSlides([st.sel.slide]),
      prev: () => { st.sel = { slide: st.sel.slide - 1, module: null }; render(); }, next: () => { st.sel = { slide: st.sel.slide + 1, module: null }; render(); },
      'm-up': () => moveModule(-1), 'm-down': () => moveModule(1), 'm-dup': dupModule, 'm-del': delModule,
      's-dup': dupSlide, 's-del': delSlide, variant: () => setStyle({ variant: st.style.variant + 1 }),
    };
    A[act]?.();
  });

  root.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.c) { const k = t.dataset.c; return setCalc({ [k]: t.type === 'number' ? clampCalc(k, t.value) : t.value }); }
    if (t.dataset.gField) { const [k, v] = readField(t.dataset.gField, t.value); return setCustom(k, v); }
    if (t.dataset.gPlan) {
      const [i, f] = t.dataset.gPlan.split('.');
      const pl = clone(data.block.plans ?? []);
      pl[+i][f] = f === 'type' ? t.value.trim() : Math.max(0, +t.value || 0);
      return setCustom('plans', pl);
    }
    if (t.dataset.gCalc) {
      const [mid, f] = t.dataset.gCalc.split('.');
      const m = st.story.slides.flatMap((x) => x.modules).find((x) => x.id === mid);
      return setModuleField(m, f, clampCalc(f, t.value));
    }
    if (t.dataset.gText) {
      const [sid, mid, f] = t.dataset.gText.split('.');
      const m = st.story.slides.find((x) => x.id === sid).modules.find((x) => x.id === mid);
      return setModuleField(m, f, m.type === 'title' || f === 'heading' ? onlyItalic(t.value).trim() : t.value.trim());
    }
    if (t.dataset.style) return setStyle({ [t.dataset.style]: t.value });
    if (t.dataset.mfield) {
      const m = curModule();
      let v = t.value;
      if (t.dataset.num !== undefined) v = m.type === 'calc' ? clampCalc(t.dataset.mfield, v) : Math.max(0, Number(v) || 0);
      if (t.dataset.lines !== undefined) v = v.split('\n').map((s) => s.trim()).filter(Boolean);
      return setModuleField(m, t.dataset.mfield, v);
    }
    if (t.dataset.url && t.value.trim()) return setModuleField(curModule(), t.dataset.url, t.value.trim());
    if (t.matches('[data-bg-url]') && t.value.trim()) return setBg({ mode: 'photo', src: t.value.trim() });
    if (t.dataset.bgField) return setBg({ [t.dataset.bgField]: +t.value });
  });

  // Ползунки фона: живой предпросмотр без записи в историю, запись — по отпусканию (change).
  root.addEventListener('input', (e) => {
    const t = e.target;
    if (!t.dataset.bgField) return;
    t.nextElementSibling.textContent = `${t.value}${t.dataset.bgField === 'dim' ? '%' : ' px'}`;
    const s = curSlide();
    const preview = { ...s, background: { mode: 'auto', ...s.background, [t.dataset.bgField]: +t.value } };
    const layer = R('canvas').querySelector('.slide__background');
    if (layer) layer.style.cssText = slideBackground(preview, st.sel.slide, st.style, tplOf(st.style.template), data.block?.photos ?? []).css;
  });

  root.addEventListener('submit', (e) => {
    if (!e.target.matches('[data-r="save-preset"]')) return;
    e.preventDefault();
    savePreset(e.target.elements.title.value);
  });

  R('prompt')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const inp = e.target.elements.q;
    runPrompt(inp.value);
    inp.value = '';
  });

  // Редактирование текста прямо на слайде: второй клик по выбранному модулю, двойной клик или Enter.
  // Сохранение — по уходу фокуса, Enter (без Shift) или Esc.
  function startEdit(el) {
    el.contentEditable = 'true';
    el.classList.add('is-editing');
    el.focus();
    document.getSelection().selectAllChildren(el);
  }
  root.addEventListener('dblclick', (e) => {
    const el = e.target.closest('.sg-canvas [data-edit]');
    if (el && el.contentEditable !== 'true' && !curSlide().locked) startEdit(el);
  });
  root.addEventListener('keydown', (e) => {
    const el = e.target.closest?.('.sg-canvas [contenteditable="true"]');
    if (el && (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey))) { e.preventDefault(); e.stopPropagation(); el.blur(); }
  });
  root.addEventListener('focusout', (e) => {
    const el = e.target.closest?.('.sg-canvas [data-edit][contenteditable="true"]');
    if (!el) return;
    const m = curSlide().modules.find((x) => x.id === el.closest('[data-mid]').dataset.mid);
    const path = el.dataset.edit;
    const [k, i] = path.split('.');
    const cur = i === undefined ? m[k] : m[k][+i];
    const val = m.type === 'title' || (k === 'heading' && m.type === 'calc') ? onlyItalic(el.innerHTML).trim() : el.textContent.trim();
    el.contentEditable = 'false';
    if (val !== cur) setModuleField(m, path, val); else render();
  });

  // Картинки: перетаскивание файла на фото/планировку, в инспектор или на пустое место слайда (станет фоном); вставка из буфера.
  const DROP = '[data-g-drop],[data-drop],[data-drop-path],[data-drop-bg],.sg-canvas .slide';
  root.addEventListener('dragover', (e) => {
    const t = e.dataTransfer?.types.includes('Files') && e.target.closest(DROP);
    if (!t) return;
    e.preventDefault();
    root.querySelectorAll('.is-drop').forEach((x) => x.classList.remove('is-drop'));
    t.classList.add('is-drop');
  });
  root.addEventListener('dragleave', (e) => e.target.closest?.('.is-drop')?.classList.remove('is-drop'));
  root.addEventListener('drop', (e) => {
    const target = e.target.closest(DROP);
    const file = e.dataTransfer?.files?.[0];
    if (!target || !file) return;
    e.preventDefault();
    target.classList.remove('is-drop');
    if (target.dataset.gDrop === 'photos') return addPhotos(e.dataTransfer.files);
    if (target.dataset.gDrop === 'plan') return addPlans(e.dataTransfer.files);
    if (target.dataset.dropPath) return putImage(curModule(), target.dataset.dropPath, file);
    if (target.matches('[data-drop-bg],.slide')) return putBg(file);
    const m = curSlide().modules.find((x) => x.id === target.closest('[data-mid]').dataset.mid);
    st.sel.module = m.id;
    putImage(m, target.dataset.drop, file);
  });
  const onPaste = (e) => {
    const m = curModule();
    const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'));
    if (!file || e.target.closest?.('input,textarea,[contenteditable="true"]')) return;
    if (!m) { e.preventDefault(); return putBg(file); } // ничего не выбрано — картинка уходит в фон слайда
    if (!['image', 'gallery', 'plan'].includes(m.type)) return;
    e.preventDefault();
    const path = m.type === 'gallery' ? `srcs.${Math.max(0, m.srcs.findIndex((x) => !x))}` : 'src';
    putImage(m, path, file);
  };
  document.addEventListener('paste', onPaste);

  // Перестановка слайдов перетаскиванием.
  let dragFrom = null;
  root.addEventListener('dragstart', (e) => { const li = e.target.closest('.sg-slide-item'); if (li) { dragFrom = +li.dataset.slide; e.dataTransfer.effectAllowed = 'move'; } });
  root.addEventListener('dragover', (e) => { if (dragFrom !== null && e.target.closest('.sg-slide-item')) e.preventDefault(); });
  root.addEventListener('drop', (e) => {
    const li = e.target.closest('.sg-slide-item');
    if (dragFrom === null || !li) return;
    e.preventDefault();
    const to = +li.dataset.slide;
    if (to !== dragFrom) moveSlide(dragFrom, to);
    dragFrom = null;
  });
  root.addEventListener('dragend', () => { dragFrom = null; });

  const onKey = (e) => {
    const typing = e.target.closest?.('input,textarea,select,[contenteditable="true"]');
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); return openPalette(); }
    if (typing) { if (e.key === 'Escape') e.target.blur(); return; }
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); return e.shiftKey ? redo() : undo(); }
    if (!st.sel.module) return;
    if (e.key === 'Enter') { const ed = R('canvas').querySelector(`[data-mid="${st.sel.module}"] [data-edit]`); if (ed) { e.preventDefault(); startEdit(ed); } return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); delModule(); }
    if (e.altKey && e.key === 'ArrowUp') { e.preventDefault(); moveModule(-1); }
    if (e.altKey && e.key === 'ArrowDown') { e.preventDefault(); moveModule(1); }
    if (e.key === 'Escape') { st.sel.module = null; render(); }
  };
  document.addEventListener('keydown', onKey);
  const ro = new ResizeObserver(() => { fitCanvas(); placeFloatbar(); });
  ro.observe(R('canvas'));

  render();
  if (options.persist !== false) loadProject();
  isOwner().then((ok) => { const b = $('[data-act="metrics"]'); if (b) b.hidden = !ok; });
  return {
    get state() { return clone({ style: st.style, story: st.story }); },
    setData(next) {
      const before = projectKey();
      baseData = next;
      if (projectKey() === before) { applyCustom(); refreshBindings(st.story, data, st.style); return render(); }
      // Другой ЖК — открываем его собственный проект (или начинаем новый), а не накладываем данные прошлого.
      clearTimeout(saveTimer);
      st.custom = { block: {} };
      applyCustom();
      Object.assign(st, { story: buildStory(data, st.style), done: [], step: 'topic', past: [], future: [], sel: { slide: 0, module: null } });
      loaded = options.persist === false;
      savedAssets = '';
      render();
      if (options.persist !== false) loadProject();
    },
    exportAll: () => exportSlides(st.story.slides.map((s, i) => (s.off ? -1 : i)).filter((i) => i >= 0)),
    destroy() { document.removeEventListener('keydown', onKey); document.removeEventListener('paste', onPaste); ro.disconnect(); root.innerHTML = ''; },
  };
}
