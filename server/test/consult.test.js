import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, pbkdf2Sync, createCipheriv } from 'node:crypto';
import { createCore } from '../src/core.js';
import { unlockDashboard, mergeConsultants } from '../src/modules/consult.js';

// Страница как у дашборда консультаций: «Salted__» + соль + AES-256-CBC, ключ и IV — PBKDF2-SHA256
const page = (html, pass, iter = 1000) => {
  const salt = randomBytes(8), bits = pbkdf2Sync(pass, salt, iter, 48, 'sha256');
  const c = createCipheriv('aes-256-cbc', bits.subarray(0, 32), bits.subarray(32, 48));
  const payload = Buffer.concat([Buffer.from('Salted__'), salt, c.update(html), c.final()]).toString('base64');
  return `<html><script>const PAYLOAD = "${payload}";\nconst ITER = ${iter};</script></html>`;
};
const DASH = '<!doctype html><html lang="ru"><body>Консультации</body></html>';

test('дашборд консультаций: расшифровка паролем сервера', () => {
  assert.equal(unlockDashboard(page(DASH, 'верный'), 'верный'), DASH);
  assert.equal(unlockDashboard(page(DASH, 'верный'), 'другой'), null);
  assert.equal(unlockDashboard('<html>без данных</html>', 'верный'), null);
  assert.equal(unlockDashboard(page(DASH, 'верный'), ''), null);
});

test('дашборд консультаций отдаётся только с доступом к разделу; неудачное обновление не стирает прежний', async () => {
  const core = createCore({ db: new DatabaseSync(':memory:'), dataKey: randomBytes(32).toString('base64'), log: () => {}, mail: async () => {}, consultPass: 'верный' });
  const person = async (email, role) => {
    await core.createUser({ email, name: email, role, password: 'pass-' + email }, null, { sendMail: false });
    return core.session((await core.login({ login: email, password: 'pass-' + email })).token);
  };
  const cons = await person('c@prostor.test', 'consultant'), agent = await person('a@prostor.test', 'agent');
  assert.equal(core.syncConsult(page(DASH, 'верный')), true);
  assert.equal(core.consultDashboard(cons).html, DASH);
  assert.ok(core.consultDashboard(cons).updatedAt);
  assert.throws(() => core.consultDashboard(agent), { code: 'forbidden' });
  assert.equal(core.syncConsult(page('<html>чужой</html>', 'другой')), false);
  assert.equal(core.consultDashboard(cons).html, DASH);
  assert.ok(!core.routes.some((r) => r.path === '/api/consult/key')); // пароль в браузер больше не отдаётся
});

test('«Карина» и «Карина Жукаева» — один консультант: встречи под одним ключом и именем', () => {
  const data = { meta: { updated: 'x', consultants: { 'e.madzaeva': 'Алёна', 'a.yushka': 'Карина', 'k.zhukaeva': 'Карина Жукаева' } },
    meetings: [{ consultant: 'a.yushka', cname: 'Карина', brief: 'текст </script> внутри' }, { consultant: 'k.zhukaeva', cname: 'Карина Жукаева' }, { consultant: 'e.madzaeva', cname: 'Алёна' }] };
  const html = `<html><script>\nconst DATA = ${JSON.stringify(data)};\nconst M = DATA.meetings;\n</script></html>`;
  const out = mergeConsultants(html);
  const got = JSON.parse(out.match(/\nconst DATA = (.*);\n/)[1]);
  assert.deepEqual(got.meta.consultants, { 'e.madzaeva': 'Алёна', 'k.zhukaeva': 'Карина Жукаева' });
  assert.deepEqual(got.meetings.map((r) => [r.consultant, r.cname]), [['k.zhukaeva', 'Карина Жукаева'], ['k.zhukaeva', 'Карина Жукаева'], ['e.madzaeva', 'Алёна']]);
  assert.equal(got.meetings[0].brief, 'текст </script> внутри');
  assert.equal(out.split('</script>').length, 2); // текст встречи не закрывает <script> страницы
  assert.ok(out.endsWith('\nconst M = DATA.meetings;\n</script></html>'));
  assert.equal(mergeConsultants('<html>без данных</html>'), '<html>без данных</html>');
});
