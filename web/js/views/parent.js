import { esc, safeColor, fmtAgo, av } from '../ui.js';
import { waitingLogs, serverOutdated, APP_VERSION } from '../data.js';
import { syncButton, offlineBanner } from './profiles.js';
import { membersCard, memberEditor } from './members.js';
import { approveTab } from './approve.js';
import { weekTab, assignEditor } from './week.js';
import { choresTab, choreEditor } from './chores.js';

const TABS = [
  { id: 'approve', icon: '✅', label: 'Schválit' },
  { id: 'week', icon: '📅', label: 'Týden' },
  { id: 'chores', icon: '🧹', label: 'Činnosti' },
  { id: 'settings', icon: '⚙️', label: 'Nastavení' },
];

const EDITOR_TITLE = {
  member: (d) => (d.id ? 'Upravit profil' : 'Nový člen'),
  chore: (d) => (d.id ? 'Upravit činnost' : 'Nová činnost'),
  assign: (d) => (d.id ? 'Upravit přidělení' : 'Přidělit činnost'),
};

export function parentView(data, member, today, ui) {
  const waiting = waitingLogs(data);
  const tab = ui.parentTab;
  const ed = ui.editor;
  let body;
  if (ed && ed.kind === 'member') body = memberEditor(ed, { isSelf: ed.id === member.id, busy: ui.busy });
  else if (ed && ed.kind === 'chore') body = choreEditor(ed, { busy: ui.busy });
  else if (ed && ed.kind === 'assign') body = assignEditor(data, ed, ui);
  else if (tab === 'approve') body = approveTab(data, today, ui);
  else if (tab === 'week') body = weekTab(data, today, ui);
  else if (tab === 'chores') body = choresTab(data);
  else body = settingsTab(data, member, ui);

  const title = ed ? EDITOR_TITLE[ed.kind](ed) : TABS.find((t) => t.id === tab).label;

  return `
  <main class="screen parent with-nav" style="--c:${safeColor(member.barva)}">
    <header class="topbar">
      <div class="who">
        <span class="who-avatar" aria-hidden="true">${av(member)}</span>
        <div>
          <p class="eyebrow">Rodič · ${esc(member.jmeno)}</p>
          <h1>${esc(title)}</h1>
        </div>
      </div>
      <div class="topbar-actions">
        ${syncButton(ui)}
        <button class="pill-btn" data-action="lockParent" aria-label="Zamknout"><span class="ico">🔒</span><span class="lbl">Zamknout</span></button>
      </div>
    </header>
    ${ui.offline ? offlineBanner() : ''}
    ${serverOutdated(data) ? `<div class="banner outdated">⚠️ <b>Server běží ve starší verzi</b> (${esc(data.version || '?')}, aplikace potřebuje ${APP_VERSION}). Některé funkce nebudou fungovat.<br><small>Lokálně: zastav dev server (Ctrl+C) a spusť ho znovu. Na Googlu: Nasadit → Spravovat nasazení → upravit → Nová verze.</small></div>` : ''}
    ${body}
  </main>
  <nav class="bottom-nav" aria-label="Rodičovské menu">
    ${TABS.map((t) => `
      <button class="${t.id === tab ? 'active' : ''}" data-action="parentTab" data-tab="${t.id}" aria-current="${t.id === tab ? 'page' : 'false'}">
        <span class="nav-icon" aria-hidden="true">${t.icon}${t.id === 'approve' && waiting.length ? `<b class="badge">${waiting.length}</b>` : ''}</span>
        <span>${t.label}</span>
      </button>`).join('')}
  </nav>`;
}

function settingsTab(data, member, ui) {
  const devices = ui.devices;
  const pen = Number((data.settings || {}).trestne_body) || 1;
  return `
    ${membersCard(data)}

    <section class="card">
      <h2 class="card-title">Trestné body</h2>
      <p class="muted small">Kolik bodů se odečte, když v Týdnu dáš dítěti „⚠️ Trestný bod“.</p>
      <div class="stepper" style="margin-top:10px">
        <button type="button" data-action="penStep" data-delta="-1" ${ui.busy || pen <= 1 ? 'disabled' : ''} aria-label="Méně">−</button>
        <b>${pen}</b>
        <button type="button" data-action="penStep" data-delta="1" ${ui.busy ? 'disabled' : ''} aria-label="Více">+</button>
      </div>
    </section>

    <section class="card">
      <h2 class="card-title">Přihlášená zařízení</h2>
      <p class="muted small">Zařízení, kde už bylo zadané heslo domácnosti. Ztracený mobil tady odhlásíš.</p>
      ${devices === null ? '<div class="spinner small"></div>' : `
        <ul class="device-list">
          ${devices.map((d) => `
            <li>
              <span class="device-main">
                <span><b>${esc(d.nazev)}</b>${d.current ? ' <span class="today-tag">toto zařízení</span>' : ''}</span>
                <small class="muted">aktivní ${esc(fmtAgo(d.naposledy))} · přihlášeno ${esc((d.vytvoreno || '').slice(0, 10))}</small>
              </span>
              ${d.current ? '' : `<button class="btn small danger-ghost" data-action="revokeDevice" data-id="${esc(d.id)}" data-name="${esc(d.nazev)}">Odhlásit</button>`}
            </li>`).join('')}
        </ul>`}
    </section>

    <section class="card">
      <h2 class="card-title">Toto zařízení</h2>
      <p class="muted small">${esc(data.device && data.device.nazev)} · rodičovský režim se sám zamkne po 15 minutách nečinnosti.</p>
      <div class="btn-col">
        <button class="btn" data-action="lockParent">🔒 Zamknout rodičovský režim</button>
        <button class="btn danger-ghost" data-action="logoutDevice">Odhlásit toto zařízení</button>
      </div>
    </section>

    <p class="device-note muted">Verze ${esc(data.version || '')} · heslo domácnosti se mění v Google Tabulce (menu 🏠 Domácí práce)</p>`;
}
