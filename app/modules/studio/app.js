// Студия сторис 3.0. Слева — анкета Студии 2.0, справа — все варианты сразу (12 композиций 2.0 + 5 фирменных тем
// первой студии + расчёт) или история слайдами по сценарию первой студии. Перед скачиванием — проверка; история — одним ZIP.
import { api, esc } from '../../core/ui.js';
import { installDrops } from '../../core/drops.js';
import { initial, PRESETS, variants, missing, needText, issues, number, calculation, context, promoSlide, calcSlide, series, visibleSlide, duplicateSlide, TITLES, FIN_FIELDS, finLabel } from './model.js';
import { loadProject, saveProject } from './storage.js';
import { preparePromo, renderPromo } from './engine/promo-renderer.js';
import { renderSlide, slideToImage, LAYOUTS } from './engine/story-generator.js';
import { TEMPLATES } from './engine/story-config.js';
import { runAudit } from './engine/story-audit.js';
import { makeZip } from './engine/story-zip.js';

const $ = (id) => document.getElementById(id);
let state = initial(), past = [], future = [], saveTimer, renderTimer, token = 0, lastKey = '', lastAt = 0, busy = false, ready = false, gridKey = '';
const cache = new Map();
const snapshot = () => structuredClone(state);

/* ---------- Отмена и сохранение ---------- */
function remember(key = '') {
  const now = Date.now();
  if (!key || key !== lastKey || now - lastAt > 800) { past.push(snapshot()); if (past.length > 40) past.shift(); }
  lastKey = key; lastAt = now; future = [];
}
function changed(form = false) {
  $('saved').textContent = 'Сохраняю…'; clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveProject(snapshot()).then(() => { $('saved').textContent = 'Проект сохранён'; }, () => { $('saved').textContent = 'Не удалось сохранить'; }), 500);
  if (form) fillForm();
  clearTimeout(renderTimer); renderTimer = setTimeout(render, 120); // ввод не перерисовывает 18 макетов на каждую букву
}
function travel(from, to) { if (!from.length) return; to.push(snapshot()); state = from.pop(); lastKey = ''; changed(true); }

/* ---------- Анкета ---------- */
function fillForm() {
  document.querySelectorAll('[data-field]').forEach((el) => { if (el !== document.activeElement) el.value = state.data[el.dataset.field] || ''; });
  if ($('perks') !== document.activeElement) $('perks').value = state.data.perks.join('\n');
  $('topic').value = state.topic; $('theme').value = state.style.theme; $('format').value = state.format; $('template').value = state.style.template;
  financeForm();
}
function financeForm() {
  const f = state.finance;
  document.querySelectorAll('[data-kind]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.kind === f.kind));
  $('finance-fields').innerHTML = FIN_FIELDS[f.kind].map((k) => { const [n, a, b] = finLabel(k); return `<label>${n}<input class="sg-input" id="${k}" data-finance="${k}" type="number" min="${a}" max="${b}" step="any" value="${esc(Number.isFinite(f[k]) ? f[k] : '')}"></label>`; }).join('');
}
function chips() {
  document.querySelectorAll('.s3-chips').forEach((box) => {
    const k = box.dataset.for, cur = k === 'perks' ? state.data.perks : [state.data[k]];
    box.innerHTML = PRESETS[k].map((p) => `<button type="button" class="sg-chip" data-chip="${k}" aria-pressed="${cur.includes(p)}">${esc(p)}</button>`).join('');
  });
}
const fmtPhone = (p) => { const d = String(p || '').replace(/\D/g, ''), n = d.length === 11 && /^[78]/.test(d) ? d.slice(1) : d; return n.length === 10 ? `+7 ${n.slice(0, 3)} ${n.slice(3, 6)}-${n.slice(6, 8)}-${n.slice(8)}` : String(p || '').trim(); };

/* ---------- Изображения ---------- */
function image(src) {
  if (!src) return Promise.resolve(null);
  if (!cache.has(src)) cache.set(src, new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => no(new Error('Не удалось открыть изображение')); im.src = src; }));
  return cache.get(src);
}
const images = async () => Object.fromEntries(await Promise.all(Object.entries(state.images).map(async ([k, v]) => [k, await image(v).catch(() => null)])));
async function upload(file) {
  if (!file?.type.startsWith('image/')) throw Error('Выберите изображение.');
  if (file.size > 15 * 1024 * 1024) throw Error('Изображение должно быть меньше 15 МБ.');
  const url = URL.createObjectURL(file);
  try {
    const im = await image(url);
    if (im.width * im.height > 40e6) throw Error('Слишком большое разрешение изображения.');
    const k = Math.min(1, 2160 / Math.max(im.width, im.height)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k));
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, c.width, c.height);
    return c.toDataURL(file.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.92);
  } finally { URL.revokeObjectURL(url); cache.delete(url); }
}

