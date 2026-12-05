// Sign in with Google (loopback + PKCE) and sync mods and settings to a hidden app folder in Google Drive.
// The app only reads and writes inside the one Drive folder you pick for your mods.
const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { net, shell } = require('electron');

// The app's own Google registration. Filled in once by the publisher so users only press "Sign in".
let BUILTIN = { id: '', secret: '' };
try { BUILTIN = { ...BUILTIN, ...require('./google-client.json') }; } catch { /* written at build time from CI secrets */ }
const SCOPE = 'openid email profile https://www.googleapis.com/auth/drive';
const FILE_NAME = 'mika-mods-backup.json';
const b64url = (b) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function walk(dir, base = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const rel = base ? `${base}/${e.name}` : e.name;
    return e.isDirectory() ? walk(path.join(dir, e.name), rel) : [rel];
  });
}

class Google {
  constructor(store, manager) { this.store = store; this.mgr = manager; this.access = null; this.expires = 0; }

  cfg() { const g = this.store.get('general', {}); return { ...g, googleClientId: g.googleClientId || BUILTIN.id, googleClientSecret: g.googleClientSecret || BUILTIN.secret }; }
  acct() { return this.store.get('google', null); }
  configured() { const g = this.cfg(); return !!(g.googleClientId && g.googleClientSecret); }

  profile() {
    const a = this.acct();
    return a ? { signedIn: true, name: a.name, email: a.email, picture: a.picture || '', sync: !!a.sync, last: a.last || 0, folder: a.folder || null } : { signedIn: false, configured: this.configured(), builtin: !!BUILTIN.id };
  }

