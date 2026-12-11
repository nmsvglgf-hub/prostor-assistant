// Карта новостроек: своя страница раздела (page.html) во встроенном окне — у карты свои стили и скрипты,
// они не должны смешиваться со стилями оболочки. Данные ЖК — data/karta.json, только с доступом к разделу (http.js).
let openedAt = 0; // когда открыли ЖК из поиска — shown() его не закрывает
export default {
  id: 'karta',
  title: 'Карта новостроек',
  full: true,
  // Карта — на весь экран: шапка ассистента свёрнута до «☰» и логотипа (main.js)
  focus: true,
  render: () => '<iframe class="legacy-frame" title="Карта новостроек" src="/modules/karta/page.html"></iframe>',
  // Возврат в раздел — с посадочной карты (без прошлого ЖК и страницы), кроме перехода из поиска на главной
  shown(root) {
    if (Date.now() - openedAt < 3000) return;
    try { root.querySelector('iframe').contentWindow.kartaHome?.(); } catch {}
  },
  async mount(root) {
    // track.js — только в браузере (таймер отправки), поэтому не на верхнем уровне модуля
    const { watchClicks } = await import('../../core/track.js');
    const frame = root.querySelector('iframe');
    frame.addEventListener('load', () => watchClicks(frame.contentDocument, () => 'karta'));
    // ЖК, выбранный в поиске на главной: номер в sessionStorage (pa.karta.open) и сигнал pa:karta-open.
    // Окно карты живёт между переходами, поэтому ждём её скриптов (kartaOpen из app.js), а не перезагружаем
    const openPending = () => {
      let id = null;
      try { id = JSON.parse(sessionStorage.getItem('pa.karta.open')); sessionStorage.removeItem('pa.karta.open'); } catch {}
      if (id == null) return;
      openedAt = Date.now();
      const until = Date.now() + 30000;
      const tick = () => { const w = frame.contentWindow; if (w?.kartaOpen) w.kartaOpen(id); else if (Date.now() < until) setTimeout(tick, 200); };
      tick();
    };
    window.addEventListener('pa:karta-open', openPending);
    openPending();
  }
};