/* ---------- Слайды первой студии с контактом агента ---------- */
function slideHTML(slide, index, template = state.style.template) {
  const html = renderSlide(visibleSlide(slide), index, { data: context(state), style: { ...state.style, template, topic: state.topic }, exporting: true });
  const d = state.data;
  const contact = `<div class="s3-contact">${state.images.agent ? `<img src="${esc(state.images.agent)}" alt="">` : ''}<div><b>${esc(d.agentName || 'Ваше имя')}</b>${esc(fmtPhone(d.agentPhone) || 'Ваш телефон')}</div></div>`;
  const logo = slide.header === 'logo' ? '' : '<img class="s3-brand" src="engine/assets/prostor-logo.png" alt="">';
  return html.slice(0, -6) + logo + contact + '</div>';
}
const variantSlide = (v) => (v.id === 'calc' ? calcSlide(state) : promoSlide(state));
const promoData = () => ({ ...state.data, perks: state.data.perks, title: state.data.title || state.data.name });

// Масштаб HTML-слайда 360×640 под ширину карточки
const fit = new ResizeObserver((list) => { for (const e of list) e.target.style.setProperty('--k', e.contentRect.width / 360); });

/* ---------- Отрисовка ---------- */
async function render() {
  const my = ++token;
  $('undo').disabled = !past.length; $('redo').disabled = !future.length;
  document.querySelectorAll('[data-tab]').forEach((b) => { const on = b.dataset.tab === state.tab; b.setAttribute('aria-pressed', on); b.setAttribute('aria-selected', on); });
  document.querySelectorAll('[data-theme]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.theme === state.style.theme));
  const story = state.tab === 'story';
  $('promo-view').hidden = $('promo-bar').hidden = story; $('story-view').hidden = $('story-bar').hidden = $('zip').hidden = !story;
  for (const k of ['photo', 'plan', 'agent']) { const el = $(k + '-thumb'); el.hidden = !state.images[k]; if (state.images[k]) el.src = state.images[k]; }
  $('calculation').textContent = calculation(state);
  chips();
  if (story) return renderStory();
  const list = variants(state), key = list.map((v) => v.id).join();
  if (key !== gridKey) {
    gridKey = key;
    $('grid').innerHTML = list.map((v) => `<article class="s3-card" data-variant="${v.id}"><div class="s3-card__art">${v.kind === 'canvas' ? '<canvas></canvas>' : '<div class="s3-paper"></div>'}<p class="s3-card__need" hidden></p></div>
      <div class="s3-card__foot"><b>${esc(v.title)}</b><button class="sg-btn sg-btn_sm sg-btn_ghost" data-download="${v.id}">Скачать</button></div></article>`).join('');
    $('grid').querySelectorAll('.s3-card__art').forEach((el) => fit.observe(el));
  }
  for (const v of list) {
    const card = $('grid').querySelector(`[data-variant="${v.id}"]`), need = missing(v, state.images);
    card.classList.toggle('is-need', !!need.length);
    card.querySelector('.s3-card__need').hidden = !need.length;
    card.querySelector('.s3-card__need').textContent = need.length ? `Загрузите ${needText(need)}` : '';
    card.querySelector('[data-download]').disabled = !!need.length || busy;
    if (v.kind === 'slide') card.querySelector('.s3-paper').innerHTML = slideHTML(variantSlide(v), 0, v.tpl);
  }
  try {
    await preparePromo();
    const im = await images();
    if (my !== token) return;
    for (const v of list) if (v.kind === 'canvas') renderPromo($('grid').querySelector(`[data-variant="${v.id}"] canvas`), v.id, promoData(), im, 0.3);
  } catch (e) { showChecks([{ level: 'bad', text: e.message }]); }
}
function renderStory() {
  const st = series(state), slide = st.slides[state.selected];
  $('slides').innerHTML = st.slides.map((s, i) => `<button role="option" data-slide="${i}" aria-selected="${i === state.selected}" class="${s.off ? 'is-off' : ''}"><span class="s3-slides__art"><span class="s3-paper" style="--k:.2">${slideHTML(s, i)}</span></span><span>${i + 1}. ${esc(TITLES[s.name] || 'Слайд')}</span></button>`).join('');
  $('slide-preview').innerHTML = slideHTML(slide, state.selected);
  if (!document.activeElement?.closest('#slide-edit')) $('slide-edit').innerHTML = editFields(slide);
}
function editFields(slide) {
  const n = state.story.slides.length;
  const edits = slide.modules.flatMap((m) => ['text', 'heading', 'items'].filter((k) => k in m && m.type !== 'button' && m[k] !== undefined && !(m.type === 'calc' && k !== 'heading'))
    .map((k) => `<label>${m.type === 'title' ? 'Заголовок' : m.type === 'list' ? (k === 'items' ? 'Пункты списка' : 'Заголовок списка') : m.type === 'calc' ? 'Подпись расчёта' : 'Текст'}<textarea class="sg-input" rows="${k === 'items' ? 4 : 2}" data-mid="${esc(m.id)}" data-edit="${k}" maxlength="600">${esc(Array.isArray(m[k]) ? m[k].join('\n') : m[k])}</textarea></label>`));
  return `<div class="s3-edit__actions"><button class="sg-btn sg-btn_sm sg-btn_ghost" data-action="up" ${state.selected ? '' : 'disabled'}>← Раньше</button><button class="sg-btn sg-btn_sm sg-btn_ghost" data-action="down" ${state.selected < n - 1 ? '' : 'disabled'}>Позже →</button><button class="sg-btn sg-btn_sm sg-btn_ghost" data-action="duplicate">Дублировать</button><button class="sg-btn sg-btn_sm sg-btn_ghost" data-action="add">+ Слайд</button><button class="sg-btn sg-btn_sm sg-btn_danger" data-action="delete" ${n < 2 ? 'disabled' : ''}>Удалить</button></div>
    ${edits.join('')}<label class="s3-check"><input type="checkbox" id="include" ${slide.off ? '' : 'checked'}> Включить слайд в ZIP</label>
    <button class="sg-btn sg-btn_primary sg-btn_block" data-download="slide">Скачать этот слайд</button>
    <p class="s3-hint">Текст можно поправить здесь — ручные правки не сбрасываются при смене данных. <i>Курсив</i> в заголовке — тег &lt;i&gt;.</p>`;
}

/* ---------- Проверка и скачивание ---------- */
function showChecks(list) {
  $('checks').innerHTML = list.length ? list.map((i) => `<button type="button" class="s3-issue s3-issue_${i.level}" ${i.field ? `data-focus="${i.field}"` : ''}>${esc(i.text)}</button>`).join('') : '<p class="s3-issue s3-issue_ok">Проверка пройдена — можно скачивать.</p>';
}
function focusField(id) {
  const el = $(id); if (!el) return;
  document.body.dataset.panel = 'data'; $('panel-toggle').textContent = 'Макеты';
  el.focus(); el.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}
async function audit(id) {
  const out = issues(state);
  const v = variants(state).find((x) => x.id === id);
  if (v && missing(v, state.images).length) out.push({ level: 'bad', text: `Для «${v.title}» загрузите ${needText(missing(v, state.images))}.`, field: 'photo-thumb' });
  if (state.tab === 'story') {
    const active = series(state).slides.filter((x) => !x.off);
    if (!active.length) out.push({ level: 'bad', text: 'Включите в выгрузку хотя бы один слайд.' });
    await document.fonts.ready;
    const extra = await runAudit({ slides: active.map(visibleSlide) }, { ...state.style, topic: state.topic }, { data: context(state), naturalSize: async (src) => { const im = await image(src).catch(() => null); return im && { w: im.width, h: im.height }; } });
    out.push(...extra.map((x) => ({ level: x.level, text: `Слайд ${x.slide + 1}: ${x.text}` })));
  }
  showChecks(out);
  return out;
}
function saveBlob(blob, name) {
  if (!blob) throw Error('Не удалось создать файл.');
  const a = document.createElement('a'), u = URL.createObjectURL(blob);
  a.href = u; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 5000);
}
async function htmlBlob(slide, index, template) {
  const host = document.createElement('div');
  host.className = 's3-paper'; host.style.cssText = 'position:fixed;left:-10000px;top:0;--k:1';
  host.innerHTML = slideHTML(slide, index, template); document.body.append(host);
  try { return await slideToImage(host.firstElementChild, state.format); } finally { host.remove(); }
}
async function download(what) {
  if (busy) return;
  busy = true; document.querySelectorAll('[data-download],#zip').forEach((b) => { b.disabled = true; });
  $('saved').textContent = 'Проверяю макет…';
  try {
    const check = await audit(what);
    const bad = check.find((x) => x.level === 'bad');
    if (bad) { if (bad.field) focusField(bad.field); throw Error('Исправьте отмеченное перед скачиванием.'); }
    const stem = (state.data.name || state.data.title || 'prostor').replace(/[^a-zа-яё0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 50) || 'prostor';
    const ext = state.format;
    if (what === 'zip') {
      const st = series(state), ids = st.slides.map((s, i) => (s.off ? -1 : i)).filter((i) => i >= 0), files = [];
      for (const [n, i] of ids.entries()) {
        $('saved').textContent = `Слайд ${n + 1} из ${ids.length}…`;
        files.push({ name: `${String(n + 1).padStart(2, '0')}-${stem}.${ext}`, data: new Uint8Array(await (await htmlBlob(st.slides[i], i)).arrayBuffer()) });
      }
      saveBlob(new Blob([makeZip(files)], { type: 'application/zip' }), `${stem}-istoriya.zip`);
    } else if (what === 'slide') {
      saveBlob(await htmlBlob(series(state).slides[state.selected], state.selected), `${stem}-slide-${state.selected + 1}.${ext}`);
    } else {
      const v = variants(state).find((x) => x.id === what);
      if (v.kind === 'slide') saveBlob(await htmlBlob(variantSlide(v), 0, v.tpl), `${stem}-${v.id}.${ext}`);
      else {
        await preparePromo();
        const canvas = document.createElement('canvas');
        renderPromo(canvas, v.id, promoData(), await images(), 1);
        saveBlob(await new Promise((ok) => canvas.toBlob(ok, ext === 'jpg' ? 'image/jpeg' : 'image/png', 0.95)), `${stem}-${v.id}.${ext}`);
      }
    }
    $('saved').textContent = 'Файл готов, скачивание началось';
  } catch (e) { $('saved').textContent = e.message; }
  finally { busy = false; document.querySelectorAll('[data-download],#zip').forEach((b) => { b.disabled = false; }); void render(); } // render снова выключит недоступные
}

/* ---------- События ---------- */
document.addEventListener('input', (e) => {
  const el = e.target;
  if (el.matches('[data-field]')) { remember(el.dataset.field); state.data[el.dataset.field] = el.value; changed(); }
  else if (el.matches('[data-perks]')) { remember('perks'); state.data.perks = el.value.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 3); changed(); }
  else if (el.matches('[data-finance]')) { remember(el.dataset.finance); state.finance[el.dataset.finance] = el.value === '' ? NaN : +el.value; changed(); }
  else if (el.matches('[data-edit]')) {
    remember(el.dataset.mid + el.dataset.edit);
    const m = state.story.slides[state.selected].modules.find((x) => x.id === el.dataset.mid);
    m[el.dataset.edit] = el.dataset.edit === 'items' ? el.value.split('\n').filter(Boolean) : el.value;
    (m.edited ??= {})[el.dataset.edit] = true; changed();
  }
});
document.addEventListener('change', async (e) => {
  const el = e.target;
  if (el.dataset.upload) {
    try { $('saved').textContent = 'Обрабатываю фото…'; const src = await upload(el.files?.[0]); remember(); state.images[el.dataset.upload] = src; if (el.dataset.upload === 'plan' && state.story) series(state, true); changed(); }
    catch (err) { $('saved').textContent = err.message; }
    el.value = '';
  }
  if (el.id === 'topic') {
    remember(); state.topic = el.value;
    const kind = { mortgage: 'mortgage', installment: 'installment', discount: 'discount' }[el.value];
    if (kind) state.finance.kind = kind;
    series(state, true); changed(true);
  }
  if (el.id === 'template' || el.id === 'theme') { remember(); state.style[el.id] = el.value; changed(); }
  if (el.id === 'format') { state.format = el.value; changed(); }
  if (el.id === 'include') { remember(); state.story.slides[state.selected].off = !el.checked; changed(); }
});
document.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  const d = b.dataset;
  if (d.tab) { state.tab = d.tab; changed(); }
  else if (d.theme) { remember(); state.style.theme = d.theme; changed(true); }
  else if (d.kind) { remember(); state.finance.kind = d.kind; changed(true); }
  else if (d.chip) {
    remember(); const k = d.chip, v = b.textContent;
    if (k === 'perks') { const p = state.data.perks; state.data.perks = p.includes(v) ? p.filter((x) => x !== v) : [...p, v].slice(-3); }
    else state.data[k] = state.data[k] === v ? '' : v;
    changed(true);
  }
  else if (d.clear) { remember(); state.images[d.clear] = ''; changed(); }
  else if (d.download) void download(d.download);
  else if (d.focus) focusField(d.focus);
  else if (d.slide !== undefined) { state.selected = +d.slide; void render(); }
  else if (d.action) {
    remember(); const st = series(state), i = state.selected, a = d.action;
    if (a === 'duplicate') duplicateSlide(state);
    if (a === 'delete' && st.slides.length > 1) st.slides.splice(i, 1);
    if (a === 'up' && i > 0) { [st.slides[i - 1], st.slides[i]] = [st.slides[i], st.slides[i - 1]]; state.selected--; }
    if (a === 'down' && i < st.slides.length - 1) { [st.slides[i + 1], st.slides[i]] = [st.slides[i], st.slides[i + 1]]; state.selected++; }
    if (a === 'add') { st.slides.splice(i + 1, 0, LAYOUTS.blank()); state.selected++; }
    $('slide-edit').innerHTML = ''; changed();
  }
});
$('undo').onclick = () => travel(past, future); $('redo').onclick = () => travel(future, past);
$('audit').onclick = () => audit().catch((e) => showChecks([{ level: 'bad', text: e.message }]));
$('zip').onclick = () => download('zip');
$('panel-toggle').onclick = () => { const data = document.body.dataset.panel !== 'data'; document.body.dataset.panel = data ? 'data' : 'preview'; $('panel-toggle').textContent = data ? 'Макеты' : 'Данные'; scrollTo(0, 0); };
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.target.closest('input,textarea,select')) { e.preventDefault(); e.shiftKey ? travel(future, past) : travel(past, future); }
});
addEventListener('pagehide', () => { clearTimeout(saveTimer); if (ready) void saveProject(snapshot()); });

/* ---------- Запуск ---------- */
installDrops(document);
document.body.dataset.panel = 'data';
fit.observe(document.querySelector('.s3-stage'));
$('template').innerHTML = TEMPLATES.map((t) => `<option value="${esc(t.name)}">${esc(t.title)}</option>`).join('');
try {
  const stored = await loadProject();
  if (stored?.version === 3 && stored.data && stored.images && stored.finance && stored.style) { state = { ...initial(), ...stored, style: { ...initial().style, ...stored.style } }; $('saved').textContent = 'Проект восстановлен'; }
  else {
    // Контакт агента из Студии 2.0, если он там уже был заполнен
    try { const old = JSON.parse(localStorage.getItem('pa.promo.agent')); if (old) { state.data.agentName = old.name || ''; state.data.agentPhone = old.phone || ''; if (old.photo?.startsWith('data:image/')) state.images.agent = old.photo; } } catch {}
    const me = await api('/api/me').catch(() => null);
    if (!state.data.agentName && me?.name && me.id !== 'demo') state.data.agentName = me.name;
    $('saved').textContent = 'Новый проект';
  }
} catch { $('saved').textContent = 'Хранилище недоступно: проект не сохраняется'; }
ready = true; fillForm(); await render();