  async tokenRequest(params) {
    const g = this.cfg();
    const body = new URLSearchParams({ client_id: g.googleClientId, client_secret: g.googleClientSecret, ...params });
    const res = await net.fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString() });
    const j = await res.json();
    if (!res.ok) throw new Error(j.error_description || j.error || 'Google sign-in failed.');
    return j;
  }

  async signIn() {
    if (!this.configured()) throw new Error('Add your Google client ID and secret first.');
    const g = this.cfg();
    const verifier = b64url(crypto.randomBytes(32));
    const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
    const state = b64url(crypto.randomBytes(12));
    const code = await new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => {
        const u = new URL(req.url, 'http://127.0.0.1');
        if (u.pathname !== '/cb') { res.writeHead(404); return res.end(); }
        const ok = u.searchParams.get('state') === state && u.searchParams.get('code');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<body style="font-family:Segoe UI,sans-serif;background:#0f1115;color:#e8eaee;display:flex;align-items:center;justify-content:center;height:100vh"><div style="text-align:center"><h2>${ok ? 'Signed in' : 'Sign-in failed'}</h2><p>You can close this tab and go back to MIKA Mods.</p></div></body>`);
        clearTimeout(timer); server.close();
        ok ? resolve(u.searchParams.get('code')) : reject(new Error(u.searchParams.get('error') || 'Sign-in was cancelled.'));
      });
      const timer = setTimeout(() => { server.close(); reject(new Error('Sign-in timed out.')); }, 180000);
      server.listen(0, '127.0.0.1', () => {
        this.redirect = `http://127.0.0.1:${server.address().port}/cb`;
        const q = new URLSearchParams({ client_id: g.googleClientId, redirect_uri: this.redirect, response_type: 'code', scope: SCOPE, state, code_challenge: challenge, code_challenge_method: 'S256', access_type: 'offline', prompt: 'consent' });
        shell.openExternal(`https://accounts.google.com/o/oauth2/v2/auth?${q}`);
      });
    });
    const t = await this.tokenRequest({ code, code_verifier: verifier, redirect_uri: this.redirect, grant_type: 'authorization_code' });
    this.access = t.access_token; this.expires = Date.now() + (t.expires_in - 60) * 1000;
    const info = await (await net.fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: `Bearer ${this.access}` } })).json();
    let picture = '';
    if (info.picture) {
      try {
        const r = await net.fetch(info.picture);
        picture = `data:${r.headers.get('content-type') || 'image/jpeg'};base64,${Buffer.from(await r.arrayBuffer()).toString('base64')}`;
      } catch { /* initials are shown instead */ }
    }
    const prev = this.acct() || {};
    this.store.set('google', { refresh: t.refresh_token || prev.refresh, name: info.name || info.email, email: info.email, picture, sync: prev.sync !== undefined ? prev.sync : true, last: prev.last || 0 });
    return this.profile();
  }

  async signOut() {
    const a = this.acct();
    if (a && a.refresh) { try { await net.fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(a.refresh)}`, { method: 'POST' }); } catch { /* offline */ } }
    this.access = null; this.store.set('google', null);
    return this.profile();
  }

  setSync(on) { const a = this.acct(); if (a) this.store.set('google', { ...a, sync: !!on }); return this.profile(); }

  async token() {
    if (this.access && Date.now() < this.expires) return this.access;
    const a = this.acct();
    if (!a || !a.refresh) throw new Error('Sign in with Google first.');
    const t = await this.tokenRequest({ refresh_token: a.refresh, grant_type: 'refresh_token' });
    this.access = t.access_token; this.expires = Date.now() + (t.expires_in - 60) * 1000;
    return this.access;
  }

  async api(url, opts = {}) {
    const res = await net.fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: `Bearer ${await this.token()}` } });
    if (!res.ok) throw new Error(`Google Drive answered ${res.status}.`);
    return res;
  }

  async folders(parent) {
    const p = parent || 'root';
    const q = encodeURIComponent(`'${p}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`);
    const j = await (await this.api(`https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=name&pageSize=100&fields=files(id,name)`)).json();
    return j.files || [];
  }

  async mkdir(name, parent) {
    const res = await this.api('https://www.googleapis.com/drive/v3/files?fields=id,name', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: String(name).slice(0, 100), mimeType: 'application/vnd.google-apps.folder', parents: [parent || 'root'] }) });
    return res.json();
  }

  setFolder(id, name) { const a = this.acct(); if (!a) throw new Error('Sign in first.'); this.store.set('google', { ...a, folder: { id, name } }); return this.profile(); }

  folderId() { const a = this.acct(); if (!a || !a.folder) throw new Error('Choose a Google Drive folder first.'); return a.folder.id; }

  async listIn(folder) {
    const q = encodeURIComponent(`'${folder}' in parents and trashed=false and mimeType!='application/vnd.google-apps.folder'`);
    const j = await (await this.api(`https://www.googleapis.com/drive/v3/files?q=${q}&pageSize=1000&fields=files(id,name)`)).json();
    return j.files || [];
  }

  async put(folder, existing, name, body) {
    const hit = existing.find((f) => f.name === name);
    if (hit) { await this.api(`https://www.googleapis.com/upload/drive/v3/files/${hit.id}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body }); return; }
    const boundary = 'mm' + crypto.randomBytes(8).toString('hex');
    const meta = JSON.stringify({ name, parents: [folder] });
    const multi = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${boundary}--`;
    await this.api('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body: multi });
  }

  bundle() {
    const data = { ...this.store.all() };
    const g = { ...(data.general || {}) };
    for (const k of ['updateToken', 'googleClientId', 'googleClientSecret', 'backupDir']) delete g[k];
    data.general = g; delete data.runtime; delete data.google;
    // Data that mods ask to keep safe (for example your notes)
    const modData = {};
    for (const f of (this.mgr.backupFiles ? this.mgr.backupFiles() : [])) {
      (modData[f.id] = modData[f.id] || {})[f.name] = fs.readFileSync(f.file).toString('base64');
    }
    const mods = {};
    for (const e of fs.readdirSync(this.mgr.userDir, { withFileTypes: true })) {
      if (!e.isDirectory() || e.name.startsWith('.')) continue;
      const dir = path.join(this.mgr.userDir, e.name);
      if (!fs.existsSync(path.join(dir, '.local'))) continue;
      mods[e.name] = {};
      for (const f of walk(dir)) if (f !== '.local') mods[e.name][f] = fs.readFileSync(path.join(dir, f)).toString('base64');
    }
    return { settings: data, mods, modData };
  }

  // settings.json + one <id>.mod.json per mod you added, inside the Drive folder you chose.
  async upload() {
    const folder = this.folderId();
    const b = this.bundle();
    const files = { 'settings.json': JSON.stringify(b.settings, null, 2) };
    for (const [id, f] of Object.entries(b.mods)) files[`${id}.mod.json`] = JSON.stringify({ id, files: f });
    if (Object.keys(b.modData).length) files['mod-data.json'] = JSON.stringify(b.modData);
    const hash = crypto.createHash('sha256').update(JSON.stringify(files)).digest('hex');
    const a0 = this.acct();
    if (a0.hash === hash && a0.hashFolder === folder) return { mods: Object.keys(b.mods).length, unchanged: true };
    const existing = await this.listIn(folder);
    for (const [name, body] of Object.entries(files)) await this.put(folder, existing, name, body);
    for (const f of existing) if (/\.mod\.json$/.test(f.name) && !files[f.name]) await this.api(`https://www.googleapis.com/drive/v3/files/${f.id}`, { method: 'DELETE' }).catch(() => {});
    const a = this.acct(); this.store.set('google', { ...a, last: Date.now(), hash, hashFolder: folder });
    return { mods: Object.keys(b.mods).length };
  }

  async download() {
    const folder = this.folderId();
    const list = await this.listIn(folder);
    const read = async (f) => (await this.api(`https://www.googleapis.com/drive/v3/files/${f.id}?alt=media`)).json();
    const sf = list.find((f) => f.name === 'settings.json');
    const mods = list.filter((f) => /\.mod\.json$/.test(f.name));
    if (!sf && !mods.length) throw new Error('Nothing saved in that Drive folder yet.');
    let n = 0;
    for (const f of mods) {
      const { id, files } = await read(f);
      if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(String(id))) continue;
      const dir = path.join(this.mgr.userDir, id);
      fs.rmSync(dir, { recursive: true, force: true });
      for (const [rel, content] of Object.entries(files || {})) {
        if (rel.split('/').some((p) => p === '..' || p === '.' || p === '' || /[<>:"\\|?*]/.test(p))) continue;
        const dest = path.join(dir, rel);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, Buffer.from(content, 'base64'));
      }
      fs.writeFileSync(path.join(dir, '.local'), 'restored from Google Drive\n'); n++;
    }
    const df = list.find((f) => f.name === 'mod-data.json');
    if (df) {
      const all = await read(df);
      for (const [id, entries] of Object.entries(all || {})) {
        if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(id) || !entries || typeof entries !== 'object') continue;
        for (const [name, content] of Object.entries(entries)) {
          if (!/^[\w][\w.-]{0,60}$/.test(name) || typeof content !== 'string') continue;
          const dest = path.join(this.mgr.dataDir, id, name);
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.writeFileSync(dest, Buffer.from(content, 'base64'));
        }
      }
    }
    return { mods: n, settings: sf ? await read(sf) : null };
  }
}

module.exports = { Google };
