import { esc, safeColor, av, plural } from '../ui.js';
import { dashboard, daysLabel } from '../data.js';

const MEDAL = { 1: '🥇', 2: '🥈', 3: '🥉' };

/** Body jednoho dítěte: získané / trestné / bilance. */
export function pointsRow(p) {
  return `
    <div class="pts-row">
      <span class="pts plus" title="Získané body"><b>+${p.earned}</b><small>získané</small></span>
      <span class="pts minus" title="Trestné body"><b>−${p.penalty}</b><small>trestné</small></span>
      <span class="pts total ${p.balance < 0 ? 'neg' : ''}" title="Bilance"><b>${p.balance < 0 ? '−' + Math.abs(p.balance) : p.balance}</b><small>bilance</small></span>
    </div>
    ${p.waitingCount ? `<p class="muted small pts-wait">⏳ ${p.waitingCount}× čeká na schválení (+${p.waiting})</p>` : ''}`;
}

/** Činnosti, které má dítě tento týden na starosti. */
export function dutyChips(assignments) {
  if (!assignments.length) return '<p class="muted small">Tento týden nemá nic přiděleno.</p>';
  return `<div class="duty-chips">${assignments.map((a) => `
    <span class="duty-chip">${esc(a.chore.emoji)} ${esc(a.chore.nazev)}${a.dny && a.dny.length ? ` <small>${esc(daysLabel(a.dny))}</small>` : ''}</span>`).join('')}</div>`;
}

/** Karty dětí s tím, co mají na starosti a jak si stojí. clickable = ťuknutím se vybere profil. */
export function dashboardCards(data, ws, { clickable = false, meId = null } = {}) {
  const rows = dashboard(data, ws);
  if (!rows.length) return '<p class="muted">V aplikaci zatím nejsou žádné děti.</p>';
  const anyPoints = rows.some((r) => r.earned || r.penalty);
  return `<div class="dash-list">${rows.map((r) => {
    const tag = clickable ? 'button' : 'div';
    return `
    <${tag} class="dash-card ${r.member.id === meId ? 'me' : ''} ${anyPoints && r.rank === 1 ? 'lead' : ''}" style="--c:${safeColor(r.member.barva)}" ${clickable ? `data-action="pickProfile" data-id="${esc(r.member.id)}"` : ''}>
      <div class="dash-head">
        <span class="dash-avatar" aria-hidden="true">${av(r.member)}</span>
        <span class="dash-name">${esc(r.member.jmeno)}</span>
        ${anyPoints ? `<span class="dash-rank" title="${r.rank}. místo">${MEDAL[r.rank] || r.rank + '.'}</span>` : ''}
      </div>
      <div class="dash-duties"><small class="muted">Na starosti:</small>${dutyChips(r.assignments)}</div>
      ${pointsRow(r)}
    </${tag}>`;
  }).join('')}</div>`;
}

export const pts = (n) => `${n} ${plural(Math.abs(n), 'bod', 'body', 'bodů')}`;
