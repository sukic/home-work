// Komunikace s Google Apps Scriptem.
// Posílá se POST s Content-Type text/plain – tak prohlížeč nedělá CORS „preflight“,
// který Apps Script neumí, a odpověď z Googlu se dá normálně přečíst.

export class ApiError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export function apiUrl() {
  return (window.APP_CONFIG && window.APP_CONFIG.API_URL) || '';
}

export async function api(action, data = {}, { token, auth } = {}) {
  const url = apiUrl();
  if (!url) throw new ApiError('no_api_url', 'V souboru js/config.js chybí API_URL.');

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, token, auth, data }),
      redirect: 'follow',
      cache: 'no-store',
      signal: ctrl.signal,
    });
  } catch (e) {
    throw new ApiError('offline', 'Nepodařilo se spojit se serverem. Jsi připojený k internetu?');
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) throw new ApiError('http_' + res.status, 'Server odpověděl chybou ' + res.status + '.');

  let json;
  try {
    json = await res.json();
  } catch (e) {
    throw new ApiError('bad_response', 'Server vrátil nečekanou odpověď. Zkontroluj API_URL a že je skript nasazený s přístupem „Kdokoli“.');
  }
  if (!json.ok) throw new ApiError(json.error || 'error', json.message || 'Neznámá chyba.');
  return json.data;
}
