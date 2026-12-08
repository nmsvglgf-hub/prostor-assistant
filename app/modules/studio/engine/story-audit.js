// Проверка истории перед публикацией: рендерим каждый слайд вне экрана и ищем то, что испортит сторис.
// У каждой проблемы — готовое исправление: fix(story) меняет историю; editOnly — нужна правка в редакторе.
import { renderSlide, LAYOUTS, MODULE_TYPES, uid } from './story-generator.js';

export async function runAudit(story, style, { data, naturalSize }) {
  const issues = [];
  const placeholders = new Set(Object.values(MODULE_TYPES).map((t) => t.make()).flatMap((m) => [m.text, m.heading, ...(m.items ?? [])]).filter(Boolean));
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-10000px;top:0;pointer-events:none';
  document.body.append(host);
  const photos = data.block?.photos ?? [];
  const add = (slide, i, level, text, fix, label, editOnly = false) => issues.push({ slide: i, sid: slide.id, level, text, fix, label, editOnly });
  try {
    for (const [i, slide] of story.slides.entries()) {
      if (slide.off) continue;
      host.innerHTML = renderSlide(slide, i, { data, style, exporting: true });
      const el = host.firstElementChild;
      const box = el.getBoundingClientRect();
      const kids = [...el.querySelector('.slide__content').children];
      // 1. Не помещается
      if (kids.length && (kids[0].getBoundingClientRect().top < box.top - 2 || kids.at(-1).getBoundingClientRect().bottom > box.bottom + 2)) {
        const big = slide.modules.filter((m) => (m.type === 'image' && m.height > 120) || (m.type === 'plan' && m.height > 200));
        if (big.length) add(slide, i, 'bad', 'Блоки не помещаются на слайд', (st2) => { st2.slides.find((x) => x.id === slide.id).modules.forEach((m) => { if (m.type === 'image') m.height = 120; if (m.type === 'plan') m.height = 200; }); }, 'Уменьшить фото');
        else if (slide.modules.length > 1) add(slide, i, 'bad', 'Блоки не помещаются на слайд', (st2) => {
          const idx = st2.slides.findIndex((x) => x.id === slide.id);
          const m = st2.slides[idx].modules.pop();
          st2.slides.splice(idx + 1, 0, { id: uid(), name: 'blank', header: 'empty', align: 'center', modules: [m] });
        }, 'Перенести последний блок на новый слайд');
      }
      // 2. Обрезанный текст
      for (const sp of el.querySelectorAll('[data-edit]')) {
        if (sp.scrollHeight <= sp.clientHeight + 2) continue;
        const mid = sp.closest('[data-mid]').dataset.mid;
        const m = slide.modules.find((x) => x.id === mid);
        if (!m || !('rows' in m)) continue;
        add(slide, i, 'warn', 'Текст обрезан — часть слов не видна', (st2) => { const mm = st2.slides.find((x) => x.id === slide.id).modules.find((x) => x.id === mid); mm.rows = Math.min(10, (mm.rows ?? 3) + 2); }, 'Показать целиком');
      }
      // 3. Пустые места под фото
      for (const m of slide.modules) {
        const empty = (m.type === 'image' || m.type === 'plan') ? !m.src : m.type === 'gallery' ? m.srcs.some((x) => !x) : false;
        if (empty && (m.type !== 'plan' || (data.block?.plans ?? []).length)) {
          add(slide, i, 'bad', m.type === 'plan' ? 'Нет планировки' : 'Пустое место под фото', (st2) => {
            const mm = st2.slides.find((x) => x.id === slide.id).modules.find((x) => x.id === m.id);
            if (mm.bind) Object.keys(mm.bind).forEach((k) => delete mm.edited[k]);
            if (mm.type === 'image' && !mm.bind) mm.src = photos[i % Math.max(photos.length, 1)] ?? '';
            if (mm.type === 'gallery') mm.srcs = mm.srcs.map((x, n) => x || photos[(n + 1) % Math.max(photos.length, 1)] || '');
          }, m.type === 'plan' ? 'Подставить планировку ЖК' : 'Подставить фото ЖК');
        }
        // 4. Остался текст-заготовка
        // Только блоки, добавленные вручную: у блоков с привязкой текст настоящий (например, кнопка «Написать»)
        if (!m.bind && [m.text, m.heading, ...(m.items ?? [])].some((t) => placeholders.has(t))) {
          add(slide, i, 'warn', 'Остался текст-заготовка', () => {}, 'Изменить', true);
          issues.at(-1).mid = m.id;
        }
      }
      // 5. Нечёткие фото
      for (const img of el.querySelectorAll('.ui-image img, .ui-multi-image__cell img')) {
        const n = await naturalSize(img.getAttribute('src'));
        const r = img.parentElement.getBoundingClientRect();
        if (!n || n.vector) continue;
        const up = Math.max((r.width * 3) / n.w, (r.height * 3) / n.h);
        if (up > 1.5) { add(slide, i, 'warn', `Фото будет нечётким (${n.w}×${n.h})`, () => {}, 'Заменить фото', true); issues.at(-1).mid = img.closest('[data-mid]').dataset.mid; }
      }
      const bgd = slide.background;
      if (bgd?.mode === 'photo' && (bgd.blur ?? 0) < 4) {
        const src = bgd.src || photos[(bgd.photo ?? i) % Math.max(photos.length, 1)];
        const n = src && await naturalSize(src);
        if (n && !n.vector && Math.max(1080 / n.w, 1920 / n.h) > 1.5) add(slide, i, 'warn', `Фото фона будет нечётким (${n.w}×${n.h})`, (st2) => { st2.slides.find((x) => x.id === slide.id).background.blur = 8; }, 'Слегка размыть фон');
      }
    }
    // 6. Нет призыва к действию
    const live = story.slides.filter((x) => !x.off);
    if (!live.some((x) => x.modules.some((m) => m.type === 'button'))) {
      issues.push({ slide: live.length - 1, level: 'warn', text: 'Нет кнопки-призыва — клиенту непонятно, что делать дальше', label: 'Добавить слайд-призыв', fix: (st2) => { st2.slides.push(LAYOUTS.outro()); } });
    }
  } finally {
    host.remove();
  }
  return issues;
}
