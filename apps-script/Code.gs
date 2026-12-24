/**
 * Domácí práce – backend
 * ------------------------------------------------------------
 * Google Apps Script vázaný na Google Tabulku (Rozšíření → Apps Script).
 * Tabulka slouží jako databáze, tento skript jako jednoduché JSON API.
 *
 * Nasazení: viz README.md v kořeni projektu.
 */

const VERSION = '1.0.0';
const TZ = 'Europe/Prague';

const SHEETS = {
  members:     { name: 'Členové',   cols: ['id', 'jmeno', 'role', 'barva', 'avatar', 'pin_hash', 'aktivni', 'poradi', 'foto'] },
  chores:      { name: 'Činnosti',  cols: ['id', 'nazev', 'emoji', 'body', 'popis', 'aktivni', 'poradi'] },
  assignments: { name: 'Přidělení', cols: ['id', 'tyden', 'clen_id', 'cinnost_id', 'dny'] },
  logs:        { name: 'Záznamy',   cols: ['id', 'datum', 'clen_id', 'cinnost_id', 'typ', 'body', 'stav', 'kdy', 'schvalil', 'schvaleno_kdy', 'poznamka'] },
  devices:     { name: 'Zařízení',  cols: ['id', 'token_hash', 'nazev', 'vytvoreno', 'naposledy', 'aktivni'] },
  settings:    { name: 'Nastavení', cols: ['klic', 'hodnota'] },
};

// Záznam: dítě „Udělal(a) jsem“ → čeká → rodič schválí (body se připíšou) nebo „Nesplněno“ (zamítnuto, bez trestu).
// Trestný bod: samostatný záznam typu „trest“, který přidá rodič.
const STAV = { WAIT: 'ceka', OK: 'schvaleno', NO: 'zamitnuto' };
const TYP = { DONE: 'zaznam', PENALTY: 'trest' };

const LIMITS = {
  loginFails: 8,     // špatných hesel domácnosti…
  loginLockSec: 900, // …a pak pauza 15 min
  pinFails: 5,       // špatných PINů z jednoho zařízení…
  pinLockSec: 600,   // …a pak pauza 10 min
  deviceCacheSec: 600,
};

/* ============================================================
 * HTTP vstup
 * ============================================================ */

function doGet() {
  return json_({ ok: true, app: 'domaci-prace', version: VERSION });
}

function doPost(e) {
  let req;
  try {
    req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return json_(fail_('bad_request', 'Neplatný požadavek.'));
  }
  try {
    return json_({ ok: true, data: handle_(req) });
  } catch (err) {
    if (err && err.apiCode) return json_(fail_(err.apiCode, err.message));
    console.error(err && err.stack ? err.stack : err);
    return json_(fail_('server_error', 'Chyba serveru: ' + (err && err.message ? err.message : err)));
  }
}

function handle_(req) {
  const action = String(req.action || '');
  const data = req.data || {};

  if (action === 'ping') return { pong: true, today: today_(), version: VERSION };
  if (action === 'login') return login_(data);

  const device = requireDevice_(req.token);
  const ctx = { device: device };

  if (DEVICE_ACTIONS[action]) return DEVICE_ACTIONS[action](data, ctx);

  if (PARENT_ACTIONS[action]) {
    ctx.parent = requireParent_(req.auth, device);
    return PARENT_ACTIONS[action](data, ctx);
  }

  throw apiError_('unknown_action', 'Neznámá akce: ' + action);
}

/* ============================================================
 * Akce pro jakékoli přihlášené zařízení (děti i rodiče)
 * ============================================================ */

