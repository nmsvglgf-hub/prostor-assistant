// Вкладка «Встречи» дашборда консультаций: строка открывает всплывающее окно с полным ревью консультации
// (то же окно showMeeting, что у графиков дашборда) вместо краткого резюме под строкой.
// Функция выполняется внутри страницы дашборда (index.js вставляет её как скрипт), поэтому пользуется её глобальными
// list, showMeeting, MD. Дашборд собирает внешний генератор: нет этих имён — ничего не трогаем, строки ведут себя как раньше.
export function meetingReview() {
  /* global list, showMeeting, MD */
  if (typeof list !== 'function' || typeof showMeeting !== 'function' || typeof MD !== 'object') return;
  const table = document.getElementById('list'), back = document.getElementById('mback');
  if (!table || !back) return;
  const open = (id) => {
    MD.cur = { title: 'Встречи', ids: [id], hl: null };
    showMeeting(id);
    document.getElementById('mprev').hidden = true; // одна консультация — списка, к которому возвращаться, нет
    back.hidden = false; document.body.style.overflow = 'hidden';
    document.getElementById('mclose').focus();
  };
  const row = (e) => e.target.closest && e.target.closest('#list tr[data-id]');
  // Ловим раньше обработчика таблицы (он раскрывает резюме под строкой)
  document.addEventListener('click', (e) => { const tr = row(e); if (tr) { e.stopPropagation(); open(tr.dataset.id); } }, true);
  document.addEventListener('keydown', (e) => { const tr = row(e); if (tr && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.stopPropagation(); open(tr.dataset.id); } }, true);
  const draw = list;
  list = function () { // eslint-disable-line no-global-assign
    draw();
    table.querySelectorAll('tr[data-id]').forEach((tr) => { tr.tabIndex = 0; tr.setAttribute('aria-haspopup', 'dialog'); });
  };
  const hint = document.querySelector('#meetings p.d');
  if (hint) hint.textContent = 'Нажмите на строку, чтобы открыть полное ревью консультации';
  list();
}

// Разбивки «Оплата» дашборда строятся из r.pay, а внешний генератор не выделяет IT-ипотеку — добавляем её сами,
// если о ней говорили на встрече (резюме, заметка, тема). Как у генератора с семейной: упоминание = интерес, даже «под вопросом».
export const IT_MORTGAGE = /(^|[^а-яёa-z])(it|ит|айти)[-\s]?ипотек/i;
export function itMortgage(re) {
  /* global DATA, render */
  if (typeof DATA !== 'object' || !Array.isArray(DATA.meetings) || typeof render !== 'function') return;
  let n = 0;
  for (const r of DATA.meetings) {
    if (!Array.isArray(r.pay) || r.pay.includes('IT-ипотека')) continue;
    if (re.test([r.brief, r.note, r.title].join(' '))) { r.pay.push('IT-ипотека'); n++; }
  }
  // Фильтр «Оплата» над списком встреч показывает только встреченные в периоде значения — IT-ипотеку держим в нём всегда
  /* global lfOptions */
  if (typeof lfOptions === 'function') {
    const opts = lfOptions;
    lfOptions = function (d, base) { // eslint-disable-line no-global-assign
      const o = opts(d, base);
      if (d.k === 'pay' && !o.some(([v]) => v === 'IT-ипотека')) o.push(['IT-ипотека', 0]);
      return o;
    };
  }
  if (n) render();
}
