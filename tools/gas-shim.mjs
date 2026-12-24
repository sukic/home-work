// Napodobení Google Apps Script služeb v Node.js – jen pro lokální vývoj a testy.
// Spustí apps-script/Code.gs ve virtuálním kontextu nad tabulkou uloženou v JSON souboru.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CODE_PATH = path.join(__dirname, '..', 'apps-script', 'Code.gs');

export function createGas({ dataFile = null } = {}) {
  let db = { sheets: {}, order: [], props: {} };
  if (dataFile && fs.existsSync(dataFile)) db = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
  const save = () => { if (dataFile) fs.writeFileSync(dataFile, JSON.stringify(db, null, 1)); };

  const cacheStore = new Map();

  class Range {
    constructor(sheet, r, c, nr, nc) { Object.assign(this, { sheet, r, c, nr, nc }); }
    getValues() {
      const rows = db.sheets[this.sheet.name];
      const out = [];
      for (let i = 0; i < this.nr; i++) {
        const row = rows[this.r - 1 + i] || [];
        const o = [];
        for (let j = 0; j < this.nc; j++) { const v = row[this.c - 1 + j]; o.push(v === undefined ? '' : v); }
        out.push(o);
      }
      return out;
    }
    setValues(vals) {
      if (vals.length !== this.nr || vals[0].length !== this.nc) throw new Error(`setValues: rozměry nesedí (${vals.length}x${vals[0].length} vs ${this.nr}x${this.nc})`);
      const rows = db.sheets[this.sheet.name];
      for (let i = 0; i < this.nr; i++) {
        const ri = this.r - 1 + i;
        while (rows.length <= ri) rows.push([]);
        for (let j = 0; j < this.nc; j++) rows[ri][this.c - 1 + j] = vals[i][j];
      }
      save();
      return this;
    }
    setNumberFormat() { return this; }
    setFontWeight() { return this; }
    setBackground() { return this; }
  }

  class Sheet {
    constructor(name) { this.name = name; }
    rows() { return db.sheets[this.name]; }
    getLastRow() {
      const rows = this.rows();
      for (let i = rows.length - 1; i >= 0; i--) if ((rows[i] || []).some((v) => v !== '' && v !== undefined && v !== null)) return i + 1;
      return 0;
    }
    getLastColumn() { return this.rows().reduce((m, r) => { let k = 0; (r || []).forEach((v, j) => { if (v !== '' && v != null) k = j + 1; }); return Math.max(m, k); }, 0); }
    getMaxRows() { return Math.max(1000, this.rows().length); }
    getMaxColumns() { return Math.max(26, this.getLastColumn()); }
    getRange(r, c, nr = 1, nc = 1) { return new Range(this, r, c, nr, nc); }
    getDataRange() { return new Range(this, 1, 1, this.getLastRow(), this.getLastColumn()); }
    deleteRow(r) { this.rows().splice(r - 1, 1); save(); }
    setFrozenRows() {}
  }

  const ss = {
    getSheetByName: (n) => (db.sheets[n] ? new Sheet(n) : null),
    insertSheet: (n) => { db.sheets[n] = []; db.order.push(n); save(); return new Sheet(n); },
  };

  const toSigned = (buf) => Array.from(buf).map((b) => (b > 127 ? b - 256 : b));

  const ctx = {
    console,
    SpreadsheetApp: { getActive: () => ss, getActiveSpreadsheet: () => ss },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (k in db.props ? db.props[k] : null),
        setProperty: (k, v) => { db.props[k] = String(v); save(); },
        deleteProperty: (k) => { delete db.props[k]; save(); },
      }),
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => { const e = cacheStore.get(k); if (!e || e.exp < Date.now()) return null; return e.v; },
        put: (k, v, ttl = 600) => cacheStore.set(k, { v: String(v), exp: Date.now() + ttl * 1000 }),
        remove: (k) => cacheStore.delete(k),
      }),
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} }) },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' },
      Charset: { UTF_8: 'utf8' },
      computeDigest: (alg, s) => toSigned(crypto.createHash(alg).update(String(s), 'utf8').digest()),
      getUuid: () => crypto.randomUUID(),
      sleep: () => {},
      formatDate: (d, tz, fmt) => {
        const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
          timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
        }).formatToParts(d).map((p) => [p.type, p.value]));
        const ymd = `${parts.year}-${parts.month}-${parts.day}`;
        if (fmt === 'yyyy-MM-dd') return ymd;
        return `${ymd}T${parts.hour}:${parts.minute}:${parts.second}`;
      },
    },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: (s) => ({ content: s, setMimeType() { return this; }, getContent() { return this.content; } }),
    },
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(CODE_PATH, 'utf8') + '\n;globalThis.__api = { doPost, doGet, setupSheets_, setHouseholdPassword_, setParentPin_, readTable_, revokeAllDevices_ };', ctx, { filename: 'Code.gs' });

  const api = ctx.__api;
  return {
    ...api,
    db: () => db,
    clearCache: () => cacheStore.clear(),
    call: (body) => JSON.parse(api.doPost({ postData: { contents: JSON.stringify(body) } }).getContent()),
  };
}
