import { esc, safeColor, av, fmtWeekRange } from '../ui.js';
import { parents, weekStart, localToday } from '../data.js';
import { dashboardCards } from './dashboard.js';

/** Úvodní obrazovka: dashboard týdne + výběr profilu. */
export function profilesView(data, ui) {
  const ws = weekStart(localToday());
  const p = parents(data);
  return `
  <main class="screen profiles">
    <header class="topbar">
      <div>
        <p class="eyebrow">${esc(data.settings && data.settings.nazev_domacnosti)} · tento týden ${esc(fmtWeekRange(ws))}</p>
        <h1>Kdo jsi?</h1>
      </div>
      ${syncButton(ui)}
    </header>
    ${ui.offline ? offlineBanner() : ''}
    <p class="muted small">Ťukni na sebe.</p>
    ${dashboardCards(data, ws, { clickable: true })}
    ${p.length ? `<h2 class="section-title">Rodiče</h2><div class="avatar-row">${p.map((m) => `
      <button class="avatar-card small" data-action="pickProfile" data-id="${esc(m.id)}" style="--c:${safeColor(m.barva)}">
        <span class="avatar-emoji" aria-hidden="true">${av(m)}</span>
        <span class="avatar-name">${esc(m.jmeno)}</span>
      </button>`).join('')}</div>` : ''}
    <p class="device-note muted">Zařízení: ${esc(data.device && data.device.nazev)}</p>
  </main>`;
}

export function syncButton(ui) {
  return `<button class="icon-btn ${ui.syncing ? 'spinning' : ''}" data-action="sync" aria-label="Obnovit data" title="Obnovit">⟳</button>`;
}

export function offlineBanner() {
  return `<div class="banner offline">📡 Jsi offline – ukazuju naposledy uložená data.</div>`;
}
