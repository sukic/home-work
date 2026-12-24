import { esc, safeColor, fmtAgo, dow, dayNum, av } from '../ui.js';
import { choreById, memberById, waitingLogs, assignmentsOf, weekStart, STAV, TYP } from '../data.js';

function item(data, l, ui, { resolved = false } = {}) {
  const c = choreById(data, l.cinnost_id) || { nazev: '?', emoji: '❔' };
  const m = memberById(data, l.clen_id) || { jmeno: '?', avatar: '❔' };
  const busy = ui.pending.has(l.id);
  const duty = assignmentsOf(data, l.clen_id, weekStart(l.datum)).some((a) => a.cinnost_id === l.cinnost_id);
  return `
    <li class="approve-card ${busy ? 'busy' : ''}" style="--c:${safeColor(m.barva)}">
      <div class="approve-top">
        <span class="board-avatar" aria-hidden="true">${av(m)}</span>
        <span class="task-main">
          <span class="task-name">${esc(c.emoji)} ${esc(c.nazev)} <span class="pts-inline">+${l.body}</span></span>
          <span class="task-desc">${esc(m.jmeno)} · ${esc(dow(l.datum))} ${esc(dayNum(l.datum))} · ${esc(fmtAgo(l.kdy))} ${duty ? '<span class="kind-tag must">na starosti</span>' : '<span class="kind-tag bonus">navíc</span>'}</span>
        </span>
        ${resolved ? `<span class="chip ${l.stav === STAV.OK ? 'st-schvaleno' : 'st-nesplneno'}">${l.stav === STAV.OK ? '✓' : '✕'}</span>` : ''}
      </div>
      ${resolved ? '' : `
        <div class="btn-row">
          <button class="btn" data-action="reject" data-id="${esc(l.id)}" ${busy ? 'disabled' : ''}>✕ Nesplněno</button>
          <button class="btn ok" data-action="approve" data-id="${esc(l.id)}" ${busy ? 'disabled' : ''}>✓ Schválit</button>
        </div>`}
    </li>`;
}

export function approveTab(data, today, ui) {
  const waiting = waitingLogs(data);
  const resolved = (data.logs || []).filter((l) => l.typ === TYP.DONE && l.stav !== STAV.WAIT && l.schvaleno_kdy)
    .sort((a, b) => String(b.schvaleno_kdy).localeCompare(String(a.schvaleno_kdy))).slice(0, 6);
  return `
    ${waiting.length ? `
      <div class="approve-head">
        <p><b>${waiting.length}</b>× čeká na schválení</p>
        ${waiting.length > 1 ? `<button class="btn ok small" data-action="approveAll" ${ui.busy ? 'disabled' : ''}>✓ Schválit vše</button>` : ''}
      </div>
      <p class="muted small">„Nesplněno“ jen zruší žádost – body se nepřipíšou, trest to není.</p>
      <ul class="approve-list">${waiting.map((l) => item(data, l, ui)).join('')}</ul>`
    : `<div class="empty card"><p class="empty-emoji">🎉</p><p>Nic nečeká na schválení.</p><p class="muted small">Až dítě ťukne na „Hotovo“, objeví se to tady.</p></div>`}
    ${resolved.length ? `<h2 class="section-title muted-title">Naposledy vyřízené</h2><ul class="approve-list">${resolved.map((l) => item(data, l, ui, { resolved: true })).join('')}</ul>` : ''}`;
}
