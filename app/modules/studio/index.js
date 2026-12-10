// Студия сторис (бывшая 3.0): анкета Студии 2.0, все её варианты и фирменные темы первой студии, история слайдами и ZIP
export default {
  id: 'studio', title: 'Студия сторис', full: true,
  render: () => '<iframe class="legacy-frame" title="Студия сторис" src="/modules/studio/page.html"></iframe>',
  async mount(root) {
    const { watchClicks } = await import('../../core/track.js');
    root.querySelector('iframe').addEventListener('load', (e) => watchClicks(e.target.contentDocument, () => 'studio'));
  }
};
