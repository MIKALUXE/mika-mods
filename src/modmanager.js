const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const { spawn, spawnSync } = require('child_process');
const { EventEmitter } = require('events');
const { ModUpdater, cmpVersion } = require('./updater');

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
    this.updates = {};          // id -> { kind, version }
    this.paused = false;
    this.updater = new ModUpdater(() => ({
      repo: this.store.get('general.updateRepo', 'MIKALUXE/mika-mods'),
      branch: 'main',
      token: this.store.get('general.updateToken', '')
    }), this.userDir);
    this.discover();
  }

  // ---- discovery -------------------------------------------------------
  readManifests(dir) {
    const out = {};
    if (!fs.existsSync(dir)) return out;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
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

  list() {
    return Object.values(this.manifests).map((m) => {
      const st = this.state(m.id);
      let status = 'not-installed';
      if (m.status === 'soon') status = 'soon';
      else if (st.installed) status = !st.enabled ? 'disabled' : (this.paused ? 'paused' : (this.status[m.id] || 'stopped'));
      return {
        id: m.id, name: m.name, version: m.version, tag: m.tag, tagline: m.tagline, runs: m.runs, hotkey: m.hotkey,
        bullets: m.bullets || [], steps: m.steps || [], permissions: m.permissions || [], schema: m.settings || [],
        soon: m.status === 'soon', installed: !!st.installed, enabled: !!st.enabled, status,
        values: this.settingsFor(m.id), update: this.updates[m.id] || null
      };
    }).sort((a, b) => (a.soon - b.soon) || a.name.localeCompare(b.name));
  }

  changed() { this.emit('changed'); }

  // ---- logging ---------------------------------------------------------
  log(id, line) {
    const arr = (this.logs[id] = this.logs[id] || []);
    arr.push(`[${new Date().toLocaleTimeString()}] ${line}`);
    if (arr.length > 300) arr.shift();
  }
  getLog(id) { return (this.logs[id] || []).join('\n') || 'No messages yet.'; }

  // ---- lifecycle -------------------------------------------------------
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
      settings: () => this.settingsFor(id),
      paste: () => this.paste(),
      isWindows: IS_WIN
    };
  }

  paste() {
    if (!IS_WIN) return;
    spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command',
      'Add-Type -AssemblyName System.Windows.Forms; Start-Sleep -Milliseconds 120; [System.Windows.Forms.SendKeys]::SendWait("^v")'],
    { windowsHide: true });
  }

  async start(id) {
    const m = this.manifests[id];
    if (!m || m.status === 'soon') return;
    await this.stop(id, true);
    if (this.paused) return;
    if (!IS_WIN && m.windowsOnly !== false) { this.log(id, 'This mod only runs on Windows.'); this.status[id] = 'failed'; this.changed(); return; }
    try {
      if (m.type === 'module') {
        const entry = path.join(m.dir, m.entry);
        delete require.cache[require.resolve(entry)];
        const mod = require(entry);
        const handle = await mod.start(this.api(id, m), this.settingsFor(id));
        this.running.set(id, { type: 'module', mod, handle });
      } else {
        const cfg = path.join(this.configDir, id + '.json');
        fs.writeFileSync(cfg, JSON.stringify(this.settingsFor(id)));
        const child = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden',
          '-File', path.join(m.dir, m.entry), '-Config', cfg], { windowsHide: true });
        child.stdout.on('data', (d) => this.log(id, String(d).trim()));
        child.stderr.on('data', (d) => this.log(id, 'ERROR ' + String(d).trim()));
        child.on('exit', (code) => {
          const cur = this.running.get(id);
          if (!cur || cur.child !== child) return;
          this.running.delete(id);
          this.log(id, `Stopped unexpectedly (exit ${code}).`);
          const wanted = this.state(id).enabled && !this.paused;
          this.restarts[id] = (this.restarts[id] || 0) + 1;
          if (wanted && this.restarts[id] <= 3) setTimeout(() => this.start(id), 1500);
          else { this.status[id] = 'failed'; this.changed(); }
        });
        this.running.set(id, { type: 'script', child });
      }
      this.status[id] = 'running';
      this.log(id, 'Started.');
    } catch (e) {
      this.log(id, 'Failed to start: ' + (e.stack || e.message));
      this.status[id] = 'failed';
    }
    this.changed();
  }

  async stop(id, quiet) {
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
    if (m && m.type === 'script' && m.stopArgs && IS_WIN && (r || !quiet)) {
      spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden',
        '-File', path.join(m.dir, m.entry), ...m.stopArgs], { windowsHide: true, timeout: 8000 });
    }
    this.status[id] = 'stopped';
    if (!quiet) { this.log(id, 'Stopped.'); this.changed(); }
  }

  async stopAll() { for (const id of [...this.running.keys()]) await this.stop(id, true); this.changed(); }

  async pauseAll() { this.paused = true; await this.stopAll(); }
  async resumeAll() { this.paused = false; this.restarts = {}; await this.startEnabled(); }

  // ---- user actions ----------------------------------------------------
  async install(id) {
    const m = this.manifests[id];
    if (!m || m.status === 'soon') return;
    this.saveState(id, { installed: true, enabled: true });
    this.restarts[id] = 0;
    await this.start(id);
    this.changed();
  }
  async remove(id) {
    await this.stop(id, true);
    this.saveState(id, { installed: false, enabled: false });
    this.changed();
  }
  async enable(id) { this.saveState(id, { enabled: true }); this.restarts[id] = 0; await this.start(id); this.changed(); }
  async disable(id) { this.saveState(id, { enabled: false }); await this.stop(id); this.changed(); }
  async restart(id) { await this.start(id); }

  async setSetting(id, key, value) {
    const st = this.state(id);
    this.saveState(id, { settings: { ...(st.settings || {}), [key]: value } });
    const r = this.running.get(id);
    if (r) {
      if (r.type === 'module' && r.mod.onSettings) { try { await r.mod.onSettings(r.handle, this.settingsFor(id)); } catch (e) { this.log(id, e.message); } }
      else await this.start(id);
    }
    this.changed();
  }

  // ---- updates ---------------------------------------------------------
  async checkUpdates() {
    const local = {};
    for (const m of Object.values(this.manifests)) local[m.id] = { version: m.version, dir: m.dir };
    this.updates = await this.updater.check(local);
    this.changed();
    return this.updates;
  }

  async updateMod(id) {
    const res = await this.updater.apply(id, this.manifests[id]);
    this.discover();
    delete this.updates[id];
    const st = this.state(id);
    if (st.installed && st.enabled) await this.start(id);
    this.changed();
    return res;
  }

  async updateAll() {
    const done = [];
    // Updates for mods you have, plus new mods that were added to the library.
    for (const id of Object.keys(this.updates)) done.push(await this.updateMod(id));
    return done;
  }
}

module.exports = { ModManager };