const DEVICE_ACTIONS = {
  getAll: function (data, ctx) {
    const today = today_();
    const from = isYmd_(data.from) ? data.from : addDays_(today, -56);
    const to = isYmd_(data.to) ? data.to : addDays_(today, 28);
    // aktuální týden: když ještě nemá přidělené činnosti, posunou se dokola z minulého
    try { withLock_(function () { ensureWeek_(weekStart_(today), false); }); } catch (e) { /* nevadí */ }
    return {
      today: today,
      from: from,
      to: to,
      version: VERSION,
      device: publicDevice_(ctx.device),
      settings: readSettings_(),
      members: readTable_('members').map(publicMember_),
      chores: readTable_('chores').map(publicChore_),
      assignments: readTable_('assignments').filter(function (a) { return a.tyden >= weekStart_(from) && a.tyden <= to; }).map(publicAssignment_),
      logs: readTable_('logs').filter(function (l) { return l.datum >= from && l.datum <= to; }).map(publicLog_),
    };
  },

  logout: function (data, ctx) {
    withLock_(function () { revokeDeviceById_(ctx.device.id); });
    return { loggedOut: true };
  },

  /** Dítě: „Udělal(a) jsem“ – vznikne záznam čekající na schválení. Jde opakovat kolikrát chce. */
  logDone: function (data) {
    return withLock_(function () {
      const m = activeKid_(data.memberId);
      const c = readTable_('chores').find(function (x) { return x.id === String(data.cinnost_id || '') && isYes_(x.aktivni); });
      if (!c) throw apiError_('bad_request', 'Neznámá činnost.');
      const log = {
        id: newId_(), datum: today_(), clen_id: m.id, cinnost_id: c.id, typ: TYP.DONE, body: Number(c.body) || 0,
        stav: STAV.WAIT, kdy: nowIso_(), schvalil: '', schvaleno_kdy: '', poznamka: '',
      };
      insert_('logs', log);
      return { log: publicLog_(log) };
    });
  },

  /** Dítě vezme zpět svůj záznam, dokud ho rodič neschválil. */
  undoLog: function (data) {
    return withLock_(function () {
      const l = findById_('logs', data.logId);
      if (l.clen_id !== String(data.memberId || '') || l.typ !== TYP.DONE) throw apiError_('not_yours', 'Tenhle záznam patří někomu jinému.');
      if (l.stav !== STAV.WAIT) throw apiError_('bad_state', 'Záznam už rodič vyřídil.');
      deleteRows_('logs', [l]);
      return { deleted: l.id };
    });
  },

  /** Dítě si samo změní svůj profil: jméno, obrázek (emoji) a fotku. Barvu a roli mění jen rodič. */
  setMyAvatar: function (data) {
    const foto = cleanFoto_(data.foto);
    return withLock_(function () {
      const m = findById_('members', data.memberId);
      if (m.role !== 'dite' || !isYes_(m.aktivni)) throw apiError_('forbidden', 'Svůj profil si tady mění jen děti.');
      if (data.jmeno !== undefined) {
        const jmeno = cleanStr_(data.jmeno, 30);
        if (!jmeno) throw apiError_('bad_request', 'Zadej jméno.');
        const taken = readTable_('members').some(function (x) {
          return x.id !== m.id && isYes_(x.aktivni) && x.jmeno.toLowerCase() === jmeno.toLowerCase();
        });
        if (taken) throw apiError_('bad_request', 'Jméno „' + jmeno + '“ už má někdo jiný.');
        m.jmeno = jmeno;
      }
      if (data.avatar !== undefined) m.avatar = cleanStr_(data.avatar, 16) || m.avatar;
      if (foto !== undefined) m.foto = foto;
      writeRow_('members', m);
      return { member: publicMember_(m) };
    });
  },
};

/* ============================================================
 * Akce jen pro rodiče (vyžadují parentId + PIN)
 * ============================================================ */

