// Hlavní logika aplikace: stav, vykreslení obrazovek a akce.
import { api, apiUrl } from './api.js';
import { store } from './store.js';
import { toast, clearToasts, guessDeviceName, resizeImage } from './ui.js';
import { memberById, choreById, localToday, weekStart, addDays, waitingLogs, STAV } from './data.js';
import { loginView, missingConfigView } from './views/login.js';
import { profilesView } from './views/profiles.js';
import { pinView } from './views/pin.js';
import { kidView } from './views/kid.js';
import { parentView } from './views/parent.js';
import { AVATARS, COLORS } from './views/members.js';
import { CHORE_EMOJIS } from './views/chores.js';

const root = document.getElementById('app');

// Dočasný stav obrazovky (neukládá se)
const ui = {
  busy: false,
  busyChore: null,
  syncing: false,
  offline: false,
  error: '',
  loginDeviceName: store.lastDeviceName || guessDeviceName(),
  pinValue: '',
  pinShake: false,
  parentTab: 'approve',
  planWeek: weekStart(localToday()),
  devices: null,
  editor: null, // {kind: 'member'|'chore'|'assign', ...koncept}
  pending: new Set(), // id záznamů, u kterých právě běží požadavek
  kidEd: null, // dítě si mění profil: {jmeno, avatar, foto}
};

/* ============================================================
 * Vykreslení
 * ============================================================ */

function render() {
  root.innerHTML = currentView();
  document.body.classList.toggle('has-nav', !!root.querySelector('.bottom-nav'));
  const af = root.querySelector('[autofocus]');
  if (af && document.activeElement !== af && !('ontouchstart' in window)) af.focus();
}

function currentView() {
  if (!apiUrl()) return missingConfigView();
  if (!store.auth) return loginView(ui);

  const data = store.data;
  if (!data) return `<main class="screen center"><div class="spinner"></div><p class="muted">Načítám data…</p></main>`;
  if (!data.logs) return `<main class="screen center"><div class="spinner"></div><p class="muted">Aktualizuju data na novou verzi…</p></main>`;

  const member = memberById(data, store.profileId);
  if (!member || !member.aktivni) return profilesView(data, ui);

  const today = localToday();
  if (member.role === 'rodic') {
    const s = store.parentSession;
    if (!s || s.parentId !== member.id) return pinView(member, ui);
    return parentView(data, member, today, ui);
  }
  return kidView(data, member, today, ui);
}

const scrollTop = () => window.scrollTo(0, 0);

/* ============================================================
 * Komunikace se serverem
 * ============================================================ */

async function sync({ silent = false } = {}) {
  const auth = store.auth;
  if (!auth || ui.syncing) return;
  ui.syncing = true;
  if (!silent) render();
  try {
    const today = localToday();
    const far = addDays(today, 28);
    const need = addDays(ui.planWeek, 6);
    const data = await api('getAll', { from: addDays(weekStart(today), -56), to: need > far ? need : far }, { token: auth.token });
    store.data = { ...data, syncedAt: Date.now() };
    ui.offline = false;
  } catch (e) {
    handleError(e, { silent });
  } finally {
    ui.syncing = false;
    render();
  }
}

/** Volání, které vyžaduje rodiče (posílá parentId + PIN). */
async function parentApi(action, data = {}) {
  const s = store.parentSession;
  if (!s) {
    render();
    throw Object.assign(new Error('Rodičovský režim se zamkl.'), { code: 'locked_local', handled: true });
  }
  store.touchParentSession();
  return api(action, data, { token: store.auth.token, auth: { parentId: s.parentId, pin: s.pin } });
}

function handleError(e, { silent = false } = {}) {
  if (e.handled) return;
  if (e.code === 'unauthorized') {
    store.clearDevice();
    ui.error = 'Toto zařízení bylo odhlášeno. Zadej znovu heslo domácnosti.';
    render();
    return;
  }
  if (e.code === 'offline') {
    ui.offline = true;
    if (!silent) toast(e.message, 'error');
    return;
  }
  if (['bad_pin', 'pin_locked', 'no_pin'].includes(e.code) && store.parentSession) {
    store.endParentSession();
    ui.editor = null;
    ui.pinValue = '';
    ui.error = e.message;
    render();
    return;
  }
  if (e.code === 'unknown_action') {
    toast('Server tuhle funkci nezná – běží ve starší verzi. Restartuj dev server, nebo nasaď novou verzi skriptu.', 'error', 7000);
    return;
  }
  toast(e.message || 'Něco se pokazilo.', 'error', 4500);
}

