// Отправка писем через SMTP по TLS (порт 465, AUTH LOGIN) — только node:tls, без библиотек.
// Переменные: PA_SMTP_HOST, PA_SMTP_PORT (465), PA_SMTP_USER, PA_SMTP_PASS, PA_MAIL_FROM.
// Без PA_SMTP_HOST письма печатаются в консоль сервера — только для разработки (в продакшене запуск запрещён, см. env.js).
import { connect } from 'node:tls';

// open — способ подключения; в тестах подменяется на обычный сокет без TLS
export function smtpMailer({ host, port = 465, user, pass, from, open = () => connect({ host, port: +port, servername: host }) }) {
  return ({ to, subject, text }) => new Promise((resolve, reject) => {
    const sock = open();
    const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
    // Ожидаемый код ответа сервера на каждом шаге
    const steps = [
      [null, 220], [`EHLO ${host}`, 250], ['AUTH LOGIN', 334], [b64(user), 334], [b64(pass), 235],
      [`MAIL FROM:<${from}>`, 250], [`RCPT TO:<${to}>`, 250], ['DATA', 354],
      [[`From: ${from}`, `To: ${to}`, `Subject: =?UTF-8?B?${b64(subject)}?=`, 'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', b64(text).replace(/.{76}/g, '$&\r\n'), '.'].join('\r\n'), 250],
      ['QUIT', 221]
    ];
    let i = 0, buf = '';
    const next = () => { i++; if (i < steps.length) sock.write(steps[i][0] + '\r\n'); };
    sock.setTimeout(20000, () => sock.destroy(new Error('smtp_timeout')));
    sock.on('error', reject);
    // Сервер закрыл соединение молча на середине — ошибка, а не вечное ожидание (после успеха reject ничего не делает)
    sock.on('close', () => reject(new Error('smtp_closed')));
    sock.on('data', (d) => {
      buf += d.toString('utf8');
      // Многострочный ответ: ждём строку вида «250 ...» (код и пробел)
      const lines = buf.split('\r\n').filter(Boolean);
      const last = lines.at(-1) || '';
      if (!/^\d{3} /.test(last) || !buf.endsWith('\r\n')) return;
      buf = '';
      const code = +last.slice(0, 3);
      if (code !== steps[i][1]) { sock.destroy(); return reject(new Error(`smtp_${code}`)); }
      if (i === steps.length - 1) { sock.end(); return resolve(); }
      next();
    });
  });
}

export const consoleMailer = async ({ to, subject, text }) => console.log(`\n[почта] → ${to}\n${subject}\n${text}\n`);