const PARENT_ACTIONS = {
  verifyPin: function (data, ctx) {
    return { member: publicMember_(ctx.parent) };
  },

  /** Schválení záznamů – body se připíšou. */
  approve: function (data, ctx) {
    const ids = [].concat(data.logIds || data.logId || []).map(String);
    if (!ids.length) throw apiError_('bad_request', 'Chybí záznamy ke schválení.');
    return withLock_(function () {
      const all = readTable_('logs');
      const out = [];
      ids.forEach(function (id) {
        const l = all.find(function (x) { return x.id === id; });
        if (!l || l.typ !== TYP.DONE || l.stav === STAV.OK) return;
        l.stav = STAV.OK;
        l.schvalil = ctx.parent.id;
        l.schvaleno_kdy = nowIso_();
        writeRow_('logs', l);
        out.push(publicLog_(l));
      });
      return { logs: out };
    });
  },

  /** „Nesplněno“ – záznam se zamítne, body se nepřipíšou (bez trestu). */
  reject: function (data, ctx) {
    return withLock_(function () {
      const l = findById_('logs', data.logId);
      if (l.typ !== TYP.DONE) throw apiError_('bad_request', 'Tohle není záznam činnosti.');
      l.stav = STAV.NO;
      l.schvalil = ctx.parent.id;
      l.schvaleno_kdy = nowIso_();
      l.poznamka = cleanStr_(data.note, 200);
      writeRow_('logs', l);
      return { log: publicLog_(l) };
    });
  },

  /** Trestný bod pro dítě (volitelně k činnosti a s poznámkou). */
  penalty: function (data, ctx) {
    return withLock_(function () {
      const m = activeKid_(data.memberId);
      const settings = readSettings_();
      const log = {
        id: newId_(), datum: today_(), clen_id: m.id, cinnost_id: String(data.cinnost_id || ''), typ: TYP.PENALTY,
        body: Math.max(1, Number(settings.trestne_body) || 1), stav: STAV.OK, kdy: nowIso_(),
        schvalil: ctx.parent.id, schvaleno_kdy: nowIso_(), poznamka: cleanStr_(data.note, 200),
      };
      insert_('logs', log);
      return { log: publicLog_(log) };
    });
  },

  /** Zrušení trestného bodu (omyl). */
  removePenalty: function (data) {
    return withLock_(function () {
      const l = findById_('logs', data.logId);
      if (l.typ !== TYP.PENALTY) throw apiError_('bad_request', 'Tohle není trestný bod.');
      deleteRows_('logs', [l]);
      return { deleted: l.id };
    });
  },

  /** Přidělení činnosti dítěti na týden (dny: [] = celý týden, jinak čísla 1–7). */
  assign: function (data) {
    if (!isYmd_(data.weekStart)) throw apiError_('bad_request', 'Neplatný týden.');
    const ws = weekStart_(data.weekStart);
    const dny = cleanDays_(data.dny);
    return withLock_(function () {
      activeMember_(data.clen_id);
      if (!readTable_('chores').some(function (c) { return c.id === String(data.cinnost_id) && isYes_(c.aktivni); })) throw apiError_('bad_request', 'Neznámá činnost.');
      const all = readTable_('assignments');
      let a = data.id ? all.find(function (x) { return x.id === String(data.id); }) : null;
      if (data.id && !a) throw apiError_('not_found', 'Přidělení nenalezeno.');
      if (!a) {
        a = all.find(function (x) { return x.tyden === ws && x.clen_id === String(data.clen_id) && x.cinnost_id === String(data.cinnost_id); });
      }
      if (a) {
        a.clen_id = String(data.clen_id);
        a.cinnost_id = String(data.cinnost_id);
        a.dny = dny;
        writeRow_('assignments', a);
      } else {
        a = { id: newId_(), tyden: ws, clen_id: String(data.clen_id), cinnost_id: String(data.cinnost_id), dny: dny };
        insert_('assignments', a);
      }
      return { assignment: publicAssignment_(a) };
    });
  },

  unassign: function (data) {
    return withLock_(function () {
      const a = findById_('assignments', data.id);
      deleteRows_('assignments', [a]);
      return { deleted: a.id };
    });
  },

  /** Připraví týden: když je prázdný, posune činnosti dokola z minulého. force = přepsat znovu rotací. */
  ensureWeek: function (data) {
    if (!isYmd_(data.weekStart)) throw apiError_('bad_request', 'Neplatný týden.');
    const ws = weekStart_(data.weekStart);
    return withLock_(function () {
      const created = ensureWeek_(ws, !!data.force);
      return { created: created, assignments: readTable_('assignments').filter(function (a) { return a.tyden === ws; }).map(publicAssignment_) };
    });
  },

  /** Vytvoření nebo úprava činnosti. */
  saveChore: function (data) {
    const nazev = cleanStr_(data.nazev, 40);
    if (!nazev) throw apiError_('bad_request', 'Zadej název činnosti.');
    const body = Math.round(Number(data.body));
    if (!(body >= 0 && body <= 100)) throw apiError_('bad_request', 'Body musí být 0–100.');
    return withLock_(function () {
      const all = readTable_('chores');
      if (all.some(function (c) { return c.id !== data.id && isYes_(c.aktivni) && c.nazev.toLowerCase() === nazev.toLowerCase(); })) {
        throw apiError_('bad_request', 'Činnost „' + nazev + '“ už existuje.');
      }
      let c;
      if (data.id) {
        c = findById_('chores', data.id);
      } else {
        c = { id: newId_(), aktivni: 'ano', poradi: all.reduce(function (mx, x) { return Math.max(mx, Number(x.poradi) || 0); }, 0) + 1 };
        insert_('chores', c);
      }
      c.nazev = nazev;
      c.emoji = cleanStr_(data.emoji, 16) || '✅';
      c.body = body;
      c.popis = cleanStr_(data.popis, 200);
      if (data.aktivni !== undefined) c.aktivni = data.aktivni ? 'ano' : 'ne';
      writeRow_('chores', c);
      return { chore: publicChore_(c) };
    });
  },

  saveSettings: function (data) {
    const allowed = {
      nazev_domacnosti: function (v) { return cleanStr_(v, 40) || 'Naše domácnost'; },
      trestne_body: function (v) { const n = Math.round(Number(v)); return String(n >= 1 && n <= 20 ? n : 1); },
    };
    return withLock_(function () {
      const rows = readTable_('settings');
      Object.keys(data || {}).forEach(function (k) {
        if (!allowed[k]) return;
        const val = allowed[k](data[k]);
        const r = rows.find(function (x) { return x.klic === k; });
        if (r) { r.hodnota = val; writeRow_('settings', r); }
        else insert_('settings', { klic: k, hodnota: val });
      });
      return { settings: readSettings_() };
    });
  },

  /** Vytvoření nebo úprava člena (jméno, avatar, barva, skrytí, PIN rodiče). */
  saveMember: function (data, ctx) {
    const jmeno = cleanStr_(data.jmeno, 30);
    if (!jmeno) throw apiError_('bad_request', 'Zadej jméno.');
    const avatar = cleanStr_(data.avatar, 16) || '🙂';
    const barva = /^#[0-9a-f]{6}$/i.test(String(data.barva || '')) ? String(data.barva) : '#8a8aa0';
    const pin = data.pin === undefined || data.pin === null ? '' : String(data.pin).trim();
    const foto = cleanFoto_(data.foto);
    if (pin && !/^\d{4,8}$/.test(pin)) throw apiError_('bad_request', 'PIN musí mít 4–8 číslic.');

    return withLock_(function () {
      const all = readTable_('members');
      if (all.some(function (m) { return m.id !== data.id && isYes_(m.aktivni) && m.jmeno.toLowerCase() === jmeno.toLowerCase(); })) {
        throw apiError_('bad_request', 'Člen se jménem „' + jmeno + '“ už existuje.');
      }
      let m;
      if (data.id) {
        m = findById_('members', data.id);
        const aktivni = data.aktivni === undefined ? isYes_(m.aktivni) : !!data.aktivni;
        if (!aktivni && m.id === ctx.parent.id) throw apiError_('bad_request', 'Nemůžeš skrýt sám sebe.');
        m.jmeno = jmeno;
        m.avatar = avatar;
        m.barva = barva;
        m.aktivni = aktivni ? 'ano' : 'ne';
      } else {
        const role = data.role === 'rodic' ? 'rodic' : 'dite';
        if (role === 'rodic' && !pin) throw apiError_('bad_request', 'Nový rodič potřebuje PIN.');
        m = {
          id: newId_(), jmeno: jmeno, role: role, barva: barva, avatar: avatar, pin_hash: '', aktivni: 'ano',
          poradi: all.reduce(function (mx, x) { return Math.max(mx, Number(x.poradi) || 0); }, 0) + 1,
        };
        insert_('members', m);
      }
      if (foto !== undefined) m.foto = foto;
      if (pin) {
        if (m.role !== 'rodic') throw apiError_('bad_request', 'PIN mají jen rodiče.');
        m.pin_hash = pinHash_(m.id, pin);
      }
      writeRow_('members', m);
      return { member: publicMember_(m) };
    });
  },

  listDevices: function (data, ctx) {
    return {
      devices: readTable_('devices')
        .filter(function (d) { return isYes_(d.aktivni); })
        .map(function (d) {
          const p = publicDevice_(d);
          p.current = d.id === ctx.device.id;
          return p;
        }),
    };
  },

  revokeDevice: function (data) {
    withLock_(function () { revokeDeviceById_(String(data.deviceId || '')); });
    return { revoked: data.deviceId };
  },
};

