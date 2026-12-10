// Профиль: кто я, телефон (меняется только по коду с почты), персональный пароль вместо выданного, выход.
import { api, esc, logout, when, generatePassword, showPassword, say, busy } from '../../core/ui.js';

export default {
  id: 'profile',
  title: 'Профиль',
  render: () => `<div class="page-head"><div class="page-head__text"><span class="eyebrow">Аккаунт</span><h1 class="h1">Профиль</h1></div></div>
    <div class="cols">
      <section class="card card--pad" data-me></section>
      <section class="card card--pad">
        <h2 class="card__title">Телефон</h2>
        <form class="stack" data-phone>
          <p class="field__hint">Почта — ваш постоянный логин и не меняется. Номер можно поменять в любой момент.</p>
          <label class="field"><span class="field__label">Номер</span><input class="input" name="phone" type="tel" autocomplete="tel" placeholder="+7 900 000-00-00" required></label>
          <button class="btn btn--primary" type="submit">Сохранить номер</button>
        </form>
        <form class="stack" data-phone-code hidden>
          <p class="field__hint">Код отправлен на вашу корпоративную почту, действует 10 минут.</p>
          <label class="field"><span class="field__label">Код из письма</span><input class="input" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required></label>
          <button class="btn btn--primary" type="submit">Сохранить номер</button>
        </form>
        <div class="notice" data-phone-msg hidden role="status"></div>
      </section>
      <section class="card card--pad">
        <h2 class="card__title">Персональный пароль</h2>
        <form class="stack" data-pass>
          <div class="notice notice--warn" data-must hidden role="status">Пароль выдан системой и пришёл письмом. Задайте свой — так его будете знать только вы.</div>
          <p class="field__hint">Замените пароль, который выдала система, на свой. Его будете знать только вы: в базе хранится лишь его хеш.</p>
          <input type="email" name="username" autocomplete="username" hidden data-username>
          <label class="field"><span class="field__label">Текущий пароль</span><input class="input" name="oldPassword" type="password" autocomplete="current-password" required></label>
          <label class="field"><span class="field__label">Новый пароль</span><input class="input" name="newPassword" type="password" autocomplete="new-password" minlength="10" required data-new>
            <span class="field__hint">Не короче 10 символов. Браузер предложит сохранить его.</span></label>
          <label class="field"><span class="field__label">Повторите новый пароль</span><input class="input" name="repeat" type="password" autocomplete="new-password" minlength="10" required data-repeat></label>
          <div><button class="btn btn--ghost" type="button" data-gen>Сгенерировать надёжный</button></div>
          <button class="btn btn--primary" type="submit">Сохранить пароль</button>
          <p class="field__hint">После сохранения нужно войти заново с новым паролем — на всех устройствах.</p>
          <div class="notice" data-msg hidden role="alert"></div>
        </form>
      </section>
    </div>`,

  mount(root, { me }) {
    const $ = (s) => root.querySelector(s);
    const drawMe = () => {
      $('[data-me]').innerHTML = `<h2 class="card__title">${esc(me.name || 'Без имени')}</h2>
        <div class="stack">
          <div><span class="field__label">Почта (логин)</span><div>${esc(me.email)}</div></div>
          <div><span class="field__label">Телефон</span><div>${me.phone ? '+' + esc(me.phone) : 'не указан'}</div></div>
          <div><span class="field__label">Уровень допуска</span><div>${esc(me.roleTitle)}${me.isOwner ? ' · владелец центра управления' : ''}</div></div>
          <div><span class="field__label">Последний вход</span><div>${esc(when(me.lastLogin))}</div></div>
          <div><button class="btn btn--ghost" type="button" data-logout>Выйти</button></div>
        </div>`;
      $('[data-logout]').onclick = logout;
    };
    drawMe();

    // Телефон: номер → код на почту → подтверждение
    const pmsg = $('[data-phone-msg]');
    let challenge = null;
    $('[data-phone]').onsubmit = (e) => { e.preventDefault(); busy(e.submitter || e.target.querySelector('[type=submit]'), () => savePhone(e)); };
    const savePhone = async (e) => {
      try {
        const r = await api('/api/me/phone', { method: 'POST', body: { phone: e.target.phone.value } });
        // Подтверждение кодом выключено на сервере (PA_EMAIL_CODES) — номер уже сохранён
        if (r.phone) { me.phone = r.phone; e.target.reset(); say(pmsg, 'Номер сохранён.'); return drawMe(); }
        ({ challenge } = r);
        e.target.hidden = true; $('[data-phone-code]').hidden = false; pmsg.hidden = true;
      } catch (err) { say(pmsg, err); }
    };
    $('[data-phone-code]').onsubmit = (e) => { e.preventDefault(); busy(e.submitter || e.target.querySelector('[type=submit]'), () => confirmPhone(e)); };
    const confirmPhone = async (e) => {
      try {
        ({ phone: me.phone } = await api('/api/me/phone/confirm', { method: 'POST', body: { challenge, code: e.target.code.value } }));
        e.target.hidden = true; e.target.reset(); $('[data-phone]').hidden = false; $('[data-phone]').reset();
        say(pmsg, 'Номер сохранён.'); drawMe();
      } catch (err) {
        say(pmsg, err);
        if (err.code === 'code_expired') { e.target.hidden = true; $('[data-phone]').hidden = false; }
      }
    };

    // Пароль: генератор и показ; скрытое поле username — чтобы менеджер паролей обновил запись именно этой почты
    const form = $('[data-pass]');
    $('[data-username]').value = me.email;
    $('[data-gen]').onclick = () => {
      const p = generatePassword();
      for (const i of [$('[data-new]'), $('[data-repeat]')]) { i.value = p; showPassword(i, true); }
    };
    if (me.mustChange) $('[data-must]').hidden = false;
    form.onsubmit = (e) => { e.preventDefault(); busy(form.querySelector('[type=submit]'), savePass); };
    const savePass = async () => {
      const b = Object.fromEntries(new FormData(form));
      const fail = (msg) => say($('[data-msg]'), msg, true);
      if (b.newPassword !== b.repeat) return fail('Пароли не совпадают.');
      if (b.newPassword === b.oldPassword) return fail('Новый пароль совпадает с текущим.');
      try {
        await api('/api/auth/password', { method: 'POST', body: { oldPassword: b.oldPassword, newPassword: b.newPassword } });
        if (window.PasswordCredential) await navigator.credentials.store(new PasswordCredential({ id: me.email, password: b.newPassword })).catch(() => {});
        form.remove();
        location.assign('/'); // все сессии закрыты — войти с новым паролем
      } catch (err) { fail(err); }
    };
  }
};