/** Uloží změněné záznamy do lokální kopie dat. */
function upsert(list, items) {
  const data = store.data;
  [].concat(items).forEach((it) => {
    const i = data[list].findIndex((x) => x.id === it.id);
    if (i >= 0) data[list][i] = it;
    else data[list].push(it);
  });
  store.data = data;
}

function removeLocal(list, id) {
  const data = store.data;
  data[list] = data[list].filter((x) => x.id !== id);
  store.data = data;
}

/** Optimistická změna záznamu: hned se ukáže, při chybě se vrátí zpět. */
async function mutateLog(id, patch, call, okMsg) {
  const data = store.data;
  const l = data.logs.find((x) => x.id === id);
  if (!l || ui.pending.has(id)) return;
  const before = { ...l };
  Object.assign(l, patch);
  store.data = data;
  ui.pending.add(id);
  render();
  try {
    const r = await call();
    if (r && r.log) upsert('logs', r.log);
    if (okMsg) toast(okMsg);
  } catch (e) {
    upsert('logs', before);
    handleError(e);
  } finally {
    ui.pending.delete(id);
    render();
  }
}

/** Obecná rodičovská akce s „busy“ stavem; po úspěchu volitelně znovu načte data. */
async function parentAction(fn, { resync = false } = {}) {
  if (ui.busy) return;
  ui.busy = true;
  render();
  let okDone = false;
  try {
    await fn();
    okDone = true;
  } catch (e) {
    handleError(e);
  } finally {
    ui.busy = false;
    render();
  }
  if (resync && okDone) await sync({ silent: true });
}

const currentMember = () => memberById(store.data, store.profileId);

/** Při přechodu na budoucí týden bez přidělení ho server připraví rotací. */
async function ensurePlanWeek() {
  const ws = ui.planWeek;
  if (addDays(ws, 6) < localToday()) return;
  if ((store.data.assignments || []).some((a) => a.tyden === ws)) return;
  try {
    const r = await parentApi('ensureWeek', { weekStart: ws });
    if (r.assignments.length) {
      upsert('assignments', r.assignments);
      render();
    }
  } catch (e) {
    handleError(e);
  }
}

/* ============================================================
 * Akce (klikání)
 * ============================================================ */