/* ============================================================
 * Přihlášení zařízení a rodičů
 * ============================================================ */

function login_(data) {
  const cache = CacheService.getScriptCache();
  const fails = Number(cache.get('login_fails') || 0);
  if (fails >= LIMITS.loginFails) throw apiError_('locked', 'Příliš mnoho špatných pokusů. Zkus to znovu za 15 minut.');

  const stored = PropertiesService.getScriptProperties().getProperty('HOUSEHOLD_PW_HASH');
  if (!stored) throw apiError_('not_configured', 'Heslo domácnosti ještě není nastavené (v tabulce: menu Domácí práce).');

  const pw = String(data.password || '');
  if (!pw || hash_('pw:' + pw) !== stored) {
    cache.put('login_fails', String(fails + 1), LIMITS.loginLockSec);
    Utilities.sleep(600);
    throw apiError_('bad_password', 'Špatné heslo.');
  }

  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const now = nowIso_();
  const dev = {
    id: newId_(),
    token_hash: hash_('tok:' + token),
    nazev: cleanStr_(data.deviceName, 40) || 'Zařízení',
    vytvoreno: now,
    naposledy: now,
    aktivni: 'ano',
  };
  withLock_(function () { insert_('devices', dev); });
  return { token: token, device: publicDevice_(dev) };
}

function requireDevice_(token) {
  if (!token) throw apiError_('unauthorized', 'Zařízení není přihlášené.');
  const th = hash_('tok:' + String(token));
  const cache = CacheService.getScriptCache();
  const cached = cache.get('dev_' + th);
  let dev;
  if (cached) {
    dev = JSON.parse(cached);
  } else {
    dev = readTable_('devices').find(function (d) { return d.token_hash === th && isYes_(d.aktivni); });
    if (!dev) throw apiError_('unauthorized', 'Zařízení není přihlášené nebo bylo odhlášeno.');
    dev = { id: dev.id, nazev: dev.nazev, vytvoreno: dev.vytvoreno, naposledy: dev.naposledy };
    cache.put('dev_' + th, JSON.stringify(dev), LIMITS.deviceCacheSec);
  }
  // „naposledy aktivní“ zapisujeme nejvýš jednou za hodinu
  if (!cache.get('touch_' + dev.id)) {
    cache.put('touch_' + dev.id, '1', 3600);
    try {
      withLock_(function () {
        const d = readTable_('devices').find(function (x) { return x.id === dev.id; });
        if (d) { d.naposledy = nowIso_(); writeRow_('devices', d); }
      });
    } catch (e) { /* nevadí */ }
  }
  return dev;
}

