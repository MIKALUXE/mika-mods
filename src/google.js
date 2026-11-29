// Sign in with Google (loopback + PKCE) and sync mods and settings to a hidden app folder in Google Drive.
// Only the narrow drive.appdata scope is used: the app can touch its own hidden folder, never your other files.
const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { net, shell } = require('electron');

const SCOPE = 'openid email profile https://www.googleapis.com/auth/drive.appdata';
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

  cfg() { return this.store.get('general', {}); }
  acct() { return this.store.get('google', null); }
  configured() { const g = this.cfg(); return !!(g.googleClientId && g.googleClientSecret); }

  profile() {
    const a = this.acct();
    return a ? { signedIn: true, name: a.name, email: a.email, picture: a.picture || '', sync: !!a.sync, last: a.last || 0 } : { signedIn: false, configured: this.configured() };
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

  async findFile() {
    const q = encodeURIComponent(`name='${FILE_NAME}'`);
    const j = await (await this.api(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id,modifiedTime)`)).json();
    return (j.files || [])[0] || null;
  }

  bundle() {
    const data = { ...this.store.all() };
    const g = { ...(data.general || {}) };
    for (const k of ['updateToken', 'googleClientId', 'googleClientSecret', 'backupDir']) delete g[k];
    data.general = g; delete data.runtime; delete data.google;
    const mods = {};
    for (const e of fs.readdirSync(this.mgr.userDir, { withFileTypes: true })) {
      if (!e.isDirectory() || e.name.startsWith('.')) continue;
      const dir = path.join(this.mgr.userDir, e.name);
      if (!fs.existsSync(path.join(dir, '.local'))) continue;
      mods[e.name] = {};
      for (const f of walk(dir)) if (f !== '.local') mods[e.name][f] = fs.readFileSync(path.join(dir, f)).toString('base64');
    }
    return { v: 1, at: new Date().toISOString(), settings: data, mods };
  }

  async upload() {
    const body = JSON.stringify(this.bundle());
    const existing = await this.findFile();
    if (existing) {
      await this.api(`https://www.googleapis.com/upload/drive/v3/files/${existing.id}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body });
    } else {
      const boundary = 'mm' + crypto.randomBytes(8).toString('hex');
      const meta = JSON.stringify({ name: FILE_NAME, parents: ['appDataFolder'] });
      const multi = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${boundary}--`;
      await this.api('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body: multi });
    }
    const a = this.acct(); this.store.set('google', { ...a, last: Date.now() });
    return { mods: Object.keys(JSON.parse(body).mods).length };
  }

  async download() {
    const f = await this.findFile();
    if (!f) throw new Error('No backup found in your Google Drive yet.');
    const b = await (await this.api(`https://www.googleapis.com/drive/v3/files/${f.id}?alt=media`)).json();
    let n = 0;
    for (const [id, files] of Object.entries(b.mods || {})) {
      if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(id)) continue;
      const dir = path.join(this.mgr.userDir, id);
      fs.rmSync(dir, { recursive: true, force: true });
      for (const [rel, content] of Object.entries(files)) {
        if (rel.split('/').some((p) => p === '..' || p === '' || p.includes('\\') || p.includes(':'))) continue;
        const dest = path.join(dir, rel);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, Buffer.from(content, 'base64'));
      }
      fs.writeFileSync(path.join(dir, '.local'), 'restored from Google Drive\n'); n++;
    }
    return { mods: n, settings: b.settings || null };
  }
}

module.exports = { Google };
