// Карта новостроек: своя страница раздела (page.html) во встроенном окне — у карты свои стили и скрипты,
// они не должны смешиваться со стилями оболочки. Данные ЖК — data/karta.json, только с доступом к разделу (http.js).
export default {
  id: 'karta',
  title: 'Карта новостроек',
  full: true,
  // Карта — на весь экран: шапка ассистента свёрнута до «☰» и логотипа (main.js)
  focus: true,
  render: () => '<iframe class="legacy-frame" title="Карта новостроек" src="/modules/karta/page.html"></iframe>',
  async mount(root) {
    // track.js — только в браузере (таймер отправки), поэтому не на верхнем уровне модуля
    const { watchClicks } = await import('../../core/track.js');
    const frame = root.querySelector('iframe');
    frame.addEventListener('load', () => watchClicks(frame.contentDocument, () => 'karta'));
  }
};
