import * as api from './api.js';
import { icon } from './icons.js';
import { brand, SOC, socialUrl } from './brand.js';
import { esc, ymd, parseYmd, addDays, mondayOf, MONTHS, MON3, DOW, slug, uid, extOf, fmtBytes, genPassword, copyText, lnow, fmtTime, hhmm, setTz, tzLabel } from './util.js';

/* ====================== constants ====================== */
const TYPES = {
  reel: { label: 'Reel', plural: 'Reels', icon: 'video', hint: 'One 9:16 video (MP4 recommended)' },
  post: { label: 'Post', plural: 'Posts', icon: 'image', hint: 'One image' },
  carousel: { label: 'Carousel', plural: 'Carousels', icon: 'gallery-horizontal', hint: '2 to 10 images, in order' },
};
const CAPS = [
  ['caption_tiktok', 'TikTok caption', 'TikTok'],
  ['caption_instagram', 'Instagram caption', 'Instagram'],
  ['caption_facebook', 'YouTube caption', 'YouTube'],
  ['caption_pinned', 'Pinned comment', 'Pinned comment'],
];
// Supabase's per-file cap on the current plan is 50 MB (raise it in Supabase > Storage > Settings on a paid plan, then raise this too)
const MAX_BYTES = 48 * 1024 * 1024;

/* ====================== state ====================== */
const now0 = lnow();
const S = {
  role: null, // 'admin' | 'client' | 'none'
  user: null,
  client: null,
  posts: [],
  filter: 'all',
  weekStart: mondayOf(now0),
  month: { y: now0.getFullYear(), m: now0.getMonth() },
  tab: 'todo',
  clients: [],
  admins: [],
  allPosts: [],
  adminPosts: {},
  adminMonth: { y: now0.getFullYear(), m: now0.getMonth() },
  adminDate: ymd(now0),
  drawer: false,
  menu: false,
  canBack: false,
  collapsed: (() => { try { return localStorage.getItem('bcs.side') === '1'; } catch { return false; } })(),
  selDate: ymd(now0),
  size: (() => { try { const v = localStorage.getItem('bcs.size'); return ['small', 'medium', 'large'].includes(v) ? v : 'medium'; } catch { return 'medium'; } })(),
};
document.documentElement.dataset.size = S.size;
let E = null; // admin editor state
let renderSeq = 0;
let lastViewKey = '';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const todayStr = () => ymd(lnow());

/* ====================== helpers ====================== */
function toast(msg, kind = '') {
  const t = document.createElement('div');
  t.className = `toast ${kind}`;
  t.innerHTML = (kind === 'err' ? icon('alert-circle', 18) : icon('circle-check', 18)) + `<span>${esc(msg)}</span>`;
  $('#toasts').appendChild(t);
  setTimeout(() => t.classList.add('out'), 2600);
  setTimeout(() => t.remove(), 3000);
}

function route() {
  const h = location.hash.replace(/^#/, '') || '/';
  const [p, qs] = h.split('?');
  const parts = p.split('/').filter(Boolean);
  const q = new URLSearchParams(qs || '');
  if (parts[0] === 'admin') {
    if (parts[2] === 'edit') return { name: 'admin-edit', cid: parts[1], pid: parts[3], q };
    if (parts[1]) return { name: 'admin-client', cid: parts[1], q };
    return { name: 'admin', q };
  }
  if (parts[0] === 'reset') return { name: 'reset', q };
  if (parts[0] === 'account') return { name: 'account', q };
  if (parts[0] === 'team') return { name: 'team', q };
  if (parts[0] === 'p' && parts[1]) return { name: 'detail', pid: parts[1], q };
  return { name: 'home', q };
}

const sg = (path) => { const u = api.cachedUrl(path); return u ? `src="${esc(u)}"` : `data-sign="${esc(path)}"`; };
const mediaOf = (p) => (p.post_media || []).filter((m) => m.kind !== 'thumb').sort((a, b) => a.position - b.position);
const thumbOf = (p) => {
  const t = (p.post_media || []).find((m) => m.kind === 'thumb');
  if (t) return t.path;
  const i = mediaOf(p).find((m) => m.kind === 'image');
  return i ? i.path : null;
};
const snippet = (p) => (p.caption_instagram || p.caption_tiktok || p.caption_facebook || '').replace(/\s+/g, ' ').trim().slice(0, 90);

function status(p) {
  const t = todayStr();
  if (p.status === 'posted') return { key: 'posted', label: 'Posted', icon: 'circle-check' };
  if (p.scheduled_date < t) return { key: 'overdue', label: 'Overdue', icon: 'alert-circle' };
  if (p.scheduled_date === t) {
    const n = lnow(), mins = n.getHours() * 60 + n.getMinutes(), [h, m] = hhmm(p.post_time).split(':').map(Number);
    if (mins >= h * 60 + m) return { key: 'overdue', label: 'Overdue', icon: 'alert-circle' };
    return { key: 'today', label: 'Due today', icon: 'clock' };
  }
  return { key: 'upcoming', label: 'Upcoming', icon: 'calendar' };
}
const statusPill = (p) => {
  const s = status(p);
  return `<span class="pill ${s.key}">${icon(s.icon, 13)}${s.label}</span>`;
};
const typeChip = (t) => `<span class="chip t-${t}">${icon(TYPES[t].icon, 12)}${TYPES[t].label}</span>`;

function monthStats(posts, y, m) {
  const items = posts.filter((p) => { const d = parseYmd(p.scheduled_date); return d.getFullYear() === y && d.getMonth() === m; });
  return { total: items.length, done: items.filter((p) => p.status === 'posted').length };
}

function weekStreak(posts) {
  const today = todayStr();
  const thisWeek = ymd(mondayOf(lnow()));
  const byWeek = {};
  posts.forEach((p) => { (byWeek[ymd(mondayOf(parseYmd(p.scheduled_date)))] ||= []).push(p); });
  let n = 0;
  for (const k of Object.keys(byWeek).sort().reverse()) {
    if (k > thisWeek) continue;
    const items = byWeek[k];
    const all = items.every((p) => p.status === 'posted');
    if (k === thisWeek) {
      if (items.filter((p) => p.scheduled_date <= today).some((p) => p.status !== 'posted')) break;
      if (all) n++;
      continue;
    }
    if (!all) break;
    n++;
  }
  return n;
}

function monthCells(y, m) {
  const first = new Date(y, m, 1);
  const start = mondayOf(first);
  const last = new Date(y, m + 1, 0);
  const weeks = Math.ceil(((last - start) / 86400000 + 1) / 7);
  return Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i));
}

function weekRange(ws) {
  const we = addDays(ws, 6);
  return ws.getMonth() === we.getMonth()
    ? `${ws.getDate()} – ${we.getDate()} ${MON3[we.getMonth()]}`
    : `${ws.getDate()} ${MON3[ws.getMonth()]} – ${we.getDate()} ${MON3[we.getMonth()]}`;
}
const longDate = (s) => { const d = parseYmd(s); return `${DOW[(d.getDay() + 6) % 7]} ${d.getDate()} ${MONTHS[d.getMonth()]}`; };

async function hydrate(root = document) {
  const els = $$('[data-sign],[data-poster-sign]', root);
  if (!els.length) return;
  const paths = els.flatMap((e) => [e.dataset.sign, e.dataset.posterSign]).filter(Boolean);
  let urls = {};
  try { urls = await api.signUrls(paths); } catch (e) { return; }
  els.forEach((e) => {
    if (e.dataset.sign && urls[e.dataset.sign]) { e.src = urls[e.dataset.sign]; e.removeAttribute('data-sign'); }
    if (e.dataset.posterSign && urls[e.dataset.posterSign]) { e.poster = urls[e.dataset.posterSign]; e.removeAttribute('data-poster-sign'); }
  });
}

function loadScript(src) {
  return new Promise((res, rej) => {
    if ($(`script[src="${src}"]`)) return res();
    const s = document.createElement('script');
    s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load ' + src));
    document.head.appendChild(s);
  });
}

function triggerDownload(url, name) {
  const a = document.createElement('a');
  a.href = url + (url.includes('?') ? '&' : '?') + 'download=' + encodeURIComponent(name);
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
}

function saveBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/* ====================== modal ====================== */
function modal({ title, body, submit = 'Save', danger = false, onSubmit, noCancel = false }) {
  const el = document.createElement('div');
  el.className = 'modal-wrap';
  el.innerHTML = `<div class="modal" role="dialog" aria-modal="true">
    <div class="modal-head"><h3>${esc(title)}</h3><button class="icon-btn" type="button" data-close aria-label="Close">${icon('x')}</button></div>
    <form class="modal-body">${body}<p class="form-err" hidden></p>
      <div class="modal-actions">${noCancel ? '' : '<button type="button" class="btn" data-close>Cancel</button>'}<button class="btn ${danger ? 'danger' : 'primary'}" type="submit">${esc(submit)}</button></div>
    </form></div>`;
  document.body.appendChild(el);
  const close = () => el.remove();
  el.addEventListener('mousedown', (e) => { if (e.target === el) close(); });
  el.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
  const form = $('form', el);
  const err = $('.form-err', el);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('[type=submit]', form);
    btn.disabled = true; err.hidden = true;
    try { await onSubmit(Object.fromEntries(new FormData(form)), close); }
    catch (ex) { err.textContent = ex.message || String(ex); err.hidden = false; btn.disabled = false; }
  });
  $('[data-gen]', el)?.addEventListener('click', () => { const i = $('[name=password]', el); i.value = genPassword(); i.type = 'text'; });
  setTimeout(() => $('input,textarea', form)?.focus(), 40);
  return el;
}
const confirmModal = (title, text, label = 'Delete') =>
  new Promise((resolve) => {
    let done = false;
    const el = modal({ title, body: `<p class="muted">${text}</p>`, submit: label, danger: true, onSubmit: async (_, close) => { done = true; close(); resolve(true); } });
    new MutationObserver((_, o) => { if (!document.body.contains(el)) { o.disconnect(); if (!done) resolve(false); } }).observe(document.body, { childList: true });
  });

/* ====================== boot / auth ====================== */
async function loadIdentity() {
  const u = api.getSession().user;
  S.user = u;
  const a = await api.select(`admins?select=user_id&user_id=eq.${u.id}`);
  if (a.length) {
    S.role = 'admin';
    await loadAdminOverview();
    return;
  }
  const c = await api.select(`clients?select=*&user_id=eq.${u.id}`);
  if (c.length) {
    S.role = 'client';
    S.client = c[0];
    setTz(S.client.tz); S.weekStart = mondayOf(lnow()); S.month = { y: lnow().getFullYear(), m: lnow().getMonth() }; S.selDate = ymd(lnow());
    // comfort settings are saved on the account, so the age question is asked once, on any device
    if (S.client.pref_size) setPrefs({ age: S.client.pref_age ? +S.client.pref_age : undefined, size: S.client.pref_size }, false);
    const pf = getPrefs(); if (pf?.size) applySize(pf.size);
    await loadClientPosts();
  } else S.role = 'none';
}
const POST_SELECT = 'select=*,post_media(id,kind,path,position)';
async function loadClientPosts() {
  S.posts = await api.select(`posts?${POST_SELECT}&order=scheduled_date.asc,created_at.asc`);
  try { S.locked = await api.rpc('my_locked_preview', {}); } catch { S.locked = []; }
}
// pinned first, then the order the team chose (sort_order), then A to Z
const sortClients = () => S.clients.sort((a, b) => (S.meta[b.id]?.pinned ? 1 : 0) - (S.meta[a.id]?.pinned ? 1 : 0)
  || (S.meta[a.id]?.sort_order ?? 1e6) - (S.meta[b.id]?.sort_order ?? 1e6) || a.business_name.localeCompare(b.business_name));
async function loadAdminOverview() {
  const [c, p, ad, cr, mt, mu] = await Promise.all([
    api.select('clients?select=*&order=business_name.asc'),
    api.select('posts?select=id,client_id,type,scheduled_date,status,hidden_from_client&order=scheduled_date.asc'),
    api.select('admins?select=*&order=created_at.asc'),
    api.rpc('admin_credentials_list', {}).catch(() => []),
    api.select('client_admin_meta?select=*').catch(() => []),
    api.rpc('mail_usage', {}).catch(() => null),
  ]);
  S.mailUsage = mu;
  S.clients = c; S.allPosts = p; S.admins = ad;
  S.meta = Object.fromEntries((mt || []).map((x) => [x.client_id, x]));
  sortClients();
  S.creds = Object.fromEntries((cr || []).map((x) => [x.user_id, x]));
}
async function loadAdminPosts(cid) {
  S.adminPosts[cid] = await api.select(`posts?${POST_SELECT}&client_id=eq.${cid}&order=scheduled_date.asc,created_at.asc`);
}

async function boot() {
  $('#app').innerHTML = '<div class="splash"><div class="spinner"></div></div>';
  if (api.getSession()) {
    try { await loadIdentity(); } catch (e) { await api.signOut(); S.role = null; }
  }
  addEventListener('hashchange', () => { $('.askbar')?.remove(); S.drawer = false; S.menu = false; render(); });
  wideMQ.addEventListener('change', () => { if (api.getSession() && S.role === 'client' && route().name !== 'account') render(); });
  render();
}

function renderLogin(msg = '') {
  $('#overlay').innerHTML = '';
  document.body.classList.remove('lock');
  $('#app').innerHTML = `<div class="login">
    <header class="login-top fx" style="--i:0"><img class="login-logo" src="assets/logo.png" alt="Be Chosen Studio" /></header>
    <form class="login-main" id="login-form">
      <div class="login-head fx" style="--i:1"><h1>Welcome back</h1><p class="muted">Log in to see today’s content</p></div>
      <label class="field fx" style="--i:2"><span>Username (your email)</span><input name="email" type="email" autocomplete="username" inputmode="email" autocapitalize="none" required placeholder="Enter your username…" /></label>
      <label class="field fx" style="--i:3"><span>Password</span><span class="pw"><input name="password" type="password" autocomplete="current-password" required placeholder="Enter your password…" /><button type="button" class="eye" data-eye aria-label="Show password">${icon('eye', 18)}</button></span></label>
      <p class="form-err" ${msg ? '' : 'hidden'}>${esc(msg)}</p>
      <button class="btn dark block fx" style="--i:4" type="submit">Log in</button>
      <button type="button" class="linkbtn center fx" style="--i:5" id="forgot">Forgot your password?</button>
      <p class="tiny muted center fx" style="--i:5">Need access? Ask your Be Chosen Studio contact.</p>
    </form></div>`;
  $('[data-eye]').onclick = (e) => { const i = $('input[name=password]'), b = e.currentTarget; const show = i.type === 'password'; i.type = show ? 'text' : 'password'; b.innerHTML = icon(show ? 'eye-off' : 'eye', 18); };
  $('#forgot').onclick = () => renderForgot($('input[name=email]').value.trim());
  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target, btn = $('button[type=submit]', f), err = $('.form-err', f);
    btn.disabled = true; btn.textContent = 'Logging in…'; err.hidden = true;
    try {
      await api.signIn(f.email.value.trim(), f.password.value);
      await loadIdentity();
      location.hash = S.role === 'admin' ? '#/admin' : '#/';
      render();
    } catch (ex) {
      err.textContent = /invalid/i.test(ex.message) ? 'That username or password is not right. Please try again.' : ex.message;
      err.hidden = false; btn.disabled = false; btn.textContent = 'Log in';
    }
  });
}

