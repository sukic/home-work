import { esc, safeColor, av } from '../ui.js';

export function pinView(member, ui) {
  const dots = Array.from({ length: Math.max(4, ui.pinValue.length) }, (_, i) => `<span class="dot ${i < ui.pinValue.length ? 'on' : ''}"></span>`).join('');
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'back', '0', 'ok'];
  return `
  <main class="screen center pin" style="--c:${safeColor(member.barva)}">
    <button class="back-link" data-action="switchProfile">← Zpět</button>
    <div class="pin-avatar" aria-hidden="true">${av(member)}</div>
    <h1>${esc(member.jmeno)}</h1>
    <p class="muted">Zadej rodičovský PIN</p>
    <div class="pin-dots ${ui.pinShake ? 'shake' : ''}" aria-label="Zadáno ${ui.pinValue.length} číslic">${dots}</div>
    ${ui.error ? `<p class="error" role="alert">${esc(ui.error)}</p>` : '<p class="error-placeholder"></p>'}
    <div class="keypad">
      ${keys.map((k) => {
        if (k === 'back') return `<button class="key ghost" data-action="pinKey" data-key="back" aria-label="Smazat">⌫</button>`;
        if (k === 'ok') return `<button class="key ok" data-action="pinKey" data-key="ok" aria-label="Potvrdit" ${ui.pinValue.length < 4 || ui.busy ? 'disabled' : ''}>${ui.busy ? '…' : 'OK'}</button>`;
        return `<button class="key" data-action="pinKey" data-key="${k}">${k}</button>`;
      }).join('')}
    </div>
  </main>`;
}
