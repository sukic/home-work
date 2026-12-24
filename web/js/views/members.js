import { esc, safeColor, av, photoButtons } from '../ui.js';
import { bySort } from '../data.js';

export const AVATARS = [
  '🦊', '🐼', '🐸', '🐱', '🐶', '🐰', '🦁', '🐯', '🐨', '🐵', '🦄', '🐲',
  '🐙', '🦖', '🐢', '🐧', '🦉', '🐝', '🦋', '🐞', '🐬', '🦈', '🐴', '🐷',
  '🚀', '⚽', '🎸', '🌟', '🌈', '🍓', '👩', '👨', '🧔', '👱‍♀️', '👵', '👴',
];
export const COLORS = ['#f4a261', '#e76f51', '#e05780', '#c77dff', '#8e7dbe', '#5b5bd6', '#3a86ff', '#2a9d8f', '#5fb85a', '#e9c46a', '#8d6e63', '#6c757d'];

/** Karta se seznamem členů v Nastavení. */
export function membersCard(data) {
  const list = (data.members || []).slice().sort((a, b) => (a.aktivni === b.aktivni ? 0 : a.aktivni ? -1 : 1) || bySort(a, b));
  return `
    <section class="card">
      <h2 class="card-title">Členové domácnosti</h2>
      <p class="muted small">Ťukni na profil a změň jméno, zvířátko nebo barvu.</p>
      <ul class="member-list">
        ${list.map((m) => `
          <li>
            <button class="member-row ${m.aktivni ? '' : 'inactive'}" data-action="editMember" data-id="${esc(m.id)}" style="--c:${safeColor(m.barva)}">
              <span class="member-avatar" aria-hidden="true">${av(m)}</span>
              <span class="member-main">
                <b>${esc(m.jmeno)}</b>
                <small class="muted">${m.role === 'rodic' ? 'Rodič' + (m.hasPin ? '' : ' · ⚠️ bez PINu') : 'Dítě'}${m.aktivni ? '' : ' · skrytý'}</small>
              </span>
              <span class="chev" aria-hidden="true">›</span>
            </button>
          </li>`).join('')}
      </ul>
      <button class="btn add-btn" data-action="newMember">＋ Přidat člena</button>
    </section>`;
}

/** Editor jednoho profilu. */
export function memberEditor(d, { isSelf, busy }) {
  const isNew = !d.id;
  const color = safeColor(d.barva);
  return `
    <form class="editor" data-form="saveMember" style="--c:${color}">
      <button type="button" class="back-link inline" data-action="closeEditor">← Zpět</button>

      <div class="preview">
        <span class="preview-avatar" aria-hidden="true">${av(d)}</span>
        <span class="preview-name">${esc(d.jmeno) || 'Jméno'}</span>
      </div>

      <section class="card form">
        <label class="field">
          <span>Jméno</span>
          <input name="jmeno" data-bind="jmeno" value="${esc(d.jmeno)}" maxlength="30" required autocomplete="off" ${isNew ? 'autofocus' : ''}>
        </label>

        ${isNew ? `
        <div class="field">
          <span>Role</span>
          <div class="seg">
            <button type="button" class="${d.role === 'dite' ? 'on' : ''}" data-action="pickRole" data-role="dite">🧒 Dítě</button>
            <button type="button" class="${d.role === 'rodic' ? 'on' : ''}" data-action="pickRole" data-role="rodic">🧑 Rodič</button>
          </div>
        </div>` : ''}

        <div class="field">
          <span>Fotka</span>
          ${photoButtons(!!d.foto)}
          <small>${d.foto ? 'Fotka má přednost před zvířátkem níže.' : 'Fotka z mobilu nebo libovolný obrázek – zmenší se na malý čtvereček.'}</small>
        </div>

        <div class="field">
          <span>${d.foto ? 'Zvířátko (když fotku odebereš)' : 'Nebo zvířátko'}</span>
          <div class="emoji-grid">
            ${AVATARS.map((a) => `<button type="button" class="${a === d.avatar ? 'on' : ''}" data-action="edPick" data-field="avatar" data-v="${esc(a)}" aria-label="${esc(a)}">${esc(a)}</button>`).join('')}
          </div>
          <input class="emoji-input" data-bind="avatar" value="${esc(AVATARS.includes(d.avatar) ? '' : d.avatar)}" maxlength="16" placeholder="…nebo vlož vlastní emoji">
        </div>

        <div class="field">
          <span>Barva</span>
          <div class="swatches">
            ${COLORS.map((c) => `<button type="button" class="${c.toLowerCase() === String(d.barva).toLowerCase() ? 'on' : ''}" style="--sw:${c}" data-action="edPick" data-field="barva" data-v="${c}" aria-label="Barva ${c}"></button>`).join('')}
          </div>
        </div>

        ${d.role === 'rodic' ? `
        <label class="field">
          <span>${isNew ? 'PIN' : d.hasPin ? 'Nový PIN' : 'PIN (zatím nenastavený)'}</span>
          <input name="pin" data-bind="pin" value="${esc(d.pin)}" inputmode="numeric" pattern="[0-9]{4,8}" maxlength="8" autocomplete="off" ${isNew ? 'required' : ''} placeholder="${isNew ? '4–8 číslic' : 'Nech prázdné = beze změny'}">
        </label>` : ''}
      </section>

      <button class="btn primary big" type="submit" ${busy ? 'disabled' : ''}>${busy ? 'Ukládám…' : isNew ? 'Přidat člena' : 'Uložit'}</button>

      ${!isNew && !isSelf ? `
        <button type="button" class="btn ${d.aktivni ? 'danger-ghost' : ''}" data-action="toggleMemberActive" ${busy ? 'disabled' : ''}>
          ${d.aktivni ? '🙈 Skrýt profil' : '👀 Znovu zobrazit profil'}
        </button>
        <p class="muted small center-text">${d.aktivni ? 'Skrytý profil se nezobrazí ve výběru „Kdo jsi?“. Úkoly a statistiky zůstanou.' : 'Profil je teď skrytý.'}</p>` : ''}
    </form>`;
}