function requireParent_(auth, device) {
  auth = auth || {};
  const cache = CacheService.getScriptCache();
  const key = 'pin_fails_' + device.id;
  const fails = Number(cache.get(key) || 0);
  if (fails >= LIMITS.pinFails) throw apiError_('pin_locked', 'Příliš mnoho špatných PINů. Zkus to za 10 minut.');

  const m = readTable_('members').find(function (x) { return x.id === String(auth.parentId || ''); });
  if (!m || m.role !== 'rodic' || !isYes_(m.aktivni)) throw apiError_('forbidden', 'Tohle může jen rodič.');
  if (!m.pin_hash) throw apiError_('no_pin', 'Rodič ' + m.jmeno + ' nemá nastavený PIN (v tabulce: menu Domácí práce).');
  if (pinHash_(m.id, auth.pin) !== m.pin_hash) {
    cache.put(key, String(fails + 1), LIMITS.pinLockSec);
    throw apiError_('bad_pin', 'Špatný PIN.');
  }
  cache.remove(key);
  return m;
}

function revokeDeviceById_(id) {
  const d = readTable_('devices').find(function (x) { return x.id === id; });
  if (!d) throw apiError_('not_found', 'Zařízení nenalezeno.');
  d.aktivni = 'ne';
  writeRow_('devices', d);
  CacheService.getScriptCache().remove('dev_' + d.token_hash);
}

function setHouseholdPassword_(pw) {
  pw = String(pw || '');
  if (pw.length < 6) throw new Error('Heslo musí mít aspoň 6 znaků.');
  PropertiesService.getScriptProperties().setProperty('HOUSEHOLD_PW_HASH', hash_('pw:' + pw));
  CacheService.getScriptCache().remove('login_fails');
}

function setParentPin_(memberId, pin) {
  pin = String(pin || '');
  if (!/^\d{4,8}$/.test(pin)) throw new Error('PIN musí mít 4–8 číslic.');
  withLock_(function () {
    const m = findById_('members', memberId);
    if (m.role !== 'rodic') throw new Error(m.jmeno + ' není rodič (sloupec role = rodic).');
    m.pin_hash = pinHash_(m.id, pin);
    writeRow_('members', m);
  });
}

function revokeAllDevices_() {
  withLock_(function () {
    readTable_('devices').forEach(function (d) {
      if (isYes_(d.aktivni)) {
        d.aktivni = 'ne';
        writeRow_('devices', d);
        CacheService.getScriptCache().remove('dev_' + d.token_hash);
      }
    });
  });
}

function pinHash_(memberId, pin) {
  return hash_('pin:' + memberId + ':' + String(pin || ''));
}

/* ============================================================
 * Menu v tabulce
 * ============================================================ */

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('🏠 Domácí práce')
    .addItem('1) Připravit tabulku', 'menuSetup')
    .addItem('2) Nastavit heslo domácnosti', 'menuSetPassword')
    .addItem('3) Nastavit PIN rodiče', 'menuSetPin')
    .addSeparator()
    .addItem('Odhlásit všechna zařízení', 'menuRevokeAll')
    .addToUi();
}

function menuSetup() {
  const created = setupSheets_();
  SpreadsheetApp.getUi().alert('Hotovo ✅',
    'Listy jsou připravené.' + (created.seeded ? '\n\nVložil jsem ukázkové členy, činnosti a přidělení na tento týden – jména si můžete změnit v aplikaci.' : '') +
    '\n\nDalší krok: nastav heslo domácnosti a PINy rodičů.', SpreadsheetApp.getUi().ButtonSet.OK);
}

