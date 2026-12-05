const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const { spawn, spawnSync } = require('child_process');
const { EventEmitter } = require('events');
const { ModUpdater, cmpVersion } = require('./updater');
const { PsHost } = require('./pshost');

const IS_WIN = process.platform === 'win32';

class ModManager extends EventEmitter {
  constructor(store) {
    super();
    this.store = store;
    this.bundledDir = app.isPackaged ? path.join(process.resourcesPath, 'mods') : path.join(__dirname, '..', 'mods');
    this.userDir = path.join(app.getPath('userData'), 'mods');
    this.configDir = path.join(app.getPath('userData'), 'mod-config');
    this.dataDir = path.join(app.getPath('userData'), 'mod-data');
    fs.mkdirSync(this.userDir, { recursive: true });
    fs.mkdirSync(this.configDir, { recursive: true });
    this.manifests = {};
    this.running = new Map();   // id -> { type, child|mod|handle }
    this.status = {};           // id -> running | stopped | failed
    this.logs = {};             // id -> string[]
    this.restarts = {};         // id -> number
    this.restartTimers = new Map();
    this.updates = {};          // id -> { kind, version }
    this.inFlightUpdates = new Map();
    this.warnings = {};         // id -> string (running, but something needs attention)
    this.stableTimers = new Map();
    this.lastCheck = { at: 0, ok: true, error: '' };
    this.paused = false;
    this.appVersion = (app.getVersion && app.getVersion()) || '';
    this.ps = new PsHost({ log: (line) => this.log('app', line) });
    this.pasteSession = this.ps.session('Add-Type -AssemblyName System.Windows.Forms');
    this.updater = new ModUpdater(() => ({
      repo: this.store.get('general.updateRepo', 'MIKALUXE/mika-mods'),
      branch: 'main',
      token: this.store.get('general.updateToken', '')
    }), this.userDir);
    this.updater.recover();
    this.discover();
  }

