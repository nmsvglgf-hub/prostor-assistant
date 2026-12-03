// Вход: пароль → (если включено на сервере, PA_EMAIL_CODES) код на корпоративную почту. Плюс запрос доступа (пароль присылает система).
// Сохранение пароля работает штатным менеджером браузера и системы (Связка ключей Apple, Google, Microsoft,
// Firefox): поля с autocomplete="username"/"current-password", форма после успеха убирается со страницы,
// а где есть Credential Management API (Chrome, Edge, Android) — пароль сохраняется явно.
import { api, errText } from '../../core/ui.js';

export default {
  id: 'login',
  title: 'Вход',
  render: () => `<div class="auth"><section class="card auth__card">
    <img class="auth__logo" src="/legacy/assets/logo-CWH-um2M.png" alt="ПРОСТОР недвижимость" width="176" height="50">
    <div><span class="eyebrow">Рабочее пространство</span><h1 class="h1">Ассистент по новостройкам</h1></div>
    <div class="seg" role="group" aria-label="Режим" data-modes>
      <button class="seg__btn" type="button" data-mode="in" aria-pressed="true">Вход</button>
      <button class="seg__btn" type="button" data-mode="access" aria-pressed="false">Получить доступ</button>
    </div>
    <form data-form="in" class="stack">
      <label class="field"><span class="field__label">Корпоративная почта</span><input class="input" id="username" name="username" type="email" autocomplete="username" required></label>
      <label class="field"><span class="field__label">Пароль</span><input class="input" id="password" name="password" type="password" autocomplete="current-password" required></label>
      <label class="check"><input type="checkbox" name="remember" checked data-remember> Запомнить пароль на этом устройстве</label>
      <button class="btn btn--primary" type="submit">Войти</button>
    </form>
    <form data-form="code" class="stack" hidden>
      <p class="field__hint" data-code-hint></p>
      <label class="field"><span class="field__label">Код из письма</span><input class="input" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label>
      <button class="btn btn--primary" type="submit">Подтвердить</button>
      <button class="btn btn--ghost" type="button" data-restart>Войти заново</button>
    </form>
    <form data-form="access" class="stack" hidden>
      <p class="field__hint">Аккаунт создаётся автоматически. Логин и пароль придут письмом на корпоративную почту.</p>
      <label class="field"><span class="field__label">Корпоративная почта</span><input class="input" name="email" type="email" autocomplete="email" required></label>
      <label class="field"><span class="field__label">Имя и фамилия</span><input class="input" name="name" autocomplete="name"></label>
      <button class="btn btn--primary" type="submit">Прислать пароль</button>
    </form>
    <div class="notice" data-msg hidden role="status"></div>
  </section></div>`,

  mount(root) {
    const $ = (s) => root.querySelector(s);
    const msg = $('[data-msg]');
    const say = (text, warn) => { msg.hidden = false; msg.classList.toggle('notice--warn', warn); msg.textContent = text; };
    const show = (name) => {
      root.querySelectorAll('[data-form]').forEach((f) => f.hidden = f.dataset.form !== name);
      $('[data-modes]').hidden = name === 'code';
      msg.hidden = true;
    };
    root.querySelectorAll('[data-mode]').forEach((b) => b.onclick = () => {
      root.querySelectorAll('[data-mode]').forEach((x) => x.setAttribute('aria-pressed', x === b));
      show(b.dataset.mode);
    });
    const submit = (form, fn) => form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = form.querySelector('[type=submit]');
      btn.disabled = true;
      try { await fn(Object.fromEntries(new FormData(form))); } catch (err) { say(errText(err), true); } finally { btn.disabled = false; }
    });

    // «Запомнить пароль»: пароль хранит менеджер паролей браузера/системы (у нас — только почта и галочка).
    // При следующем входе почта и пароль подставляются сами; код с почты нужен всё равно.
    const remember = $('[data-remember]');
    try {
      remember.checked = localStorage.getItem('pa.remember') !== '0';
      if (remember.checked) $('#username').value = localStorage.getItem('pa.login') || '';
    } catch {}
    // Chrome, Edge, Android: достать сохранённый пароль без лишних нажатий (Safari и Firefox подставляют сами)
    if (remember.checked && window.PasswordCredential) {
      navigator.credentials.get({ password: true, mediation: 'optional' }).then((cred) => {
        if (cred?.password) { $('#username').value = cred.id; $('#password').value = cred.password; }
      }).catch(() => {});
    }

    let challenge = null;
    let saved = null;
    submit($('[data-form=in]'), async (b) => {
      ({ challenge } = await api('/api/auth/login', { method: 'POST', body: { login: b.username, password: b.password } }));
      saved = b;
      // Код с почты выключен на сервере (PA_EMAIL_CODES) — вход уже состоялся
      if (!challenge) return done();
      $('[data-code-hint]').textContent = `Пароль верный. Мы отправили код на ${b.username} — он действует 10 минут.`;
      show('code');
      $('[name=code]').focus();
    });
    submit($('[data-form=code]'), async (b) => {
      await api('/api/auth/code', { method: 'POST', body: { challenge, code: b.code } });
      await done();
    });
    async function done() {
      const keep = !!saved?.remember;
      try {
        localStorage.setItem('pa.remember', keep ? '1' : '0');
        if (keep) localStorage.setItem('pa.login', saved.username); else localStorage.removeItem('pa.login');
      } catch {}
      if (keep) {
        // Пароль сохраняем только после полного входа — чтобы менеджер паролей не запомнил неверный
        if (window.PasswordCredential) await navigator.credentials.store(new PasswordCredential({ id: saved.username, password: saved.password })).catch(() => {});
        $('[data-form=in]').remove(); // Safari и Firefox предлагают сохранить пароль, когда форма входа исчезает после успеха
      } else {
        // Не запоминать: поле пароля очищаем до перехода, Chrome и Edge больше не подставляют сохранённое молча
        $('#password').value = '';
        await navigator.credentials?.preventSilentAccess?.().catch(() => {});
      }
      location.reload();
    }
    $('[data-restart]').onclick = () => { challenge = null; show('in'); };
    submit($('[data-form=access]'), async (b) => {
      await api('/api/auth/access', { method: 'POST', body: b });
      say('Если почта корпоративная, письмо с логином и паролем придёт в течение пары минут.', false);
    });
  }
};