function menuSetPassword() {
  const ui = SpreadsheetApp.getUi();
  const r = ui.prompt('Heslo domácnosti', 'Zadej heslo (aspoň 6 znaků). Bude ho potřeba zadat jednou na každém mobilu/tabletu.', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  try {
    setHouseholdPassword_(r.getResponseText().trim());
    ui.alert('Heslo nastaveno ✅', 'Už přihlášená zařízení zůstávají přihlášená. Pokud je chceš odhlásit, použij „Odhlásit všechna zařízení“.', ui.ButtonSet.OK);
  } catch (e) {
    ui.alert('Chyba', e.message, ui.ButtonSet.OK);
  }
}

function menuSetPin() {
  const ui = SpreadsheetApp.getUi();
  const parents = readTable_('members').filter(function (m) { return m.role === 'rodic'; });
  if (!parents.length) { ui.alert('V listu Členové není nikdo s rolí „rodic“.'); return; }
  const names = parents.map(function (m) { return m.jmeno; }).join(', ');
  const r1 = ui.prompt('PIN rodiče', 'Pro koho? (' + names + ')', ui.ButtonSet.OK_CANCEL);
  if (r1.getSelectedButton() !== ui.Button.OK) return;
  const who = r1.getResponseText().trim().toLowerCase();
  const m = parents.find(function (p) { return p.jmeno.toLowerCase() === who; });
  if (!m) { ui.alert('Rodič „' + r1.getResponseText() + '“ nenalezen.'); return; }
  const r2 = ui.prompt('PIN pro ' + m.jmeno, 'Zadej PIN (4–8 číslic):', ui.ButtonSet.OK_CANCEL);
  if (r2.getSelectedButton() !== ui.Button.OK) return;
  try {
    setParentPin_(m.id, r2.getResponseText().trim());
    ui.alert('PIN pro ' + m.jmeno + ' nastaven ✅');
  } catch (e) {
    ui.alert('Chyba', e.message, ui.ButtonSet.OK);
  }
}

function menuRevokeAll() {
  const ui = SpreadsheetApp.getUi();
  const r = ui.alert('Odhlásit všechna zařízení?', 'Na každém mobilu bude potřeba znovu zadat heslo domácnosti.', ui.ButtonSet.YES_NO);
  if (r !== ui.Button.YES) return;
  revokeAllDevices_();
  ui.alert('Všechna zařízení odhlášena.');
}

/* ============================================================
 * Příprava tabulky
 * ============================================================ */

function setupSheets_() {
  const ss = SpreadsheetApp.getActive();
  Object.keys(SHEETS).forEach(function (key) {
    const def = SHEETS[key];
    let sh = ss.getSheetByName(def.name);
    if (!sh) sh = ss.insertSheet(def.name);
    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, def.cols.length).setValues([def.cols]);
    } else {
      // doplnění chybějících sloupců (při aktualizaci na novou verzi)
      const head = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0].map(String);
      def.cols.forEach(function (c) {
        if (head.indexOf(c) === -1) {
          head.push(c);
          sh.getRange(1, head.length, 1, 1).setValues([[c]]);
        }
      });
    }
    sh.getRange(1, 1, 1, sh.getLastColumn()).setFontWeight('bold').setBackground('#e8f0fe');
    sh.setFrozenRows(1);
    // vše jako text, ať Tabulky nepřevádí data a čísla po svém
    sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns()).setNumberFormat('@');
  });
  return { seeded: seed_() };
}

function seed_() {
  if (readTable_('members').length || readTable_('chores').length) return false;

  const members = [
    { jmeno: 'Máma', role: 'rodic', barva: '#e76f51', avatar: '👩' },
    { jmeno: 'Táta', role: 'rodic', barva: '#2a9d8f', avatar: '👨' },
    { jmeno: 'Dítě 1', role: 'dite', barva: '#f4a261', avatar: '🦊' },
    { jmeno: 'Dítě 2', role: 'dite', barva: '#8e7dbe', avatar: '🐼' },
    { jmeno: 'Dítě 3', role: 'dite', barva: '#5fb85a', avatar: '🐸' },
  ].map(function (m, i) {
    m.id = newId_(); m.pin_hash = ''; m.aktivni = 'ano'; m.poradi = i + 1; m.foto = '';
    return m;
  });
  insertMany_('members', members);

  const chores = [
    { nazev: 'Nádobí', emoji: '🍽️', popis: 'Umýt nebo naskládat do myčky' },
    { nazev: 'Vynést odpadky', emoji: '🗑️', popis: 'Včetně tříděného' },
    { nazev: 'Vysávání', emoji: '🧹', popis: 'Obývák a chodba' },
    { nazev: 'Uklidit pokoj', emoji: '🛏️', popis: '' },
    { nazev: 'Prostřít stůl', emoji: '🍴', popis: '' },
    { nazev: 'Prádlo', emoji: '🧺', popis: 'Pověsit nebo složit' },
  ].map(function (c, i) {
    c.id = newId_(); c.body = 1; c.aktivni = 'ano'; c.poradi = i + 1;
    return c;
  });
  insertMany_('chores', chores);

  insertMany_('settings', [{ klic: 'nazev_domacnosti', hodnota: 'Naše domácnost' }, { klic: 'trestne_body', hodnota: '1' }]);

  // ukázkové přidělení na tento týden: každé dítě má svou hlavní činnost
  const kids = members.filter(function (m) { return m.role === 'dite'; });
  const ws = weekStart_(today_());
  insertMany_('assignments', kids.map(function (k, i) {
    return { id: newId_(), tyden: ws, clen_id: k.id, cinnost_id: chores[i].id, dny: '' };
  }));
  return true;
}

/* ============================================================
 * Práce s listy
 * ============================================================ */

