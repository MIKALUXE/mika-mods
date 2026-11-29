(() => {
  'use strict';
  const mm = window.mm;
  const $app = document.getElementById('app');
  const $modal = document.getElementById('modal-root');

  const S = { page: 'mods', mods: [], paused: false, sel: null, profile: null, query: '', filter: 'All',
    general: {}, info: {}, appUpdate: null, busy: {}, updMsg: '', menu: false, add: null, gp: { signedIn: false } };

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const thumb = (id) => `<div class="thumb">${(window.THUMBS && window.THUMBS[id]) || ''}</div>`;
  const STATUS = { running: 'Running', stopped: 'Stopped', failed: 'Crashed — see log', disabled: 'Disabled', paused: 'Paused', 'not-installed': 'Not installed', soon: 'Coming soon' };

  function applyTheme() {
    const t = S.general.theme || 'Dark';
    const light = t === 'Light' || (t === 'System' && matchMedia('(prefers-color-scheme: light)').matches);
    document.documentElement.setAttribute('data-theme', light ? 'light' : 'dark');
  }

  async function load() {
    const [l, g, i] = await Promise.all([mm.listMods(), mm.getGeneral(), mm.appInfo()]);
    S.mods = l.mods; S.paused = l.paused; S.general = g; S.info = i; S.appUpdate = i.appUpdate || S.appUpdate;
    applyTheme(); render();
  }
  const mod = (id) => S.mods.find((m) => m.id === id);
  const installed = () => S.mods.filter((m) => m.installed && !m.soon);

  async function act(id, fn) {
    S.busy[id] = true; render();
    try { await fn(); } catch (e) { toast(e.message || String(e)); }
    S.busy[id] = false; await load();
  }
  function toast(msg) {
    let t = document.getElementById('toast');
    if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
    t.textContent = msg; t.classList.remove('show'); void t.offsetWidth; t.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 3400);
  }

  // ---------- shared pieces ----------
  function toggle(on, attrs, disabled) { return `<button class="switch" aria-pressed="${!!on}" ${disabled ? 'disabled' : ''} ${attrs}></button>`; }
  function seg(options, value, attrs) {
    return `<div class="seg">${options.map((o) => `<button aria-pressed="${o === value}" ${attrs} data-v="${esc(o)}">${esc(o)}</button>`).join('')}</div>`;
  }
  function settingRow(m, s) {
    const v = m.values[s.id];
    const label = `<div class="label">${esc(s.label)}${s.desc ? `<div class="desc">${esc(s.desc)}</div>` : ''}</div>`;
    const a = `data-mod="${esc(m.id)}" data-key="${esc(s.id)}"`;
    if (s.type === 'toggle') return `<div class="row">${label}${toggle(v, `data-set="toggle" ${a}`)}</div>`;
    if (s.type === 'select') return `<div class="row">${label}${seg(s.options, v, `data-set="select" ${a}`)}</div>`;
    if (s.type === 'number') return `<div class="row">${label}<input type="number" style="width:110px" value="${esc(v)}" min="${s.min ?? ''}" max="${s.max ?? ''}" data-set="number" ${a}></div>`;
    if (s.type === 'folder') return `<div class="row">${label}<div style="display:flex;gap:8px;align-items:center"><span class="value-chip" style="max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(v || 'Default')}</span><button class="btn small" data-set="folder" ${a}>Choose</button></div></div>`;
    if (s.type === 'snippets') {
      const list = Array.isArray(v) ? v : [];
      return `<div class="row col-setting">${label}<div id="snips">${list.map((x, i) => `
        <div class="snip" data-i="${i}"><div class="head"><input type="text" placeholder="Shortcut, e.g. ;mail" value="${esc(x.key)}" data-snip="key">
        <button class="btn small danger" data-snip-del="${i}">Delete</button></div>
        <textarea placeholder="Text to insert" data-snip="text">${esc(x.text)}</textarea></div>`).join('')}
        <button class="btn small" data-snip-add="1" ${a}>+ Add snippet</button></div></div>`;
    }
    return `<div class="row">${label}<input type="text" style="width:220px" value="${esc(v)}" data-set="text" ${a}></div>`;
  }
  function statusDot(m) { return `<span class="s ${m.status}">${m.status === 'running' ? '● ' : ''}${STATUS[m.status] || m.status}</span>`; }
  function actionButtons(m, big) {
    const b = S.busy[m.id]; const c = big ? 'btn big' : 'btn';
    if (m.soon) return `<button class="${c}" disabled>Coming soon</button>`;
    if (!m.installed) return `<button class="${c} primary" data-act="install" data-id="${m.id}" ${b ? 'disabled' : ''}>${b ? 'Installing…' : 'Install'}</button>`;
    return `${m.enabled
      ? `<button class="${c} primary" data-act="disable" data-id="${m.id}" ${b ? 'disabled' : ''}>Disable</button>`
      : `<button class="${c} primary" data-act="enable" data-id="${m.id}" ${b ? 'disabled' : ''}>Enable</button>`}
      <button class="${c}" data-act="restart" data-id="${m.id}" ${b || !m.enabled ? 'disabled' : ''}>Restart</button>
      <button class="${c}" data-act="log" data-id="${m.id}">Log</button>
      <button class="${c} danger" data-act="remove" data-id="${m.id}" ${b ? 'disabled' : ''}>Remove</button>`;
  }
  function updateChip(m) { return m.update ? `<button class="btn small primary updbtn" data-act="updateOne" data-id="${m.id}" ${S.busy['upd-' + m.id] ? 'disabled' : ''}>${S.busy['upd-' + m.id] ? 'Updating…' : 'Update to ' + esc(m.update.version)}</button>` : ''; }

  // ---------- pages ----------
  function banners() {
    let h = '';
    if (S.info.safeModeNotice) h += `<div class="banner warn"><span>MIKA Mods stopped unexpectedly right after starting, so your mods were paused for safety.</span><button class="btn small primary" data-act="resumeAll">Start mods</button></div>`;
    if (S.paused && !S.info.safeModeNotice) h += `<div class="banner warn"><span>All mods are paused (Ctrl+Alt+Shift+P).</span><button class="btn small" data-act="resumeAll">Resume</button></div>`;
    const u = S.appUpdate;
    if (u && (u.state === 'downloaded' || u.state === 'ready')) h += `<div class="banner accent"><span>MIKA Mods ${esc(u.version || '')} is ready to install.</span><button class="btn small primary" data-act="installApp">Restart &amp; update</button></div>`;
    else if (u && (u.state === 'available' || u.state === 'downloading')) h += `<div class="banner accent"><span>Downloading MIKA Mods ${esc(u.version || '')}…</span></div>`;
    const ups = S.mods.filter((m) => m.update);
    if (ups.length) h += `<div class="banner accent"><span>${ups.length} mod update${ups.length > 1 ? 's' : ''} available: ${ups.map((m) => esc(m.name)).join(', ')}</span><button class="btn small primary" data-act="updateAll" ${S.busy.__all ? 'disabled' : ''}>${S.busy.__all ? 'Updating…' : 'Update all'}</button></div>`;
    return h;
  }

  function pageMods() {
    const list = installed();
    if (!S.sel || !list.find((m) => m.id === S.sel)) S.sel = list[0] && list[0].id;
    const sel = mod(S.sel);
    const rows = list.map((m) => `
      <div class="mod-row ${m.id === S.sel ? 'sel' : ''}">
        <button class="pick" data-act="select" data-id="${m.id}">
          <div class="mini-thumb">${thumb(m.id)}</div>
          <div style="min-width:0"><div class="t">${esc(m.name)} ${updateChip(m)}</div><div class="d">${esc(m.tagline)}</div><div class="s">${statusDot(m)}</div></div>
        </button>
        ${toggle(m.enabled, `data-act="${m.enabled ? 'disable' : 'enable'}" data-id="${m.id}"`, S.busy[m.id])}
      </div>`).join('');
    const detail = sel ? `
      <div class="detail">
        <h2>${esc(sel.name)}</h2><div class="tag">${esc(sel.tagline)}</div>
        <div class="group-title">Settings</div>
        ${sel.schema.length ? `<div class="card-body" style="padding:0">${sel.schema.map((s) => settingRow(sel, s)).join('')}</div>` : '<div class="hint" style="padding:8px 0 16px">This mod has no settings.</div>'}
        <div class="actions">${actionButtons(sel)}<button class="btn" data-act="profile" data-id="${sel.id}">About</button></div>
      </div>` : '';
    return `<h1>My mods</h1><div class="sub">${list.length ? `${list.filter((m) => m.status === 'running').length} of ${list.length} running` : 'Nothing installed yet'}</div>${banners()}
      <div class="split"><div class="mod-list">${rows}<button class="browse" data-act="nav" data-id="library">+ Browse library</button></div>${detail || '<div class="detail empty" style="flex:1">Install a mod from the library to get started.</div>'}</div>`;
  }

  function pageLibrary() {
    const tags = ['All', ...Array.from(new Set(S.mods.map((m) => m.tag).filter(Boolean)))];
    const q = S.query.toLowerCase();
    const list = S.mods.filter((m) => (S.filter === 'All' || m.tag === S.filter) && (!q || (m.name + ' ' + m.tagline).toLowerCase().includes(q)));
    const cards = list.map((m) => `
      <div class="card" data-act="profile" data-id="${m.id}" role="button" tabindex="0">
        <div class="thumb-wrap">${thumb(m.id)}</div>
        <div class="card-body">
          <div class="top"><span class="name">${esc(m.name)}</span>${m.soon ? '<span class="chip muted">Coming soon</span>' : m.local ? '<span class="chip warn">Local only</span>' : m.installed ? '<span class="chip ok">Installed</span>' : `<span class="chip">${esc(m.tag || '')}</span>`}</div>
          <div class="desc">${esc(m.tagline)}</div>
          <div class="foot">${m.soon || m.installed ? '' : `<button class="btn small primary" data-act="install" data-id="${m.id}">Install</button>`}</div>
        </div>
      </div>`).join('');
    const menu = S.menu ? `<div class="menu" id="addmenu"><button data-act="addFile"><span>Import from file…</span><small>folder or .zip</small></button><button data-act="addLink"><span>From a link</span><small>GitHub</small></button><button data-act="addClaude"><span>Create with Claude</span><small>copies a prompt</small></button></div>` : '';
    return `<div class="pagehead"><div><h1>Library</h1><div class="sub">${S.mods.length} mods</div></div><div class="addwrap"><button class="addbtn" data-act="toggleMenu" id="addbtn"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>Add mod<i>▾</i></button>${menu}</div></div>${banners()}
      <div class="toolbar"><input class="search" id="q" type="text" placeholder="Search mods" value="${esc(S.query)}">${seg(tags, S.filter, 'data-act="filter"')}</div>
      <div class="grid">${cards || '<div class="empty">No mods match.</div>'}</div>`;
  }

  function pageProfile() {
    const m = mod(S.profile);
    if (!m) return pageLibrary();
    const facts = [['Version', m.version], ['Runs', m.runs], ['Hotkey', m.hotkey]].filter((f) => f[1]);
    return `${banners()}<button class="back" data-act="nav" data-id="library">← Library</button>
      <div class="hero"><div class="thumb-wrap">${thumb(m.id)}</div>
        <div class="info"><h1>${esc(m.name)}</h1><div class="tagline">${esc(m.tagline)}</div>
          <div class="btns">${actionButtons(m, true)}${updateChip(m)}</div>
          <div class="facts">${facts.map((f) => `<div><small>${f[0]}</small><span>${esc(f[1])}</span></div>`).join('')}</div></div></div>
      ${m.local ? `<div class="pubbox"><div><b>Local only</b><span>Added from this PC. Only you can see it. Publish it so every install gets it from the Library, with no app update.</span></div><div class="pubbtns"><button class="btn primary" data-act="publish" data-id="${m.id}" ${S.busy['pub-' + m.id] ? 'disabled' : ''}>${S.busy['pub-' + m.id] ? 'Uploading…' : '⬆ Publish to Library'}</button><button class="btn danger" data-act="deleteLocal" data-id="${m.id}">Delete</button></div></div>` : ''}
      <div class="cols"><div class="left">
        ${m.bullets.length ? `<div class="eyebrow">What it does</div><div class="bullets">${m.bullets.map((b) => `<div class="bullet"><i></i><span>${esc(b)}</span></div>`).join('')}</div>` : ''}
        ${m.steps.length ? `<div class="eyebrow">How it works</div><div class="bullets">${m.steps.map((b, i) => `<div class="step"><b>${i + 1}</b><span>${esc(b)}</span></div>`).join('')}</div>` : ''}
        ${m.permissions.length ? `<div class="eyebrow">Permissions</div><div class="perms">${m.permissions.map((p) => `<span class="perm">${esc(p)}</span>`).join('')}</div>` : ''}
      </div>${m.installed && m.schema.length ? `<div class="right"><div class="group-title">Settings</div><div class="card-body" style="padding:0">${m.schema.map((s) => settingRow(m, s)).join('')}</div></div>` : ''}</div>`;
  }

  function pageGeneral() {
    const g = S.general;
    const t = (k, label, desc) => `<div class="row"><div class="label">${label}<div class="desc">${desc}</div></div>${toggle(g[k], `data-gen="${k}" data-kind="toggle"`)}</div>`;
    return `<h1>General settings</h1><div class="sub">Apply to MIKA Mods itself. Each mod has its own settings on its page.</div>${banners()}
      <div class="group-title">Startup</div><div class="group">
        ${t('startWithWindows', 'Start with Windows', 'Launch MIKA Mods when you sign in.')}
        ${t('startMinimized', 'Start minimized', 'Open silently in the tray.')}
        ${t('keepInTray', 'Keep running in tray', 'Closing the window keeps your mods running.')}
      </div>
      <div class="group-title">Safety</div><div class="group">
        ${t('safeStart', 'Safe start', 'If the app crashed last time, do not auto-start mods.')}
        ${t('restartOnCrash', 'Restart crashed mods', 'Up to 3 automatic restarts per mod.')}
        <div class="row"><div class="label">Emergency pause<div class="desc">Press Ctrl+Alt+Shift+P anywhere to stop every mod instantly.</div></div>
          <button class="btn small" data-act="${S.paused ? 'resumeAll' : 'pauseAll'}">${S.paused ? 'Resume all' : 'Pause all'}</button></div>
      </div>
      <div class="group-title">Appearance</div><div class="group">
        <div class="row"><div class="label">Theme</div>${seg(['Dark', 'Light', 'System'], g.theme, 'data-gen="theme" data-kind="seg"')}</div>
      </div>
      <div class="group-title">Updates</div><div class="group">
        ${t('autoCheck', 'Check automatically', 'Look for app and mod updates in the background.')}
        <div class="row"><div class="label">Updates repository<div class="desc">GitHub owner/name that mods and app updates come from.</div></div><input type="text" style="width:240px" value="${esc(g.updateRepo)}" data-gen="updateRepo" data-kind="text"></div>
        <div class="row"><div class="label">Access token<div class="desc">Needed to publish mods (write access) or if the repository is private.</div></div><input type="password" style="width:240px" value="${esc(g.updateToken)}" placeholder="optional" data-gen="updateToken" data-kind="text"></div>
        <div class="row"><div class="label">MIKA Mods ${esc(S.info.version || '')}</div>
          <div style="display:flex;gap:8px"><button class="btn small" data-act="checkMods" ${S.busy.__check ? 'disabled' : ''}>${S.busy.__check ? 'Checking…' : 'Check for mod updates'}</button><button class="btn small" data-act="checkApp">Check for app update</button></div></div>
      </div>
      <div class="group-title" id="google">Google account</div>${googleCard()}
      <div class="group-title">Data</div><div class="group">
        <div class="row"><div class="label">Backup<div class="desc">Export or import all mod settings (token is never exported).</div></div><div style="display:flex;gap:8px"><button class="btn small" data-act="export">Export</button><button class="btn small" data-act="import">Import</button></div></div>
        <div class="row"><div class="label">Backup folder<div class="desc">${esc(g.backupDir || 'Not set. Pick a folder inside OneDrive or Dropbox to keep your added mods and settings in the cloud.')}</div></div><div style="display:flex;gap:8px"><button class="btn small" data-act="pickBackup">Choose</button><button class="btn small" data-act="backupNow" ${g.backupDir ? '' : 'disabled'}>Back up now</button><button class="btn small" data-act="restoreBackup" ${g.backupDir ? '' : 'disabled'}>Restore</button></div></div>
        <div class="row"><div class="label">Mods folder<div class="desc">${esc(S.info.modsDir || '')}</div></div><button class="btn small" data-act="openFolder">Open</button></div>
      </div>`;
  }

  function updateState() {
    const u = S.appUpdate;
    if (u && (u.state === 'downloaded' || u.state === 'ready')) return { k: 'ready', tip: `Update ${u.version || ''} ready: click to restart and update` };
    if (S.mods.some((m) => m.update || m.remote)) return { k: 'mods', tip: 'Mod updates available: click to update' };
    if (u && (u.state === 'available' || u.state === 'downloading')) return { k: 'busy', tip: 'Downloading update…' };
    if (S.busy.__all) return { k: 'busy', tip: 'Updating…' };
    if (S.busy.__check || (u && u.state === 'checking')) return { k: 'spin', tip: 'Checking…' };
    if (u && u.state === 'error') return { k: 'none', tip: 'Update check failed: ' + (u.message || 'unknown error') };
    return { k: 'none', tip: 'Up to date. Click to check for updates' };
  }
  function avatar() {
    const p = S.gp || {};
    if (!p.signedIn) return '';
    const ini = esc((p.name || p.email || '?').trim().charAt(0).toUpperCase());
    return `<button class="avatar" data-act="goGoogle" title="${esc(p.name)} · ${esc(p.email)}" aria-label="Google account">${p.picture ? `<img src="${p.picture}" alt="">` : ini}</button>`;
  }
  function googleCard() {
    const p = S.gp || {}; const g = S.general;
    if (p.signedIn) {
      const ini = esc((p.name || p.email || '?').trim().charAt(0).toUpperCase());
      return `<div class="gcard"><div class="gwho"><span class="avatar big">${p.picture ? `<img src="${p.picture}" alt="">` : ini}</span><div><b>${esc(p.name)}</b><small>${esc(p.email)}</small></div><button class="btn small" data-act="gSignOut">Sign out</button></div>
        <div class="row"><div class="label">Drive folder<div class="desc">${p.folder ? esc(p.folder.name) + ' (your mods and settings are stored here)' : 'Choose where your mods are stored in Google Drive.'}</div></div><button class="btn small ${p.folder ? '' : 'primary'}" data-act="gPick">${p.folder ? 'Change' : 'Choose folder'}</button></div>
        <div class="row"><div class="label">Sync to Google Drive<div class="desc">Added mods and settings are copied to that folder after every change.${p.last ? ' Last synced ' + new Date(p.last).toLocaleString() + '.' : ''}</div></div>${toggle(p.sync, 'data-act="gSync"')}</div>
        <div class="row"><div class="label">Manual sync<div class="desc">Back up now, or restore on a new PC.</div></div><div style="display:flex;gap:8px"><button class="btn small" data-act="gUpload">Back up now</button><button class="btn small" data-act="gRestore">Restore</button></div></div></div>`;
    }
    return `<div class="gcard"><div class="row" style="border:0"><div class="label">Sign in with Google<div class="desc">Show your avatar and sync mods and settings to your Google Drive. Only a hidden app folder is used, never your other files.</div></div><button class="btn primary" data-act="gSignIn" ${((g.googleClientId && g.googleClientSecret) || (S.gp && S.gp.builtin)) ? '' : 'disabled'}>Sign in</button></div>
      ${(S.gp && S.gp.builtin) ? '' : `<div class="row"><div class="label">Google client ID<div class="desc">From your Google Cloud project (OAuth client, type Desktop app).</div></div><input type="text" style="width:240px" value="${esc(g.googleClientId)}" placeholder="…apps.googleusercontent.com" data-gen="googleClientId" data-kind="text"></div>
      <div class="row"><div class="label">Google client secret<div class="desc">Stays on this PC.</div></div><input type="password" style="width:240px" value="${esc(g.googleClientSecret)}" data-gen="googleClientSecret" data-kind="text"></div>`}</div>`;
  }
  function updateIcon() {
    const st = updateState(); const u = S.appUpdate || {};
    const arrow = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg>';
    if (st.k === 'ready' || st.k === 'mods') {
      const tag = st.k === 'ready' ? (u.version ? 'v' + esc(u.version) : 'new') : (S.mods.filter((m) => m.update || m.remote).length + ' mod' + (S.mods.filter((m) => m.update || m.remote).length === 1 ? '' : 's'));
      return `<button class="upd-pill ${st.k}" data-act="quickUpdate" title="${esc(st.tip)}" aria-label="${esc(st.tip)}">${arrow}<span>Update</span><b>${tag}</b></button>`;
    }
    if (st.k === 'busy') return `<button class="upd-pill busy" disabled title="${esc(st.tip)}">${arrow}<span>${S.busy.__all ? 'Updating…' : 'Downloading…'}</span></button>`;
    const refresh = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 0 1 15.5-6.2L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 21v-5h5"/></svg>';
    return `<button class="upd-ghost ${st.k === 'spin' ? 'spin' : ''}" data-act="quickUpdate" title="${esc(st.tip)}" aria-label="${esc(st.tip)}"><i class="ring"></i><span class="ic">${refresh}</span></button>`;
  }

  const CLAUDE_PROMPT = `Make me a MIKA Mods mod for Windows. A mod is a folder with a mod.json and an entry file.
mod.json fields: id (lowercase-dashes), name, version (1.0.0), tag, tagline, runs, hotkey, type ("script" for a PowerShell .ps1 or "module" for Node code in index.js), entry (the file name), bullets[], steps[], permissions[], settings[] (each: id, label, type toggle|select|number|text|folder, default).
Script mods receive their settings as a -Config JSON argument. Module mods export start(api, settings) and stop(handle).
The mod should: `;

  async function openDrive() { S.add = { stage: 'drive', stack: [{ id: 'root', name: 'My Drive' }], list: null }; renderAdd(); return driveLoad(); }
  async function driveLoad() {
    const top = S.add.stack[S.add.stack.length - 1]; S.add.list = null; renderAdd();
    const r = await mm.googleFolders(top.id);
    if (!S.add || S.add.stage !== 'drive') return;
    S.add.list = r.ok ? r.result : []; S.add.err = r.ok ? '' : r.error; renderAdd();
  }
  function openAdd(mode) { S.add = { stage: 'pick', mode }; renderAdd(); }
  async function inspect(src) {
    S.add = { stage: 'busy', msg: 'Checking the mod…' }; renderAdd();
    const r = await mm.inspectMod(src);
    S.add = r.ok ? { stage: 'preview', preview: r.result } : { stage: 'error', error: r.error };
    renderAdd();
  }
  function renderAdd() {
    let el = document.getElementById('addmod');
    if (!S.add) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('div'); el.id = 'addmod'; document.body.appendChild(el); }
    const a = S.add; let body = '';
    if (a.stage === 'pick') body = `<div class="dz" id="dz"><div class="dzi">⇪</div><b>Drop a mod folder or .zip here</b><span>or choose one below</span><div class="dzb"><button class="btn small" data-act="addPickFolder">Choose folder</button><button class="btn small" data-act="addPickZip">Choose .zip</button></div></div>
      <div class="linkrow"><input id="addlink" type="text" placeholder="…or paste a GitHub link to a mod folder" ${a.mode === 'link' ? 'autofocus' : ''}><button class="btn small" data-act="addLinkGo">Add</button></div>
      <div class="warn">⚠ Mods can run code on your PC. Only add mods you trust. You will see what it does before it installs.</div>`;
    else if (a.stage === 'drive') {
      const top = a.stack[a.stack.length - 1];
      body = `<div class="crumb">${a.stack.length > 1 ? '<button class="btn small" data-act="dBack">← Back</button>' : ''}<span>${esc(a.stack.map((x) => x.name).join(' / '))}</span></div>
      <div class="flist">${a.list === null ? '<div class="busy"><i class="spinner"></i>Loading…</div>' : a.err ? `<div class="err">${esc(a.err)}</div>` : a.list.length ? a.list.map((f) => `<button class="fitem" data-act="dNav" data-id="${esc(f.id)}" data-name="${esc(f.name)}"><span>📁</span>${esc(f.name)}</button>`).join('') : '<div class="empty" style="padding:16px">No folders here.</div>'}</div>
      <div class="linkrow"><input id="dname" type="text" placeholder="New folder name, for example MIKA Mods"><button class="btn small" data-act="dMk">Create</button></div>
      <div class="mbtns"><button class="btn" data-act="addClose">Cancel</button><button class="btn primary" data-act="dUse" ${top.id === 'root' ? 'disabled' : ''}>Use this folder</button></div>`;
    }
    else if (a.stage === 'busy') body = `<div class="busy"><i class="spinner"></i>${esc(a.msg || 'Working…')}</div>`;
    else if (a.stage === 'error') body = `<div class="err">${esc(a.error)}</div><div class="mbtns"><button class="btn" data-act="addClose">Close</button></div>`;
    else if (a.stage === 'preview') { const p = a.preview; body = `<div class="pv"><div class="pvh"><b>${esc(p.name)}</b><span>v${esc(p.version)} · ${p.type === 'script' ? 'PowerShell script' : 'Node module'} · ${p.files} files</span></div>
      ${p.tagline ? `<p>${esc(p.tagline)}</p>` : ''}${p.runs ? `<p class="sm">Runs: ${esc(p.runs)}</p>` : ''}
      <div class="eyebrow" style="margin-top:12px">It asks for</div><div class="perms">${(p.permissions.length ? p.permissions : ['Nothing listed. Check the code before you trust it.']).map((x) => `<span class="perm">${esc(x)}</span>`).join('')}</div>
      ${p.replacing ? `<p class="sm">This replaces your version ${esc(p.replacing)}.</p>` : ''}</div>
      <div class="warn">⚠ This mod runs code on your PC with your permissions.</div>
      <div class="mbtns"><button class="btn" data-act="addClose">Cancel</button><button class="btn primary" data-act="addConfirm">Add mod</button></div>`; }
    el.innerHTML = `<div class="mback" data-act="addClose"></div><div class="modal"><div class="mt">${a.stage === 'preview' ? 'Add this mod?' : a.stage === 'drive' ? 'Choose a Google Drive folder' : 'Add a mod'}<button class="x" data-act="addClose" aria-label="Close">×</button></div>${body}</div>`;
    const dz = document.getElementById('dz');
    if (dz) { dz.addEventListener('dragenter', () => dz.classList.add('on')); dz.addEventListener('dragleave', () => dz.classList.remove('on')); }
  }
  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || !e.data.mmDrop) return;
    if (S.add && S.add.stage !== 'pick') return;
    if (!S.add) { S.page = 'library'; render(); }
    inspect(e.data.mmDrop[0]);
  });
  document.addEventListener('click', (e) => {
    if (S.menu && !e.target.closest('.addwrap')) { S.menu = false; render(); }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && S.add) { S.add = null; renderAdd(); } if (e.key === 'Enter' && S.add && S.add.stage === 'pick' && e.target.id === 'addlink') { const v = e.target.value.trim(); if (v) inspect(v); } });

  function render() {
    const keepScroll = document.querySelector('.main') ? document.querySelector('.main').scrollTop : 0;
    const focus = document.activeElement && document.activeElement.id === 'q' ? document.activeElement.selectionStart : null;
    const page = S.page === 'profile' ? pageProfile() : S.page === 'library' ? pageLibrary() : S.page === 'general' ? pageGeneral() : pageMods();
    const nav = (id, label) => `<button class="${(S.page === id || (S.page === 'profile' && id === 'library')) ? 'active' : ''}" data-act="nav" data-id="${id}">${label}</button>`;
    const running = installed().filter((m) => m.status === 'running').length;
    $app.innerHTML = `<div class="shell"><aside class="sidebar">
      <div class="brand"><span class="wm">MIKA <i>MODS</i></span>${S.info.version ? `<b class="vbadge">${esc(S.info.version)}</b>` : ''}</div>
      <div class="nav">${nav('mods', 'My mods')}${nav('library', 'Library')}${nav('general', 'General settings')}</div><div class="spacer"></div>
      <div class="status-card ${S.paused ? 'paused' : ''}"><span class="dot ${running && !S.paused ? 'live' : 'off'}"></span><span class="stxt">${S.paused ? 'Paused' : `${running} mod${running === 1 ? '' : 's'} running`}</span>
      <button class="pbtn" data-act="${S.paused ? 'resumeAll' : 'pauseAll'}" title="${S.paused ? 'Resume all mods' : 'Pause all mods'}" aria-label="${S.paused ? 'Resume all mods' : 'Pause all mods'}">${S.paused ? '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l13-7.5z"/></svg>' : '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4.5" width="4.2" height="15" rx="1.2"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="1.2"/></svg>'}</button></div>
    </aside><main class="main">${page}</main><div class="topbar"><div class="upd-slot">${updateIcon()}${avatar()}</div></div></div>`;
    const main = document.querySelector('.main'); if (main) main.scrollTop = keepScroll;
    document.querySelectorAll('.thumb-wrap, .mini-thumb').forEach((w) => {
      const t = w.querySelector('.thumb'); if (!t) return;
      const k = Math.min(w.clientWidth / 240, w.clientHeight / 150) || 1;
      t.style.transformOrigin = '0 0'; t.style.transform = `scale(${k})`;
      t.style.marginLeft = `${Math.max(0, (w.clientWidth - 240 * k) / 2)}px`;
    });
    if (focus !== null) { const q = document.getElementById('q'); if (q) { q.focus(); q.setSelectionRange(focus, focus); } }
  }

  // ---------- events ----------
  function showLog(id) {
    mm.getLog(id).then((t) => {
      $modal.innerHTML = `<div class="modal-back" data-act="closeModal"><div class="modal" onclick="event.stopPropagation()"><b>${esc((mod(id) || {}).name)} — log</b><pre>${esc(t)}</pre><div style="display:flex;justify-content:flex-end;gap:8px"><button class="btn small" data-act="closeModal">Close</button></div></div></div>`;
    });
  }
  function confirmRemove(id) {
    const m = mod(id);
    $modal.innerHTML = `<div class="modal-back"><div class="modal"><b>Remove ${esc(m.name)}?</b><p class="hint">The mod stops and its settings are cleared. You can reinstall it from the library.</p><div style="display:flex;justify-content:flex-end;gap:8px"><button class="btn small" data-act="closeModal">Cancel</button><button class="btn small danger" data-act="confirmRemove" data-id="${id}">Remove</button></div></div></div>`;
  }

  document.addEventListener('click', async (e) => {
    const snipDel = e.target.closest('[data-snip-del]');
    if (snipDel) { const m = mod(S.sel || S.profile); const list = [...(m.values.snippets || [])]; list.splice(+snipDel.dataset.snipDel, 1); await mm.setSetting(m.id, 'snippets', list); return load(); }
    const snipAdd = e.target.closest('[data-snip-add]');
    if (snipAdd) { const m = mod(snipAdd.dataset.mod); await mm.setSetting(m.id, 'snippets', [...(m.values.snippets || []), { key: ';new', text: '' }]); return load(); }
    const set = e.target.closest('[data-set]');
    if (set) {
      const { mod: id, key } = set.dataset;
      if (set.dataset.set === 'toggle') await mm.setSetting(id, key, set.getAttribute('aria-pressed') !== 'true');
      else if (set.dataset.set === 'select') await mm.setSetting(id, key, set.dataset.v);
      else if (set.dataset.set === 'folder') { const p = await mm.pickFolder(); if (p) await mm.setSetting(id, key, p); }
      else return;
      return load();
    }
    const gen = e.target.closest('[data-gen]');
    if (gen && gen.dataset.kind !== 'text') {
      const v = gen.dataset.kind === 'toggle' ? gen.getAttribute('aria-pressed') !== 'true' : gen.dataset.v;
      S.general = await mm.setGeneral(gen.dataset.gen, v); applyTheme(); return render();
    }
    const el = e.target.closest('[data-act]'); if (!el) return;
    const id = el.dataset.id; const a = el.dataset.act;
    switch (a) {
      case 'nav': S.page = id; return render();
      case 'profile': S.profile = id; S.page = 'profile'; return render();
      case 'select': S.sel = id; return render();
      case 'filter': S.filter = el.dataset.v; return render();
      case 'goGoogle': S.page = 'general'; render(); setTimeout(() => { const el = document.getElementById('google'); if (el) el.scrollIntoView({ behavior: 'smooth' }); }, 50); return;
      case 'gSignIn': { toast('Finish signing in in your browser…'); const r = await mm.googleSignIn(); if (r.ok) { S.gp = r.result; toast('Signed in as ' + r.result.name); render(); if (!r.result.folder) openDrive(); return; } else toast(r.error); return render(); }
      case 'gSignOut': { const r = await mm.googleSignOut(); S.gp = r.result || { signedIn: false }; toast('Signed out.'); return render(); }
      case 'gSync': S.gp = await mm.googleSetSync(!S.gp.sync); return render();
      case 'gUpload': { const r = await mm.googleUpload(); S.gp = await mm.googleProfile(); toast(r.ok ? 'Backed up to Google Drive.' : r.error); return render(); }
      case 'gRestore': { if (!confirm('Restore mods and settings from Google Drive? This replaces your current settings.')) return; const r = await mm.googleRestore(); toast(r.ok ? `Restored ${r.result.mods} mod(s).` : r.error); await load(); return; }
      case 'updateOne': { S.busy['upd-' + id] = true; render(); const r = await mm.updateMod(id); S.busy['upd-' + id] = false; await load(); toast(r.ok ? 'Mod updated.' : 'Update failed: ' + r.error); return; }
      case 'gPick': return openDrive();
      case 'dNav': S.add.stack = [...S.add.stack, { id, name: el.dataset.name }]; return driveLoad();
      case 'dBack': S.add.stack = S.add.stack.slice(0, -1); return driveLoad();
      case 'dMk': { const name = (document.getElementById('dname') || {}).value; if (!name || !name.trim()) return; const top = S.add.stack[S.add.stack.length - 1]; const r = await mm.googleMkdir(name.trim(), top.id); if (!r.ok) { toast(r.error); return; } S.add.stack = [...S.add.stack, { id: r.result.id, name: r.result.name }]; return driveLoad(); }
      case 'dUse': { const top = S.add.stack[S.add.stack.length - 1]; if (top.id === 'root') { toast('Open or create a folder first.'); return; } const r = await mm.googleSetFolder(top.id, top.name); if (!r.ok) { toast(r.error); return; } S.gp = r.result; S.add = null; renderAdd(); render(); toast('Drive folder set. Syncing…'); return; }
      case 'toggleMenu': S.menu = !S.menu; return render();
      case 'addFile': S.menu = false; render(); return openAdd('file');
      case 'addLink': S.menu = false; render(); return openAdd('link');
      case 'addClaude': S.menu = false; render(); try { await navigator.clipboard.writeText(CLAUDE_PROMPT); toast('Prompt copied. Paste it into Claude.'); } catch { toast("Couldn't copy the prompt"); } return;
      case 'addClose': S.add = null; return renderAdd();
      case 'addPickFolder': { const p = await mm.pickImport('folder'); if (p) return inspect(p); return; }
      case 'addPickZip': { const p = await mm.pickImport('zip'); if (p) return inspect(p); return; }
      case 'addLinkGo': { const v = (document.getElementById('addlink') || {}).value; if (v && v.trim()) return inspect(v.trim()); return; }
      case 'addConfirm': {
        S.add = { ...S.add, stage: 'busy', msg: 'Installing…' }; renderAdd();
        const r = await mm.commitImport(S.add.preview.token);
        if (!r.ok) { S.add = { stage: 'error', error: r.error }; return renderAdd(); }
        const nid = r.result.id; S.add = null; renderAdd(); await load(); S.profile = nid; S.page = 'profile'; render(); toast('Mod added. Install it to start using it.'); return;
      }
      case 'publish': {
        S.busy['pub-' + id] = true; render();
        const r = await mm.publishMod(id); S.busy['pub-' + id] = false; await load();
        toast(r.ok ? 'Published. It will appear in every Library in a minute.' : r.error); return;
      }
      case 'deleteLocal': { if (!confirm('Delete this mod from this PC? Published copies are not affected.')) return; const r = await mm.deleteLocal(id); if (!r.ok) toast(r.error); else { S.page = 'library'; await load(); } return; }
      case 'pickBackup': { const p = await mm.pickFolder(); if (p) { S.general = await mm.setGeneral('backupDir', p); toast('Backup folder set.'); render(); } return; }
      case 'backupNow': { const r = await mm.backupNow(); toast(r.ok ? 'Backed up.' : r.error); return; }
      case 'restoreBackup': { if (!confirm('Restore mods and settings from the backup folder? This replaces your current settings.')) return; const r = await mm.restoreBackup(); toast(r.ok ? `Restored ${r.result.mods} mod(s).` : r.error); await load(); return; }
      case 'install': return act(id, () => mm.install(id));
      case 'enable': return act(id, () => mm.enable(id));
      case 'disable': return act(id, () => mm.disable(id));
      case 'restart': return act(id, () => mm.restart(id));
      case 'remove': return confirmRemove(id);
      case 'confirmRemove': $modal.innerHTML = ''; return act(id, () => mm.remove(id));
      case 'log': return showLog(id);
      case 'closeModal': if (e.target === el || el.classList.contains('btn')) $modal.innerHTML = ''; return;
      case 'pauseAll': await mm.pauseAll(); return load();
      case 'resumeAll': S.info.safeModeNotice = false; await mm.resumeAll(); return load();
      case 'dismissSafe': S.info.safeModeNotice = false; return render();
            case 'installApp': return mm.installAppUpdate();
      case 'quickUpdate': {
        const st = updateState();
        if (st.k === 'ready') return mm.installAppUpdate();
        if (st.k === 'mods') { S.busy.__all = true; render(); const r = await mm.updateAll(); S.busy.__all = false; await load(); toast(r.ok ? 'Mods updated.' : 'Update failed: ' + r.error); return; }
        if (st.k === 'busy' || st.k === 'spin') return;
        S.busy.__check = true; render();
        const t0 = Date.now();
        const [ar, r] = await Promise.all([mm.checkAppUpdate().catch(() => null), mm.checkUpdates().catch((e) => ({ ok: false, error: String(e) }))]);
        const wait = 800 - (Date.now() - t0); if (wait > 0) await new Promise((res) => setTimeout(res, wait));
        S.busy.__check = false; await load();
        const hasMods = r && r.ok && Object.keys(r.updates || {}).length;
        const as = ar && ar.state;
        if (hasMods || as === 'downloading' || as === 'ready' || as === 'available') { render(); return; }
        if (as === 'error' || (r && !r.ok)) { toast("Couldn't check for updates"); return; }
        toast("You're up to date");
        return;
      }
      case 'checkApp': { const r = await mm.checkAppUpdate(); toast(r && r.message ? r.message : 'Checking for app update…'); return; }
      case 'checkMods': { S.busy.__check = true; render(); const r = await mm.checkUpdates(); S.busy.__check = false; await load(); toast(!r.ok ? 'Update check failed: ' + r.error : Object.keys(r.updates || {}).length ? 'Updates available.' : 'Everything is up to date.'); return; }
      case 'updateAll': { S.busy.__all = true; render(); const r = await mm.updateAll(); S.busy.__all = false; await load(); if (!r.ok) toast('Update failed: ' + r.error); return; }
      case 'export': { const ok = await mm.exportSettings(); if (ok) toast('Settings exported.'); return; }
      case 'import': { const ok = await mm.importSettings(); if (ok) { toast('Settings imported.'); load(); } return; }
      case 'openFolder': return mm.openModsFolder();
    }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('.card')) e.target.click(); });

  document.addEventListener('input', (e) => { if (e.target.id === 'q') { S.query = e.target.value; render(); } });
  document.addEventListener('change', async (e) => {
    const t = e.target;
    if (t.dataset.set === 'number') { await mm.setSetting(t.dataset.mod, t.dataset.key, Number(t.value)); return load(); }
    if (t.dataset.set === 'text') { await mm.setSetting(t.dataset.mod, t.dataset.key, t.value); return load(); }
    if (t.dataset.gen && t.dataset.kind === 'text') { S.general = await mm.setGeneral(t.dataset.gen, t.value.trim()); return; }
    if (t.dataset.snip) {
      const m = mod(S.sel || S.profile); const box = t.closest('.snip'); const i = +box.dataset.i;
      const list = [...(m.values.snippets || [])];
      list[i] = { key: box.querySelector('[data-snip=key]').value.trim(), text: box.querySelector('[data-snip=text]').value };
      await mm.setSetting(m.id, 'snippets', list); return load();
    }
  });

  // Scrollbars show only while scrolling
  const hideTimers = new WeakMap();
  document.addEventListener('scroll', (e) => {
    const el = e.target.nodeType === 1 ? e.target : document.documentElement;
    el.classList.add('scrolling');
    clearTimeout(hideTimers.get(el));
    hideTimers.set(el, setTimeout(() => el.classList.remove('scrolling'), 900));
  }, true);

  mm.on('changed', () => { mm.googleProfile().then((p) => { S.gp = p; }).catch(() => {}); load(); });
  mm.on('app-update', (s) => { S.appUpdate = s; render(); });
  matchMedia('(prefers-color-scheme: light)').addEventListener('change', applyTheme);
  mm.googleProfile().then((p) => { S.gp = p; render(); }).catch(() => {});
  load();
})();
