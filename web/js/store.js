// Lokální úložiště v zařízení.
//  - auth (token zařízení) a data: localStorage → přežijí zavření appky
//  - rodičovská relace (PIN): sessionStorage + časový limit → po chvíli nečinnosti se zamkne

const K = { auth: 'dp.auth', data: 'dp.data', profile: 'dp.profile', parent: 'dp.parent', deviceName: 'dp.deviceName' };
export const PARENT_TTL_MS = 15 * 60 * 1000;

function read(storage, key) {
  try {
    const v = storage.getItem(key);
    return v ? JSON.parse(v) : null;
  } catch (e) {
    return null;
  }
}

function write(storage, key, value) {
  try {
    if (value === null || value === undefined) storage.removeItem(key);
    else storage.setItem(key, JSON.stringify(value));
  } catch (e) {
    /* plné nebo zakázané úložiště – appka pojede bez cache */
  }
}

export const store = {
  get auth() { return read(localStorage, K.auth); },
  set auth(v) { write(localStorage, K.auth, v); },

  get data() { return read(localStorage, K.data); },
  set data(v) { write(localStorage, K.data, v); },

  get profileId() { return read(localStorage, K.profile); },
  set profileId(v) { write(localStorage, K.profile, v); },

  get lastDeviceName() { return read(localStorage, K.deviceName); },
  set lastDeviceName(v) { write(localStorage, K.deviceName, v); },

  get parentSession() {
    const s = read(sessionStorage, K.parent);
    if (!s || s.exp < Date.now()) return null;
    return s;
  },
  set parentSession(v) { write(sessionStorage, K.parent, v); },

  startParentSession(parentId, pin) {
    this.parentSession = { parentId, pin, exp: Date.now() + PARENT_TTL_MS };
  },
  touchParentSession() {
    const s = this.parentSession;
    if (s) this.parentSession = { ...s, exp: Date.now() + PARENT_TTL_MS };
  },
  endParentSession() { this.parentSession = null; },

  /** Odhlášení zařízení – smaže token, data i výběr profilu. */
  clearDevice() {
    this.auth = null;
    this.data = null;
    this.profileId = null;
    this.parentSession = null;
  },
};