function sheet_(key) {
  const def = SHEETS[key];
  const sh = SpreadsheetApp.getActive().getSheetByName(def.name);
  if (!sh) throw apiError_('not_configured', 'Chybí list „' + def.name + '“. V tabulce spusť menu Domácí práce → Připravit tabulku.');
  return sh;
}

function header_(sh) {
  const lastCol = sh.getLastColumn();
  if (!lastCol) return [];
  return sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h).trim(); });
}

/** Načte list jako pole objektů podle záhlaví. Každý objekt má navíc _row (číslo řádku). */
function readTable_(key) {
  const sh = sheet_(key);
  const values = sh.getDataRange().getValues();
  if (values.length < 2) return [];
  const head = values[0].map(function (h) { return String(h).trim(); });
  const out = [];
  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    if (row.every(function (v) { return v === '' || v === null; })) continue;
    const o = { _row: i + 1 };
    head.forEach(function (h, j) { if (h) o[h] = cell_(row[j]); });
    out.push(o);
  }
  return out;
}

function insert_(key, obj) {
  const sh = sheet_(key);
  const head = header_(sh);
  const row = head.map(function (h) { return obj[h] === undefined || obj[h] === null ? '' : String(obj[h]); });
  const r = sh.getLastRow() + 1;
  sh.getRange(r, 1, 1, row.length).setNumberFormat('@').setValues([row]);
  obj._row = r;
  return obj;
}

function writeRow_(key, obj) {
  const sh = sheet_(key);
  const head = header_(sh);
  const current = sh.getRange(obj._row, 1, 1, head.length).getValues()[0];
  const row = head.map(function (h, j) {
    if (!h || obj[h] === undefined) return current[j];
    return obj[h] === null ? '' : String(obj[h]);
  });
  sh.getRange(obj._row, 1, 1, row.length).setNumberFormat('@').setValues([row]);
}

function insertMany_(key, objs) {
  if (!objs.length) return;
  const sh = sheet_(key);
  const head = header_(sh);
  const values = objs.map(function (obj) {
    return head.map(function (h) { return obj[h] === undefined || obj[h] === null ? '' : String(obj[h]); });
  });
  const r = sh.getLastRow() + 1;
  sh.getRange(r, 1, values.length, head.length).setNumberFormat('@').setValues(values);
}

/** Smaže řádky (objekty z readTable_) – odspodu, ať se čísla řádků neposouvají. */
function deleteRows_(key, objs) {
  const sh = sheet_(key);
  objs.map(function (o) { return o._row; }).sort(function (a, b) { return b - a; }).forEach(function (r) { sh.deleteRow(r); });
}

/** Aktivní dítě podle id (jinak chyba). */
function activeKid_(id) {
  const m = activeMember_(id);
  if (m.role !== 'dite') throw apiError_('forbidden', 'Tohle je jen pro děti.');
  return m;
}

function activeMember_(id) {
  const m = readTable_('members').find(function (x) { return x.id === String(id || '') && isYes_(x.aktivni); });
  if (!m) throw apiError_('bad_request', 'Neznámý člen.');
  return m;
}

/** Dny týdne jako text „1,3,5“ (1 = pondělí). Prázdné = celý týden. */
function cleanDays_(v) {
  const arr = [].concat(v || []).map(Number).filter(function (n) { return n >= 1 && n <= 7; });
  const uniq = arr.filter(function (n, i) { return arr.indexOf(n) === i; }).sort();
  return uniq.length === 7 ? '' : uniq.join(',');
}

/**
 * Když týden ws nemá žádná přidělení, vezme poslední dřívější týden, který je má,
 * a posune činnosti dokola: co mělo 1. dítě, dostane 2., …, poslední → 1.
 * force = smaže přidělení týdne a vytvoří je znovu rotací.
 */
function ensureWeek_(ws, force) {
  const all = readTable_('assignments');
  const current = all.filter(function (a) { return a.tyden === ws; });
  if (current.length && !force) return 0;
  const prevWeeks = all.map(function (a) { return a.tyden; }).filter(function (t) { return t < ws; }).sort();
  if (!prevWeeks.length) return 0;
  const prevWs = prevWeeks[prevWeeks.length - 1];
  const kids = readTable_('members')
    .filter(function (m) { return m.role === 'dite' && isYes_(m.aktivni); })
    .sort(function (a, b) { return (Number(a.poradi) || 0) - (Number(b.poradi) || 0); })
    .map(function (m) { return m.id; });
  if (force && current.length) deleteRows_('assignments', current);
  const rows = all.filter(function (a) { return a.tyden === prevWs; }).map(function (a) {
    const i = kids.indexOf(a.clen_id);
    const clen = i >= 0 && kids.length ? kids[(i + 1) % kids.length] : a.clen_id;
    return { id: newId_(), tyden: ws, clen_id: clen, cinnost_id: a.cinnost_id, dny: a.dny };
  });
  insertMany_('assignments', rows);
  return rows.length;
}

