// Данные Студии сторис 3.0: одна анкета объекта питает и промо-варианты, и историю.
// Расчёты — story-calc.js первой студии; варианты — отрисовщик 2.0 (promo-renderer.js) и темы первой студии (story-config.js).
import { mortgage, installment, discount, rub } from './engine/story-calc.js';
import { buildStory, refreshBindings, LAYOUTS, MODULE_TYPES, uid } from './engine/story-generator.js';
import { TEMPLATES, BRAND } from './engine/story-config.js';
import { PROMO_TEMPLATES } from './engine/promo-renderer.js';

export const VERSION = 3;
export const initial = () => ({
  version: VERSION, tab: 'promo', selected: 0, format: 'png', topic: 'sales_start',
  data: { name: '', title: '', location: '', offer: '', rooms: '', area: '', floor: '', price: '', deadline: '', perks: [], agentName: '', agentPhone: '' },
  images: { photo: '', plan: '', agent: '' },
  finance: { kind: 'none', down: 20, rate: 6, years: 30, months: 24, markup: 0, discount: 5 },
  style: { tone: 'guide', variant: 0, template: 'Prostor', font: 'Lato', theme: 'light', color: BRAND.primary },
  story: null
});

// Подсказки под полями — из Студии 2.0: нажал — подставилось
export const PRESETS = {
  title: ['Старт продаж', 'Лучшая цена в районе', 'Редкая планировка', 'Квартира для семьи', 'Видовая квартира', 'Квартира с отделкой'],
  location: ['Рядом с метро', 'Рядом с парком', 'Рядом со школой'],
  offer: ['Семейная ипотека', 'Рассрочка', 'Скидка при 100% оплате', 'Трейд-ин'],
  deadline: ['Дом сдан', 'IV кв. 2026', 'II кв. 2027', 'IV кв. 2027'],
  perks: ['Вид на парк', 'Закрытый двор', 'Школа и сад рядом', 'Отделка от застройщика', 'Панорамные окна', 'Подземный паркинг']
};

// Все варианты промо: расчёт (если выбран) + 5 тем первой студии (HTML-слайд) + 12 композиций 2.0 (холст)
const THEME_TITLES = { Prostor: 'Фирменный', Main: 'Основной', Render: 'Рендер', Illuminate: 'Стекло', Craft: 'Крафт' };
export function variants(state) {
  const calc = state.finance.kind !== 'none' ? [{ id: 'calc', title: 'Расчёт', needs: [], kind: 'slide', tpl: state.style.template }] : [];
  const v1 = TEMPLATES.map((t) => ({ id: 'sg-' + t.name, title: THEME_TITLES[t.name] || t.title, needs: t.background === 'photo' ? ['photo'] : [], kind: 'slide', tpl: t.name }));
  const v2 = PROMO_TEMPLATES.map((t) => ({ id: t.id, title: t.title, needs: t.needs, kind: 'canvas' }));
  return [...calc, ...v1, ...v2];
}
export const missing = (v, images) => v.needs.filter((k) => !images[k]);
export const needText = (keys) => keys.map((k) => (k === 'photo' ? 'фото ЖК' : 'планировку')).join(' и ');

export function number(value) {
  const s = String(value ?? '').trim().replace(/\s|₽|руб\.?/gi, '').replace(',', '.');
  return /^\d+(?:\.\d+)?$/.test(s) ? Number(s) : NaN;
}
export const phoneOk = (p) => { const d = String(p || '').replace(/\D/g, ''); return (d.length === 11 && /^[78]/.test(d)) || d.length === 10; };

// Проверка перед скачиванием: bad — не даст скачать, warn — подсказка
const FIN = { down: ['Первый взнос', 0, 100], rate: ['Ставка', 0, 100], years: ['Срок, лет', 1, 50], months: ['Срок, мес.', 1, 600], markup: ['Удорожание', 0, 100], discount: ['Скидка', 0, 100] };
export const FIN_FIELDS = { mortgage: ['down', 'rate', 'years'], installment: ['down', 'months', 'markup'], discount: ['discount'], none: [] };
export const finLabel = (k) => FIN[k];
export function issues(state) {
  const d = state.data, f = state.finance, out = [];
  if (!d.name.trim() && !d.title.trim()) out.push({ level: 'bad', text: 'Укажите ЖК или заголовок.', field: 'name' });
  if (!d.agentName.trim()) out.push({ level: 'bad', text: 'Добавьте имя агента: оно стоит внизу каждого макета.', field: 'agentName' });
  if (!phoneOk(d.agentPhone)) out.push({ level: 'bad', text: 'Укажите телефон агента: 10 цифр или 11 с 7/8.', field: 'agentPhone' });
  if (d.price && !(number(d.price) > 0)) out.push({ level: 'bad', text: 'Цена — положительное число в рублях.', field: 'price' });
  if (d.area && !(number(d.area) > 0)) out.push({ level: 'bad', text: 'Площадь — положительное число.', field: 'area' });
  if (f.kind !== 'none') {
    if (!(number(d.price) > 0)) out.push({ level: 'bad', text: 'Для расчёта нужна цена квартиры.', field: 'price' });
    for (const k of FIN_FIELDS[f.kind]) { const [n, a, b] = FIN[k]; if (!Number.isFinite(+f[k]) || +f[k] < a || +f[k] > b) out.push({ level: 'bad', text: `Проверьте «${n}»: от ${a} до ${b}.`, field: k }); }
  }
  if (d.title.length > 60) out.push({ level: 'warn', text: 'Длинный заголовок может сократиться на макете.', field: 'title' });
  if (!d.price) out.push({ level: 'warn', text: 'Цена не указана — её не будет на макетах.', field: 'price' });
  return out;
}