  // ---- discovery -------------------------------------------------------
  readManifests(dir) {
    const out = {};
    if (!fs.existsSync(dir)) return out;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!e.isDirectory() || e.name === '.updates') continue;
      const file = path.join(dir, e.name, 'mod.json');
      try {
        const m = JSON.parse(fs.readFileSync(file, 'utf8'));
        m.dir = path.join(dir, e.name);
        out[m.id || e.name] = m;
      } catch (err) { this.log(e.name, 'Could not read mod.json: ' + err.message); }
    }
    return out;
  }

  discover() {
    const bundled = this.readManifests(this.bundledDir);
    const user = this.readManifests(this.userDir);
    const all = { ...bundled };
    for (const [id, m] of Object.entries(user)) {
      if (!all[id] || cmpVersion(m.version, all[id].version) >= 0) all[id] = m;
    }
    this.manifests = all;
  }

  // ---- state -----------------------------------------------------------
  state(id) { return this.store.get(`mods.${id}`, { installed: false, enabled: false, settings: {} }); }
  saveState(id, patch) { this.store.set(`mods.${id}`, { ...this.state(id), ...patch }); }

  settingsFor(id) {
    const m = this.manifests[id];
    const saved = this.state(id).settings || {};
    const out = {};
    for (const s of (m && m.settings) || []) out[s.id] = saved[s.id] !== undefined ? saved[s.id] : s.default;
    return out;
  }

  // When each mod first showed up in this app. The first time this runs, everything already
  // here counts as old; anything that appears later is new from that moment.
  firstSeen(ids) {
    if (!this.store.set) return {};
    let seen = this.store.get('seen', null);
    const baseline = !seen || typeof seen !== 'object';
    if (baseline) seen = {};
    let changed = baseline;
    for (const id of ids) if (seen[id] === undefined) { seen[id] = baseline ? 0 : Date.now(); changed = true; }
    if (changed) this.store.set('seen', seen);
    return seen;
  }

  // A mod can bring its own picture: thumb.svg in its folder (shown when the app has none built in).
  ownThumb(m) {
    try {
      const file = path.join(m.dir, 'thumb.svg');
      const st = fs.statSync(file);
      if (!st.isFile() || st.size > 200 * 1024) return '';
      return 'data:image/svg+xml;base64,' + fs.readFileSync(file).toString('base64');
    } catch { return ''; }
  }

  list() {
    const NEW_FOR = 3 * 24 * 60 * 60 * 1000;
    const now = Date.now();
    const reg = (this.updater.registry && this.updater.registry.mods) || {};
    const seen = this.firstSeen([...Object.keys(this.manifests), ...Object.entries(this.updates).filter(([, u]) => u.kind === 'new').map(([id]) => id)]);
    const addedAt = (id, date) => Math.max(Date.parse(date || '') || 0, seen[id] || 0);
    const remote = Object.entries(this.updates).filter(([id, u]) => u.kind === 'new' && !this.manifests[id]).map(([id, u]) => {
      const r = (this.updater.registry && this.updater.registry.mods && this.updater.registry.mods[id]) || {};
      return {
        id, name: r.name || id, version: u.version, tag: r.tag || 'New', tagline: r.tagline || 'New in the Library. Install to download it.', runs: '', hotkey: '',
        bullets: [], steps: [], permissions: [], schema: [], soon: false, installed: false, enabled: false, status: 'not-installed',
        warning: '', changes: '', needsApp: '', thumb: '',
        added: addedAt(id, r.added), isNew: now - addedAt(id, r.added) < NEW_FOR,
        values: {}, update: null, remote: true, local: false
      };
    });
    const own = Object.values(this.manifests).map((m) => {
      const st = this.state(m.id);
      let status = 'not-installed';
      if (m.status === 'soon') status = 'soon';
      else if (st.installed) status = !st.enabled ? 'disabled' : (this.paused ? 'paused' : (this.status[m.id] || 'stopped'));
      return {
        id: m.id, name: m.name, version: m.version, tag: m.tag, tagline: m.tagline, runs: m.runs, hotkey: m.hotkey,
        bullets: m.bullets || [], steps: m.steps || [], permissions: m.permissions || [], schema: m.settings || [],
        soon: m.status === 'soon', installed: !!st.installed, enabled: !!st.enabled, status,
        warning: status === 'running' ? (this.warnings[m.id] || '') : '', changes: m.changes || '',
        needsApp: this.needsNewerApp(m) ? m.minApp : '', thumb: this.ownThumb(m),
        added: addedAt(m.id, m.added), isNew: !st.installed && now - addedAt(m.id, m.added) < NEW_FOR,
        values: this.settingsFor(m.id), update: this.updates[m.id] || null,
        local: !!(m.dir && fs.existsSync(path.join(m.dir, '.local'))), remote: false
      };
    });
    return [...own, ...remote].sort((a, b) => (a.soon - b.soon) || a.name.localeCompare(b.name));
  }

  changed() { this.emit('changed'); }

  needsNewerApp(m) { return !!(m && m.minApp && this.appVersion && cmpVersion(m.minApp, this.appVersion) > 0); }
  isLocal(id) { const m = this.manifests[id]; return !!(m && m.dir && fs.existsSync(path.join(m.dir, '.local'))); }

  // ---- logging ---------------------------------------------------------
  log(id, line) {
    const arr = (this.logs[id] = this.logs[id] || []);
    arr.push(`[${new Date().toLocaleTimeString()}] ${line}`);
    if (arr.length > 300) arr.shift();
  }
  getLog(id) { return (this.logs[id] || []).join('\n') || 'No messages yet.'; }

  // ---- lifecycle -------------------------------------------------------
  cancelRestarts() {
    for (const id of this.restartTimers.keys()) this.cancelRestart(id);
  }

  cancelRestart(id) {
    clearTimeout(this.restartTimers.get(id));
    this.restartTimers.delete(id);
  }

  shouldRestart(id) {
    const state = this.state(id);
    return !this.paused && state.installed && state.enabled && this.store.get('general.restartOnCrash', true);
  }

  async startEnabled() {
    for (const m of Object.values(this.manifests)) {
      const st = this.state(m.id);
      if (m.status !== 'soon' && st.installed && st.enabled) await this.start(m.id);
    }
  }

  api(id, m) {
    const dataDir = path.join(this.dataDir, id);
    fs.mkdirSync(dataDir, { recursive: true });
    return {
      electron: require('electron'),
      dir: m.dir,
      dataDir,
      log: (...a) => this.log(id, a.join(' ')),
      // The mod keeps running, but the user should know (for example its hotkey is taken).
      warn: (...a) => { const line = a.join(' '); this.log(id, line); this.warnings[id] = line; this.changed(); },
      settings: () => this.settingsFor(id),
      paste: () => this.paste(),
      // A fast PowerShell session: setup runs once, then run(command) answers in milliseconds.
      shell: (init) => this.ps.session(init),
      appVersion: this.appVersion,
      mods: { list: () => this.list().filter((x) => x.installed && x.id !== id).map((x) => ({ id: x.id, name: x.name, enabled: x.enabled })), enable: (i) => this.enable(i), disable: (i) => this.disable(i) },
      isWindows: IS_WIN
    };
  }

  // Ctrl+V into the app the user is in. The short wait lets focus return there after a popup closes.
  paste() {
    if (!IS_WIN) return Promise.resolve();
    return this.pasteSession.run('Start-Sleep -Milliseconds 120; [System.Windows.Forms.SendKeys]::SendWait("^v")').catch(() => {});
  }

  warmUp() { if (IS_WIN) this.pasteSession.warm(); }

  // Forget a mod's loaded code (every file in its folder), so an update really loads the new files.
  unload(dir) {
    const prefix = path.resolve(dir) + path.sep;
    for (const key of Object.keys(require.cache)) if (path.resolve(key).startsWith(prefix)) delete require.cache[key];
  }

  async start(id) {
    const m = this.manifests[id];
    if (!m || m.status === 'soon') return;
    await this.stop(id, true);
    const state = this.state(id);
    if (this.paused || !state.installed || !state.enabled) return;
    if (!IS_WIN && m.windowsOnly !== false) { this.log(id, 'This mod only runs on Windows.'); this.status[id] = 'failed'; this.changed(); return; }
    if (this.needsNewerApp(m)) { this.log(id, `Needs MIKA Mods ${m.minApp} or newer. Update the app first.`); this.status[id] = 'failed'; this.changed(); return; }
    delete this.warnings[id];
    let loaded = null;
    try {
      if (m.type === 'module') {
        const entry = path.join(m.dir, m.entry);
        this.unload(m.dir);
        const mod = require(entry);
        loaded = mod;
        const handle = await mod.start(this.api(id, m), this.settingsFor(id));
        this.running.set(id, { type: 'module', mod, handle });
      } else {
        const cfg = path.join(this.configDir, id + '.json');
        fs.writeFileSync(cfg, JSON.stringify(this.settingsFor(id)));
        const child = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden',
          '-File', path.join(m.dir, m.entry), '-Config', cfg], { windowsHide: true });
        child.stdout.on('data', (d) => this.log(id, String(d).trim()));
        child.stderr.on('data', (d) => this.log(id, 'ERROR ' + String(d).trim()));
        const crashed = (message) => {
          const cur = this.running.get(id);
          if (!cur || cur.child !== child) return;
          this.running.delete(id);
          this.log(id, message);
          this.cleanupScript(m);
          this.status[id] = 'failed';
          if (this.shouldRestart(id) && (this.restarts[id] || 0) < 3) {
            const timer = setTimeout(() => {
              this.restartTimers.delete(id);
              if (!this.shouldRestart(id)) return;
              this.restarts[id] = (this.restarts[id] || 0) + 1;
              void this.start(id);
            }, 1500);
            this.restartTimers.set(id, timer);
          }
          this.changed();
        };
        child.once('exit', (code) => crashed(`Stopped unexpectedly (exit ${code}).`));
        child.once('error', (error) => crashed(`Script process error: ${error.message}`));
        this.running.set(id, { type: 'script', child });
        // A script that stays up for a minute is healthy again: give it a fresh set of restarts.
        const stable = setTimeout(() => { this.stableTimers.delete(id); const cur = this.running.get(id); if (cur && cur.child === child) this.restarts[id] = 0; }, 60000);
        if (stable.unref) stable.unref();
        this.stableTimers.set(id, stable);
      }
      this.status[id] = 'running';
      this.log(id, 'Started.');
    } catch (e) {
      this.log(id, 'Failed to start: ' + (e.stack || e.message));
      this.status[id] = 'failed';
      // A mod that failed half-way may have left a hotkey, window or handler behind: let it clean up.
      if (loaded && loaded.stop) { try { await loaded.stop(); } catch (err) { this.log(id, 'Clean-up after the failed start: ' + err.message); } }
    }
    this.changed();
  }

  async stop(id, quiet) {
    this.cancelRestart(id);
    clearTimeout(this.stableTimers.get(id));
    this.stableTimers.delete(id);
    delete this.warnings[id];
    const r = this.running.get(id);
    const m = this.manifests[id];
    if (r) {
      this.running.delete(id);
      try {
        if (r.type === 'module') { if (r.mod.stop) await r.mod.stop(r.handle); }
        else {
          if (IS_WIN) spawnSync('taskkill', ['/PID', String(r.child.pid), '/T', '/F'], { windowsHide: true });
          else r.child.kill();
        }
      } catch (e) { this.log(id, 'Error while stopping: ' + e.message); }
    }
    // Some script mods need a cleanup run (e.g. show the taskbar again)
    if (r || !quiet) this.cleanupScript(m);
    this.status[id] = 'stopped';
    if (!quiet) { this.log(id, 'Stopped.'); this.changed(); }
  }

  cleanupScript(m) {
    if (m?.type === 'script' && m.stopArgs && IS_WIN) {
      spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden',
        '-File', path.join(m.dir, m.entry), ...m.stopArgs], { windowsHide: true, timeout: 8000 });
    }
  }

  async stopAll() {
    this.cancelRestarts();
    for (const id of [...this.running.keys()]) await this.stop(id, true);
    this.changed();
  }

  async pauseAll() { this.paused = true; await this.stopAll(); }
  async resumeAll() { this.paused = false; this.restarts = {}; await this.startEnabled(); }

  // ---- user actions ----------------------------------------------------
  async install(id) {
    if (!this.manifests[id] && this.updates[id] && this.updates[id].kind === 'new') await this.updateMod(id);
    const m = this.manifests[id];
    if (!m || m.status === 'soon') return;
    this.saveState(id, { installed: true, enabled: true });
    this.restarts[id] = 0;
    await this.start(id);
    this.changed();
  }
  async remove(id) {
    // Settings are kept on purpose, so reinstalling brings the mod back the way it was.
    this.saveState(id, { installed: false, enabled: false });
    await this.stop(id, true);
    this.changed();
  }
  async enable(id) { this.saveState(id, { enabled: true }); this.restarts[id] = 0; await this.start(id); this.changed(); }
  async disable(id) { this.saveState(id, { enabled: false }); await this.stop(id); this.changed(); }
  async restart(id) { await this.start(id); }

  async resetSettings(id) {
    this.saveState(id, { settings: {} });
    if (this.running.has(id)) await this.start(id);
    this.changed();
  }

  async setSetting(id, key, value) {
    const st = this.state(id);
    const def = ((this.manifests[id] && this.manifests[id].settings) || []).find((x) => x.id === key);
    if (def && def.type === 'number') {
      let n = Number(value);
      if (!Number.isFinite(n)) n = Number(def.default) || 0;
      if (def.min !== undefined) n = Math.max(Number(def.min), n);
      if (def.max !== undefined) n = Math.min(Number(def.max), n);
      value = n;
    }
    this.saveState(id, { settings: { ...(st.settings || {}), [key]: value } });
    const r = this.running.get(id);
    if (r) {
      if (r.type === 'module' && r.mod.onSettings) { try { await r.mod.onSettings(r.handle, this.settingsFor(id)); } catch (e) { this.log(id, e.message); } }
      else await this.start(id);
    }
    this.changed();
  }

  // ---- updates ---------------------------------------------------------
  // auto: a background check. It installs updates for the mods you use when "Install mod updates
  // automatically" is on. It never downloads mods you have not installed.
  async checkUpdates({ auto = false } = {}) {
    const local = {};
    for (const m of Object.values(this.manifests)) local[m.id] = { version: m.version, dir: m.dir, local: this.isLocal(m.id) };
    try {
      this.updates = await this.updater.check(local, this.appVersion);
      this.lastCheck = { at: Date.now(), ok: true, error: '' };
    } catch (e) {
      this.lastCheck = { at: Date.now(), ok: false, error: e.message || String(e) };
      this.changed();
      throw e;
    }
    this.changed();
    if (auto && this.store.get('general.autoUpdateMods', true)) {
      for (const [id, u] of Object.entries(this.updates)) {
        if (u.kind !== 'update' || !this.state(id).installed) continue;
        try { const r = await this.updateMod(id); this.log(id, `Updated to ${r.version} automatically.`); this.emit('auto-updated', { id, version: r.version, name: (this.manifests[id] || {}).name || id }); }
        catch (e) { this.log(id, 'Automatic update failed: ' + e.message); }
      }
    }
    return this.updates;
  }

  updateMod(id) {
    if (!this.inFlightUpdates.has(id)) {
      const update = this.applyUpdate(id).finally(() => this.inFlightUpdates.delete(id));
      this.inFlightUpdates.set(id, update);
    }
    return this.inFlightUpdates.get(id);
  }

  async applyUpdate(id) {
    const u = this.updates[id];
    if (u && u.kind === 'needs-app') throw new Error(`This update needs MIKA Mods ${u.minApp} or newer. Update the app first.`);
    // Stop the mod before its files are swapped, and bring it back whatever happens.
    const wasRunning = this.running.has(id);
    if (wasRunning) await this.stop(id, true);
    let res;
    try {
      res = await this.updater.apply(id, this.manifests[id]);
    } catch (e) {
      if (wasRunning) await this.start(id);
      throw e;
    }
    this.discover();
    delete this.updates[id];
    this.restarts[id] = 0;
    const st = this.state(id);
    if (st.installed && st.enabled) await this.start(id);
    this.changed();
    return res;
  }

  // One failing mod does not stop the others.
  async updateAll() {
    const done = [];
    const failed = [];
    this.updateFailures = [];
    for (const [id, u] of Object.entries(this.updates)) {
      // New library mods are downloaded when you press Install, not here.
      if (u.kind !== 'update') continue;
      try { done.push(await this.updateMod(id)); }
      catch (e) { failed.push({ id, error: e.message || String(e) }); this.log(id, 'Update failed: ' + e.message); }
    }
    if (failed.length && !done.length) throw new Error(failed.map((f) => `${f.id}: ${f.error}`).join('; '));
    this.updateFailures = failed;
    return done;
  }

  // ---- data that mods ask to keep in backups ("backup": ["notes.json"] in mod.json) ----
  backupFiles() {
    const out = [];
    for (const m of Object.values(this.manifests)) {
      if (!Array.isArray(m.backup) || !this.state(m.id).installed) continue;
      for (const name of m.backup) {
        if (typeof name !== 'string' || !/^[\w][\w.-]{0,60}$/.test(name)) continue;
        const file = path.join(this.dataDir, m.id, name);
        try { const st = fs.statSync(file); if (st.isFile() && st.size <= 5 * 1024 * 1024) out.push({ id: m.id, name, file }); } catch { /* nothing saved yet */ }
      }
    }
    return out;
  }

  restoreData(fromDir) {
    let n = 0;
    for (const m of Object.values(this.manifests)) {
      if (!Array.isArray(m.backup)) continue;
      for (const name of m.backup) {
        if (typeof name !== 'string' || !/^[\w][\w.-]{0,60}$/.test(name)) continue;
        const src = path.join(fromDir, m.id, name);
        if (!fs.existsSync(src)) continue;
        fs.mkdirSync(path.join(this.dataDir, m.id), { recursive: true });
        fs.copyFileSync(src, path.join(this.dataDir, m.id, name)); n++;
      }
    }
    return n;
  }

  dispose() { this.ps.dispose(); }
}

module.exports = { ModManager };