function findById_(key, id) {
  const o = readTable_(key).find(function (x) { return x.id === String(id || ''); });
  if (!o) throw apiError_('not_found', 'Záznam nenalezen (možná ho mezitím někdo smazal).');
  return o;
}

function readSettings_() {
  const out = { nazev_domacnosti: 'Naše domácnost', trestne_body: '1' };
  try {
    readTable_('settings').forEach(function (r) { if (r.klic) out[r.klic] = r.hodnota; });
  } catch (e) { /* list nemusí existovat */ }
  return out;
}

/* ============================================================
 * Převody na veřejný tvar (bez citlivých polí)
 * ============================================================ */

function publicMember_(m) {
  return {
    id: m.id, jmeno: m.jmeno, role: m.role === 'rodic' ? 'rodic' : 'dite', barva: m.barva || '#888888',
    avatar: m.avatar || '🙂', aktivni: isYes_(m.aktivni), poradi: Number(m.poradi) || 0, hasPin: !!m.pin_hash,
    foto: m.foto || '',
  };
}

function publicChore_(c) {
  return {
    id: c.id, nazev: c.nazev, emoji: c.emoji || '✅', body: Number(c.body) || 0, popis: c.popis || '',
    aktivni: isYes_(c.aktivni), poradi: Number(c.poradi) || 0,
  };
}

function publicAssignment_(a) {
  return {
    id: a.id, tyden: a.tyden, clen_id: a.clen_id, cinnost_id: a.cinnost_id,
    dny: String(a.dny || '').split(',').map(Number).filter(function (n) { return n >= 1 && n <= 7; }),
  };
}

function publicLog_(l) {
  return {
    id: l.id, datum: l.datum, clen_id: l.clen_id, cinnost_id: l.cinnost_id, typ: l.typ || TYP.DONE,
    body: Number(l.body) || 0, stav: l.stav || STAV.WAIT, kdy: l.kdy || '', schvalil: l.schvalil || '',
    schvaleno_kdy: l.schvaleno_kdy || '', poznamka: l.poznamka || '',
  };
}

function publicDevice_(d) {
  return { id: d.id, nazev: d.nazev, vytvoreno: d.vytvoreno || '', naposledy: d.naposledy || '' };
}

/* ============================================================
 * Pomocné funkce
 * ============================================================ */

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function fail_(code, message) {
  return { ok: false, error: code, message: message };
}

function apiError_(code, message) {
  const e = new Error(message);
  e.apiCode = code;
  return e;
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function salt_() {
  const props = PropertiesService.getScriptProperties();
  let s = props.getProperty('SALT');
  if (!s) {
    s = Utilities.getUuid() + Utilities.getUuid();
    props.setProperty('SALT', s);
  }
  return s;
}

function hash_(s) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt_() + '|' + s, Utilities.Charset.UTF_8);
  return bytes.map(function (b) { return ((b + 256) % 256).toString(16).padStart(2, '0'); }).join('');
}

function newId_() {
  return Utilities.getUuid().replace(/-/g, '').slice(0, 12);
}

function cell_(v) {
  if (v === null || v === undefined) return '';
  if (Object.prototype.toString.call(v) === '[object Date]') return Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
  return String(v).trim();
}

function cleanStr_(s, max) {
  return String(s || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max || 100);
}

/**
 * Fotka profilu jako data URL (aplikace ji předem zmenší na malý čtverec).
 * undefined = beze změny, '' = smazat. Buňka v Tabulkách unese max. 50 000 znaků.
 */
function cleanFoto_(v) {
  if (v === undefined || v === null) return undefined;
  const s = String(v);
  if (s === '') return '';
  if (s.length > 45000) throw apiError_('bad_request', 'Obrázek je moc velký.');
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+\/=]+$/.test(s)) throw apiError_('bad_request', 'Neplatný obrázek.');
  return s;
}

function isYes_(v) {
  const s = String(v).trim().toLowerCase();
  return s === 'ano' || s === 'true' || s === '1' || s === 'yes';
}

function isYmd_(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

function today_() {
  return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
}

function nowIso_() {
  return Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd'T'HH:mm:ss");
}

function dayDiff_(a, b) {
  const pa = a.split('-').map(Number);
  const pb = b.split('-').map(Number);
  return Math.round((Date.UTC(pb[0], pb[1] - 1, pb[2]) - Date.UTC(pa[0], pa[1] - 1, pa[2])) / 86400000);
}

function addDays_(ymd, n) {
  const p = ymd.split('-').map(Number);
  return new Date(Date.UTC(p[0], p[1] - 1, p[2] + n)).toISOString().slice(0, 10);
}

/** Pondělí týdne, do kterého patří datum. */
function weekStart_(ymd) {
  const p = ymd.split('-').map(Number);
  const dow = new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay(); // 0 = neděle
  return addDays_(ymd, -((dow + 6) % 7));
}