export function calculation(s) {
  const price = number(s.data.price), f = s.finance;
  if (f.kind === 'none' || !(price > 0) || issues(s).some((x) => x.level === 'bad' && x.field in FIN)) return '';
  const v = { ...f, price };
  if (f.kind === 'mortgage') { const r = mortgage(v); return `Ипотека ${f.rate}%: ${rub(r.payment)} в месяц · взнос ${rub(r.downAmt)} · ${f.years} лет`; }
  if (f.kind === 'installment') { const r = installment(v); return `Рассрочка: ${rub(r.payment)} в месяц · взнос ${f.down}% · ${f.months} мес.`; }
  const r = discount(v); return `Скидка ${f.discount}%: ${rub(r.newPrice)} вместо ${rub(price)}`;
}

// Данные для движка первой студии (формат её demo-data)
export function context(s) {
  const d = s.data, price = number(d.price) || 0;
  return { block: { id: 'studio3', name: d.name || d.title, district: d.location, deadline: d.deadline, price_from: price,
    advantages: d.perks.filter(Boolean), photos: s.images.photo ? [s.images.photo] : [],
    apartments: price ? [{ type: d.rooms ? (/^\d$/.test(d.rooms) ? `${d.rooms}-комн.` : d.rooms) : 'Квартира', price }] : [],
    plans: s.images.plan ? [{ src: s.images.plan, type: d.rooms || 'квартиры', area: number(d.area) || 0, floor: d.floor, price }] : [] } };
}

const M = (type, props) => Object.assign(MODULE_TYPES[type].make(), props);
const params = (d) => [d.rooms && (/^\d$/.test(d.rooms) ? `${d.rooms}-комн.` : d.rooms), d.area && `${d.area} м²`, d.floor && `${d.floor} этаж`].filter(Boolean).join(' · ');
const calcKind = (k) => (k === 'none' ? 'mortgage' : k);
const calcHeading = (m) => (m.kind === 'mortgage' ? `Ипотека <i>от ${m.rate}%</i>` : m.kind === 'installment' ? `Рассрочка <i>на ${m.months} мес.</i>` : `Скидка <i>${m.discount}%</i>`);

// Промо-слайд в теме первой студии: заголовок, фото, список с параметрами, ценой и акцией
export function promoSlide(s) {
  const d = s.data, price = number(d.price);
  const items = [params(d), price > 0 && `Цена ${rub(price)}`, d.deadline && `Сдача: ${d.deadline}`, d.offer, ...d.perks].filter(Boolean).slice(0, 5);
  const mods = [M('title', { text: d.title || d.name || 'Квартира в новостройке', size: 'h2', rows: 3 })];
  if (s.images.photo) mods.push(M('image', { src: s.images.photo, height: 180 }));
  if (items.length) mods.push(M('list', { heading: d.title && d.name ? d.name : d.location, items }));
  return { id: 'promo', name: 'promo', header: 'logo', align: 'center', modules: mods };
}
// Слайд расчёта — раскладка первой студии для ипотеки, рассрочки или скидки
export function calcSlide(s) {
  const f = s.finance, slide = LAYOUTS[f.kind === 'installment' ? 'installment' : f.kind === 'discount' ? 'discount' : 'mortgage_block']();
  slide.modules.unshift(M('title', { text: s.data.title || s.data.name || 'Условия покупки', size: 'h2', rows: 2 }));
  for (const m of slide.modules) {
    if (m.type === 'calc') { Object.assign(m, { ...f, kind: calcKind(f.kind), price: number(s.data.price) || 0 }); m.heading = calcHeading(m); }
    if (m.type === 'image') Object.assign(m, { src: s.images.photo, height: 155 });
  }
  slide.header = 'logo';
  return slide;
}

// История — сценарий первой студии по теме; ручные правки текста (edited) переживают смену данных
export function series(s, rebuild = false) {
  const data = context(s), style = { ...s.style, topic: s.topic };
  if (!s.story || rebuild) {
    s.story = buildStory(data, style);
    if (s.images.plan) s.story.slides.splice(-1, 0, LAYOUTS.plan_slide());
  }
  for (const slide of s.story.slides) for (const m of slide.modules)
    if (m.type === 'calc') Object.assign(m, { ...s.finance, kind: slide.name === 'installment' ? 'installment' : slide.name === 'discount' ? 'discount' : 'mortgage' });
  refreshBindings(s.story, data, style); // после расчёта: заголовок калькулятора берёт ставку и срок из анкеты
  for (const slide of s.story.slides) for (const m of slide.modules) if (m.type === 'calc' && !(data.block.price_from > 0)) m.price = 0;
  s.selected = Math.max(0, Math.min(s.selected, s.story.slides.length - 1));
  return s.story;
}
// На слайд не попадают пустые фото, галереи, планировки и списки
export function visibleSlide(slide) {
  const copy = structuredClone(slide);
  copy.modules = copy.modules.filter((m) => (m.type === 'image' || m.type === 'plan' ? !!m.src : m.type === 'gallery' ? m.srcs.some(Boolean) : m.type === 'list' ? m.items.length : true));
  return copy;
}
export function duplicateSlide(s) {
  const copy = structuredClone(s.story.slides[s.selected]);
  copy.id = uid(); copy.modules.forEach((m) => { m.id = uid(); });
  s.story.slides.splice(s.selected + 1, 0, copy); s.selected++;
}
export const TITLES = { intro: 'Обложка', about_block: 'Об объекте', advantages_block: 'Преимущества', block_apartments: 'Квартиры', exclusive_block: 'Эксклюзив', discount: 'Скидка', mortgage_block: 'Ипотека', installment: 'Рассрочка', outro: 'Контакт', plan_slide: 'Планировка', blank: 'Слайд' };
