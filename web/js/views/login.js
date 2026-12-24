import { esc } from '../ui.js';

export function loginView(ui) {
  return `
  <main class="screen center login">
    <img class="logo" src="icons/icon-192.png" alt="" width="88" height="88">
    <h1>Domácí práce</h1>
    <p class="muted lead">Zadej heslo domácnosti. Na tomhle zařízení ho pak už nebude potřeba psát.</p>
    <form class="card form" data-form="login" autocomplete="on">
      <label class="field">
        <span>Heslo domácnosti</span>
        <input name="password" type="password" autocomplete="current-password" required autofocus>
      </label>
      <label class="field">
        <span>Název zařízení</span>
        <input name="deviceName" value="${esc(ui.loginDeviceName)}" maxlength="40" required>
        <small>Podle názvu rodiče poznají, které zařízení je přihlášené.</small>
      </label>
      ${ui.error ? `<p class="error" role="alert">${esc(ui.error)}</p>` : ''}
      <button class="btn primary big" type="submit" ${ui.busy ? 'disabled' : ''}>${ui.busy ? 'Přihlašuji…' : 'Přihlásit'}</button>
    </form>
  </main>`;
}

export function missingConfigView() {
  return `
  <main class="screen center login">
    <img class="logo" src="icons/icon-192.png" alt="" width="88" height="88">
    <h1>Skoro hotovo</h1>
    <div class="card">
      <p>Aplikace ještě neví, kde najde data.</p>
      <p>Otevři soubor <code>js/config.js</code> a do <code>API_URL</code> vlož adresu webové aplikace z Google Apps Scriptu. Postup je v souboru <code>README.md</code>.</p>
    </div>
  </main>`;
}
