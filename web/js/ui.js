// Drobné UI pomocníky.

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);

/** Barva z tabulky – propustí jen #hex, ať se do stylu nedostane nic jiného. */
export const safeColor = (c, fallback = '#8a8aa0') => (/^#[0-9a-f]{3,8}$/i.test(String(c || '').trim()) ? String(c).trim() : fallback);

export function clearToasts() {
  const box = document.getElementById('toasts');
  if (box) box.innerHTML = '';
}

export function toast(message, type = 'info', ms = 3200) {
  const box = document.getElementById('toasts');
  if (!box) return;
  while (box.children.length >= 2) box.firstChild.remove();
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.textContent = message;
  box.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => {
    el.classList.remove('show');
    setTimeout(() => el.remove(), 300);
  }, ms);
}

const dayFmt = new Intl.DateTimeFormat('cs-CZ', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const shortFmt = new Intl.DateTimeFormat('cs-CZ', { weekday: 'short', day: 'numeric', month: 'numeric', timeZone: 'UTC' });

const toDate = (ymd) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};

export const fmtDayLong = (ymd) => {
  const s = dayFmt.format(toDate(ymd));
  return s.charAt(0).toUpperCase() + s.slice(1);
};
export const fmtDayShort = (ymd) => shortFmt.format(toDate(ymd));

export function fmtAgo(iso) {
  if (!iso) return 'nikdy';
  const t = new Date(iso.length === 19 ? iso : iso).getTime();
  if (!t) return iso;
  const min = Math.round((Date.now() - t) / 60000);
  if (min < 2) return 'právě teď';
  if (min < 60) return `před ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `před ${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? 'včera' : `před ${d} dny`;
}

export function greeting() {
  const h = new Date().getHours();
  if (h < 10) return 'Dobré ráno';
  if (h < 18) return 'Ahoj';
  return 'Dobrý večer';
}

export function guessDeviceName() {
  const ua = navigator.userAgent || '';
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iPad';
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'Android mobil' : 'Android tablet';
  if (/Macintosh/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Počítač (Windows)';
  return 'Zařízení';
}

/** Czech plural: plural(3, 'úkol', 'úkoly', 'úkolů') */
export function plural(n, one, few, many) {
  if (n === 1) return one;
  if (n >= 2 && n <= 4) return few;
  return many;
}

/** „22.–28. 12.“ */
export function fmtWeekRange(ws) {
  const [y, m, d] = ws.split('-').map(Number);
  const a = new Date(Date.UTC(y, m - 1, d));
  const b = new Date(Date.UTC(y, m - 1, d + 6));
  if (a.getUTCMonth() === b.getUTCMonth()) return `${a.getUTCDate()}.–${b.getUTCDate()}. ${b.getUTCMonth() + 1}.`;
  return `${a.getUTCDate()}. ${a.getUTCMonth() + 1}. – ${b.getUTCDate()}. ${b.getUTCMonth() + 1}.`;
}

const DOW = ['Ne', 'Po', 'Út', 'St', 'Čt', 'Pá', 'So'];
export function dow(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return DOW[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}
export function dayNum(ymd) {
  const [, m, d] = ymd.split('-').map(Number);
  return `${d}. ${m}.`;
}

/** Avatar člena: fotka (je-li) nebo emoji. Vrací HTML. */
export function av(m) {
  const f = m && m.foto;
  if (f && /^data:image\/(jpeg|png|webp);base64,/.test(f)) return `<img class="av-img" src="${esc(f)}" alt="">`;
  return esc((m && m.avatar) || '🙂');
}

/** Zmenší obrázek na čtverec (střed) a vrátí JPEG jako data URL – vejde se do jedné buňky tabulky. */
export async function resizeImage(file, size = 160) {
  if (!file || !/^image\//.test(file.type || 'image/')) throw new Error('Tohle není obrázek.');
  let src;
  try {
    src = await createImageBitmap(file);
  } catch (e) {
    src = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Obrázek se nepodařilo načíst.'));
      img.src = URL.createObjectURL(file);
    });
  }
  const w = src.width;
  const h = src.height;
  const s = Math.min(w, h);
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, size, size);
  ctx.drawImage(src, (w - s) / 2, (h - s) / 2, s, s, 0, 0, size, size);
  let q = 0.85;
  let out = c.toDataURL('image/jpeg', q);
  while (out.length > 40000 && q > 0.4) {
    q -= 0.15;
    out = c.toDataURL('image/jpeg', q);
  }
  return out;
}

/** Tlačítka pro nahrání / odebrání fotky. */
export function photoButtons(hasPhoto) {
  return `
    <div class="photo-row">
      <label class="btn small photo-btn">📷 ${hasPhoto ? 'Změnit fotku' : 'Nahrát fotku nebo obrázek'}<input type="file" accept="image/*" data-photo class="vh"></label>
      ${hasPhoto ? '<button type="button" class="btn small danger-ghost" data-action="removePhoto">Odebrat</button>' : ''}
    </div>`;
}
