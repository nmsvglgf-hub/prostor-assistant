import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, connect } from 'node:net';
import { smtpMailer } from '../src/mail.js';

// Поддельный почтовый сервер: отвечает по сценарию; authCode — что ответить на пароль
function fakeSmtp(authCode = 235, dropAfterEhlo = false) {
  const got = [];
  const server = createServer((s) => {
    let inData = false;
    let buf = '';
    s.write('220 fake ESMTP\r\n');
    s.on('data', (d) => {
      buf += d.toString();
      let i;
      while ((i = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        got.push(line);
        if (inData) { if (line === '.') { inData = false; s.write('250 queued\r\n'); } continue; }
        if (line.startsWith('EHLO')) { if (dropAfterEhlo) return s.end(); s.write('250-fake\r\n250-AUTH LOGIN\r\n250 OK\r\n'); }
        else if (line === 'AUTH LOGIN') s.write('334 VXNlcm5hbWU6\r\n');
        else if (got.length === 3) s.write('334 UGFzc3dvcmQ6\r\n');
        else if (got.length === 4) s.write(`${authCode} auth\r\n`);
        else if (line === 'DATA') { inData = true; s.write('354 go\r\n'); }
        else if (line === 'QUIT') { s.end('221 bye\r\n'); }
        else s.write('250 OK\r\n');
      }
    });
  });
  return { server, got };
}

const mailerFor = (server) => smtpMailer({ host: 'fake', user: 'u', pass: 'p', from: 'bot@prostor.test', open: () => connect(server.address().port) });

test('SMTP: письмо принято — заголовки и текст в base64, многострочный EHLO разобран', async () => {
  const { server, got } = fakeSmtp();
  await new Promise((r) => server.listen(0, r));
  try {
    await mailerFor(server)({ to: 'a@prostor.test', subject: 'Код входа', text: 'Код: 123456' });
    assert.ok(got.includes('RCPT TO:<a@prostor.test>'));
    assert.ok(got.some((l) => l.startsWith('Subject: =?UTF-8?B?')));
    assert.ok(got.includes(Buffer.from('Код: 123456').toString('base64')));
  } finally { server.close(); }
});

test('SMTP: отказ сервера на пароль — ошибка, а не тихий успех', async () => {
  const { server } = fakeSmtp(535);
  await new Promise((r) => server.listen(0, r));
  try {
    await assert.rejects(mailerFor(server)({ to: 'a@prostor.test', subject: 's', text: 't' }), /smtp_535/);
  } finally { server.close(); }
});

test('SMTP: сервер молча закрыл соединение — ошибка, а не вечное ожидание', async () => {
  const { server } = fakeSmtp(235, true);
  await new Promise((r) => server.listen(0, r));
  try {
    await assert.rejects(mailerFor(server)({ to: 'a@prostor.test', subject: 's', text: 't' }), /smtp_closed/);
  } finally { server.close(); }
});