function authPage(inner) {
  $('#overlay').innerHTML = ''; document.body.classList.remove('lock');
  $('#app').innerHTML = `<div class="login"><header class="login-top fx" style="--i:0"><img class="login-logo" src="assets/logo.png" alt="Be Chosen Studio" /></header>${inner}</div>`;
}
function renderForgot(prefill = '') {
  authPage(`<form class="login-main" id="forgot-form">
    <div class="login-head fx" style="--i:1"><h1>Reset your password</h1><p class="muted">We’ll email you a link to choose a new one.</p></div>
    <label class="field fx" style="--i:2"><span>Your email</span><input name="email" type="email" autocomplete="username" inputmode="email" autocapitalize="none" required value="${esc(prefill)}" placeholder="Enter your email…" /></label>
    <p class="form-err" hidden></p><p class="form-ok" hidden></p>
    <button class="btn dark block fx" style="--i:3" type="submit">Send reset link</button>
    <button type="button" class="linkbtn center fx" style="--i:4" id="back">Back to log in</button></form>`);
  $('#back').onclick = () => renderLogin();
  $('#forgot-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target, btn = $('button[type=submit]', f), err = $('.form-err', f), ok = $('.form-ok', f);
    btn.disabled = true; btn.textContent = 'Sending…'; err.hidden = true;
    try {
      await api.forgotPassword(f.email.value.trim());
      ok.textContent = 'If that email has an account, a reset link is on its way. Please check your inbox (and spam).'; ok.hidden = false; btn.textContent = 'Sent';
    } catch (ex) { err.textContent = ex.message; err.hidden = false; btn.disabled = false; btn.textContent = 'Send reset link'; }
  });
}
function renderReset(th) {
  authPage(`<form class="login-main" id="reset-form">
    <div class="login-head fx" style="--i:1"><h1>Choose a new password</h1><p class="muted">At least 8 characters.</p></div>
    <label class="field fx" style="--i:2"><span>New password</span><input name="p1" type="password" autocomplete="new-password" minlength="8" required placeholder="New password…" /></label>
    <label class="field fx" style="--i:3"><span>Repeat password</span><input name="p2" type="password" autocomplete="new-password" minlength="8" required placeholder="Repeat password…" /></label>
    <p class="form-err" hidden></p>
    <button class="btn dark block fx" style="--i:4" type="submit">Save password</button></form>`);
  $('#reset-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target, btn = $('button[type=submit]', f), err = $('.form-err', f);
    err.hidden = true;
    if (f.p1.value !== f.p2.value) { err.textContent = 'The two passwords don’t match.'; err.hidden = false; return; }
    btn.disabled = true; btn.textContent = 'Saving…';
    try {
      await api.recoverWithToken(th || '');
      await api.changeOwnPassword(f.p1.value);
      await loadIdentity();
      toast('Password updated. You’re logged in.');
      location.hash = S.role === 'admin' ? '#/admin' : '#/';
    } catch (ex) { err.textContent = ex.message; err.hidden = false; btn.disabled = false; btn.textContent = 'Save password'; }
  });
}

async function logout() {
  await api.signOut();
  Object.assign(S, { role: null, user: null, client: null, posts: [], clients: [], allPosts: [], adminPosts: {} });
  E = null; location.hash = '#/'; render();
}

