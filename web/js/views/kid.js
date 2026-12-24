import { esc, safeColor, greeting, fmtDayLong, av, photoButtons, dow, dayNum, fmtWeekRange } from '../ui.js';
import { choreById, weekStart, addDays, assignmentsOf, assignedOn, daysLabel, activeChores, logsOf, weekPoints, STAV, TYP } from '../data.js';
import { syncButton, offlineBanner } from './profiles.js';
import { AVATARS } from './members.js';
import { pointsRow, dashboardCards } from './dashboard.js';

/** Dítě si mění svůj profil: jméno a obrázek. */
function kidAvatarEditor(member, d, ui) {
  return `
  <main class="screen kid" style="--c:${safeColor(member.barva)}">
    <button type="button" class="back-link inline" data-action="kidAvatarClose">← Zpět</button>
    <div class="preview">
      <span class="preview-avatar" aria-hidden="true">${av(d)}</span>
      <span class="preview-name">${esc(d.jmeno) || 'Jméno'}</span>
    </div>
    <section class="card form">
      <label class="field">
        <span>Moje jméno</span>
        <input data-kidbind="jmeno" value="${esc(d.jmeno)}" maxlength="30" autocomplete="off" placeholder="Jak ti říkají?">
      </label>
      <div class="field">
        <span>Moje fotka</span>
        ${photoButtons(!!d.foto)}
      </div>
      <div class="field">
        <span>${d.foto ? 'Zvířátko (když fotku odebereš)' : 'Nebo si vyber zvířátko'}</span>
        <div class="emoji-grid">
          ${AVATARS.map((a) => `<button type="button" class="${a === d.avatar ? 'on' : ''}" data-action="kidAvatarPick" data-v="${esc(a)}" aria-label="${esc(a)}">${esc(a)}</button>`).join('')}
        </div>
      </div>
    </section>
    <button class="btn primary big" data-action="kidAvatarSave" ${ui.busy ? 'disabled' : ''}>${ui.busy ? 'Ukládám…' : 'Uložit'}</button>
  </main>`;
}

/** Kolikrát dnes zapsáno (čeká / schváleno). */
function todayCount(logs, choreId, today) {
  const l = logs.filter((x) => x.cinnost_id === choreId && x.datum === today && x.typ === TYP.DONE && x.stav !== STAV.NO);
  return { all: l.length, ok: l.filter((x) => x.stav === STAV.OK).length };
}

function logRow(data, l, ui) {
  const c = choreById(data, l.cinnost_id);
  const when = `${dow(l.datum)} ${dayNum(l.datum)}`;
  if (l.typ === TYP.PENALTY) {
    return `<li class="log-row penalty"><span class="log-emoji">⚠️</span><span class="log-main"><b>Trestný bod${c ? ` · ${esc(c.nazev)}` : ''}</b><small class="muted">${esc(when)}${l.poznamka ? ` · ${esc(l.poznamka)}` : ''}</small></span><span class="log-pts neg">−${l.body}</span></li>`;
  }
  const status = l.stav === STAV.OK ? '<span class="chip st-schvaleno">✓ schváleno</span>'
    : l.stav === STAV.NO ? '<span class="chip st-nesplneno">✕ nesplněno</span>'
      : `<span class="chip st-hotovo">⏳ čeká</span><button class="link-btn" data-action="undoLog" data-id="${esc(l.id)}" ${ui.pending.has(l.id) ? 'disabled' : ''}>zpět</button>`;
  return `<li class="log-row st-${l.stav}"><span class="log-emoji">${esc(c ? c.emoji : '❔')}</span><span class="log-main"><b>${esc(c ? c.nazev : '?')}</b><small class="muted">${esc(when)}</small></span><span class="log-side">${status}</span><span class="log-pts ${l.stav === STAV.OK ? '' : 'dim'}">+${l.body}</span></li>`;
}

