import { esc } from '../ui.js';
import { bySort } from '../data.js';

export const CHORE_EMOJIS = [
  '🧹', '🍽️', '🗑️', '🛏️', '🍴', '🧺', '👕', '🧽', '🪣', '🚿', '🛁', '🚽',
  '🪴', '🐕', '🐈', '🐟', '🥕', '🛒', '🍳', '🥣', '📚', '🎒', '👟', '🪟',
  '🚗', '🍂', '❄️', '🧸', '🧼', '♻️', '📦', '✅',
];

export function choresTab(data) {
  const list = (data.chores || []).slice().sort((a, b) => (a.aktivni === b.aktivni ? 0 : a.aktivni ? -1 : 1) || bySort(a, b));
  return `
    <p class="muted small">Seznam činností, které děti můžou dělat. Za každou schválenou dostanou tolik bodů, kolik tu má nastaveno.</p>
    <ul class="chore-list">
      ${list.map((c) => `
        <li>
          <button class="chore-row ${c.aktivni ? '' : 'inactive'}" data-action="editChore" data-id="${esc(c.id)}">
            <span class="chore-emoji" aria-hidden="true">${esc(c.emoji)}</span>
            <span class="member-main">
              <b>${esc(c.nazev)}</b>
              <small class="muted">${esc(c.popis || '')}${c.aktivni ? '' : (c.popis ? ' · ' : '') + 'skrytá'}</small>
            </span>
            <span class="chore-pts">${c.body} b.</span>
            <span class="chev" aria-hidden="true">›</span>
          </button>
        </li>`).join('')}
    </ul>
    <button class="btn add-btn" data-action="newChore">＋ Přidat činnost</button>`;
}

export function choreEditor(d, { busy }) {
  const isNew = !d.id;
  return `
    <form class="editor" data-form="saveChore">
      <button type="button" class="back-link inline" data-action="closeEditor">← Zpět</button>

      <div class="preview">
        <span class="preview-avatar chore" aria-hidden="true">${esc(d.emoji)}</span>
        <span class="preview-name">${esc(d.nazev) || 'Název činnosti'}</span>
      </div>

      <section class="card form">
        <label class="field">
          <span>Název</span>
          <input data-bind="nazev" value="${esc(d.nazev)}" maxlength="40" required autocomplete="off" ${isNew ? 'autofocus' : ''}>
        </label>

        <div class="field">
          <span>Body (náročnost)</span>
          <div class="stepper">
            <button type="button" data-action="edStep" data-field="body" data-delta="-1" aria-label="Méně bodů">−</button>
            <b>${d.body}</b>
            <button type="button" data-action="edStep" data-field="body" data-delta="1" aria-label="Více bodů">+</button>
          </div>
          <small>Výchozí je 1 bod. Náročnější činnost může mít víc.</small>
        </div>

        <div class="field">
          <span>Obrázek</span>
          <div class="emoji-grid">
            ${CHORE_EMOJIS.map((e) => `<button type="button" class="${e === d.emoji ? 'on' : ''}" data-action="edPick" data-field="emoji" data-v="${esc(e)}" aria-label="${esc(e)}">${esc(e)}</button>`).join('')}
          </div>
          <input class="emoji-input" data-bind="emoji" value="${esc(CHORE_EMOJIS.includes(d.emoji) ? '' : d.emoji)}" maxlength="16" placeholder="…nebo vlož vlastní emoji">
        </div>

        <label class="field">
          <span>Popis <small>(nepovinné)</small></span>
          <input data-bind="popis" value="${esc(d.popis)}" maxlength="200" placeholder="např. Obývák a chodba">
        </label>
      </section>

      <button class="btn primary big" type="submit" ${busy ? 'disabled' : ''}>${busy ? 'Ukládám…' : isNew ? 'Přidat činnost' : 'Uložit'}</button>
      ${isNew ? '' : `
        <button type="button" class="btn ${d.aktivni ? 'danger-ghost' : ''}" data-action="toggleChoreActive" ${busy ? 'disabled' : ''}>${d.aktivni ? '🙈 Skrýt činnost' : '👀 Znovu zobrazit'}</button>
        <p class="muted small center-text">${d.aktivni ? 'Skrytá činnost nepůjde přidělit ani zapsat. Historie zůstane.' : 'Činnost je teď skrytá.'}</p>`}
    </form>`;
}
