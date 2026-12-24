// Lokální vývojový server – vyzkoušení aplikace bez Google účtu.
//   node tools/dev-server.mjs          → http://localhost:8080
// Data se ukládají do tools/.dev-data-v1.json (smazáním začneš znovu).
// Heslo domácnosti: heslo123   PIN rodičů: 1234
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGas } from './gas-shim.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.join(__dirname, '..', 'web');
const DATA = process.env.DEV_DATA || path.join(__dirname, '.dev-data-v1.json');
const PORT = Number(process.env.PORT || 8080);

const isNew = !fs.existsSync(DATA);
const CODE = path.join(__dirname, '..', 'apps-script', 'Code.gs');
let codeMtime = fs.statSync(CODE).mtimeMs;
let gas = createGas({ dataFile: DATA });
gas.setupSheets_(); // doplní případné nové sloupce po aktualizaci

// Když se Code.gs změní, načte se znovu sám – server není potřeba restartovat.
function freshGas() {
  const m = fs.statSync(CODE).mtimeMs;
  if (m !== codeMtime) {
    codeMtime = m;
    try {
      const g = createGas({ dataFile: DATA });
      g.setupSheets_();
      gas = g;
      console.log('Code.gs se změnil – backend znovu načten.');
    } catch (e) {
      console.error('Chyba v Code.gs, běží předchozí verze:', e.message);
    }
  }
  return gas;
}
if (isNew) {
  gas.setHouseholdPassword_('heslo123');
  gas.readTable_('members').filter((m) => m.role === 'rodic').forEach((m) => gas.setParentPin_(m.id, '1234'));
  console.log('Vytvořena nová testovací data.');
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.txt': 'text/plain',
};

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const out = freshGas().doPost({ postData: { contents: body } }).getContent();
      setTimeout(() => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(out); }, 250); // simulace latence
    });
    return;
  }
  if (url.pathname === '/js/config.js') {
    res.writeHead(200, { 'Content-Type': TYPES['.js'], 'Cache-Control': 'no-store' });
    res.end("window.APP_CONFIG = { API_URL: '/api' };");
    return;
  }
  let file = path.normalize(path.join(WEB, decodeURIComponent(url.pathname)));
  if (!file.startsWith(WEB)) { res.writeHead(403); res.end(); return; }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file)) { res.writeHead(404); res.end('Nenalezeno'); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(file).pipe(res);
}).listen(PORT, () => {
  console.log(`Dev server běží na http://localhost:${PORT}`);
  console.log('Heslo domácnosti: heslo123 · PIN rodičů: 1234');
});