/* ====================== shell ====================== */
const initials = (s) => (s || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const short = (t, n = 14) => { t = (t || '').trim(); return t.length > n ? t.slice(0, n).trimEnd() + '…' : t; };
const avatar = (path, name, cls = '') => `<span class="avatar ${cls}">${esc(initials(name))}${path ? `<img ${sg(path)} alt="" />` : ''}</span>`;
const adminName = (ad) => ad?.name || (ad?.email || 'Admin').split('@')[0];
const myAdmin = () => S.admins.find((a) => a.user_id === S.user?.id);
const photoField = (kind, id, inner) => `<label class="photo" title="Change photo">${inner}<i class="cam">${icon('camera', 13)}</i><input type="file" accept="image/*" data-photo="${kind}:${id}" hidden /></label>`;

function shell(r) {
  const admin = S.role === 'admin';
  const nav = admin
    ? [
        ['#/admin', 'layout-dashboard', 'Clients', r.name === 'admin' || r.name === 'admin-client' || r.name === 'admin-edit', ''],
        ['#/team', 'users', 'Team', r.name === 'team', ''],
        ['#/account', 'settings', 'Account', r.name === 'account', ''],
      ].map(([href, ic, label, on]) => `<a class="nav-item ${on ? 'on' : ''}" href="${href}" title="${label}">${icon(ic, 18)}<span>${label}</span></a>`)
    : [
        ['todo', 'all', 'sun', 'To post', S.tab === 'todo' && r.name !== 'account'],
        ['done', 'all', 'circle-check', 'Posted', S.tab === 'done' && r.name !== 'account'],
        ['week', 'all', 'calendar', 'This week', S.tab === 'week' && r.name !== 'account'],
        ['month', 'all', 'calendar-days', 'Calendar', S.tab === 'month' && r.name !== 'account'],
      ].map(([tab, f, ic, label, on]) => `<a class="nav-item ${on ? 'on' : ''}" href="#/" data-act="view" data-tab="${tab}" data-f="${f}" title="${label}">${icon(ic, 18)}<span>${label}</span></a>`)
        .concat([`<a class="nav-item ${r.name === 'account' ? 'on' : ''}" href="#/account" title="Account">${icon('settings', 18)}<span>Account</span></a>`]);

  let extra = '';
  if (admin) {
    extra = `<div class="sec"><span>Clients</span><span class="sec-btns"><button class="icon-btn sm ${S.reorder ? 'on' : ''}" data-act="reorder" aria-label="Reorder clients" title="${S.reorder ? 'Done' : 'Reorder clients'}">${icon(S.reorder ? 'check' : 'arrow-up-down', 15)}</button><button class="icon-btn sm" data-act="new-client" aria-label="New client">${icon('plus', 15)}</button></span></div>
      <div class="nav sub">${S.clients.map((c) => { const pn = !!S.meta?.[c.id]?.pinned; return `<div class="nav-row ${pn ? 'pinned' : ''}"><a class="nav-item ${r.cid === c.id ? 'on' : ''}" href="#/admin/${c.id}" title="${esc(c.business_name)}">${avatar(c.logo_path, c.business_name, 'sm')}<span>${esc(short(c.business_name, 20))}</span></a>${S.reorder ? `<span class="mv"><button data-act="c-move" data-cid="${c.id}" data-d="-1" aria-label="Move up">${icon('arrow-up', 14)}</button><button data-act="c-move" data-cid="${c.id}" data-d="1" aria-label="Move down">${icon('arrow-down', 14)}</button></span>` : `<button class="pinb" data-act="pin" data-cid="${c.id}" aria-label="${pn ? 'Unpin' : 'Pin to top'}" title="${pn ? 'Unpin' : 'Pin to top'}">${icon('pin', 14)}</button>`}</div>`; }).join('') || '<p class="side-empty">No clients yet</p>'}</div>`;
  } else {
    const { total, done } = monthStats(S.posts, S.month.y, S.month.m);
    extra = `<div class="side-card"><div class="eyebrow">${MONTHS[S.month.m]}</div><div class="sc-num"><b>${done}</b> of ${total} posted</div><div class="bar sm"><i style="width:${total ? Math.round((done / total) * 100) : 0}%"></i></div></div>`;
  }

  const me = admin ? myAdmin() : null;
  const name = admin ? adminName(me) : S.client?.business_name || 'Your business';
  const sub = admin ? 'Team member' : S.user?.email || '';
  const pic = admin ? me?.avatar_path : S.client?.logo_path;
  const titles = { home: 'Content', detail: 'Content', account: 'Account', team: 'Team', admin: 'Clients', 'admin-client': 'Client', 'admin-edit': 'Client' };
  return `<div class="shell ${S.drawer ? 'drawer-open' : ''} ${S.collapsed ? 'collapsed' : ''}" data-role="${S.role}">
    <aside class="side">
      <div class="side-top"><a href="${admin ? '#/admin' : '#/'}" class="brand"><img src="assets/logo.png" alt="Be Chosen Studio" /></a>
        <button class="icon-btn sm side-toggle" data-act="collapse" aria-label="Collapse sidebar" title="Collapse sidebar">${icon('panel-left', 18)}</button>
        <button class="icon-btn side-close" data-act="drawer" aria-label="Close menu">${icon('x')}</button></div>
      <div class="side-scroll"><nav class="nav">${nav.join('')}</nav>${extra}</div>
      <div class="side-foot">
        ${S.menu ? `<div class="pop"><a class="nav-item" href="#/account">${icon('settings', 17)}<span>Account settings</span></a><button class="nav-item" data-act="logout">${icon('log-out', 17)}<span>Sign out</span></button></div>` : ''}
        <button class="user" data-act="menu" title="${esc(name)}">${avatar(pic, name)}
          <span class="who"><b>${esc(name)}</b><small>${esc(sub)}</small></span>${icon('chevron-up', 15)}</button>
      </div>
    </aside>
    <div class="scrim" data-act="drawer"></div>
    <div class="content">
      <header class="topbar"><button class="icon-btn" data-act="drawer" aria-label="Open menu">${icon('menu', 22)}</button><a class="topbar-brand" href="${admin ? '#/admin' : '#/'}" aria-label="Home"><img src="assets/logo.png" alt="Be Chosen Studio" /></a><a class="topbar-av" href="#/account" aria-label="Your profile">${avatar(pic, name, 'md')}</a></header>
      <main id="main"></main>
    </div>
  </div>`;
}

let lastMain = '', firstPaint = true;
async function render() { await _render(); syncPvBar(); }
async function _render() {
  const seq = ++renderSeq;
  if (route().name === 'reset') return renderReset(route().q.get('th'));
  if (!api.getSession() || !S.role) return renderLogin();
  let r = route();
  if (S.role === 'none') {
    $('#app').innerHTML = `<div class="login"><div class="login-card"><img class="login-logo" src="assets/logo.png" alt="" /><h1>Almost there</h1><p class="muted">Your login works, but no workspace is linked to it yet. Please contact Be Chosen Studio.</p><button class="btn block" id="lo">Sign out</button></div></div>`;
    $('#lo').onclick = logout; return;
  }
  if (S.role === 'admin' && !r.name.startsWith('admin') && r.name !== 'account' && r.name !== 'team') { location.hash = '#/admin'; return; }
  if (S.role === 'client' && r.name.startsWith('admin')) { location.hash = '#/'; return; }

  if (r.name === 'admin-client' || r.name === 'admin-edit') {
    if (!S.adminPosts[r.cid]) { try { await loadAdminPosts(r.cid); } catch (e) { toast(e.message, 'err'); } if (seq !== renderSeq) return; }
  }

  setTz((S.role === 'client' ? S.client : r.cid ? S.clients.find((x) => x.id === r.cid) : null)?.tz);
  // Update the page in place (only the parts that changed) so nothing flashes
  const html = shell(r);
  let sh = $('.shell');
  if (!sh || sh.dataset.role !== S.role) { $('#app').innerHTML = html; lastMain = ''; firstPaint = true; }
  else {
    const tmp = document.createElement('div'); tmp.innerHTML = html;
    const ns = tmp.firstElementChild;
    sh.className = ns.className;
    for (const sel of ['.side', '.topbar']) { const a = $(sel, sh), b = $(sel, ns); if (a.innerHTML !== b.innerHTML) a.innerHTML = b.innerHTML; }
  }
  const main = $('#main');
  const viewKey = r.name === 'detail' || r.name === 'admin-edit' ? lastViewKey || 'x' : r.name + (r.cid || '');
  const changedView = viewKey !== lastViewKey;

  let mhtml;
  if (r.name === 'home' || r.name === 'detail') mhtml = viewHome();
  else if (r.name === 'account') mhtml = viewAccount();
  else if (r.name === 'admin') mhtml = viewAdminClients();
  else if (r.name === 'team') mhtml = viewTeam();
  else if (r.name === 'admin-client' || r.name === 'admin-edit') mhtml = viewAdminClient(r.cid);
  if (mhtml !== lastMain) {
    const keep = changedView ? 0 : scrollY;
    main.innerHTML = mhtml; lastMain = mhtml;
    if (changedView || firstPaint) stagger(main);
    firstPaint = false;
    scrollTo(0, keep);
  } else if (changedView) scrollTo(0, 0);
  if (r.name !== 'detail' && r.name !== 'admin-edit') lastViewKey = viewKey;

  // overlays: only replace when the item changes; patch the action area for status updates
  const ov = $('#overlay');
  const ovKey = r.name === 'detail' ? 'd:' + r.pid : r.name === 'admin-edit' ? 'e:' + r.cid + '/' + r.pid : '';
  if (!ovKey) { ov.innerHTML = ''; ov.dataset.k = ''; if (r.name !== 'admin-edit') E = null; }
  else if (ov.dataset.k !== ovKey || !ov.firstElementChild) {
    const wasEmpty = !ov.firstElementChild;
    ov.innerHTML = r.name === 'detail' ? viewDetail(r.pid) : viewEditor(r);
    ov.dataset.k = ovKey;
    if (wasEmpty) ov.firstElementChild?.classList.add('enter');
  } else if (r.name === 'detail') {
    const tmp = document.createElement('div'); tmp.innerHTML = viewDetail(r.pid);
    for (const sel of ['.sheet-bar', '.d-actions']) { const a = $(sel, ov), b = $(sel, tmp); if (a && b && a.innerHTML !== b.innerHTML) a.innerHTML = b.innerHTML; }
  }
  document.body.classList.toggle('lock', !!ov.firstElementChild);
  hydrate();
  if (S.role === 'client' && !S.preview && !getPrefs() && !$('.onb-wrap')) openOnboarding();
  if (S.celebrate && r.name === 'detail') { const b = $('.d-actions .btn.done', ov); if (b) celebrate(b); S.celebrate = null; }
}

/* ---------- confetti ---------- */
function celebrate(btn) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const rc = btn.getBoundingClientRect(), cx = rc.left + rc.width / 2, cy = rc.top + rc.height / 2;
  const layer = document.createElement('div'); layer.className = 'confetti';
  const colors = ['#054f4b', '#2f9e78', '#f4b942', '#c43d78', '#2a68c8', '#ff7a59', '#7a5cff'];
  const ring = document.createElement('i'); ring.className = 'c-ring'; ring.style.cssText = `left:${cx}px;top:${cy}px`; layer.appendChild(ring);
  const pop = document.createElement('i'); pop.className = 'c-pop'; pop.style.cssText = `left:${cx}px;top:${rc.top - 6}px`; pop.innerHTML = icon('party-popper', 30); layer.appendChild(pop);
  for (let i = 0; i < 46; i++) {
    const el = document.createElement('i'); el.className = 'c-bit';
    const w = 6 + Math.random() * 7, round = Math.random() > .55;
    el.style.cssText = `left:${cx}px;top:${cy}px;width:${w}px;height:${round ? w : w * 0.45}px;background:${colors[i % colors.length]};border-radius:${round ? '50%' : '2px'}`;
    layer.appendChild(el);
    const ang = Math.random() * Math.PI * 2, dist = 70 + Math.random() * 170;
    const dx = Math.cos(ang) * dist, dy = Math.sin(ang) * dist * 0.7 - 70;
    el.animate([
      { transform: 'translate(-50%,-50%) scale(.3) rotate(0)', opacity: 1 },
      { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(1) rotate(${Math.random() * 540}deg)`, opacity: 1, offset: .55 },
      { transform: `translate(calc(-50% + ${dx * 1.15}px), calc(-50% + ${dy + 150}px)) scale(.9) rotate(${Math.random() * 900}deg)`, opacity: 0 },
    ], { duration: 1200 + Math.random() * 700, easing: 'cubic-bezier(.15,.7,.3,1)', fill: 'forwards' });
  }
  document.body.appendChild(layer);
  setTimeout(() => layer.remove(), 2100);
}

/* ====================== client: home ====================== */
const wideMQ = matchMedia('(min-width: 1100px)');
const ttile = (t, s = 13) => `<i class="ttile t-${t}">${icon(TYPES[t].icon, s)}</i>`;
const evChip = (p, attrs) => {
  const title = p.title || TYPES[p.type].label;
  return `<span class="ev t-${p.type} ${p.status === 'posted' ? 'done' : ''} ${p.hidden_from_client ? 'ghost' : ''}" ${attrs} title="${esc(title)}">${icon(TYPES[p.type].icon, 12)}<b>${esc(short(title))}</b>${p.hidden_from_client ? icon('eye-off', 11, 'ev-ok') : p.status === 'posted' ? icon('check', 11, 'ev-ok') : ''}</span>`;
};

function statsRow(posts, y, m) {
  const { total, done } = monthStats(posts, y, m);
  const pct = total ? Math.round((done / total) * 100) : 0;
  const streak = weekStreak(posts);
  const msg = !total ? 'Nothing scheduled this month yet.'
    : done === 0 ? 'Let’s get the first one out today.'
    : pct < 50 ? 'Good start. Keep the rhythm going.'
    : pct < 100 ? 'Over halfway. Keep it up!'
    : 'Every post is out this month. Brilliant!';
  const next = posts.filter((p) => p.status !== 'posted').sort((a, b) => a.scheduled_date.localeCompare(b.scheduled_date))[0];
  const inMonth = posts.filter((p) => { const d = parseYmd(p.scheduled_date); return d.getFullYear() === y && d.getMonth() === m; });
  return `<div class="stats">
    <section class="card sc"><div class="sc-top"><span class="eyebrow">${MONTHS[m]} progress</span>${streak ? `<span class="streak" title="Weeks in a row with everything posted">${icon('flame', 14)}${streak}-week streak</span>` : ''}</div>
      <div class="big"><b>${done}</b><span> of ${total} posted</span></div>
      <div class="bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>
      <p class="sc-msg">${icon('sparkles', 14)}${msg}</p></section>
    <section class="card sc"><span class="eyebrow">Next up</span>
      ${next ? `<button class="next" data-act="open" data-id="${next.id}">${ttile(next.type, 15)}<span class="nx"><b>${esc(short(next.title || TYPES[next.type].label, 26))}</b><small>${longDate(next.scheduled_date)}</small></span>${icon('chevron-right', 16)}</button>` : '<p class="muted">You’re all caught up.</p>'}</section>
    <section class="card sc hide-sm"><span class="eyebrow">This month</span>
      <div class="mix">${Object.entries(TYPES).map(([k, v]) => { const it = inMonth.filter((p) => p.type === k); return `<span class="mx">${ttile(k, 13)}<b>${it.filter((p) => p.status === 'posted').length}/${it.length}</b><small>${v.plural}</small></span>`; }).join('')}</div></section>
  </div>`;
}

const LOCK_MSG = {
  overdue: ['Post your current content first', 'You still have content waiting to be posted. Post that first, and your next content will appear here straight away.'],
  window: ['Coming up next', 'Post your current content first. Once it’s posted, your next content will appear here. We only show a few days at a time to keep you on track.'],
};
const lockPh = (t) => `<span class="lk-ph t-${t}">${icon('lock', 18)}</span>`;
function lockedCard(l) {
  return `<button class="pcard locked" data-act="locked" data-reason="${l.reason}">
    <div class="thumb t-${l.type}">${lockPh(l.type)}</div>
    <div class="pinfo"><div class="pmeta">${typeChip(l.type)}<span class="pill lockpill">${icon('lock', 12)}Locked</span></div>
      <div class="ptitle blur">Your next content</div>
      <div class="ptime">${icon('clock', 12)}${fmtTime(l.post_time)}</div></div>
    ${icon('chevron-right', 16, 'chev')}</button>`;
}
function lockedBoard(l) {
  return `<button class="bcard locked t-${l.type}" data-act="locked" data-reason="${l.reason}">
    <div class="bthumb">${lockPh(l.type)}</div><div class="bt blur">Next content</div><div class="bs">${fmtTime(l.post_time)} · Locked</div></button>`;
}

function postCard(p) {
  const tp = thumbOf(p);
  return `<button class="pcard ${p.scheduled_date === todayStr() ? 'is-today' : ''}" data-act="open" data-id="${p.id}">
    <div class="thumb t-${p.type}">${tp ? `<img ${sg(tp)} alt="" loading="lazy" />` : icon(TYPES[p.type].icon, 24)}<span class="thumb-badge">${ttile(p.type, 12)}</span></div>
    <div class="pinfo"><div class="pmeta">${typeChip(p.type)}${statusPill(p)}</div>
      <div class="ptitle">${esc(short(p.title || TYPES[p.type].label, 30))}</div>
      <div class="ptime">${icon('clock', 12)}${fmtTime(p.post_time)}</div>
      ${snippet(p) ? `<div class="psnip">${esc(snippet(p))}</div>` : ''}</div>
    ${icon('chevron-right', 16, 'chev')}</button>`;
}

function boardCard(p) {
  const tp = thumbOf(p), s = status(p);
  return `<button class="bcard t-${p.type} ${p.scheduled_date === todayStr() ? 'is-today' : ''}" data-act="open" data-id="${p.id}">
    <div class="bthumb">${tp ? `<img ${sg(tp)} alt="" loading="lazy" />` : icon(TYPES[p.type].icon, 22)}<span class="bt-tile">${ttile(p.type, 12)}</span>${p.status === 'posted' ? `<span class="okb">${icon('check', 12)}</span>` : ''}</div>
    <div class="bt">${esc(short(p.title || TYPES[p.type].label, 16))}</div>
    <div class="bs ${s.key}">${fmtTime(p.post_time)} · ${s.label}</div></button>`;
}

function monthGrid({ y, m, posts, selDate, act, chip }) {
  const t = todayStr(), by = {};
  posts.forEach((p) => (by[p.scheduled_date] ||= []).push(p));
  return `<div class="mgrid"><div class="mdow">${DOW.map((d) => `<span>${d}</span>`).join('')}</div>
    <div class="mcells">${monthCells(y, m).map((d) => {
      const k = ymd(d), items = by[k] || [];
      return `<div class="mcell ${d.getMonth() !== m ? 'dim' : ''} ${k === t ? 'today' : ''} ${k === selDate ? 'sel' : ''}" data-act="${act}-day" data-date="${k}" role="button" tabindex="0" aria-label="${longDate(k)}">
        <span class="mn">${d.getDate()}</span><div class="evs">${items.slice(0, 3).map(chip).join('')}${items.length > 3 ? `<span class="more">+${items.length - 3}</span>` : ''}</div></div>`;
    }).join('')}</div></div>`;
}

const legend = () => `<div class="legend">${Object.entries(TYPES).map(([k, v]) => `<span>${ttile(k, 11)}${v.label}</span>`).join('')}<span><i class="ttile ok">${icon('check', 11)}</i>Posted</span></div>`;

const tabsBar = () => {
  const n = S.posts.filter((p) => p.status !== 'posted' && p.scheduled_date <= todayStr()).length;
  return `<div class="seg wide tabsbar">${[['todo', 'To post'], ['done', 'Posted'], ['week', 'Week'], ['month', 'Month']].map(([k, l]) => `<button class="${S.tab === k ? 'on' : ''}" data-act="tab" data-v="${k}">${l}${k === 'todo' && n ? `<em class="tcount">${n}</em>` : ''}</button>`).join('')}</div>`;
};
const byTime = (a, b) => hhmm(a.post_time).localeCompare(hhmm(b.post_time));
function viewLists(list, chips) {
  const t = todayStr(), n = lnow();
  const todo = list.filter((p) => p.status !== 'posted');
  const sec = (title, items, cls = '') => items.length ? `<div class="tsec ${cls}"><div class="tsec-h"><h3>${title}</h3><span class="muted">${items.length}</span></div><div class="cards">${items.map(postCard).join('')}</div></div>` : '';
  let body, sub;
  if (S.tab === 'todo') {
    const today = todo.filter((p) => p.scheduled_date === t).sort(byTime);
    const late = todo.filter((p) => p.scheduled_date < t).sort((x, y) => x.scheduled_date.localeCompare(y.scheduled_date) || byTime(x, y));
    const soon = todo.filter((p) => p.scheduled_date > t).sort((x, y) => x.scheduled_date.localeCompare(y.scheduled_date) || byTime(x, y));
    sub = today.length + late.length ? `${today.length + late.length} waiting to be posted` : 'Nothing waiting right now';
    body = sec('Today', today, 'is-today') + sec('Still to post', late, 'late') + sec('Coming up this week', soon)
      || `<div class="empty">${icon('party-popper', 28)}<h3>You’re all caught up</h3><p class="muted">Everything is posted. New content appears here as soon as your team adds it.</p></div>`;
    if (!today.length && (late.length || soon.length)) body = `<p class="muted nothing-today">${icon('circle-check', 15)}Nothing due today.</p>` + body;
  } else {
    const done = list.filter((p) => p.status === 'posted').sort((x, y) => y.scheduled_date.localeCompare(x.scheduled_date) || byTime(y, x));
    sub = `${done.length} posted so far`;
    const by = {}; done.forEach((p) => (by[p.scheduled_date] ||= []).push(p));
    body = Object.keys(by).map((k) => `<div class="tsec"><div class="tsec-h"><h3>${longDate(k)}</h3></div><div class="cards">${by[k].map(postCard).join('')}</div></div>`).join('')
      || `<div class="empty">${icon('circle-check', 28)}<h3>Nothing posted yet</h3><p class="muted">Posted content will be listed here.</p></div>`;
  }
  const head = `<div class="ctool"><div class="cdate"><div class="dbadge"><small>${MON3[n.getMonth()]}</small><b>${n.getDate()}</b></div><div><h2>${S.tab === 'todo' ? 'To post' : 'Posted'}</h2><p class="muted">${sub}</p></div></div></div>`;
  return `<div class="home"><section class="card calcard">${tabsBar()}${head}${chips}<div class="tlists">${body}</div></section></div>`;
}

function calTool({ badgeDate, title, sub, act }) {
  const d = badgeDate;
  return `<div class="ctool"><div class="cdate"><div class="dbadge"><small>${MON3[d.getMonth()]}</small><b>${d.getDate()}</b></div><div><h2>${title}</h2><p class="muted">${sub}</p></div></div>
    <div class="ctools"><div class="navgrp"><button class="icon-btn sm" data-act="${act}-prev" aria-label="Previous">${icon('chevron-left', 17)}</button><button data-act="cal-today">Today</button><button class="icon-btn sm" data-act="${act}-next" aria-label="Next">${icon('chevron-right', 17)}</button></div>
    </div></div>`;
}

function viewHome() {
  const wide = wideMQ.matches, ws = S.weekStart, t = todayStr();
  const thisWk = ymd(mondayOf(lnow())) === ymd(ws);
  const list = S.posts.filter((p) => S.filter === 'all' || p.type === S.filter);
  // locked previews only inside the real current week (never in other weeks or the month grid)
  const lockedAt = (k) => (thisWk && S.tab === 'week' ? (S.locked || []).filter((l) => l.scheduled_date === k && (S.filter === 'all' || l.type === S.filter)) : []);
  const counts = { all: S.posts.length };
  Object.keys(TYPES).forEach((k) => (counts[k] = S.posts.filter((p) => p.type === k).length));
  const chips = `<div class="chips-row">${[['all', 'All', 'sparkles'], ...Object.entries(TYPES).map(([k, v]) => [k, v.plural, v.icon])].map(([k, l, ic]) => `<button class="fchip ${S.filter === k ? 'on' : ''}" data-act="filter" data-v="${k}">${icon(ic, 14)}${l}<em>${counts[k]}</em></button>`).join('')}</div>`;
  if (S.tab === 'todo' || S.tab === 'done') return viewLists(list, chips);
  let head, body;
  if (S.tab === 'week') {
    const days = Array.from({ length: 7 }, (_, i) => addDays(ws, i));
    head = calTool({ badgeDate: thisWk ? lnow() : ws, title: thisWk ? 'This week' : weekRange(ws), sub: thisWk ? weekRange(ws) : `Week of ${ws.getDate()} ${MONTHS[ws.getMonth()]}`, act: 'week' });
    if (wide) {
      body = `<div class="board">${days.map((d) => {
        const k = ymd(d), items = list.filter((p) => p.scheduled_date === k), lk = lockedAt(k);
        return `<div class="bcol ${k === t ? 'today' : ''}"><div class="bhead"><span>${DOW[(d.getDay() + 6) % 7]}</span><b class="dn">${d.getDate()}</b></div><div class="bbody">${items.map(boardCard).join('') + lk.map(lockedBoard).join('') || '<span class="bempty">No content</span>'}</div></div>`;
      }).join('')}</div>`;
    } else {
      const groups = days.map((d) => {
        const k = ymd(d), items = list.filter((p) => p.scheduled_date === k), lk = lockedAt(k);
        if (!items.length && !lk.length) return '';
        return `<div class="day" id="day-${k}"><div class="day-label"><span class="dow">${DOW[(d.getDay() + 6) % 7]}</span><span class="dnum">${d.getDate()}</span>${k === t ? '<span class="tag">Today</span>' : ''}</div><div class="cards">${items.map(postCard).join('')}${lk.map(lockedCard).join('')}</div></div>`;
      }).join('');
      body = `<div class="wlist">${groups || `<div class="empty">${icon('calendar', 26)}<h3>Nothing scheduled this week</h3><p class="muted">Use the arrows to see another week. New content is added by your Be Chosen Studio team.</p></div>`}</div>`;
    }
  } else {
    const { y, m } = S.month;
    const n = list.filter((p) => { const d = parseYmd(p.scheduled_date); return d.getFullYear() === y && d.getMonth() === m; }).length;
    const sel = S.selDate, items = list.filter((p) => p.scheduled_date === sel);
    head = calTool({ badgeDate: new Date(y, m, y === now0.getFullYear() && m === now0.getMonth() ? now0.getDate() : 1), title: `${MONTHS[m]} ${y}`, sub: `${n} ${n === 1 ? 'item' : 'items'} scheduled`, act: 'cal' });
    body = monthGrid({ y, m, posts: list, selDate: sel, act: 'cal', chip: (p) => evChip(p, `data-act="open" data-id="${p.id}"`) }) + legend()
      + `<div class="agenda"><div class="eyebrow">${longDate(sel)}</div>${items.length ? `<div class="cards">${items.map(postCard).join('')}</div>` : '<p class="muted">Nothing scheduled for this day.</p>'}</div>`;
  }
  return `<div class="home"><section class="card calcard">${tabsBar()}${head}${chips}${body}</section></div>`;
}

/* ====================== client: detail ====================== */
const plat = (k) => SOC.find((s) => s[2] === k);
function captionRows(p) {
  const rows = CAPS.filter(([k]) => (p[k] || '').trim());
  const ttl = (p.title || '').trim();
  if (!rows.length && !ttl) return '<p class="muted">No captions were added for this one.</p>';
  const titleRow = ttl ? `<div class="cap"><div class="cap-head"><span class="cap-title"><i class="cap-ic">${icon('pencil', 16)}</i><b>Title</b></span><button class="btn sm cp" data-act="copy" data-k="title" data-label="Title">${icon('copy', 15)}Copy</button></div><div class="cap-text">${esc(ttl)}</div></div>` : '';
  return titleRow + rows.map(([k, label]) => {
    const pl = plat(k);
    const head = pl ? `<span class="cap-title">${brand(pl[0], 20)}<b>${pl[1]}</b></span>` : `<span class="cap-title"><i class="cap-ic">${icon(k === 'hashtags' ? 'hash' : 'pin', 16)}</i><b>${label}</b></span>`;
    const open = pl ? `<a class="btn sm open-plat" href="${esc(socialUrl(pl[0], S.client?.[pl[3]]))}" target="_blank" rel="noopener noreferrer" data-plat="${pl[0]}">${icon('external-link', 13)}Open ${pl[1]}</a>` : '';
    return `<div class="cap">
      <div class="cap-head">${head}<button class="btn sm cp" data-act="copy" data-k="${k}" data-label="${esc(label)}">${icon('copy', 15)}Copy</button></div>
      <div class="cap-text">${esc(p[k])}</div>${open}</div>`;
  }).join('');
}

function actionsHtml(p, media) {
  const canShare = !!navigator.canShare;
  const dlLabel = p.type === 'carousel' && media.length > 1 ? 'Download all' : 'Download';
  return `<div class="d-actions"><div class="actions">
    <button class="btn primary" data-act="download" ${media.length ? '' : 'disabled'}>${icon('download', 16)}${dlLabel}</button>
    ${p.status === 'posted'
      ? `<button class="btn done ${S.celebrate === p.id ? 'popin' : ''}" data-act="unpost" title="Tap to undo">${icon('circle-check', 16)}Posted</button>`
      : `<button class="btn ${S.justDownloaded === p.id ? 'accent' : ''}" data-act="mark">${icon('check', 16)}Mark as posted</button>`}
    ${canShare && media.length ? `<button class="btn ghost" data-act="share">${icon('share-2', 16)}Share</button>` : ''}
  </div>${p.status === 'posted' ? `<p class="well">${icon('party-popper', 16)}Well done! This one is out in the world.</p>` : ''}</div>`;
}

function viewDetail(pid) {
  const p = S.posts.find((x) => x.id === pid);
  if (!p) return `<div class="sheet"><div class="sheet-card"><div class="sheet-bar"><button class="icon-btn" data-act="close">${icon('x')}</button></div><div class="empty"><h3>We couldn’t find that item</h3></div></div></div>`;
  const media = mediaOf(p);
  let viewer = '';
  if (p.type === 'reel') {
    const m = media.find((x) => x.kind === 'video');
    viewer = m ? `<div class="viewer reel"><video controls playsinline preload="metadata" ${sg(m.path)} ${thumbOf(p) ? `data-poster-sign="${esc(thumbOf(p))}"` : ''}></video></div>` : '<div class="viewer reel none">Video not uploaded yet</div>';
  } else if (p.type === 'post') {
    const m = media[0];
    viewer = m ? `<div class="viewer"><img ${sg(m.path)} alt="" /></div>` : '<div class="viewer none">Image not uploaded yet</div>';
  } else {
    viewer = media.length ? `<div class="slides-wrap"><div class="slides-head"><b>${media.length} images</b><span class="muted">Swipe to see them all</span></div><div class="slides" id="slider">${media.map((m, i) => `<figure class="slide"><div class="slide-img"><img ${sg(m.path)} alt="Slide ${i + 1}" /><span class="sn">${i + 1}</span></div><button class="btn sm block" data-act="dl-one" data-i="${i}">${icon('download', 15)}Download image ${i + 1}</button></figure>`).join('')}</div><div class="car-count" id="car-count">1 / ${media.length}</div></div>` : '<div class="viewer none">Images not uploaded yet</div>';
  }
  return `<div class="sheet" data-pid="${p.id}" data-ov="d:${p.id}"><div class="sheet-card detail">
    <div class="sheet-bar"><button class="icon-btn" data-act="close" aria-label="Back">${icon('chevron-left', 22)}</button><span class="sheet-title">${typeChip(p.type)}<span>${longDate(p.scheduled_date)}</span></span><span>${statusPill(p)}</span></div>
    <div class="sheet-body">
      <div class="d-media">${viewer}</div>
      <div class="d-info">
        <h2>${esc(p.title || TYPES[p.type].label)}</h2>
        <div class="when">${icon('clock', 17)}<span>Post on <b>${longDate(p.scheduled_date)}</b> at <b>${fmtTime(p.post_time)}</b> <small>(${tzLabel()})</small></span></div>
        ${actionsHtml(p, media)}
        ${p.notes ? `<div class="note">${icon('info', 17)}<p>${esc(p.notes)}</p></div>` : ''}
        <h3 class="h-sec">Captions</h3>
        <div class="caps">${captionRows(p)}</div>
      </div></div></div></div>`;
}

async function downloadPost(p) {
  const media = mediaOf(p);
  if (!media.length) return;
  const urls = await api.signUrls(media.map((m) => m.path));
  const base = `${slug(S.client.business_name)}-${p.scheduled_date}-${p.type}`;
  if (media.length === 1) {
    triggerDownload(urls[media[0].path], `${base}.${media[0].path.split('.').pop()}`);
  } else {
    toast('Preparing your zip…');
    await loadScript('https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js');
    const zip = new JSZip();
    await Promise.all(media.map(async (m, i) => {
      const r = await fetch(urls[m.path]);
      if (!r.ok) throw new Error('Could not fetch slide ' + (i + 1));
      zip.file(`${base}-${String(i + 1).padStart(2, '0')}.${m.path.split('.').pop()}`, await r.blob());
    }));
    saveBlob(await zip.generateAsync({ type: 'blob' }), `${base}.zip`);
  }
  S.justDownloaded = p.id;
  toast('Download started');
  setTimeout(() => askPosted(p), 1500);
  const pid = route().pid;
  if (pid === p.id) { const mk = $('[data-act=mark]'); mk?.classList.add('accent'); }
}

async function sharePost(p) {
  const media = mediaOf(p);
  const urls = await api.signUrls(media.map((m) => m.path));
  const base = `${slug(S.client.business_name)}-${p.scheduled_date}-${p.type}`;
  const files = await Promise.all(media.map(async (m, i) => {
    const b = await (await fetch(urls[m.path])).blob();
    return new File([b], `${base}-${i + 1}.${m.path.split('.').pop()}`, { type: b.type });
  }));
  if (!navigator.canShare({ files })) throw new Error('Sharing files isn’t supported on this device. Use Download instead.');
  await navigator.share({ files, title: p.title || TYPES[p.type].label });
  S.justDownloaded = p.id;
}

/* ---------- "Posted it?" prompt after download / copy ---------- */
function askPosted(p) {
  if (!p || p.status === 'posted' || S.asked === p.id || $('.askbar')) return;
  S.asked = p.id;
  const el = document.createElement('div');
  el.className = 'askbar'; el.dataset.pid = p.id;
  el.innerHTML = `<span>${icon('send', 16)}Have you posted it?</span><button class="btn sm primary" data-act="ask-yes">${icon('check', 15)}Mark as posted</button><button class="icon-btn sm" data-act="ask-no" aria-label="Not yet">${icon('x', 16)}</button>`;
  document.body.appendChild(el);
}

/* ---------- admin: saved login details + preview as customer ---------- */
const APP_LINK = 'https://app.bechosen.studio';
const loginMessage = (name, email, pw) => `Hi ${name}, here are your Be Chosen Studio login details:\n\nApp: ${APP_LINK}\nEmail: ${email}\nPassword: ${pw}\n\nTip: open the link on your phone, then tap "Install app" / "Add to Home screen" so it opens like a normal app.`;
function credPanel(c) {
  const cr = S.creds?.[c.user_id];
  const row = (label, val, key, extra = '') => `<div class="crow"><span>${label}</span><div><b class="cval" data-v="${key}">${val}</b>${extra}<button class="icon-btn sm" data-act="cred-copy" data-k="${key}" aria-label="Copy ${label}" title="Copy">${icon('copy', 15)}</button></div></div>`;
  const email = cr?.email || c.contact_email || '';
  return `<aside class="card pad cred-panel" data-cid="${c.id}"><div class="eyebrow">Login details</div>
    ${row('App', esc(APP_LINK.replace('https://', '')), 'app')}
    ${row('Email', esc(email), 'email')}
    ${cr
      ? row('Password', `<span class="pw" data-pw="${esc(cr.password)}">••••••••••</span>`, 'password', `<button class="icon-btn sm" data-act="cred-eye" aria-label="Show password" title="Show / hide">${icon('eye', 15)}</button>`)
      : `<div class="crow"><span>Password</span><div><small class="muted">Not saved yet. Use “Reset password” to set one and keep it here.</small></div></div>`}
    ${cr && !cr.current ? `<p class="cred-warn">${icon('alert-circle', 14)}The client changed this password themselves, so the saved one may no longer work. Reset it to set a new one.</p>` : ''}
    <button class="btn block" data-act="cred-copy" data-k="all" ${cr ? '' : 'disabled'}>${icon('copy', 15)}Copy message to send</button>
    <button class="btn block" data-act="preview" data-cid="${c.id}">${icon('eye', 15)}Preview as customer</button>
  </aside>`;
}

// Same rule as the database: what a customer can see
function splitForCustomer(all) {
  // customer sees everything up to the end of this UK week; later weeks stay hidden
  const wkEnd = ymd(addDays(mondayOf(lnow()), 6));
  return { visible: all.filter((p) => !p.hidden_from_client && (p.status === 'posted' || p.scheduled_date <= wkEnd)), locked: [] };
}
async function enterPreview(cid) {
  const c = S.clients.find((x) => x.id === cid); if (!c) return;
  if (!S.adminPosts[cid]) await loadAdminPosts(cid);
  const { visible, locked } = splitForCustomer(S.adminPosts[cid] || []);
  S.stash = { role: S.role, client: S.client, posts: S.posts, locked: S.locked, filter: S.filter, tab: S.tab, size: S.size, cid };
  S.preview = cid; S.role = 'client'; S.client = c; S.posts = visible; S.locked = locked;
  S.tab = 'todo'; S.filter = 'all'; setTz(c.tz); S.weekStart = mondayOf(lnow());
  lastMain = ''; location.hash = '#/'; render();
}
function exitPreview() {
  const st = S.stash; if (!st) return;
  S.role = st.role; S.client = st.client; S.posts = st.posts; S.locked = st.locked; S.filter = st.filter; S.tab = st.tab; S.preview = null; S.stash = null;
  $('.askbar')?.remove(); lastMain = '';
  location.hash = `#/admin/${st.cid}`; render();
}
function syncPvBar() {
  let el = $('.pvbar');
  if (!S.preview) { el?.remove(); return; }
  if (!el) { el = document.createElement('div'); el.className = 'pvbar'; document.body.appendChild(el); }
  el.innerHTML = `<span>${icon('eye', 15)}Preview: <b>${esc(S.client?.business_name || '')}</b> <em>· what the customer sees</em></span><button class="btn sm" data-act="exit-preview">Exit preview</button>`;
}

// The customer copied a caption. Two platform captions copied = they are posting it, so we mark it posted for them.
async function logCopy(p, k) {
  if (S.role !== 'client' || S.preview || p.status === 'posted') return false;
  try {
    const r = await api.rpc('log_copy', { p_post_id: p.id, p_field: k });
    if (r === 'posted') {
      p.status = 'posted'; p.posted_at = new Date().toISOString(); S.celebrate = p.id; S.justDownloaded = null;
      $('.askbar')?.remove();
      toast('Marked as posted for you. Well done!');
      render(); return true;
    }
  } catch {}
  return false;
}

async function setPosted(p, posted) {
  if (S.preview) return toast('Preview only. Nothing was changed.');
  await api.rpc('set_post_status', { p_post_id: p.id, p_posted: posted });
  p.status = posted ? 'posted' : 'scheduled';
  p.posted_at = posted ? new Date().toISOString() : null;
  toast(posted ? 'Marked as posted. Well done!' : 'Moved back to scheduled');
  S.justDownloaded = null; S.celebrate = posted ? p.id : null;
  render();
}

/* ====================== account ====================== */
async function uploadPhoto(file, folder) {
  const url = URL.createObjectURL(file);
  const img = new Image(); img.src = url; await img.decode();
  const s = 256, c = document.createElement('canvas'); c.width = c.height = s;
  const k = Math.max(s / img.naturalWidth, s / img.naturalHeight), w = img.naturalWidth * k, h = img.naturalHeight * k;
  c.getContext('2d').drawImage(img, (s - w) / 2, (s - h) / 2, w, h);
  URL.revokeObjectURL(url);
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.88));
  const path = `${folder}/photo-${Date.now()}.jpg`;
  await api.upload(path, new File([blob], 'photo.jpg', { type: 'image/jpeg' }));
  return path;
}

const socialInputs = (c) => SOC.map(([k, label, , col]) => `<label class="field soc"><span class="lbl">${brand(k, 22)}${label}</span><input name="${col}" value="${esc(c?.[col] || '')}" placeholder="${k === 'instagram' ? 'instagram.com/yourbusiness or @yourbusiness' : k === 'tiktok' ? 'tiktok.com/@yourbusiness or @yourbusiness' : 'youtube.com/@yourchannel or @yourchannel'}" autocapitalize="none" autocomplete="off" /></label>`).join('');
const sizeToggle = () => `<section class="card pad"><h3>Text size</h3><p class="muted">Pick what feels most comfortable to read.</p><div class="seg wide sizeseg"><button type="button" class="${S.size === 'small' ? 'on' : ''}" data-act="size" data-v="small"><span style="font-size:.85em">Small</span></button><button type="button" class="${S.size === 'medium' ? 'on' : ''}" data-act="size" data-v="medium">Medium</button><button type="button" class="${S.size === 'large' ? 'on' : ''}" data-act="size" data-v="large"><span style="font-size:1.15em">Large</span></button></div>${S.role === 'client' ? `<button type="button" class="linkbtn" data-act="age">Set it by my age instead</button>` : ''}</section>`;

function viewAccount() {
  const admin = S.role === 'admin';
  const me = myAdmin();
  const head = admin
    ? `<div class="chead">${photoField('admin', S.user.id, avatar(me?.avatar_path, adminName(me), 'xl'))}<div><h1>${esc(adminName(me))}</h1><p class="muted">${esc(S.user?.email || '')}</p><button class="linkbtn" onclick="this.closest('.chead').querySelector('input[type=file]').click()">Change photo</button></div></div>`
    : `<div class="chead">${photoField('me', S.client?.id, avatar(S.client?.logo_path, S.client?.business_name, 'xl'))}<div><h1>${esc(S.client?.business_name || 'Account')}</h1><p class="muted">${esc(S.user?.email || '')}</p><button class="linkbtn" onclick="this.closest('.chead').querySelector('input[type=file]').click()">Change picture</button></div></div>`;
  return `<div class="page narrow">${head}
    ${admin ? '' : `<section class="card pad"><h3>Your social accounts</h3><p class="muted">Add your links so every post can take you straight to the right app.</p>
      <form id="socials" class="stack">${socialInputs(S.client)}<p class="form-err" hidden></p><div><button class="btn primary" type="submit">Save links</button></div></form></section>`}
    ${admin ? '' : `<section class="card pad row-card"><div><h3>Reminder emails</h3><p class="muted">We send you one short email a day with what’s due today and anything still waiting to be posted. We stop reminding you about an item after 7 days.</p></div><button type="button" class="switch ${S.client?.notify !== false ? 'on' : ''}" data-act="notify" role="switch" aria-checked="${S.client?.notify !== false}"><i></i></button></section>`}
    ${admin && S.mailUsage ? `<section class="card pad"><h3>Emails sent</h3><p class="muted">Resend free plan allows 100 a day and 3,000 a month. Counted since this tracker started.</p><div class="usage"><div><b>${S.mailUsage.today}</b><span>today / 100</span></div><div><b>${S.mailUsage.month}</b><span>this month / 3,000</span></div></div></section>` : ''}
    ${sizeToggle()}
    <section class="card pad row-card"><div><h3>Click sounds</h3><p class="muted">A soft, gentle chime when you tap a button.</p></div><button type="button" class="switch ${soundOn() ? 'on' : ''}" data-act="sound" role="switch" aria-checked="${soundOn()}"><i></i></button></section>
    <section class="card pad"><h3>${admin ? 'Profile and login' : 'Change password'}</h3>
    <form id="acct" class="stack">
      ${admin ? `<label class="field"><span>Name</span><input name="name" value="${esc(me?.name || '')}" placeholder="Your name" /></label><label class="field"><span>Email</span><input name="email" type="email" value="${esc(S.user?.email || '')}" required /></label>` : ''}
      <label class="field"><span>New password</span><input name="password" type="password" minlength="8" autocomplete="new-password" placeholder="${admin ? 'Leave blank to keep current' : 'At least 8 characters'}" ${admin ? '' : 'required'} /></label>
      <p class="form-err" hidden></p><div><button class="btn primary" type="submit">Save changes</button></div></form></section>
    <section class="card pad"><h3>Sign out</h3><p class="muted">You’ll need your email and password to sign back in.</p><button class="btn" data-act="logout">${icon('log-out', 17)}Sign out</button></section></div>`;
}
document.addEventListener('submit', async (e) => {
  if (e.target.id !== 'socials') return;
  e.preventDefault();
  const f = e.target, err = $('.form-err', f), btn = $('button[type=submit]', f);
  btn.disabled = true; err.hidden = true;
  try {
    const v = Object.fromEntries(new FormData(f));
    await api.rpc('set_my_socials', { p_instagram: v.instagram_url || '', p_tiktok: v.tiktok_url || '', p_facebook: v.facebook_url || '' });
    SOC.forEach(([, , , col]) => (S.client[col] = (v[col] || '').trim() || null));
    toast('Links saved');
  } catch (ex) { err.textContent = ex.message; err.hidden = false; }
  btn.disabled = false;
});
document.addEventListener('submit', async (e) => {
  if (e.target.id !== 'acct') return;
  e.preventDefault();
  const f = e.target, err = $('.form-err', f), btn = $('button', f);
  btn.disabled = true; err.hidden = true;
  try {
    if (S.role === 'admin') {
      const body = {};
      if (f.email.value.trim().toLowerCase() !== (S.user.email || '').toLowerCase()) body.email = f.email.value.trim();
      if (f.password.value) body.password = f.password.value;
      const nm = f.name.value.trim();
      const nameChanged = nm !== (myAdmin()?.name || '');
      if (!Object.keys(body).length && !nameChanged) throw new Error('Nothing to change.');
      if (Object.keys(body).length) { await api.adminApi('update_self', body);
        // changing a password signs the old session out, so log straight back in with the new details
        if (body.password) await api.signIn(body.email || S.user.email, body.password);
        else { try { await api.refreshSession(); } catch { await api.signOut(); location.reload(); return; } }
        S.user = api.getSession().user; }
      if (nameChanged) await api.update('admins', `user_id=eq.${S.user.id}`, { name: nm || null });
      await loadAdminOverview(); render();
    } else await api.changeOwnPassword(f.password.value);
    f.password.value = ''; toast('Saved');
  } catch (ex) { err.textContent = ex.message; err.hidden = false; }
  btn.disabled = false;
});

document.addEventListener('change', async (e) => {
  const inp = e.target, spec = inp.dataset?.photo;
  if (!spec || !inp.files?.[0]) return;
  const [kind, id] = spec.split(':'), file = inp.files[0];
  inp.value = '';
  if (!file.type.startsWith('image/')) return toast('Please choose an image', 'err');
  try {
    toast('Uploading photo…');
    if (S.preview) return toast('Preview only. Nothing was changed.');
    if (kind === 'me') {
      const old = S.client?.logo_path;
      const path = await uploadPhoto(file, id);
      await api.rpc('set_my_logo', { p_path: path });
      S.client.logo_path = path;
      if (old) api.removeFiles([old]).catch(() => {});
      render(); toast('Picture updated'); return;
    }
    if (kind === 'admin') {
      const old = S.admins.find((a) => a.user_id === id)?.avatar_path;
      const path = await uploadPhoto(file, `avatars/${id}`);
      await api.update('admins', `user_id=eq.${id}`, { avatar_path: path });
      if (old) api.removeFiles([old]).catch(() => {});
    } else {
      const old = S.clients.find((c) => c.id === id)?.logo_path;
      const path = await uploadPhoto(file, id);
      await api.update('clients', `id=eq.${id}`, { logo_path: path });
      if (old) api.removeFiles([old]).catch(() => {});
    }
    await loadAdminOverview(); render(); toast('Photo updated');
  } catch (ex) { toast(ex.message || 'Could not upload photo', 'err'); }
});

/* ====================== admin: clients ====================== */
function viewAdminClients() {
  const y = now0.getFullYear(), m = now0.getMonth(), t = todayStr();
  const tot = monthStats(S.allPosts, y, m);
  const overdueAll = S.allPosts.filter((p) => p.status !== 'posted' && p.scheduled_date < t).length;
  const upcoming = S.allPosts.filter((p) => p.status !== 'posted' && p.scheduled_date >= t).length;
  const stat = (ic, n, label) => `<section class="card sc stat"><span class="stic">${icon(ic, 17)}</span><div><div class="big"><b>${n}</b></div><small class="muted">${label}</small></div></section>`;
  const cards = S.clients.map((c) => {
    const items = S.allPosts.filter((p) => p.client_id === c.id);
    const { total, done } = monthStats(items, y, m);
    const next = items.filter((p) => p.status !== 'posted' && p.scheduled_date >= t)[0];
    const overdue = items.filter((p) => p.status !== 'posted' && p.scheduled_date < t).length;
    return `<a class="ccard" href="#/admin/${c.id}">${avatar(c.logo_path, c.business_name, 'lg')}
      <div class="cinfo"><b>${S.meta?.[c.id]?.pinned ? icon('pin', 12, 'pin-ind') : ''}${esc(c.business_name)}</b><small>${esc(c.contact_email || '')}</small>
        <div class="mini"><div class="bar sm"><i style="width:${total ? (done / total) * 100 : 0}%"></i></div><span>${done}/${total} posted in ${MON3[m]}</span></div>
        <div class="cmeta">${next ? `<span>${icon('calendar', 13)}Next: ${longDate(next.scheduled_date)}</span>` : '<span class="muted">Nothing upcoming</span>'}${overdue ? `<span class="warn">${icon('alert-circle', 13)}${overdue} overdue</span>` : ''}</div></div>${icon('chevron-right', 16, 'chev')}</a>`;
  }).join('');
  return `<div class="page wide"><div class="page-head"><div><h1>Clients</h1><p class="muted">Everything across your ${S.clients.length === 1 ? 'client' : 'clients'} at a glance</p></div>
    <button class="btn primary" data-act="new-client">${icon('plus', 17)}New client</button></div>
    <div class="astats">${stat('users', S.clients.length, 'Clients')}${stat('circle-check', `${tot.done}/${tot.total}`, `Posted in ${MON3[m]}`)}${stat('calendar', upcoming, 'Upcoming')}${stat('alert-circle', overdueAll, 'Overdue')}</div>
    ${cards ? `<div class="ccards">${cards}</div>` : `<div class="empty">${icon('users', 26)}<h3>No clients yet</h3><p class="muted">Add your first client to create their login and start scheduling content.</p><button class="btn primary" data-act="new-client">${icon('plus', 17)}New client</button></div>`}</div>`;
}

/* ---------- admin: chat link (which Claude account + conversation) ---------- */
const CHAT_ACCTS = { hexi: ['Hxii Claude', 'assets/chat-hexi.png'], bechosen: ['Be Chosen Claude', 'assets/chat-bechosen.png'] };
const chatShort = (u) => { try { const x = new URL(u), id = x.pathname.split('/').filter(Boolean).pop() || ''; return `${x.host.replace(/^www\./, '')}/…${id.slice(0, 5)}`; } catch { return String(u).slice(0, 18); } };
function chatFields(m) {
  const cur = m?.chat_account || '';
  return `<h4 class="mh">Chat link <small class="muted">(only you see this)</small></h4>
    <div class="acct-pick">${Object.entries(CHAT_ACCTS).map(([k, [label, img]]) => `<label class="acct"><input type="radio" name="chat_account" value="${k}" ${cur === k ? 'checked' : ''} /><span><img src="${img}" alt="" />${label}</span></label>`).join('')}</div>
    <label class="field"><span>Chat link</span><input name="chat_url" type="url" inputmode="url" placeholder="https://claude.ai/chat/…" value="${esc(m?.chat_url || '')}" /></label>`;
}
async function saveChat(cid, v) {
  const url = (v.chat_url || '').trim();
  if (!url) { await api.upsert('client_admin_meta', { client_id: cid, chat_account: null, chat_url: null, updated_at: new Date().toISOString() }, 'client_id').catch(() => {}); return; }
  const fixed = /^https?:\/\//i.test(url) ? url : `https://${url}`;
  await api.upsert('client_admin_meta', { client_id: cid, chat_account: v.chat_account || 'bechosen', chat_url: fixed, updated_at: new Date().toISOString() }, 'client_id');
}
function chatChip(c) {
  const m = S.meta?.[c.id];
  if (!m?.chat_url) return `<button class="chatlink empty" data-act="rename">${icon('plus', 13)}Add chat link</button>`;
  const [label, img] = CHAT_ACCTS[m.chat_account] || CHAT_ACCTS.bechosen;
  return `<a class="chatlink" href="${esc(m.chat_url)}" target="_blank" rel="noopener noreferrer" title="${esc(label)} · open chat"><img src="${img}" alt="${esc(label)}" /><span>${esc(chatShort(m.chat_url))}</span>${icon('external-link', 13)}</a>`;
}

function newClientModal() {
  modal({
    title: 'New client', submit: 'Create client',
    body: `<label class="field"><span>Business name</span><input name="business_name" required placeholder="e.g. Mama’s Finest" /></label>
      <label class="field"><span>Login email</span><input name="email" type="email" required placeholder="owner@business.co.uk" /></label>
      <label class="field"><span>Password</span><div class="row"><input name="password" type="text" minlength="8" required value="${genPassword()}" /><button type="button" class="btn" data-gen>${icon('refresh-cw', 15)}New</button></div><small class="muted">Share this with the client. They can change it in Account.</small></label>${chatFields(null)}`,
    onSubmit: async (v, close) => {
      const res = await api.adminApi('create_client', v);
      try { await saveChat(res.client.id, v); } catch { /* chat link can be added later */ }
      await loadAdminOverview(); close(); toast('Client created');
      modal({ title: 'Share these login details', submit: 'Done', noCancel: true,
        body: `<p class="muted">Send this to ${esc(v.business_name)}. Saved in the client’s page for later too.</p><div class="cred"><div><span>Website</span><b>${esc(location.host)}</b></div><div><span>Email</span><b>${esc(v.email)}</b></div><div><span>Password</span><b>${esc(v.password)}</b></div></div>
        <button type="button" class="btn" id="copycred">${icon('copy', 15)}Copy details</button>`,
        onSubmit: async (_, c2) => { c2(); location.hash = `#/admin/${res.client.id}`; } })
        .querySelector('#copycred').onclick = async () => { await copyText(`Be Chosen Studio login\n${location.origin}\nEmail: ${v.email}\nPassword: ${v.password}`); toast('Copied'); };
    },
  });
}

/* ====================== admin: team ====================== */
function viewTeam() {
  const cards = S.admins.map((ad) => {
    const me = ad.user_id === S.user?.id, n = adminName(ad);
    return `<article class="tcard">${photoField('admin', ad.user_id, avatar(ad.avatar_path, n, 'xl'))}
      <b>${esc(n)}${me ? ' <em class="you">You</em>' : ''}</b><small>${esc(ad.email || '')}</small><span class="role">${icon('shield', 12)}Admin</span>
      <div class="tact"><button class="btn sm" data-act="admin-name" data-id="${ad.user_id}">${icon('pencil', 14)}Name</button>${me ? '' : `<button class="btn sm" data-act="admin-reset" data-id="${ad.user_id}">${icon('key-round', 14)}Password</button><button class="icon-btn sm danger-ghost" data-act="admin-del" data-id="${ad.user_id}" aria-label="Remove admin">${icon('trash-2', 15)}</button>`}</div></article>`;
  }).join('');
  return `<div class="page wide"><div class="page-head"><div><h1>Team</h1><p class="muted">${S.admins.length} ${S.admins.length === 1 ? 'member' : 'members'} · admins can create clients and manage all content</p></div>
    <button class="btn primary" data-act="new-admin">${icon('plus', 17)}Add team member</button></div><div class="tgrid">${cards}</div></div>`;
}

function newAdminModal() {
  modal({
    title: 'Add team member', submit: 'Create admin',
    body: `<label class="field"><span>Name</span><input name="name" placeholder="e.g. Sara Khan" /></label>
      <label class="field"><span>Email</span><input name="email" type="email" required placeholder="name@bechosenstudio.co.uk" /></label>
      <label class="field"><span>Password</span><div class="row"><input name="password" type="text" minlength="8" required value="${genPassword()}" /><button type="button" class="btn" data-gen>${icon('refresh-cw', 15)}New</button></div><small class="muted">Share this with them. They can change it in Account.</small></label>`,
    onSubmit: async (v, close) => {
      await api.adminApi('create_admin', { email: v.email, password: v.password });
      await loadAdminOverview();
      const ad = S.admins.find((a) => (a.email || '').toLowerCase() === v.email.trim().toLowerCase());
      if (ad && v.name?.trim()) { try { await api.update('admins', `user_id=eq.${ad.user_id}`, { name: v.name.trim() }); await loadAdminOverview(); } catch {} }
      close(); await copyText(`Be Chosen Studio admin login\n${location.origin}\nEmail: ${v.email}\nPassword: ${v.password}`);
      toast('Added. Login details copied'); render();
    },
  });
}

/* ====================== admin: client page ====================== */
function viewAdminClient(cid) {
  const c = S.clients.find((x) => x.id === cid);
  if (!c) return `<div class="page"><a class="back" href="#/admin">${icon('chevron-left', 17)}Clients</a><div class="empty"><h3>Client not found</h3></div></div>`;
  const posts = S.adminPosts[cid] || [];
  const { y, m } = S.adminMonth;
  const { total, done } = monthStats(posts, y, m);
  const dayItems = posts.filter((p) => p.scheduled_date === S.adminDate);
  const n = posts.filter((p) => { const d = parseYmd(p.scheduled_date); return d.getFullYear() === y && d.getMonth() === m; }).length;
  const bd = new Date(y, m, y === now0.getFullYear() && m === now0.getMonth() ? now0.getDate() : 1);
  return `<div class="page wide" data-cid="${cid}">
    <a class="back" href="#/admin">${icon('chevron-left', 17)}Clients</a>
    <div class="page-head"><div class="chead">${photoField('client', cid, avatar(c.logo_path, c.business_name, 'xl'))}<div><h1>${esc(c.business_name)}</h1><p class="muted">${esc(c.contact_email || '')} · ${done}/${total} posted in ${MON3[m]}${c.remind ? '' : ' · <span class="emoff" title="Reminder emails are off for this client. Turn them on in Settings.">Emails off</span>'}</p><div class="soc-row">${chatChip(c)}${SOC.filter((x) => c[x[3]]).map((x) => `<a href="${esc(socialUrl(x[0], c[x[3]]))}" target="_blank" rel="noopener noreferrer" title="${x[1]}">${brand(x[0], 24)}</a>`).join('')}</div></div></div>
      <div class="row gap"><button class="btn" data-act="pin" data-cid="${cid}">${icon('pin', 15)}${S.meta?.[cid]?.pinned ? 'Unpin' : 'Pin to top'}</button><button class="btn" data-act="preview" data-cid="${cid}">${icon('eye', 15)}Preview as customer</button><button class="btn" data-act="reset-pw">${icon('key-round', 15)}Reset password</button><button class="btn" data-act="client-settings">${icon('settings', 15)}Settings</button><button class="btn" data-act="rename">${icon('pencil', 15)}Edit</button><button class="btn danger-ghost" data-act="del-client" aria-label="Delete client">${icon('trash-2', 15)}</button></div></div>
    <div class="ac-grid">
      <section class="card calcard">
        <div class="ctool"><div class="cdate"><div class="dbadge"><small>${MON3[bd.getMonth()]}</small><b>${bd.getDate()}</b></div><div><h2>${MONTHS[m]} ${y}</h2><p class="muted">${n} ${n === 1 ? 'item' : 'items'} scheduled</p></div></div>
          <div class="navgrp"><button class="icon-btn sm" data-act="acal-prev" aria-label="Previous month">${icon('chevron-left', 17)}</button><button data-act="acal-today">Today</button><button class="icon-btn sm" data-act="acal-next" aria-label="Next month">${icon('chevron-right', 17)}</button></div></div>
        ${monthGrid({ y, m, posts, selDate: S.adminDate, act: 'acal', chip: (p) => evChip(p, `data-act="goto" data-href="#/admin/${cid}/edit/${p.id}"`) })}${legend()}
      </section>
      <div class="ac-side"><aside class="card pad day-panel"><div class="eyebrow">${longDate(S.adminDate)}</div>
        <div class="day-list">${dayItems.length ? dayItems.map((p) => `<a class="mrow ${p.hidden_from_client ? 'ghost' : ''}" href="#/admin/${cid}/edit/${p.id}"><span class="mthumb t-${p.type}">${thumbOf(p) ? `<img ${sg(thumbOf(p))} alt="" />` : icon(TYPES[p.type].icon, 17)}</span><span class="mi"><b>${esc(short(p.title || TYPES[p.type].label, 24))}</b><small>${TYPES[p.type].label} · ${p.hidden_from_client ? 'Hidden from client' : p.status === 'posted' ? 'Posted' : 'Scheduled'}</small></span>${icon('pencil', 15, 'chev')}</a>`).join('') : '<p class="muted">Nothing scheduled for this day.</p>'}</div>
        <div class="add-row"><span class="eyebrow">Add content</span>${Object.entries(TYPES).map(([k, v]) => `<a class="btn block addbtn" href="#/admin/${cid}/edit/new?date=${S.adminDate}&type=${k}">${ttile(k, 14)}${v.label}</a>`).join('')}</div>
      </aside>${credPanel(c)}</div></div></div>`;
}

/* ====================== admin: editor ====================== */
// default post time for new content: 1st item of a day gets the 1st slot, the 2nd gets the 2nd slot
function slotTime(cid, date) {
  const c = S.clients.find((x) => x.id === cid);
  const n = (S.adminPosts[cid] || []).filter((p) => p.scheduled_date === date).length;
  return c?.videos_per_day === 2 && n >= 1 ? hhmm(c.time2 || '21:00') : hhmm(c?.time1 || '09:00');
}
function initEditor(r) {
  const key = `${r.cid}/${r.pid}`;
  if (E && E.key === key) return;
  const posts = S.adminPosts[r.cid] || [];
  if (r.pid === 'new') {
    E = { key, cid: r.cid, id: null, type: r.q.get('type') || 'reel', date: r.q.get('date') || todayStr(), time: slotTime(r.cid, r.q.get('date') || todayStr()), hidden: false, title: '', notes: '', media: [], removed: [], thumbs: [], dirty: false, saving: false, prog: null };
    CAPS.forEach(([k]) => (E[k] = ''));
  } else {
    const p = posts.find((x) => x.id === r.pid);
    if (!p) { E = null; return; }
    E = { key, cid: r.cid, id: p.id, type: p.type, date: p.scheduled_date, time: hhmm(p.post_time), hidden: !!p.hidden_from_client, title: p.title || '', notes: p.notes || '', removed: [], dirty: false, saving: false, prog: null,
      media: mediaOf(p).map((m) => ({ id: m.id, path: m.path, kind: m.kind, existing: true })),
      thumbs: (p.post_media || []).filter((m) => m.kind === 'thumb') };
    CAPS.forEach(([k]) => (E[k] = p[k] || ''));
    E.firstId = E.media[0]?.id;
  }
}

function viewEditor(r) {
  initEditor(r);
  if (!E) return `<div class="sheet"><div class="sheet-card"><div class="sheet-bar"><button class="icon-btn" data-act="close-edit">${icon('x')}</button></div><div class="empty"><h3>Item not found</h3></div></div></div>`;
  const c = S.clients.find((x) => x.id === E.cid);
  const accept = E.type === 'reel' ? 'video/mp4,video/quicktime,video/webm' : 'image/jpeg,image/png,image/webp';
  const single = E.type !== 'carousel';
  const full = single && E.media.length >= 1;
  const mediaHtml = E.media.map((m, i) => m.shrinking ? `<div class="mitem shrinking"><div class="mprev vid">${icon('video', 22)}</div><div class="mmeta"><b>Making “${esc(m.name)}” smaller…</b><div class="bar"><i style="width:${m.pct}%"></i></div><small><span class="spct">${m.pct}%</span> · ${mb(m.size)} · you can fill in the title and captions meanwhile</small></div><div class="mact"><button type="button" class="icon-btn sm" data-act="m-del" data-i="${i}" aria-label="Cancel">${icon('x', 16)}</button></div></div>` : `<div class="mitem">
      <div class="mprev ${m.kind === 'video' ? 'vid' : ''}" ${m.kind === 'video' ? `data-act="m-play" data-i="${i}" role="button" tabindex="0" aria-label="Play video" title="Click to preview"` : ''}>${m.kind === 'video' ? (m.preview ? `<video src="${m.preview}#t=0.1" muted playsinline preload="metadata"></video>` : icon('video', 22)) + `<span class="playb">${icon('play', 16)}</span>` : `<img ${m.preview ? `src="${m.preview}"` : `${sg(m.path)}`} alt="" />`}</div>
      <div class="mmeta"><b>${m.file ? esc(m.file.name) : esc(m.path.split('/').pop())}</b><small>${m.file ? fmtBytes(m.file.size) : 'Uploaded'} · ${E.type === 'carousel' ? `Slide ${i + 1}` : m.kind}</small></div>
      <div class="mact">${E.type === 'carousel' ? `<button type="button" class="icon-btn sm" data-act="m-up" data-i="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Move up">${icon('arrow-up', 16)}</button><button type="button" class="icon-btn sm" data-act="m-down" data-i="${i}" ${i === E.media.length - 1 ? 'disabled' : ''} aria-label="Move down">${icon('arrow-down', 16)}</button>` : ''}<button type="button" class="icon-btn sm" data-act="m-del" data-i="${i}" aria-label="Remove">${icon('trash-2', 16)}</button></div></div>`).join('');
  return `<div class="sheet"><div class="sheet-card editor">
    <div class="sheet-bar"><button class="icon-btn" data-act="close-edit" aria-label="Close">${icon('x', 22)}</button><span class="sheet-title"><b>${E.id ? 'Edit content' : 'New content'}</b><small>${esc(c?.business_name || '')}</small></span><span></span></div>
    <form class="sheet-body ed" id="editor" autocomplete="off">
      <div class="seg wide">${Object.entries(TYPES).map(([k, v]) => `<button type="button" class="${E.type === k ? 'on' : ''}" data-act="ed-type" data-v="${k}" ${E.id ? 'disabled' : ''}>${icon(v.icon, 16)}${v.label}</button>`).join('')}</div>
      <div class="grid2"><label class="field"><span>Post date</span><input type="date" data-f="date" value="${E.date}" required /></label>
        <label class="field"><span>Post time <small>(${tzLabel()})</small></span><input type="time" data-f="time" value="${E.time}" required /></label></div>
      <div class="hide-row"><div><b>${icon('eye-off', 15)}Hide from client</b><small class="muted">Only you can see it (faded). The client won’t see it or get emails for it.</small></div><button type="button" class="switch ${E.hidden ? 'on' : ''}" data-act="e-hide" role="switch" aria-checked="${!!E.hidden}"><i></i></button></div>
      <div class="grid2" style="grid-template-columns:1fr">
        <label class="field"><span>Title <small>(only the client sees this)</small></span><input data-f="title" value="${esc(E.title)}" placeholder="e.g. Spring offer" /></label></div>
      <div class="field"><span>${E.type === 'reel' ? 'Reel video' : E.type === 'post' ? 'Image' : 'Carousel images'} <small>${TYPES[E.type].hint}</small></span>
        <div class="mlist">${mediaHtml}</div>
        ${full ? '' : `<label class="drop" id="drop">${icon('upload', 22)}<b>${E.type === 'carousel' ? 'Add images' : 'Choose file'}</b><small>or drag and drop here</small>
          <input type="file" id="files" accept="${accept}" ${single ? '' : 'multiple'} hidden /></label>`}
      </div>
      <h3 class="h-sec">Captions</h3>
      ${CAPS.map(([k, label]) => `<label class="field"><span class="lbl">${plat(k) ? brand(plat(k)[0], 20) : ''}${label}</span><textarea data-f="${k}" rows="${k === 'hashtags' || k === 'caption_pinned' ? 2 : 4}">${esc(E[k])}</textarea></label>`).join('')}
      <label class="field"><span>Note for the client <small>(e.g. a tip or reminder)</small></span><textarea data-f="notes" rows="2">${esc(E.notes)}</textarea></label>
      <p class="form-err" id="ed-err" hidden></p>
      ${E.prog ? `<div class="upl"><div class="bar"><i style="width:${E.prog.pct}%"></i></div><small>${esc(E.prog.text)}</small></div>` : ''}
      <div class="ed-actions">${E.id ? `<button type="button" class="btn danger-ghost" data-act="ed-del" ${E.saving ? 'disabled' : ''}>${icon('trash-2', 16)}Delete</button>` : '<span></span>'}
        <div class="row gap"><button type="button" class="btn" data-act="close-edit" ${E.saving ? 'disabled' : ''}>Cancel</button><button type="submit" class="btn primary" ${E.saving || E.autoSave ? 'disabled' : ''}>${saveLabel()}</button></div></div>
    </form></div></div>`;
}

function rerenderEditor() {
  const ov = $('#overlay');
  const body = $('.sheet-body', ov);
  const y = body?.scrollTop || 0;
  ov.innerHTML = viewEditor(route());
  const b2 = $('.sheet-body', ov); if (b2) b2.scrollTop = y;
  hydrate(ov);
}

const mb = (n) => `${(n / 1048576).toFixed(n > 1e7 ? 0 : 1)} MB`;

// Re-encode a too-big video in the browser (plays it silently once and records it at a lower bitrate).
// Runs in the background: ph = placeholder item {pct, cancelled, rec}
async function shrinkVideo(file, ph, onProgress) {
  let rec;
  ph.cancel = () => { ph.cancelled = true; try { rec && rec.state !== 'inactive' && rec.stop(); } catch {} };
  const v = document.createElement('video');
  v.src = URL.createObjectURL(file); v.playsInline = true; v.preload = 'auto'; v.muted = false; v.volume = 1;
  let ac;
  const cleanup = () => { try { URL.revokeObjectURL(v.src); } catch {} try { ac && ac.close(); } catch {} v.remove(); };
  try {
    await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = () => rej(new Error('This video could not be read.')); });
    const dur = v.duration, target = (MAX_BYTES * 0.88 * 8) / dur;
    const vbps = Math.max(1.2e6, Math.min(8e6, target - 128e3));
    ac = new (window.AudioContext || window.webkitAudioContext)();
    await ac.resume();
    const dest = ac.createMediaStreamDestination();
    ac.createMediaElementSource(v).connect(dest);   // audio goes to the recorder, not the speakers
    if (ph.cancelled) { cleanup(); return null; }
    await v.play();
    const stream = v.captureStream ? v.captureStream() : v.mozCaptureStream();
    const out = new MediaStream([...stream.getVideoTracks(), ...dest.stream.getAudioTracks()]);
    const mime = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m));
    if (!mime) throw new Error('This browser can’t shrink videos. Please export a smaller file.');
    const chunks = [];
    rec = new MediaRecorder(out, { mimeType: mime, videoBitsPerSecond: vbps, audioBitsPerSecond: 128e3 });
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const done = new Promise((res) => (rec.onstop = res));
    rec.start(1000);
    v.ontimeupdate = () => { ph.pct = Math.min(99, Math.round((v.currentTime / dur) * 100)); onProgress(); };
    v.onended = () => rec.state !== 'inactive' && rec.stop();
    await done;
    if (ph.cancelled) { cleanup(); return null; }
    const ext = mime.startsWith('video/mp4') ? 'mp4' : 'webm';
    const blob = new Blob(chunks, { type: mime.split(';')[0] });
    cleanup();
    if (blob.size > MAX_BYTES) throw new Error(`Still ${mb(blob.size)} after shrinking. Please trim the video or export it at a lower quality.`);
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + '-small.' + ext, { type: blob.type });
  } catch (ex) { cleanup(); throw ex; }
}