const actions = {
  sync: () => sync(),

  /* ---- Profily ---- */
  pickProfile(el) {
    clearToasts();
    store.profileId = el.dataset.id;
    store.endParentSession();
    Object.assign(ui, { pinValue: '', error: '', parentTab: 'approve', devices: null, editor: null, kidEd: null });
    render();
    scrollTop();
  },
  switchProfile() {
    clearToasts();
    store.profileId = null;
    store.endParentSession();
    Object.assign(ui, { editor: null, error: '', pinValue: '', kidEd: null });
    render();
    scrollTop();
  },
  lockParent() {
    actions.switchProfile();
    toast('Rodičovský režim zamčen 🔒');
  },

  pinKey(el) {
    if (ui.busy) return;
    const k = el.dataset.key;
    ui.error = '';
    ui.pinShake = false;
    if (k === 'back') ui.pinValue = ui.pinValue.slice(0, -1);
    else if (k === 'ok') return submitPin();
    else if (ui.pinValue.length < 8) ui.pinValue += k;
    render();
  },

  /* ---- Dítě ---- */
  async logDone(el) {
    const m = currentMember();
    const id = el.dataset.id;
    if (ui.busyChore) return;
    ui.busyChore = id;
    render();
    try {
      const r = await api('logDone', { memberId: m.id, cinnost_id: id }, { token: store.auth.token });
      upsert('logs', r.log);
      const c = choreById(store.data, id);
      toast(`Super! 🎉 ${c ? c.nazev : ''} – až to rodič schválí, máš +${r.log.body}.`);
    } catch (e) {
      handleError(e);
    } finally {
      ui.busyChore = null;
      render();
    }
  },
  async undoLog(el) {
    const id = el.dataset.id;
    const m = currentMember();
    const before = store.data.logs.find((x) => x.id === id);
    removeLocal('logs', id);
    render();
    try {
      await api('undoLog', { logId: id, memberId: m.id }, { token: store.auth.token });
    } catch (e) {
      if (before) upsert('logs', before);
      handleError(e);
      render();
    }
  },

  /* ---- Fotka / profil dítěte ---- */
  removePhoto() {
    const target = ui.kidEd || ui.editor;
    if (target) { target.foto = ''; render(); }
  },
  kidAvatar() {
    const m = currentMember();
    ui.kidEd = { jmeno: m.jmeno, avatar: m.avatar, foto: m.foto || '' };
    render();
    scrollTop();
  },
  kidAvatarPick(el) { ui.kidEd.avatar = el.dataset.v; render(); },
  kidAvatarClose() { ui.kidEd = null; render(); scrollTop(); },
  async kidAvatarSave() {
    const m = currentMember();
    const jmeno = String(ui.kidEd.jmeno || '').trim();
    if (!jmeno) return toast('Napiš svoje jméno.', 'error');
    ui.busy = true;
    render();
    try {
      const r = await api('setMyAvatar', { memberId: m.id, jmeno, avatar: ui.kidEd.avatar, foto: ui.kidEd.foto }, { token: store.auth.token });
      upsert('members', r.member);
      ui.kidEd = null;
      toast('Hotovo, vypadáš skvěle! 😎');
    } catch (e) {
      handleError(e);
    } finally {
      ui.busy = false;
      render();
      scrollTop();
    }
  },

  /* ---- Rodič: navigace ---- */
  parentTab(el) {
    Object.assign(ui, { editor: null, parentTab: el.dataset.tab });
    store.touchParentSession();
    render();
    scrollTop();
    if (ui.parentTab === 'settings') loadDevices();
    if (ui.parentTab === 'week') ensurePlanWeek();
  },
  closeEditor() {
    ui.editor = null;
    render();
    scrollTop();
  },

  /* ---- Rodič: schvalování ---- */
  approve(el) {
    const id = el.dataset.id;
    mutateLog(id, { stav: STAV.OK, schvaleno_kdy: new Date().toISOString().slice(0, 19) }, async () => {
      const r = await parentApi('approve', { logIds: [id] });
      return { log: r.logs[0] };
    }, 'Schváleno ⭐');
  },
  reject(el) {
    const id = el.dataset.id;
    mutateLog(id, { stav: STAV.NO, schvaleno_kdy: new Date().toISOString().slice(0, 19) }, () => parentApi('reject', { logId: id }), 'Označeno jako nesplněné');
  },
  approveAll() {
    const ids = waitingLogs(store.data).map((l) => l.id);
    if (!ids.length) return;
    parentAction(async () => {
      const r = await parentApi('approve', { logIds: ids });
      upsert('logs', r.logs);
      toast(`Schváleno: ${r.logs.length}× ⭐`);
    });
  },

  /* ---- Rodič: týden ---- */
  weekPrev() { ui.planWeek = addDays(ui.planWeek, -7); render(); },
  weekNext() {
    ui.planWeek = addDays(ui.planWeek, 7);
    render();
    ensurePlanWeek();
  },
  weekToday() { ui.planWeek = weekStart(localToday()); render(); },
  newAssign(el) {
    ui.editor = { kind: 'assign', id: null, clen_id: el.dataset.id, cinnost_id: '', dny: [] };
    render();
    scrollTop();
  },
  editAssign(el) {
    const a = store.data.assignments.find((x) => x.id === el.dataset.id);
    if (!a) return;
    ui.editor = { kind: 'assign', id: a.id, clen_id: a.clen_id, cinnost_id: a.cinnost_id, dny: a.dny.slice() };
    render();
    scrollTop();
  },
  assignDay(el) {
    const n = Number(el.dataset.v);
    const d = ui.editor;
    d.dny = d.dny.includes(n) ? d.dny.filter((x) => x !== n) : [...d.dny, n].sort();
    render();
  },
  async unassign(el) {
    const id = el.dataset.id;
    const before = store.data.assignments.find((x) => x.id === id);
    removeLocal('assignments', id);
    render();
    try {
      await parentApi('unassign', { id });
    } catch (e) {
      if (before) upsert('assignments', before);
      handleError(e);
      render();
    }
  },
  penalty(el) {
    const k = memberById(store.data, el.dataset.id);
    const pen = Number((store.data.settings || {}).trestne_body) || 1;
    const note = prompt(`Trestný bod pro ${k.jmeno} (−${pen}). Za co? (nepovinné)`, '');
    if (note === null) return;
    parentAction(async () => {
      const r = await parentApi('penalty', { memberId: k.id, note });
      upsert('logs', r.log);
      toast(`${k.jmeno}: −${r.log.body} trestný bod`);
    });
  },
  removePenalty(el) {
    const id = el.dataset.id;
    if (!confirm('Zrušit tento trestný bod?')) return;
    parentAction(async () => {
      await parentApi('removePenalty', { logId: id });
      removeLocal('logs', id);
      toast('Trestný bod zrušen');
    });
  },
  rotateWeek() {
    const has = (store.data.assignments || []).some((a) => a.tyden === ui.planWeek);
    if (has && !confirm('Nahradit přidělení tohoto týdne? Činnosti z minulého týdne se posunou na další dítě.')) return;
    parentAction(async () => {
      const r = await parentApi('ensureWeek', { weekStart: ui.planWeek, force: true });
      const data = store.data;
      data.assignments = data.assignments.filter((a) => a.tyden !== ui.planWeek).concat(r.assignments);
      store.data = data;
      toast(r.created ? 'Činnosti posunuty dokola ↻' : 'Minulý týden nemá nic k posunutí.');
    });
  },

  /* ---- Obecné ovládání editorů ---- */
  edPick(el) {
    if (!ui.editor) return;
    ui.editor[el.dataset.field] = el.dataset.v;
    render();
  },
  edStep(el) {
    const f = el.dataset.field;
    ui.editor[f] = Math.max(0, Math.min(100, (Number(ui.editor[f]) || 0) + Number(el.dataset.delta)));
    render();
  },

  /* ---- Členové ---- */
  editMember(el) {
    const m = memberById(store.data, el.dataset.id);
    if (!m) return;
    ui.editor = { kind: 'member', id: m.id, jmeno: m.jmeno, avatar: m.avatar, foto: m.foto || '', barva: m.barva, role: m.role, aktivni: m.aktivni, hasPin: m.hasPin, pin: '' };
    render();
    scrollTop();
  },
  newMember() {
    ui.editor = { kind: 'member', id: null, jmeno: '', avatar: AVATARS[0], foto: '', barva: COLORS[0], role: 'dite', aktivni: true, hasPin: false, pin: '' };
    render();
    scrollTop();
  },
  pickRole(el) {
    const d = ui.editor;
    d.role = el.dataset.role;
    if (d.role === 'rodic' && d.avatar === AVATARS[0]) d.avatar = '👩';
    if (d.role === 'dite' && d.avatar === '👩') d.avatar = AVATARS[0];
    render();
  },
  async toggleMemberActive() {
    const d = ui.editor;
    if (d.aktivni && !confirm(`Skrýt profil „${d.jmeno}“?`)) return;
    await saveMember({ ...d, aktivni: !d.aktivni, pin: '' });
  },

  /* ---- Činnosti ---- */
  editChore(el) {
    const c = choreById(store.data, el.dataset.id);
    if (!c) return;
    ui.editor = { kind: 'chore', id: c.id, nazev: c.nazev, emoji: c.emoji, body: c.body, popis: c.popis, aktivni: c.aktivni };
    render();
    scrollTop();
  },
  newChore() {
    ui.editor = { kind: 'chore', id: null, nazev: '', emoji: CHORE_EMOJIS[0], body: 1, popis: '', aktivni: true };
    render();
    scrollTop();
  },
  async toggleChoreActive() {
    const d = ui.editor;
    if (d.aktivni && !confirm(`Skrýt činnost „${d.nazev}“?`)) return;
    await saveChore({ ...d, aktivni: !d.aktivni });
  },

  /* ---- Nastavení ---- */
  penStep(el) {
    const cur = Number((store.data.settings || {}).trestne_body) || 1;
    const next = Math.max(1, Math.min(20, cur + Number(el.dataset.delta)));
    if (next === cur) return;
    parentAction(async () => {
      const r = await parentApi('saveSettings', { trestne_body: next });
      const data = store.data;
      data.settings = r.settings;
      store.data = data;
    });
  },
  async revokeDevice(el) {
    if (!confirm(`Odhlásit zařízení „${el.dataset.name}“? Bude na něm potřeba znovu zadat heslo domácnosti.`)) return;
    try {
      await parentApi('revokeDevice', { deviceId: el.dataset.id });
      toast('Zařízení odhlášeno');
      ui.devices = (ui.devices || []).filter((d) => d.id !== el.dataset.id);
      render();
    } catch (e) {
      handleError(e);
    }
  },
  async logoutDevice() {
    if (!confirm('Odhlásit toto zařízení? Pro další použití bude potřeba zadat heslo domácnosti.')) return;
    try {
      await api('logout', {}, { token: store.auth.token });
    } catch (e) {
      /* i offline zařízení odhlásíme aspoň lokálně */
    }
    store.clearDevice();
    ui.error = '';
    render();
  },
};

