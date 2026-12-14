// «Аналитика консультаций» — раздел сборки: её данные зашифрованы паролем дашборда и расшифровываются в браузере.
// Чтобы сотрудник не вводил пароль сам, оболочка (core/legacy-consult.js) берёт его здесь и подставляет в форму сборки.
// Пароль — PA_CONSULT_PASS в server/.env; отдаётся только с доступом к разделу consult-dash.
export default (ctx) => {
  const api = {
    consultKey(u) {
      ctx.need(u, 'consult-dash');
      return { pass: ctx.consultPass || '' };
    }
  };
  return { api, routes: [{ method: 'GET', path: '/api/consult/key', run: (r) => api.consultKey(r.user()) }] };
};