const shrinking = () => E?.media.find((m) => m.shrinking);
// Update progress bars + the save button without re-rendering (so typing isn't interrupted)
function updShrink() {
  const m = shrinking(); if (!m) return;
  const ov = $('#overlay');
  const bar = $('.mitem.shrinking .bar i', ov); if (bar) bar.style.width = m.pct + '%';
  const t = $('.mitem.shrinking .spct', ov); if (t) t.textContent = m.pct + '%';
  const sb = $('#editor [type=submit]', ov); if (sb) sb.textContent = saveLabel();
}
const saveLabel = () => {
  const m = shrinking();
  if (E.saving) return 'Saving…';
  if (m) return E.autoSave ? `Will save when video is ready… ${m.pct}%` : `Save (video is shrinking ${m.pct}%)`;
  return E.id ? 'Save changes' : 'Add to calendar';
};

async function addFiles(list) {
  const files = [...list];
  const want = E.type === 'reel' ? 'video/' : 'image/';
  for (let f of files) {
    if (!f.type.startsWith(want)) { toast(`${f.name}: wrong file type for a ${TYPES[E.type].label.toLowerCase()}`, 'err'); continue; }
    if (f.size > MAX_BYTES) {
      if (want !== 'video/') { toast(`${f.name} is ${mb(f.size)}. Images must be under ${mb(MAX_BYTES)}.`, 'err'); continue; }
      if (!(await confirmModal('This video is too big to upload', `${f.name} is ${mb(f.size)} and the limit is ${mb(MAX_BYTES)}. We can make it smaller automatically (the quality stays good for Instagram, TikTok and YouTube). It takes about as long as the video.`, 'Make it smaller'))) continue;
      if (E.type !== 'carousel' && E.media.length >= 1) break;
      const ed = E, ph = { shrinking: true, kind: 'video', name: f.name, size: f.size, pct: 0 };
      E.media.push(ph); rerenderEditor();
      shrinkVideo(f, ph, updShrink).then((nf) => {
        if (E !== ed) return;
        const i = E.media.indexOf(ph);
        if (!nf) { if (i >= 0) E.media.splice(i, 1); E.autoSave = false; rerenderEditor(); return; }
        if (i < 0) return;
        E.media[i] = { file: nf, kind: 'video', preview: URL.createObjectURL(nf) }; E.dirty = true;
        toast(`Video ready. Now ${mb(nf.size)}`); rerenderEditor();
        if (E.autoSave) { E.autoSave = false; saveEditor(); }
      }).catch((ex) => {
        if (E !== ed) return;
        const i = E.media.indexOf(ph); if (i >= 0) E.media.splice(i, 1);
        E.autoSave = false; rerenderEditor(); toast(ex.message, 'err');
      });
      continue;
    }
    if (E.type !== 'carousel' && E.media.length >= 1) break;
    if (E.type === 'carousel' && E.media.length >= 10) { toast('A carousel can have up to 10 images', 'err'); break; }
    E.media.push({ file: f, kind: want === 'video/' ? 'video' : 'image', preview: URL.createObjectURL(f) });
    E.dirty = true;
  }
  rerenderEditor();
}