async function submitPin() {
  const member = currentMember();
  if (!member || ui.pinValue.length < 4) return;
  ui.busy = true;
  render();
  try {
    await api('verifyPin', {}, { token: store.auth.token, auth: { parentId: member.id, pin: ui.pinValue } });
    store.startParentSession(member.id, ui.pinValue);
    Object.assign(ui, { pinValue: '', error: '', parentTab: waitingLogs(store.data).length ? 'approve' : 'week', planWeek: weekStart(localToday()) });
    if (ui.parentTab === 'week') ensurePlanWeek();
  } catch (e) {
    ui.pinValue = '';
    if (e.code === 'unauthorized' || e.code === 'offline') handleError(e);
    else {
      ui.error = e.message;
      ui.pinShake = true;
    }
  } finally {
    ui.busy = false;
    render();
  }
}

async function saveMember(d) {
  if (!String(d.jmeno || '').trim()) return toast('Zadej jméno.', 'error');
  if (d.pin && !/^\d{4,8}$/.test(d.pin)) return toast('PIN musí mít 4–8 číslic.', 'error');
  await parentAction(async () => {
    const r = await parentApi('saveMember', {
      id: d.id || undefined, jmeno: d.jmeno.trim(), avatar: d.avatar, foto: d.foto || '', barva: d.barva, role: d.role, aktivni: d.aktivni, pin: d.pin || undefined,
    });
    upsert('members', r.member);
    // Změnil rodič svůj vlastní PIN? Relace musí používat nový.
    const s = store.parentSession;
    if (d.pin && s && s.parentId === r.member.id) store.startParentSession(s.parentId, d.pin);
    ui.editor = null;
    toast(d.id ? (d.aktivni === false ? 'Profil skrytý' : 'Uloženo ✓') : `${r.member.jmeno} přidán(a) ✓`);
  });
}

