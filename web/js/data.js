// Práce s daty načtenými ze serveru (čisté funkce, bez DOM).

// Verze, kterou aplikace potřebuje od serveru (Code.gs). Zvyšuj spolu s VERSION v Code.gs.
export const APP_VERSION = '1.0.0';

/** Běží server ve starší verzi, než aplikace potřebuje? */
export function serverOutdated(data) {
  const a = String((data && data.version) || '0').split('.').map(Number);
  const b = APP_VERSION.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) < (b[i] || 0);
  }
  return false;
}

export const STAV = { WAIT: 'ceka', OK: 'schvaleno', NO: 'zamitnuto' };
export const TYP = { DONE: 'zaznam', PENALTY: 'trest' };

export const bySort = (a, b) => (a.poradi || 0) - (b.poradi || 0) || String(a.jmeno || a.nazev).localeCompare(String(b.jmeno || b.nazev), 'cs');

export function activeMembers(data) {
  return (data.members || []).filter((m) => m.aktivni).sort(bySort);
}
export const kids = (data) => activeMembers(data).filter((m) => m.role === 'dite');
export const parents = (data) => activeMembers(data).filter((m) => m.role === 'rodic');
export const memberById = (data, id) => (data.members || []).find((m) => m.id === id);
export const choreById = (data, id) => (data.chores || []).find((c) => c.id === id);
export const activeChores = (data) => (data.chores || []).filter((c) => c.aktivni).sort(bySort);

export function addDays(ymd, n) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function weekStart(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return addDays(ymd, -((dow + 6) % 7));
}

/** Den v týdnu 1–7 (1 = pondělí). */
export function isoDay(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return ((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7) + 1;
}

/** Dnešní den podle zařízení (lokální čas). */
export function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Přidělené činnosti člena v týdnu. */
export function assignmentsOf(data, memberId, ws) {
  return (data.assignments || [])
    .filter((a) => a.tyden === ws && a.clen_id === memberId)
    .map((a) => ({ ...a, chore: choreById(data, a.cinnost_id) }))
    .filter((a) => a.chore)
    .sort((a, b) => bySort(a.chore, b.chore));
}

/** Platí přidělení v daný den? (prázdné dny = celý týden) */
export const assignedOn = (a, ymd) => !a.dny || !a.dny.length || a.dny.includes(isoDay(ymd));

const DAY_SHORT = ['', 'Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'];
export const daysLabel = (dny) => (!dny || !dny.length ? 'celý týden' : dny.map((d) => DAY_SHORT[d]).join(', '));

export function logsOf(data, memberId, from, to) {
  return (data.logs || []).filter((l) => l.clen_id === memberId && l.datum >= from && l.datum <= to);
}

/** Body člena za týden: získané (schválené), trestné, bilance, čekající. */
export function weekPoints(data, memberId, ws) {
  const r = { earned: 0, penalty: 0, waiting: 0, waitingCount: 0, doneCount: 0, balance: 0 };
  logsOf(data, memberId, ws, addDays(ws, 6)).forEach((l) => {
    if (l.typ === TYP.PENALTY) r.penalty += l.body;
    else if (l.stav === STAV.OK) { r.earned += l.body; r.doneCount++; }
    else if (l.stav === STAV.WAIT) { r.waiting += l.body; r.waitingCount++; }
  });
  r.balance = r.earned - r.penalty;
  return r;
}

/** Přehled týdne pro dashboard: děti seřazené podle bilance, s pořadím. */
export function dashboard(data, ws) {
  const rows = kids(data).map((k) => ({ member: k, assignments: assignmentsOf(data, k.id, ws), ...weekPoints(data, k.id, ws) }));
  rows.forEach((r) => { r.rank = 1 + rows.filter((x) => x.balance > r.balance).length; });
  return rows.sort((a, b) => a.rank - b.rank || bySort(a.member, b.member));
}

export function waitingLogs(data) {
  return (data.logs || []).filter((l) => l.typ === TYP.DONE && l.stav === STAV.WAIT).sort((a, b) => String(a.kdy).localeCompare(String(b.kdy)));
}
