// Tiny Supabase client (auth, REST, storage, functions) with no external dependencies.
import { SUPABASE_URL as BASE, SUPABASE_KEY as KEY, BUCKET } from './config.js';

const LS = 'bcs.session.v1';
let session = null;
try { session = JSON.parse(localStorage.getItem(LS) || 'null'); } catch {}
const persist = () => {
  try { session ? localStorage.setItem(LS, JSON.stringify(session)) : localStorage.removeItem(LS); } catch {}
};
export const getSession = () => session;

async function parse(r) {
  const text = await r.text();
  let d = null;
  try { d = text ? JSON.parse(text) : null; } catch { d = text; }
  if (!r.ok) {
    const msg = d && typeof d === 'object' ? d.message || d.error_description || d.error || d.msg : d;
    throw new Error(msg || `Request failed (${r.status})`);
  }
  return d;
}

function storeTokens(d) {
  session = {
    access_token: d.access_token,
    refresh_token: d.refresh_token,
    expires_at: d.expires_at || Math.floor(Date.now() / 1000) + d.expires_in,
    user: d.user || session?.user,
  };
  persist();
}

async function tokenGrant(grant, body) {
  const r = await fetch(`${BASE}/auth/v1/token?grant_type=${grant}`, {
    method: 'POST',
    headers: { apikey: KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error_description || d.msg || d.message || 'Request failed');
  return d;
}

export async function signIn(email, password) {
  const d = await tokenGrant('password', { email, password });
  storeTokens(d);
  return session;
}

let refreshing = null;
export function refreshSession() {
  if (!session?.refresh_token) return Promise.reject(new Error('Signed out'));
  refreshing ??= tokenGrant('refresh_token', { refresh_token: session.refresh_token })
    .then(storeTokens)
    .catch((e) => { session = null; persist(); throw e; })
    .finally(() => { refreshing = null; });
  return refreshing;
}

async function accessToken() {
  if (!session) return null;
  if (session.expires_at - 30 < Date.now() / 1000) await refreshSession();
  return session.access_token;
}

export async function signOut() {
  try {
    if (session) await fetch(`${BASE}/auth/v1/logout`, { method: 'POST', headers: { apikey: KEY, Authorization: `Bearer ${session.access_token}` } });
  } catch {}
  session = null;
  persist();
}

async function headers(extra = {}) {
  const t = await accessToken();
  return { apikey: KEY, Authorization: `Bearer ${t || KEY}`, ...extra };
}

/* ---------- Database (PostgREST) ---------- */
async function rest(method, path, { body, prefer } = {}) {
  const h = await headers({ 'Content-Type': 'application/json', ...(prefer ? { Prefer: prefer } : {}) });
  return parse(await fetch(`${BASE}/rest/v1/${path}`, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined }));
}
export const select = (path) => rest('GET', path);
export const insert = (table, row) => rest('POST', table, { body: row, prefer: 'return=representation' });
export const upsert = (table, row, conflict) => rest('POST', `${table}?on_conflict=${conflict}`, { body: row, prefer: 'resolution=merge-duplicates,return=representation' });
export const update = (table, filter, patch) => rest('PATCH', `${table}?${filter}`, { body: patch, prefer: 'return=representation' });
export const remove = (table, filter) => rest('DELETE', `${table}?${filter}`);
export const rpc = (fn, args) => rest('POST', `rpc/${fn}`, { body: args });

/* ---------- Storage ---------- */
const enc = (p) => p.split('/').map(encodeURIComponent).join('/');
const urlCache = new Map();

export function cachedUrl(p) {
  if (!p) return null;
  if (p.startsWith('demo:')) return new URL(`assets/demo/${p.slice(5)}`, location.href).href;
  const c = urlCache.get(p);
  return c && c.exp > Date.now() ? c.url : null;
}

export async function signUrls(paths) {
  const now = Date.now();
  // "demo:" paths point at sample files shipped with the site (assets/demo/…); no signing needed
  paths.filter((p) => p && p.startsWith('demo:')).forEach((p) => urlCache.set(p, { url: new URL(`assets/demo/${p.slice(5)}`, location.href).href, exp: now + 6e9 }));
  const need = [...new Set(paths.filter(Boolean))].filter((p) => !(urlCache.get(p)?.exp > now));
  for (let i = 0; i < need.length; i += 50) {
    const chunk = need.slice(i, i + 50);
    const h = await headers({ 'Content-Type': 'application/json' });
    const res = await parse(await fetch(`${BASE}/storage/v1/object/sign/${BUCKET}`, {
      method: 'POST', headers: h, body: JSON.stringify({ expiresIn: 7200, paths: chunk }),
    }));
    for (const it of res || []) {
      if (!it.signedURL) continue;
      const u = it.signedURL.startsWith('/storage/v1') ? BASE + it.signedURL : `${BASE}/storage/v1${it.signedURL}`;
      urlCache.set(it.path, { url: u, exp: now + 6900 * 1000 });
    }
  }
  return Object.fromEntries(paths.filter(Boolean).map((p) => [p, urlCache.get(p)?.url]));
}

export async function upload(path, file, onProgress) {
  const t = await accessToken();
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', `${BASE}/storage/v1/object/${BUCKET}/${enc(path)}`);
    x.setRequestHeader('apikey', KEY);
    x.setRequestHeader('Authorization', `Bearer ${t}`);
    x.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    x.setRequestHeader('x-upsert', 'true');
    x.setRequestHeader('cache-control', 'max-age=31536000');
    x.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded, e.total);
    x.onload = () => {
      if (x.status < 300) return resolve();
      let m = '';
      try { const j = JSON.parse(x.responseText); m = j.message || j.error; } catch {}
      reject(new Error(m || `Upload failed (${x.status})`));
    };
    x.onerror = () => reject(new Error('Network error while uploading'));
    x.send(file);
  });
}

export async function removeFiles(paths) {
  paths = paths.filter((p) => p && !p.startsWith('demo:'));
  if (!paths.length) return;
  const h = await headers({ 'Content-Type': 'application/json' });
  await parse(await fetch(`${BASE}/storage/v1/object/${BUCKET}`, { method: 'DELETE', headers: h, body: JSON.stringify({ prefixes: paths }) }));
}

/* ---------- Functions & account ---------- */
export async function adminApi(action, payload = {}) {
  const h = await headers({ 'Content-Type': 'application/json' });
  return parse(await fetch(`${BASE}/functions/v1/admin-api`, { method: 'POST', headers: h, body: JSON.stringify({ action, ...payload }) }));
}

export async function changeOwnPassword(password) {
  const h = await headers({ 'Content-Type': 'application/json' });
  return parse(await fetch(`${BASE}/auth/v1/user`, { method: 'PUT', headers: h, body: JSON.stringify({ password }) }));
}

/* ---------- Password reset (email link) ---------- */
export async function forgotPassword(email) {
  const r = await fetch(`${BASE}/functions/v1/notify`, {
    method: 'POST',
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'forgot', email, origin: location.origin }),
  });
  if (!r.ok) throw new Error('Could not send the email. Please try again.');
}
export async function recoverWithToken(tokenHash) {
  const r = await fetch(`${BASE}/auth/v1/verify`, {
    method: 'POST',
    headers: { apikey: KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'recovery', token_hash: tokenHash }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('This reset link has expired or was already used. Please request a new one.');
  storeTokens(d);
  return session;
}