async function saveChore(d) {
  if (!String(d.nazev || '').trim()) return toast('Zadej název činnosti.', 'error');
  await parentAction(async () => {
    const r = await parentApi('saveChore', { id: d.id || undefined, nazev: d.nazev.trim(), emoji: d.emoji, body: d.body, popis: d.popis, aktivni: d.aktivni });
    upsert('chores', r.chore);
    ui.editor = null;
    toast(d.id ? (d.aktivni === false ? 'Činnost skrytá' : 'Uloženo ✓') : `Činnost „${r.chore.nazev}“ přidána ✓`);
  });
}

async function loadDevices() {
  ui.devices = null;
  render();
  try {
    const r = await parentApi('listDevices');
    ui.devices = r.devices.sort((a, b) => (b.current ? 1 : 0) - (a.current ? 1 : 0) || String(b.naposledy).localeCompare(String(a.naposledy)));
  } catch (e) {
    ui.devices = [];
    handleError(e);
  }
  render();
}

/* ============================================================
 * Formuláře
 * ============================================================ */

const forms = {
  saveMember: () => saveMember(ui.editor),
  saveChore: () => saveChore(ui.editor),

  assign() {
    const d = ui.editor;
    if (!d.cinnost_id) return toast('Vyber činnost.', 'error');
    parentAction(async () => {
      const r = await parentApi('assign', { id: d.id || undefined, weekStart: ui.planWeek, clen_id: d.clen_id, cinnost_id: d.cinnost_id, dny: d.dny });
      upsert('assignments', r.assignment);
      ui.editor = null;
      toast(d.id ? 'Uloženo ✓' : 'Přiděleno ✓');
    });
  },

  async login(form) {
    const fd = new FormData(form);
    const password = String(fd.get('password') || '');
    const deviceName = String(fd.get('deviceName') || '').trim();
    ui.loginDeviceName = deviceName;
    ui.busy = true;
    ui.error = '';
    render();
    try {
      const r = await api('login', { password, deviceName });
      store.auth = { token: r.token, deviceId: r.device.id };
      store.lastDeviceName = deviceName;
      ui.busy = false;
      render();
      await sync();
    } catch (e) {
      ui.error = e.message;
    } finally {
      ui.busy = false;
      render();
    }
  },
};