async function makeThumb(src, isVideo) {
  const W = 480;
  const draw = (el, w, h) => {
    const k = Math.min(1, W / w), c = document.createElement('canvas');
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    c.getContext('2d').drawImage(el, 0, 0, c.width, c.height);
    return new Promise((res) => c.toBlob(res, 'image/jpeg', 0.82));
  };
  if (!isVideo) {
    const img = new Image(); img.crossOrigin = 'anonymous'; img.src = src;
    await img.decode();
    return draw(img, img.naturalWidth, img.naturalHeight);
  }
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.crossOrigin = 'anonymous'; v.src = src;
  await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('video')); setTimeout(() => rej(new Error('timeout')), 15000); });
  v.currentTime = Math.min(1, (v.duration || 2) / 2);
  await new Promise((res) => { v.onseeked = res; setTimeout(res, 4000); });
  return draw(v, v.videoWidth, v.videoHeight);
}

async function saveEditor() {
  const err = $('#ed-err');
  const fail = (m) => { err.textContent = m; err.hidden = false; err.scrollIntoView({ block: 'center', behavior: 'smooth' }); };
  err.hidden = true;
  if (shrinking()) { E.autoSave = true; rerenderEditor(); toast('Okay. It will save as soon as the video is ready.'); return; }
  if (!E.date) return fail('Please choose a post date.');
  const n = E.media.length;
  if (E.type === 'carousel' && n < 2) return fail('A carousel needs at least 2 images.');
  if (E.type !== 'carousel' && n !== 1) return fail(E.type === 'reel' ? 'Please add the reel video.' : 'Please add the image.');

  E.saving = true; E.prog = { pct: 2, text: 'Saving…' }; rerenderEditor();
  const row = { type: E.type, title: E.title.trim(), scheduled_date: E.date, post_time: E.time || '10:00', hidden_from_client: !!E.hidden, notes: E.notes.trim() || null };
  CAPS.forEach(([k]) => (row[k] = E[k].trim() || null));
  const uploaded = [];
  let post, created = false;
  try {
    if (E.id) { [post] = await api.update('posts', `id=eq.${E.id}`, row); }
    else { [post] = await api.insert('posts', { ...row, client_id: E.cid }); created = true; }

    const newFiles = E.media.filter((m) => m.file);
    const totalBytes = newFiles.reduce((s, m) => s + m.file.size, 0) || 1;
    let doneBytes = 0, fileNo = 0;
    for (let i = 0; i < E.media.length; i++) {
      const m = E.media[i];
      if (m.file) {
        fileNo++;
        const path = `${E.cid}/${post.id}/${uid()}.${extOf(m.file)}`;
        const base = doneBytes;
        await api.upload(path, m.file, (l) => {
          const pct = Math.round(((base + l) / totalBytes) * 90) + 5;
          const bar = $('.upl .bar i'), txt = $('.upl small');
          if (bar) bar.style.width = pct + '%';
          if (txt) txt.textContent = `Uploading ${fileNo} of ${newFiles.length}…`;
        });
        doneBytes += m.file.size; uploaded.push(path);
        const [rowm] = await api.insert('post_media', { post_id: post.id, kind: m.kind, path, position: i, size: m.file.size });
        m.id = rowm.id; m.path = path;
      } else await api.update('post_media', `id=eq.${m.id}`, { position: i });
    }
    // removed media
    if (E.removed.length) {
      for (const m of E.removed) await api.remove('post_media', `id=eq.${m.id}`);
      await api.removeFiles(E.removed.map((m) => m.path));
    }
    // thumbnail
    const first = E.media[0];
    if (first && (created || E.dirty) && (first.file || first.id !== E.firstId || !E.thumbs.length)) {
      try {
        const src = first.file ? first.preview : (await api.signUrls([first.path]))[first.path];
        const blob = await makeThumb(src, first.kind === 'video');
        if (blob) {
          const tpath = `${E.cid}/${post.id}/thumb-${uid()}.jpg`;
          await api.upload(tpath, new File([blob], 'thumb.jpg', { type: 'image/jpeg' }));
          for (const t of E.thumbs) await api.remove('post_media', `id=eq.${t.id}`);
          await api.removeFiles(E.thumbs.map((t) => t.path));
          await api.insert('post_media', { post_id: post.id, kind: 'thumb', path: tpath, position: 0, size: blob.size });
        }
      } catch (e) { console.warn('thumbnail skipped', e); }
    }
    await Promise.all([loadAdminPosts(E.cid), loadAdminOverview()]);
    toast(created ? 'Added to the calendar' : 'Changes saved');
    S.adminDate = E.date; const d = parseYmd(E.date); S.adminMonth = { y: d.getFullYear(), m: d.getMonth() };
    const cid = E.cid; E = null; S.canBack = false;
    location.hash = `#/admin/${cid}`;
    render();
  } catch (e) {
    if (created && post) { try { await api.removeFiles(uploaded); await api.remove('posts', `id=eq.${post.id}`); } catch {} }
    E.saving = false; E.prog = null; rerenderEditor();
    const msg = /exceeded the maximum allowed size/i.test(e.message || '') ? 'A file is bigger than the 50 MB storage limit. Remove it and add the smaller version (or upgrade the Supabase plan to allow larger files).' : e.message;
    const er = $('#ed-err'); if (er) { er.textContent = msg || 'Something went wrong while saving.'; er.hidden = false; }
  }
}

