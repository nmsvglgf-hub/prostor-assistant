// Аналитика консультаций: готовый дашборд консультаций (одна HTML-страница) во встроенном окне, без формы пароля.
// Расшифровывает сервер (server/src/modules/consult.js) и отдаёт только с доступом к разделу; окно — srcdoc,
// поэтому оно на нашем адресе: фильтры дашборда сохраняются, выгрузка в Excel работает.
import { api, errText, notice } from '../../core/ui.js';

export default {
  id: 'consult-dash', title: 'Аналитика консультаций', full: true,
  render: () => '<iframe class="legacy-frame" title="Аналитика консультаций"></iframe>',
  async mount(root) {
    const frame = root.querySelector('iframe');
    const { watchClicks } = await import('../../core/track.js');
    const { meetingReview, itMortgage, IT_MORTGAGE } = await import('./review.js');
    frame.addEventListener('load', () => {
      if (!frame.srcdoc) return;
      const doc = frame.contentDocument, s = doc.createElement('script');
      s.textContent = `(${itMortgage})(${IT_MORTGAGE});(${meetingReview})()`;
      doc.body.append(s);
      watchClicks(doc, () => 'consult-dash');
    });
    try { frame.srcdoc = (await api('/api/consult/dashboard')).html; }
    catch (err) { frame.outerHTML = `<div class="content">${notice(errText(err), true)}</div>`; }
  }
};
