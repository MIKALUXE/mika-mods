// One warm PowerShell process shared by the app and its mods.
// Starting powershell.exe (and compiling Add-Type code) costs 1-2 seconds, which made every
// paste, window snap, pin and mute lag. The host starts once, then each call is one line on stdin.
// If the host does not answer, it is switched off for this run and callers use a one-shot process,
// which is exactly how things worked before.
const { spawn } = require('child_process');

const IS_WIN = process.platform === 'win32';
const BASE_ARGS = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden'];

// Reads base64 lines from stdin, runs each one, answers with one "MM:<base64>" line.
const HOST_SCRIPT = `
$ErrorActionPreference = 'Continue'
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $out = ''
  try {
    $code = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($line))
    $out = (Invoke-Expression $code 2>&1 | Out-String)
  } catch { $out = 'ERROR ' + $_.Exception.Message }
  [Console]::Out.WriteLine('MM:' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([string]$out)))
  [Console]::Out.Flush()
}`;

function oneShot(script, { spawnFn = spawn, timeout = 20000 } = {}) {
  return new Promise((resolve) => {
    if (!IS_WIN) return resolve('');
    let out = '';
    let done = false;
    const finish = () => { if (!done) { done = true; clearTimeout(timer); resolve(out.trim()); } };
    const c = spawnFn('powershell.exe', [...BASE_ARGS, '-Command', script], { windowsHide: true });
    const timer = setTimeout(() => { try { c.kill(); } catch { /* gone */ } finish(); }, timeout);
    c.stdout.on('data', (d) => { out += d; });
    c.stderr.on('data', (d) => { out += d; });
    c.on('close', finish);
    c.on('error', finish);
  });
}

class PsHost {
  constructor({ spawnFn = spawn, enabled = IS_WIN, timeout = 8000, log = () => {} } = {}) {
    this.spawnFn = spawnFn;
    this.enabled = enabled;
    this.timeout = timeout;
    this.log = log;
    this.proc = null;
    this.queue = [];      // { script, resolve, reject, timeout }
    this.current = null;
    this.buffer = '';
    this.generation = 0;  // bumps on every (re)start so sessions know to run their setup again
    this.broken = false;
  }

  _start() {
    const encoded = Buffer.from(HOST_SCRIPT, 'utf16le').toString('base64');
    const proc = this.spawnFn('powershell.exe', [...BASE_ARGS, '-EncodedCommand', encoded], { windowsHide: true });
    this.proc = proc;
    this.buffer = '';
    this.generation++;
    proc.stdout.on('data', (d) => this._data(proc, String(d)));
    proc.stderr.on('data', () => { /* errors come back in the answer */ });
    const gone = () => { if (this.proc === proc) { this.proc = null; this._fail(new Error('PowerShell helper stopped')); } };
    proc.on('exit', gone);
    proc.on('error', gone);
    if (proc.stdin && proc.stdin.on) proc.stdin.on('error', () => { /* reported through exit */ });
  }

  _data(proc, text) {
    if (proc !== this.proc) return;
    this.buffer += text;
    let i;
    while ((i = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, i).trim();
      this.buffer = this.buffer.slice(i + 1);
      if (!line.startsWith('MM:') || !this.current) continue;
      const job = this.current;
      this.current = null;
      clearTimeout(job.timer);
      job.resolve(Buffer.from(line.slice(3), 'base64').toString('utf8').trim());
      this._next();
    }
  }

  _fail(err) {
    const job = this.current;
    this.current = null;
    if (job) { clearTimeout(job.timer); job.reject(err); }
    this._next();
  }

  _next() {
    if (this.current || !this.queue.length) return;
    if (this.broken) { for (const j of this.queue.splice(0)) j.reject(new Error('PowerShell helper is off')); return; }
    if (!this.proc) {
      try { this._start(); } catch (e) { this.broken = true; return this._next(); }
    }
    const job = this.queue.shift();
    this.current = job;
    job.timer = setTimeout(() => {
      // No answer: stop trusting the helper for the rest of this run.
      this.broken = true;
      this.log('PowerShell helper did not answer; using the slower method.');
      const p = this.proc; this.proc = null;
      try { p && p.kill(); } catch { /* gone */ }
      this._fail(new Error('PowerShell helper timed out'));
    }, job.timeout);
    try { this.proc.stdin.write(Buffer.from(job.script, 'utf8').toString('base64') + '\n'); }
    catch (e) { this.proc = null; this._fail(e); }
  }

  exec(script, timeout = this.timeout) {
    return new Promise((resolve, reject) => {
      if (!this.enabled || this.broken) return reject(new Error('PowerShell helper is off'));
      this.queue.push({ script, resolve, reject, timeout });
      this._next();
    });
  }

  // A session runs its setup (Add-Type and friends) once, then each run() is quick.
  session(init = '') {
    let ready = -1;
    let preparing = null;
    const full = (cmd) => (init ? init + '\n' : '') + cmd;
    // Several calls can arrive at once (three quick hotkey presses): the setup still runs only once.
    const prepare = () => {
      if (ready === this.generation && this.proc) return Promise.resolve();
      if (!preparing) {
        preparing = (init ? this.exec(init, 20000) : Promise.resolve())
          .then(() => { ready = this.generation; })
          .finally(() => { preparing = null; });
      }
      return preparing;
    };
    return {
      run: async (cmd) => {
        if (!IS_WIN && !this.enabled) return '';
        try { await prepare(); return await this.exec(cmd); }
        catch (e) { ready = -1; return oneShot(full(cmd), { spawnFn: this.spawnFn }); }
      },
      warm: () => { if (this.enabled && !this.broken) prepare().catch(() => {}); }
    };
  }

  dispose() {
    const p = this.proc;
    this.proc = null;
    this.broken = true;
    for (const j of this.queue.splice(0)) j.reject(new Error('closing'));
    if (this.current) { clearTimeout(this.current.timer); this.current.reject(new Error('closing')); this.current = null; }
    try { p && p.stdin.end(); } catch { /* gone */ }
    try { p && p.kill(); } catch { /* gone */ }
  }
}

module.exports = { PsHost, oneShot, HOST_SCRIPT };