async function deletePost(pid, cid) {
  const p = (S.adminPosts[cid] || []).find((x) => x.id === pid);
  if (!(await confirmModal('Delete this content?', 'This removes the post and its files for the client. It can’t be undone.'))) return;
  try {
    await api.removeFiles((p?.post_media || []).map((m) => m.path));
    await api.remove('posts', `id=eq.${pid}`);
    await Promise.all([loadAdminPosts(cid), loadAdminOverview()]);
    E = null; S.canBack = false; location.hash = `#/admin/${cid}`; render(); toast('Deleted');
  } catch (e) { toast(e.message, 'err'); }
}

/* ====================== comfort (age) setup ====================== */
const sizeForAge = (a) => (a < 30 ? 'small' : a < 40 ? 'medium' : 'large');
const prefsKey = () => `bcs.prefs.${S.user?.id}`;
const getPrefs = () => { try { return JSON.parse(localStorage.getItem(prefsKey()) || 'null'); } catch { return null; } };
const setPrefs = (p, sync = true) => {
  try { localStorage.setItem(prefsKey(), JSON.stringify(p)); } catch {}
  if (sync && S.role === 'client' && !S.preview) api.rpc('set_my_prefs', { p_age: p.age == null ? null : String(p.age), p_size: p.size || null }).catch(() => {});
};
const applySize = (v) => { S.size = v; document.documentElement.dataset.size = v; try { localStorage.setItem('bcs.size', v); } catch {} };
const LVL = { small: 'Compact text: more on screen', medium: 'Comfortable text', large: 'Large, bold text that’s easy to read' };