/* ============================================================
 * Události
 * ============================================================ */

root.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-action]');
  if (!el || el.disabled) return;
  const fn = actions[el.dataset.action];
  if (fn) {
    ev.preventDefault();
    fn(el);
  }
});

root.addEventListener('submit', (ev) => {
  const form = ev.target.closest('form[data-form]');
  if (!form) return;
  ev.preventDefault();
  const fn = forms[form.dataset.form];
  if (fn) fn(form);
});

// Psaní do polí se průběžně ukládá do konceptu (bez překreslení, ať nezmizí kurzor)
root.addEventListener('input', (ev) => {
  const el = ev.target;
  if (el.dataset.kidbind && ui.kidEd) {
    ui.kidEd[el.dataset.kidbind] = el.value;
    const pn = root.querySelector('.preview-name');
    if (pn && el.dataset.kidbind === 'jmeno') pn.textContent = el.value.trim() || 'Jméno';
    return;
  }
  const key = el.dataset.bind;
  if (!key || !ui.editor) return;
  if (el.classList.contains('emoji-input')) {
    const v = el.value.trim();
    if (!v) return;
    ui.editor[key] = v;
    const pv = root.querySelector('.preview-avatar');
    if (pv) pv.textContent = v;
    root.querySelectorAll('.emoji-grid button.on').forEach((b) => b.classList.remove('on'));
    return;
  }
  ui.editor[key] = el.value;
  if (key === 'jmeno' || key === 'nazev') {
    const pn = root.querySelector('.preview-name');
    if (pn) pn.textContent = el.value.trim() || (key === 'jmeno' ? 'Jméno' : 'Název činnosti');
  }
});

// Výběr fotky: zmenšit v zařízení a uložit do konceptu
root.addEventListener('change', async (ev) => {
  const el = ev.target;
  if (!el.matches('input[type=file][data-photo]') || !el.files || !el.files[0]) return;
  const target = ui.kidEd || ui.editor;
  if (!target) return;
  try {
    target.foto = await resizeImage(el.files[0]);
    render();
  } catch (e) {
    toast(e.message || 'Obrázek se nepodařilo načíst.', 'error');
  }
});

// Fyzická klávesnice na PIN obrazovce
document.addEventListener('keydown', (ev) => {
  if (!root.querySelector('.pin')) return;
  if (/^\d$/.test(ev.key)) actions.pinKey({ dataset: { key: ev.key } });
  else if (ev.key === 'Backspace') actions.pinKey({ dataset: { key: 'back' } });
  else if (ev.key === 'Enter') actions.pinKey({ dataset: { key: 'ok' } });
});

// Po návratu do appky obnovit data (nejvýš jednou za 30 s)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  const d = store.data;
  if (store.auth && (!d || Date.now() - (d.syncedAt || 0) > 30000)) sync({ silent: true });
  else render(); // např. vypršel rodičovský režim
});
window.addEventListener('online', () => sync({ silent: true }));

/* ============================================================
 * Start
 * ============================================================ */

render();
if (store.auth) sync({ silent: !!(store.data && store.data.logs) });

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