export function kidView(data, member, today, ui) {
  if (ui.kidEd) return kidAvatarEditor(member, ui.kidEd, ui);
  const ws = weekStart(today);
  const mine = assignmentsOf(data, member.id, ws);
  const mineIds = mine.map((a) => a.cinnost_id);
  const logs = logsOf(data, member.id, ws, addDays(ws, 6)).sort((a, b) => String(b.kdy).localeCompare(String(a.kdy)));
  const p = weekPoints(data, member.id, ws);
  const others = activeChores(data).filter((c) => !mineIds.includes(c.id));

  return `
  <main class="screen kid" style="--c:${safeColor(member.barva)}">
    <header class="topbar">
      <div class="who">
        <button class="who-avatar as-btn" data-action="kidAvatar" aria-label="Upravit můj profil – jméno a obrázek">${av(member)}<span class="edit-dot" aria-hidden="true">✏️</span></button>
        <div>
          <p class="eyebrow">${esc(fmtDayLong(today))}</p>
          <h1>${esc(greeting())}, ${esc(member.jmeno)}!</h1>
        </div>
      </div>
      <div class="topbar-actions">
        ${syncButton(ui)}
        <button class="pill-btn" data-action="switchProfile" aria-label="Přepnout profil"><span class="ico">👥</span><span class="lbl">Přepnout</span></button>
      </div>
    </header>
    ${ui.offline ? offlineBanner() : ''}

    <section class="hero card">
      <p class="muted small">Tento týden (${esc(fmtWeekRange(ws))})</p>
      ${pointsRow(p)}
    </section>

    <h2 class="section-title">Moje činnosti tento týden</h2>
    ${mine.length ? `<ul class="duty-list">${mine.map((a) => {
      const n = todayCount(logs, a.cinnost_id, today);
      const todayToo = assignedOn(a, today);
      return `
      <li class="duty-card ${todayToo ? '' : 'off-today'}">
        <span class="task-emoji" aria-hidden="true">${esc(a.chore.emoji)}</span>
        <span class="task-main">
          <span class="task-name">${esc(a.chore.nazev)} <span class="pts-inline">+${a.chore.body}</span></span>
          <span class="task-desc">${esc(daysLabel(a.dny))}${todayToo ? '' : ' · dnes ne'}${a.chore.popis ? ` · ${esc(a.chore.popis)}` : ''}</span>
          ${n.all ? `<span class="task-desc today-count">Dnes zapsáno ${n.all}× ${n.ok ? `(${n.ok}× schváleno)` : '⏳'}</span>` : ''}
        </span>
        <button class="check-btn" data-action="logDone" data-id="${esc(a.cinnost_id)}" ${ui.busyChore === a.cinnost_id ? 'disabled' : ''} aria-label="Hotovo: ${esc(a.chore.nazev)}"><span>✓</span><small>Hotovo</small></button>
      </li>`;
    }).join('')}</ul>` : '<p class="muted card">Tento týden nemáš nic přiděleno. Můžeš ale udělat cokoli z nabídky níže 👇</p>'}

    ${others.length ? `
    <section class="card">
      <h2 class="card-title">Udělal(a) jsem i něco jiného</h2>
      <p class="muted small">Za každou činnost navíc dostaneš body, až ji rodič schválí.</p>
      <div class="chore-pick">
        ${others.map((c) => `<button type="button" data-action="logDone" data-id="${esc(c.id)}" ${ui.busyChore === c.id ? 'disabled' : ''}>
          <span class="cp-emoji">${esc(c.emoji)}</span><span class="cp-name">${esc(c.nazev)}</span><small>+${c.body}</small></button>`).join('')}
      </div>
    </section>` : ''}

    ${logs.length ? `
    <section class="card">
      <h2 class="card-title">Moje záznamy</h2>
      <ul class="log-list">${logs.slice(0, 30).map((l) => logRow(data, l, ui)).join('')}</ul>
    </section>` : ''}

    <section class="card">
      <h2 class="card-title">🏆 Jak si stojíme</h2>
      ${dashboardCards(data, ws, { meId: member.id })}
    </section>
  </main>`;
}
