import { esc, safeColor, av, fmtWeekRange, dow, dayNum } from '../ui.js';
import { kids, choreById, assignmentsOf, weekPoints, daysLabel, activeChores, addDays, weekStart, logsOf, TYP } from '../data.js';
import { pointsRow } from './dashboard.js';

const DAYS = ['Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'];

function weekLabel(ws, today) {
  const cur = weekStart(today);
  if (ws === cur) return 'Tento týden';
  if (ws === addDays(cur, 7)) return 'Příští týden';
  if (ws === addDays(cur, -7)) return 'Minulý týden';
  return 'Týden';
}

/** Týden: kdo má co na starosti, body, trestné body. */
export function weekTab(data, today, ui) {
  const ws = ui.planWeek;
  const isPast = addDays(ws, 6) < today;
  return `
    <div class="week-switch card">
      <button class="icon-btn flat" data-action="weekPrev" aria-label="Předchozí týden">‹</button>
      <button class="week-title" data-action="weekToday" title="Zpět na tento týden">
        <b>${esc(weekLabel(ws, today))}</b><span>${esc(fmtWeekRange(ws))}</span>
      </button>
      <button class="icon-btn flat" data-action="weekNext" aria-label="Další týden">›</button>
    </div>

    ${kids(data).map((k) => {
      const as = assignmentsOf(data, k.id, ws);
      const p = weekPoints(data, k.id, ws);
      const pens = logsOf(data, k.id, ws, addDays(ws, 6)).filter((l) => l.typ === TYP.PENALTY);
      return `
      <section class="card todo-card" style="--c:${safeColor(k.barva)}">
        <div class="todo-head">
          <span class="board-avatar" aria-hidden="true">${av(k)}</span>
          <b>${esc(k.jmeno)}</b>
        </div>
        ${pointsRow(p)}
        <p class="field-label">Na starosti</p>
        ${as.length ? `<ul class="mini-list">${as.map((a) => `
          <li class="todo-row">
            <button class="todo-main" data-action="editAssign" data-id="${esc(a.id)}">
              <span class="mini-emoji" aria-hidden="true">${esc(a.chore.emoji)}</span>
              <span class="mini-name">${esc(a.chore.nazev)}<small class="muted"> · ${esc(daysLabel(a.dny))}</small></span>
            </button>
            <button class="todo-x" data-action="unassign" data-id="${esc(a.id)}" aria-label="Odebrat ${esc(a.chore.nazev)}">✕</button>
          </li>`).join('')}</ul>` : '<p class="muted small">Nic – přidej mu činnost.</p>'}
        <div class="btn-row">
          <button class="btn small" data-action="newAssign" data-id="${esc(k.id)}">＋ Činnost</button>
          ${isPast ? '' : `<button class="btn small danger-ghost" data-action="penalty" data-id="${esc(k.id)}" ${ui.busy ? 'disabled' : ''}>⚠️ Trestný bod</button>`}
        </div>
        ${pens.length ? `<ul class="log-list pen-list">${pens.map((l) => {
          const c = choreById(data, l.cinnost_id);
          return `<li class="log-row penalty"><span class="log-emoji">⚠️</span><span class="log-main"><b>−${l.body} trestný bod</b><small class="muted">${esc(dow(l.datum))} ${esc(dayNum(l.datum))}${c ? ` · ${esc(c.nazev)}` : ''}${l.poznamka ? ` · ${esc(l.poznamka)}` : ''}</small></span><button class="todo-x" data-action="removePenalty" data-id="${esc(l.id)}" aria-label="Zrušit trestný bod">✕</button></li>`;
        }).join('')}</ul>` : ''}
      </section>`;
    }).join('')}

    ${isPast ? '' : `<button class="btn" data-action="rotateWeek" ${ui.busy ? 'disabled' : ''}>↻ Posunout činnosti dokola (z minulého týdne)</button>
    <p class="muted small center-text">Nový týden se tak připraví sám: co mělo jedno dítě, dostane další.</p>`}`;
}

/** Přidat / upravit přidělenou činnost. */
export function assignEditor(data, d, ui) {
  const chores = activeChores(data);
  const ks = kids(data);
  return `
    <form class="editor" data-form="assign">
      <button type="button" class="back-link inline" data-action="closeEditor">← Zpět</button>
      <section class="card form">
        <div class="field">
          <span>Komu</span>
          <div class="who-pick">
            ${ks.map((m) => `<button type="button" class="${m.id === d.clen_id ? 'on' : ''}" style="--c:${safeColor(m.barva)}" data-action="edPick" data-field="clen_id" data-v="${esc(m.id)}">${av(m)} ${esc(m.jmeno)}</button>`).join('')}
          </div>
        </div>
        <div class="field">
          <span>Činnost</span>
          <div class="chore-pick">
            ${chores.map((c) => `<button type="button" class="${c.id === d.cinnost_id ? 'on' : ''}" data-action="edPick" data-field="cinnost_id" data-v="${esc(c.id)}">
              <span class="cp-emoji">${esc(c.emoji)}</span><span class="cp-name">${esc(c.nazev)}</span><small>+${c.body}</small></button>`).join('')}
          </div>
        </div>
        <div class="field">
          <span>Kdy</span>
          <div class="day-pick">
            ${DAYS.map((n, i) => `<button type="button" class="${d.dny.includes(i + 1) ? 'on' : ''}" data-action="assignDay" data-v="${i + 1}">${n}</button>`).join('')}
          </div>
          <small>${d.dny.length ? daysLabel(d.dny) : 'Nic nevybráno = <b>celý týden</b>.'}</small>
        </div>
      </section>
      <button class="btn primary big" type="submit" ${ui.busy || !d.cinnost_id || !d.clen_id ? 'disabled' : ''}>${ui.busy ? 'Ukládám…' : d.id ? 'Uložit' : 'Přidělit'}</button>
    </form>`;
}