const AGES = [['18–29', 24], ['30–39', 34], ['40–49', 44], ['50–59', 54], ['60–69', 64], ['70+', 72]];
function openOnboarding(again = false) {
  $('.onb-wrap')?.remove();
  const prev = getPrefs(), before = S.size;
  const el = document.createElement('div');
  el.className = 'onb-wrap';
  el.innerHTML = `<div class="onb" role="dialog" aria-modal="true" aria-label="Comfort settings">
    <img class="onb-logo fx" style="--i:0" src="assets/logo.png" alt="Be Chosen Studio" />
    <h2 class="fx" style="--i:1">How old are you?</h2>
    <p class="muted fx" style="--i:2">We’ll set the text size to suit you. You can change it any time in Account.</p>
    <div class="ages">${AGES.map(([l, a], n) => `<button type="button" class="age fx ${prev?.age === a ? 'on' : ''}" style="--i:${n + 3}" data-age="${a}">${l}</button>`).join('')}</div>
    ${again ? '<button class="linkbtn center fx" style="--i:9" id="onb-x">Cancel</button>' : ''}</div>`;
  document.body.appendChild(el);
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-age]'); if (!b) return;
    const a = +b.dataset.age; $$('.age', el).forEach((x) => x.classList.toggle('on', x === b));
    applySize(sizeForAge(a)); setPrefs({ age: a, size: sizeForAge(a) });
    setTimeout(() => { el.classList.add('out'); setTimeout(() => { el.remove(); render(); }, 220); }, 380);
  });
  const x = $('#onb-x', el); if (x) x.onclick = () => { applySize(before); el.remove(); };
}

function openDaySheet(date, items) {
  $('.dsheet-wrap')?.remove();
  const el = document.createElement('div');
  el.className = 'dsheet-wrap';
  el.innerHTML = `<div class="dscrim" data-act="close-day"></div><div class="dsheet" role="dialog" aria-label="${longDate(date)}"><div class="dgrab"></div>
    <div class="dhead"><div><h3>${longDate(date)}</h3><p class="muted">${items.length} ${items.length === 1 ? 'item' : 'items'} to post</p></div><button class="icon-btn" data-act="close-day" aria-label="Close">${icon('x', 20)}</button></div>
    <div class="dlist">${items.map(postCard).join('')}</div></div>`;
  document.body.appendChild(el);
  hydrate(el);
}

/* ---------- gentle fade-up for each new page + soft click sound ---------- */
function stagger(root) {
  const sel = '.page > *, .home > *, .ac-grid > *, .astats > *, .ccards > *, .tgrid > *';
  const all = [...root.querySelectorAll(sel)];
  const leaf = all.filter((e) => !all.some((o) => o !== e && e.contains(o))).slice(0, 14);
  leaf.forEach((e, i) => { e.style.setProperty('--i', i); e.classList.add('fx'); });
}
let AC = null;
const soundOn = () => { try { return localStorage.getItem('bcs.sound') !== '0'; } catch { return true; } };
function tick() {
  if (!soundOn()) return;
  try {
    AC ||= new (window.AudioContext || window.webkitAudioContext)();
    if (AC.state === 'suspended') AC.resume();
    // a soft, warm two-note chime (G5 then C6) through a gentle low-pass, very quiet and short
    const t = AC.currentTime, lp = AC.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 3600; lp.connect(AC.destination);
    [[784, 0, 0.05], [1046.5, 0.06, 0.04]].forEach(([f, d, vol]) => {
      const o = AC.createOscillator(), g = AC.createGain(), o2 = AC.createOscillator(), g2 = AC.createGain();
      o.type = 'sine'; o.frequency.value = f; o2.type = 'sine'; o2.frequency.value = f * 2;
      g.gain.setValueAtTime(0.0001, t + d); g.gain.exponentialRampToValueAtTime(vol, t + d + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.26);
      g2.gain.setValueAtTime(0.0001, t + d); g2.gain.exponentialRampToValueAtTime(vol * 0.18, t + d + 0.006); g2.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.12);
      o.connect(g); g.connect(lp); o2.connect(g2); g2.connect(lp);
      o.start(t + d); o.stop(t + d + 0.3); o2.start(t + d); o2.stop(t + d + 0.15);
    });
  } catch {}
}
document.addEventListener('pointerdown', (e) => { const b = e.target.closest('button, a, [data-act], .mcell, label.photo'); if (b && !b.disabled) tick(); }, true);

