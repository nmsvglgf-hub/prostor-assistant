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
