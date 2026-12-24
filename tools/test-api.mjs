// Automatické testy backendu (Code.gs) nad napodobenými Google službami.
// Spuštění:  node tools/test-api.mjs
import assert from 'node:assert/strict';
import { createGas } from './gas-shim.mjs';

const gas = createGas();
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('  ✓ ' + name); };
const ok = (r) => { assert.equal(r.ok, true, JSON.stringify(r)); return r.data; };
const err = (r, code) => { assert.equal(r.ok, false, 'čekal jsem chybu ' + code); assert.equal(r.error, code, JSON.stringify(r)); };
const addDays = (ymd, n) => { const d = new Date(ymd + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const monday = (ymd) => { const d = new Date(ymd + 'T00:00:00Z'); return addDays(ymd, -((d.getUTCDay() + 6) % 7)); };

console.log('Backend testy');

test('bez tabulky hlásí not_configured', () => err(gas.call({ action: 'login', data: { password: 'x' } }), 'not_configured'));

gas.setupSheets_();
test('setup vytvoří ukázková data', () => {
  assert.equal(gas.readTable_('members').length, 5);
  assert.equal(gas.readTable_('chores').length, 6);
  assert.ok(gas.readTable_('chores').every((c) => c.body === '1'));
  assert.equal(gas.readTable_('assignments').length, 3);
});
test('opakovaný setup nic nezdvojí', () => {
  gas.setupSheets_();
  assert.equal(gas.readTable_('members').length, 5);
  assert.equal(gas.readTable_('assignments').length, 3);
});

/* ---------- přihlášení a zabezpečení ---------- */
test('login bez nastaveného hesla', () => err(gas.call({ action: 'login', data: { password: 'tajne123' } }), 'not_configured'));
gas.setHouseholdPassword_('tajne123');
test('heslo se neukládá čitelně', () => assert.ok(!JSON.stringify(gas.db().props).includes('tajne123')));
test('špatné heslo', () => err(gas.call({ action: 'login', data: { password: 'spatne' } }), 'bad_password'));

let token;
test('správné heslo vrátí token (neukládá se čitelně)', () => {
  const d = ok(gas.call({ action: 'login', data: { password: 'tajne123', deviceName: 'Test mobil' } }));
  assert.ok(d.token.length >= 60);
  token = d.token;
  assert.ok(!JSON.stringify(gas.db()).includes(token));
});
test('bez tokenu / s cizím tokenem žádná data', () => {
  err(gas.call({ action: 'getAll' }), 'unauthorized');
  err(gas.call({ action: 'getAll', token: 'abc' }), 'unauthorized');
});

let all;
const fresh = () => (all = ok(gas.call({ action: 'getAll', token })));
const kids = () => all.members.filter((m) => m.role === 'dite' && m.aktivni);
const parent = () => all.members.find((m) => m.role === 'rodic');

test('getAll vrátí data bez pin_hash', () => {
  fresh();
  assert.equal(all.members.length, 5);
  assert.equal(all.assignments.length, 3);
  assert.equal(all.version, '1.0.0');
  assert.ok(!JSON.stringify(all).includes('pin_hash'));
  assert.equal(all.settings.trestne_body, '1');
});

test('rodičovská akce bez PINu', () => err(gas.call({ action: 'verifyPin', token, auth: { parentId: parent().id, pin: '1234' } }), 'no_pin'));
gas.setParentPin_(gas.readTable_('members').find((m) => m.role === 'rodic').id, '1234');
const P = () => ({ parentId: parent().id, pin: '1234' });
test('dítě nemůže být rodič, špatný PIN, správný PIN', () => {
  err(gas.call({ action: 'verifyPin', token, auth: { parentId: kids()[0].id, pin: '1234' } }), 'forbidden');
  err(gas.call({ action: 'verifyPin', token, auth: { parentId: parent().id, pin: '0000' } }), 'bad_pin');
  ok(gas.call({ action: 'verifyPin', token, auth: P() }));
});

/* ---------- záznamy a schvalování ---------- */
let logId;
test('dítě zapíše hotovou činnost (i opakovaně)', () => {
  const k = kids()[0];
  const a = all.assignments.find((x) => x.clen_id === k.id);
  const l1 = ok(gas.call({ action: 'logDone', token, data: { memberId: k.id, cinnost_id: a.cinnost_id } })).log;
  const l2 = ok(gas.call({ action: 'logDone', token, data: { memberId: k.id, cinnost_id: a.cinnost_id } })).log;
  assert.equal(l1.stav, 'ceka'); assert.equal(l1.body, 1); assert.equal(l1.typ, 'zaznam');
  assert.notEqual(l1.id, l2.id);
  logId = l1.id;
  // i nepřidělenou činnost
  const other = all.chores.find((c) => c.id !== a.cinnost_id);
  ok(gas.call({ action: 'logDone', token, data: { memberId: k.id, cinnost_id: other.id } }));
  assert.equal(fresh().logs.filter((l) => l.clen_id === k.id && l.stav === 'ceka').length, 3);
});
test('rodič si sám zapsat nemůže, neznámá činnost', () => {
  err(gas.call({ action: 'logDone', token, data: { memberId: parent().id, cinnost_id: all.chores[0].id } }), 'forbidden');
  err(gas.call({ action: 'logDone', token, data: { memberId: kids()[0].id, cinnost_id: 'nic' } }), 'bad_request');
});
test('dítě vezme zpět svůj čekající záznam, cizí ne', () => {
  const mine = all.logs.filter((l) => l.clen_id === kids()[0].id);
  err(gas.call({ action: 'undoLog', token, data: { logId: mine[2].id, memberId: kids()[1].id } }), 'not_yours');
  ok(gas.call({ action: 'undoLog', token, data: { logId: mine[2].id, memberId: kids()[0].id } }));
  assert.equal(fresh().logs.filter((l) => l.clen_id === kids()[0].id).length, 2);
});
test('dítě nemůže schvalovat', () => err(gas.call({ action: 'approve', token, data: { logIds: [logId] } }), 'forbidden'));
test('rodič schválí jeden, druhý „Nesplněno“', () => {
  const [a, b] = all.logs.filter((l) => l.clen_id === kids()[0].id);
  const r = ok(gas.call({ action: 'approve', token, auth: P(), data: { logIds: [a.id] } }));
  assert.equal(r.logs[0].stav, 'schvaleno');
  assert.equal(r.logs[0].schvalil, parent().id);
  const n = ok(gas.call({ action: 'reject', token, auth: P(), data: { logId: b.id } })).log;
  assert.equal(n.stav, 'zamitnuto');
  err(gas.call({ action: 'undoLog', token, data: { logId: a.id, memberId: kids()[0].id } }), 'bad_state');
  // opakované schválení nic nezdvojí
  assert.equal(ok(gas.call({ action: 'approve', token, auth: P(), data: { logIds: [a.id] } })).logs.length, 0);
});

/* ---------- trestné body ---------- */
test('trestný bod a jeho zrušení', () => {
  const k = kids()[1];
  const t = ok(gas.call({ action: 'penalty', token, auth: P(), data: { memberId: k.id, note: 'Nevynesl odpadky' } })).log;
  assert.equal(t.typ, 'trest'); assert.equal(t.body, 1); assert.equal(t.stav, 'schvaleno');
  err(gas.call({ action: 'penalty', token, data: { memberId: k.id } }), 'forbidden');
  ok(gas.call({ action: 'saveSettings', token, auth: P(), data: { trestne_body: 3, hack: 1 } }));
  const t3 = ok(gas.call({ action: 'penalty', token, auth: P(), data: { memberId: k.id } })).log;
  assert.equal(t3.body, 3);
  ok(gas.call({ action: 'removePenalty', token, auth: P(), data: { logId: t3.id } }));
  err(gas.call({ action: 'removePenalty', token, auth: P(), data: { logId: logId } }), 'bad_request');
  ok(gas.call({ action: 'saveSettings', token, auth: P(), data: { trestne_body: 1 } }));
  const st = fresh().settings;
  assert.equal(st.trestne_body, '1'); assert.ok(!('hack' in st));
});

/* ---------- přidělení a rotace ---------- */
test('přidělení činnosti na týden, dny, odebrání', () => {
  const ws = monday(all.today);
  const k = kids()[2];
  const c = all.chores[5];
  const a = ok(gas.call({ action: 'assign', token, auth: P(), data: { weekStart: ws, clen_id: k.id, cinnost_id: c.id, dny: [1, 3, 5] } })).assignment;
  assert.deepEqual(a.dny, [1, 3, 5]);
  // stejná činnost stejnému dítěti = úprava, ne duplicita
  const a2 = ok(gas.call({ action: 'assign', token, auth: P(), data: { weekStart: ws, clen_id: k.id, cinnost_id: c.id, dny: [1, 2, 3, 4, 5, 6, 7] } })).assignment;
  assert.equal(a2.id, a.id); assert.deepEqual(a2.dny, []);
  err(gas.call({ action: 'assign', token, data: { weekStart: ws, clen_id: k.id, cinnost_id: c.id } }), 'forbidden');
  err(gas.call({ action: 'assign', token, auth: P(), data: { weekStart: ws, clen_id: 'x', cinnost_id: c.id } }), 'bad_request');
  ok(gas.call({ action: 'unassign', token, auth: P(), data: { id: a.id } }));
  assert.equal(fresh().assignments.filter((x) => x.tyden === ws).length, 3);
});
test('nový týden: činnosti se posunou dokola', () => {
  const ws = monday(all.today);
  const next = addDays(ws, 7);
  const ks = kids();
  const cur = all.assignments.filter((x) => x.tyden === ws);
  const r = ok(gas.call({ action: 'ensureWeek', token, auth: P(), data: { weekStart: next } }));
  assert.equal(r.created, 3);
  cur.forEach((a) => {
    const i = ks.findIndex((k) => k.id === a.clen_id);
    const moved = r.assignments.find((x) => x.cinnost_id === a.cinnost_id);
    assert.equal(moved.clen_id, ks[(i + 1) % ks.length].id);
  });
  // druhé volání nic nepřidá, force přepíše
  assert.equal(ok(gas.call({ action: 'ensureWeek', token, auth: P(), data: { weekStart: next } })).created, 0);
  assert.equal(ok(gas.call({ action: 'ensureWeek', token, auth: P(), data: { weekStart: next, force: true } })).created, 3);
  assert.equal(gas.readTable_('assignments').filter((x) => x.tyden === next).length, 3);
});
test('getAll sám připraví aktuální týden, když je prázdný', () => {
  // smaže přidělení aktuálního týdne a vloží je do minulého
  const ws = monday(all.today);
  const rows = gas.readTable_('assignments');
  rows.filter((a) => a.tyden === ws).forEach((a) => ok(gas.call({ action: 'unassign', token, auth: P(), data: { id: a.id } })));
  const prev = addDays(ws, -7);
  ok(gas.call({ action: 'assign', token, auth: P(), data: { weekStart: prev, clen_id: kids()[0].id, cinnost_id: all.chores[0].id } }));
  fresh();
  const now = all.assignments.filter((a) => a.tyden === ws);
  assert.equal(now.length, 1);
  assert.equal(now[0].clen_id, kids()[1].id);
});

/* ---------- profily a činnosti ---------- */
test('správa činností', () => {
  const c = ok(gas.call({ action: 'saveChore', token, auth: P(), data: { nazev: 'Vyvenčit psa', emoji: '🐕', body: 2 } })).chore;
  assert.equal(c.body, 2); assert.equal(c.aktivni, true);
  const u = ok(gas.call({ action: 'saveChore', token, auth: P(), data: { id: c.id, nazev: 'Venčení', emoji: '🐕', body: 3, aktivni: false } })).chore;
  assert.equal(u.aktivni, false);
  err(gas.call({ action: 'saveChore', token, auth: P(), data: { nazev: 'Nádobí', body: 1 } }), 'bad_request');
  err(gas.call({ action: 'saveChore', token, data: { nazev: 'X', body: 1 } }), 'forbidden');
  // skrytou činnost už nejde zapsat
  err(gas.call({ action: 'logDone', token, data: { memberId: kids()[0].id, cinnost_id: c.id } }), 'bad_request');
});
test('profily: rodič mění člena, dítě sebe (jméno, avatar, fotka)', () => {
  fresh();
  const k = kids()[0];
  const img = 'data:image/jpeg;base64,' + Buffer.from('fake').toString('base64');
  const m = ok(gas.call({ action: 'saveMember', token, auth: P(), data: { id: k.id, jmeno: 'Anička', avatar: '🦄', barva: '#ff66aa', foto: img } })).member;
  assert.equal(m.jmeno, 'Anička'); assert.equal(m.foto, img);
  err(gas.call({ action: 'saveMember', token, data: { id: k.id, jmeno: 'X' } }), 'forbidden');
  const k2 = ok(gas.call({ action: 'setMyAvatar', token, data: { memberId: k.id, jmeno: ' Bára ', avatar: '🦖', foto: '' } })).member;
  assert.equal(k2.jmeno, 'Bára'); assert.equal(k2.foto, ''); assert.equal(k2.avatar, '🦖');
  err(gas.call({ action: 'setMyAvatar', token, data: { memberId: k.id, jmeno: kids()[1].jmeno } }), 'bad_request');
  err(gas.call({ action: 'setMyAvatar', token, data: { memberId: parent().id, jmeno: 'X' } }), 'forbidden');
  err(gas.call({ action: 'setMyAvatar', token, data: { memberId: k.id, foto: 'javascript:alert(1)' } }), 'bad_request');
});
test('nový rodič s PINem, nejde skrýt sám sebe', () => {
  const d = ok(gas.call({ action: 'saveMember', token, auth: P(), data: { jmeno: 'Děda', role: 'rodic', pin: '4321' } })).member;
  ok(gas.call({ action: 'verifyPin', token, auth: { parentId: d.id, pin: '4321' } }));
  err(gas.call({ action: 'saveMember', token, auth: P(), data: { id: parent().id, jmeno: parent().jmeno, aktivni: false } }), 'bad_request');
});

/* ---------- zařízení a limity ---------- */
test('správa zařízení: seznam a odhlášení', () => {
  const t2 = ok(gas.call({ action: 'login', data: { password: 'tajne123', deviceName: 'Tablet' } })).token;
  const list = ok(gas.call({ action: 'listDevices', token, auth: P() })).devices;
  assert.equal(list.length, 2);
  ok(gas.call({ action: 'revokeDevice', token, auth: P(), data: { deviceId: list.find((d) => d.nazev === 'Tablet').id } }));
  err(gas.call({ action: 'getAll', token: t2 }), 'unauthorized');
  const t3 = ok(gas.call({ action: 'login', data: { password: 'tajne123' } })).token;
  ok(gas.call({ action: 'logout', token: t3 }));
  err(gas.call({ action: 'getAll', token: t3 }), 'unauthorized');
});
test('PIN se po 5 pokusech zablokuje, heslo po 8', () => {
  for (let i = 0; i < 5; i++) err(gas.call({ action: 'verifyPin', token, auth: { parentId: parent().id, pin: '9999' } }), 'bad_pin');
  err(gas.call({ action: 'verifyPin', token, auth: P() }), 'pin_locked');
  gas.clearCache();
  for (let i = 0; i < 8; i++) err(gas.call({ action: 'login', data: { password: 'nene' } }), 'bad_password');
  err(gas.call({ action: 'login', data: { password: 'tajne123' } }), 'locked');
});
test('odhlásit všechna zařízení, neplatný JSON, neznámá akce', () => {
  gas.clearCache();
  ok(gas.call({ action: 'getAll', token }));
  err(gas.call({ action: 'nesmysl', token }), 'unknown_action');
  gas.revokeAllDevices_();
  err(gas.call({ action: 'getAll', token }), 'unauthorized');
  assert.equal(JSON.parse(gas.doPost({ postData: { contents: '{nope' } }).getContent()).error, 'bad_request');
});

console.log(`\nVšech ${passed} testů prošlo ✅`);