/* ====================== events ====================== */
const closeOverlay = (fallback) => { if (S.canBack) { S.canBack = false; history.back(); } else location.hash = fallback; };

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) { if (S.menu && !e.target.closest('.side-foot')) { S.menu = false; render(); } return; }
  const act = el.dataset.act, r = route();
  try {
    switch (act) {
      case 'drawer': S.drawer = !S.drawer; $('.shell')?.classList.toggle('drawer-open', S.drawer); break;
      case 'menu': S.menu = !S.menu; render(); break;
      case 'logout': await logout(); break;
      case 'filter': S.filter = el.dataset.v; S.drawer = false; if (r.name === 'home') { e.preventDefault(); render(); } break;
      case 'view': S.tab = el.dataset.tab; S.filter = el.dataset.f; S.drawer = false; if (r.name === 'home') { e.preventDefault(); render(); } break;
      case 'size': applySize(el.dataset.v); if (S.role === 'client') setPrefs({ ...(getPrefs() || {}), size: S.size }); render(); break;
      case 'age': openOnboarding(true); break;
      case 'sound': try { localStorage.setItem('bcs.sound', soundOn() ? '0' : '1'); } catch {} lastMain = ''; render(); break;
      case 'collapse': S.collapsed = !S.collapsed; try { localStorage.setItem('bcs.side', S.collapsed ? '1' : '0'); } catch {} $('.shell')?.classList.toggle('collapsed', S.collapsed); break;
      case 'goto': location.hash = el.dataset.href; break;
      case 'cal-today': { const d = lnow(); S.weekStart = mondayOf(d); S.month = { y: d.getFullYear(), m: d.getMonth() }; S.selDate = ymd(d); render(); break; }
      case 'acal-today': { const d = lnow(); S.adminMonth = { y: d.getFullYear(), m: d.getMonth() }; S.adminDate = ymd(d); render(); break; }
      case 'tab': S.tab = el.dataset.v; render(); break;
      case 'week-prev': S.weekStart = addDays(S.weekStart, -7); S.month = { y: S.weekStart.getFullYear(), m: addDays(S.weekStart, 3).getMonth() }; render(); break;
      case 'week-next': S.weekStart = addDays(S.weekStart, 7); S.month = { y: S.weekStart.getFullYear(), m: addDays(S.weekStart, 3).getMonth() }; render(); break;
      case 'week-today': S.weekStart = mondayOf(lnow()); S.month = { y: now0.getFullYear(), m: now0.getMonth() }; render(); break;
      case 'cal-prev': case 'cal-next': { const d = new Date(S.month.y, S.month.m + (act === 'cal-next' ? 1 : -1), 1); S.month = { y: d.getFullYear(), m: d.getMonth() }; render(); break; }
      case 'cal-day': {
        S.selDate = el.dataset.date; render();
        if (matchMedia('(max-width: 700px)').matches) { const items = S.posts.filter((p) => p.scheduled_date === S.selDate && (S.filter === 'all' || p.type === S.filter)); if (items.length) openDaySheet(S.selDate, items); }
        break;
      }
      case 'close-day': $('.dsheet-wrap')?.remove(); break;
      case 'open': $('.dsheet-wrap')?.remove(); S.canBack = true; location.hash = `#/p/${el.dataset.id}`; break;
      case 'close': closeOverlay('#/'); break;
      case 'copy': {
        const p = S.posts.find((x) => x.id === r.pid);
        if (await copyText(p[el.dataset.k])) { toast(`${el.dataset.label} copied`); el.innerHTML = icon('check', 15) + 'Copied'; el.classList.add('ok'); logCopy(p, el.dataset.k).then((auto) => { if (!auto) setTimeout(() => askPosted(p), 1000); }); setTimeout(() => { el.innerHTML = icon('copy', 15) + 'Copy'; el.classList.remove('ok'); }, 1600); }
        else toast('Could not copy. Please select the text and copy it manually.', 'err');
        break;
      }
      case 'download': { el.disabled = true; try { await downloadPost(S.posts.find((x) => x.id === r.pid)); } finally { el.disabled = false; } break; }
      case 'dl-one': {
        const p = S.posts.find((x) => x.id === r.pid), m = mediaOf(p)[+el.dataset.i];
        const u = (await api.signUrls([m.path]))[m.path];
        triggerDownload(u, `${slug(S.client.business_name)}-${p.scheduled_date}-slide-${+el.dataset.i + 1}.${m.path.split('.').pop()}`); break;
      }
      case 'share': { el.disabled = true; try { await sharePost(S.posts.find((x) => x.id === r.pid)); } catch (ex) { if (ex.name !== 'AbortError') toast(ex.message, 'err'); } finally { el.disabled = false; } break; }
      case 'locked': { const [h, m] = LOCK_MSG[el.dataset.reason] || LOCK_MSG.window; modal({ title: h, body: `<div class="lockmsg">${icon('lock', 26)}<p>${m}</p></div>`, submit: 'Got it', noCancel: true, onSubmit: async (_, close) => close() }); break; }
      case 'm-play': {
        const m = E.media[+el.dataset.i]; if (!m) break;
        let src = m.preview;
        if (!src) { try { src = (await api.signUrls([m.path]))[m.path]; } catch (ex) { toast(ex.message, 'err'); break; } }
        const w = document.createElement('div');
        w.className = 'vprev-wrap';
        w.innerHTML = `<div class="vprev"><button class="icon-btn vclose" data-close aria-label="Close">${icon('x', 20)}</button><video src="${src}" controls autoplay playsinline></video></div>`;
        w.addEventListener('click', (ev) => { if (ev.target === w || ev.target.closest('[data-close]')) { w.querySelector('video').pause(); w.remove(); } });
        document.body.appendChild(w); break;
      }
      case 'e-hide': E.hidden = !E.hidden; E.dirty = true; rerenderEditor(); break;
      case 'reorder': S.reorder = !S.reorder; render(); break;
      case 'c-move': {
        const arr = S.clients, i = arr.findIndex((c) => c.id === el.dataset.cid), j = i + +el.dataset.d;
        const pn = (x) => !!S.meta?.[x.id]?.pinned;
        if (i < 0 || j < 0 || j >= arr.length || pn(arr[i]) !== pn(arr[j])) { if (i >= 0 && j >= 0 && j < arr.length) toast('Pinned clients stay above the others. Unpin to move across.'); break; }
        [arr[i], arr[j]] = [arr[j], arr[i]];
        const rows = arr.map((c, k) => { S.meta[c.id] = { ...(S.meta[c.id] || { client_id: c.id }), sort_order: k }; return { client_id: c.id, sort_order: k }; });
        render();
        clearTimeout(window._ordT);
        window._ordT = setTimeout(() => api.upsert('client_admin_meta', rows, 'client_id').catch((ex) => toast(ex.message, 'err')), 600);
        break;
      }
      case 'pin': {
        const cid = el.dataset.cid, on = !S.meta?.[cid]?.pinned;
        try {
          await api.upsert('client_admin_meta', { client_id: cid, pinned: on, updated_at: new Date().toISOString() }, 'client_id');
          S.meta[cid] = { ...(S.meta[cid] || { client_id: cid }), pinned: on };
          sortClients();
          toast(on ? 'Pinned to the top' : 'Unpinned'); render();
        } catch (ex) { toast(ex.message, 'err'); }
        break;
      }
      case 'preview': await enterPreview(el.dataset.cid || r.cid); break;
      case 'exit-preview': exitPreview(); break;
      case 'cred-eye': { const pw = el.closest('.crow').querySelector('.pw'), show = pw.textContent.startsWith('•'); pw.textContent = show ? pw.dataset.pw : '••••••••••'; el.innerHTML = icon(show ? 'eye-off' : 'eye', 15); break; }
      case 'cred-copy': {
        const c = S.clients.find((x) => x.id === r.cid), cr = S.creds?.[c?.user_id], k = el.dataset.k;
        const email = cr?.email || c?.contact_email || '';
        const text = k === 'app' ? APP_LINK : k === 'email' ? email : k === 'password' ? cr?.password : loginMessage(c.business_name, email, cr?.password);
        if (text && await copyText(text)) toast(k === 'all' ? 'Message copied. Ready to send.' : 'Copied'); else toast('Could not copy', 'err');
        break;
      }
      case 'ask-yes': { const pp = S.posts.find((x) => x.id === el.closest('.askbar').dataset.pid); el.closest('.askbar').remove(); await setPosted(pp, true); break; }
      case 'ask-no': el.closest('.askbar').remove(); break;
      case 'notify': { const on = !(S.client.notify !== false); try { await api.rpc('set_my_notify', { p_on: on }); S.client.notify = on; toast(on ? 'Reminder emails are on' : 'Reminder emails are off'); lastMain = ''; render(); } catch (ex) { toast(ex.message, 'err'); } break; }
      case 'mark': await setPosted(S.posts.find((x) => x.id === r.pid), true); break;
      case 'unpost': await setPosted(S.posts.find((x) => x.id === r.pid), false); break;

      // admin
      case 'new-client': newClientModal(); break;
      case 'new-admin': newAdminModal(); break;
      case 'admin-name': {
        const ad = S.admins.find((x) => x.user_id === el.dataset.id);
        modal({ title: 'Team member name', submit: 'Save', body: `<label class="field"><span>Name</span><input name="name" value="${esc(ad?.name || '')}" placeholder="e.g. Sara Khan" /></label>`,
          onSubmit: async (v, close) => { await api.update('admins', `user_id=eq.${ad.user_id}`, { name: v.name.trim() || null }); await loadAdminOverview(); close(); render(); toast('Saved'); } });
        break;
      }
      case 'admin-reset': {
        const uid_ = el.dataset.id;
        modal({ title: 'Reset admin password', submit: 'Set password', body: `<label class="field"><span>New password</span><div class="row"><input name="password" type="text" minlength="8" required value="${genPassword()}" /><button type="button" class="btn" data-gen>${icon('refresh-cw', 16)}New</button></div></label>`,
          onSubmit: async (v, close) => { await api.adminApi('reset_admin_password', { user_id: uid_, password: v.password }); close(); await copyText(v.password); toast('Password updated and saved'); await loadAdminOverview(); render(); } });
        break;
      }
      case 'admin-del': {
        const ad = S.admins.find((x) => x.user_id === el.dataset.id);
        if (await confirmModal(`Remove ${ad?.email || 'this admin'}?`, 'They will lose all admin access and their login will be deleted.', 'Remove admin')) {
          try { await api.adminApi('delete_admin', { user_id: el.dataset.id }); await loadAdminOverview(); render(); toast('Admin removed'); } catch (ex) { toast(ex.message, 'err'); }
        }
        break;
      }
      case 'acal-prev': case 'acal-next': { const d = new Date(S.adminMonth.y, S.adminMonth.m + (act === 'acal-next' ? 1 : -1), 1); S.adminMonth = { y: d.getFullYear(), m: d.getMonth() }; render(); break; }
      case 'acal-day': S.adminDate = el.dataset.date; { const d = parseYmd(S.adminDate); S.adminMonth = { y: d.getFullYear(), m: d.getMonth() }; } render(); break;
      case 'reset-pw': {
        const cid = r.cid;
        modal({ title: 'Reset password', submit: 'Set password', body: `<label class="field"><span>New password</span><div class="row"><input name="password" type="text" minlength="8" required value="${genPassword()}" /><button type="button" class="btn" data-gen>${icon('refresh-cw', 16)}New</button></div><small class="muted">Share the new password with the client.</small></label>`,
          onSubmit: async (v, close) => { await api.adminApi('reset_password', { client_id: cid, password: v.password }); close(); await copyText(v.password); toast('Password updated and saved'); await loadAdminOverview(); render(); } });
        break;
      }
      case 'client-settings': {
        const c = S.clients.find((x) => x.id === r.cid);
        const opt = (v, l, cur) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${l}</option>`;
        modal({ title: `Settings · ${c.business_name}`, submit: 'Save settings', body: `
          <label class="field"><span>Country / time zone</span><select name="tz">${opt('Europe/London', 'United Kingdom (UK time)', c.tz)}${opt('Asia/Karachi', 'Pakistan (Pakistan time)', c.tz)}</select></label>
          <label class="field"><span>Videos per day</span><select name="vpd">${opt(1, '1 video a day', c.videos_per_day)}${opt(2, '2 videos a day', c.videos_per_day)}</select></label>
          <div class="grid2"><label class="field"><span>First video time</span><input type="time" name="time1" value="${hhmm(c.time1 || '09:00')}" required /></label>
          <label class="field"><span>Second video time</span><input type="time" name="time2" value="${hhmm(c.time2 || '21:00')}" required /></label></div>
          <p class="muted" style="margin:-4px 0 12px;font-size:.84rem">New uploads pick these times automatically (first of the day = first time, second = second time). You can still change a time on any post. Content that is already added keeps its time. The second time is only used when 2 videos a day is selected.</p>
          <label class="field"><span>Send reminder emails to this client</span><select name="remind">${opt('1', 'On: paying customer who uses the app', c.remind ? '1' : '0')}${opt('0', 'Off: trial, prospect or no login', c.remind ? '1' : '0')}</select></label>
          <p class="muted" style="margin:-4px 0 4px;font-size:.84rem">They get at most one email a day (what is due today and what is still waiting), never more. New clients start with this Off.</p>`,
          onSubmit: async (v, close) => {
            await api.update('clients', `id=eq.${c.id}`, { tz: v.tz, videos_per_day: +v.vpd, time1: v.time1, time2: v.time2, remind: v.remind === '1' });
            await loadAdminOverview(); close(); toast('Settings saved'); render(); } });
        break;
      }
      case 'rename': {
        const c = S.clients.find((x) => x.id === r.cid);
        modal({ title: 'Edit client', submit: 'Save', body: `<label class="field"><span>Business name</span><input name="business_name" required value="${esc(c.business_name)}" /></label><label class="field"><span>Login email</span><input name="email" type="email" required value="${esc(c.contact_email || '')}" /></label><h4 class="mh">Social accounts</h4>${socialInputs(c)}${chatFields(S.meta?.[c.id])}`,
          onSubmit: async (v, close) => {
            await api.adminApi('update_client', { client_id: c.id, business_name: v.business_name, email: v.email });
            await saveChat(c.id, v);
            const soc = {}; SOC.forEach(([, , , col]) => (soc[col] = (v[col] || '').trim() || null));
            await api.update('clients', `id=eq.${c.id}`, soc);
            await loadAdminOverview(); close(); toast('Saved'); render(); } });
        break;
      }
      case 'del-client': {
        const c = S.clients.find((x) => x.id === r.cid);
        if (await confirmModal(`Delete ${c.business_name}?`, 'This permanently removes the client’s login, calendar and every uploaded file.', 'Delete client')) {
          try { await api.adminApi('delete_client', { client_id: c.id }); delete S.adminPosts[c.id]; await loadAdminOverview(); location.hash = '#/admin'; toast('Client deleted'); } catch (ex) { toast(ex.message, 'err'); }
        }
        break;
      }
      case 'close-edit': E?.media.forEach((m) => m.cancel?.()); closeOverlay(`#/admin/${r.cid}`); break;
      case 'ed-type': E.type = el.dataset.v; E.media = []; E.dirty = true; rerenderEditor(); break;
      case 'm-up': case 'm-down': { const i = +el.dataset.i, j = act === 'm-up' ? i - 1 : i + 1; [E.media[i], E.media[j]] = [E.media[j], E.media[i]]; E.dirty = true; rerenderEditor(); break; }
      case 'm-del': { const [m] = E.media.splice(+el.dataset.i, 1); m.cancel?.(); if (m.existing) E.removed.push(m); E.dirty = true; rerenderEditor(); break; }
      case 'ed-del': await deletePost(E.id, E.cid); break;
    }
  } catch (ex) { toast(ex.message || 'Something went wrong', 'err'); }
});

document.addEventListener('input', (e) => {
  const f = e.target.dataset?.f; if (!f || !E) return;
  E[f] = e.target.value;
  if (f === 'time') E.timeTouched = true;
  if (f === 'date' && !E.id && !E.timeTouched && E.date) { E.time = slotTime(E.cid, E.date); const ti = $('input[data-f=time]'); if (ti) ti.value = E.time; }
});
document.addEventListener('change', (e) => { if (e.target.id === 'files' && E) { addFiles(e.target.files); e.target.value = ''; } });
document.addEventListener('submit', (e) => { if (e.target.id === 'editor') { e.preventDefault(); if (!E.saving) saveEditor(); } });
['dragover', 'dragleave', 'drop'].forEach((ev) => document.addEventListener(ev, (e) => {
  const d = e.target.closest?.('#drop'); if (!d) return;
  e.preventDefault();
  d.classList.toggle('over', ev === 'dragover');
  if (ev === 'drop' && E) addFiles(e.dataTransfer.files);
}));
document.addEventListener('scroll', (e) => {
  if (e.target.id !== 'slider') return;
  const s = e.target, i = Math.round(s.scrollLeft / ((s.children[0]?.offsetWidth || s.clientWidth) + 10));
  const c = $('#car-count'); if (c) c.textContent = `${Math.min(i + 1, s.children.length)} / ${s.children.length}`;
}, true);
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  const vp = $('.vprev-wrap'); if (vp) return vp.remove();
  const m = $('.modal-wrap'); if (m) return m.remove();
  const ds = $('.dsheet-wrap'); if (ds) return ds.remove();
  const r = route();
  if (r.name === 'detail') closeOverlay('#/');
  if (r.name === 'admin-edit' && !E?.saving) closeOverlay(`#/admin/${r.cid}`);
});

boot();
