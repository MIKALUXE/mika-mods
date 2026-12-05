(() => {
  'use strict';
  const mm = window.mm;
  const $app = document.getElementById('app');
  const $modal = document.getElementById('modal-root');

  const S = { page: 'mods', mods: [], paused: false, sel: null, profile: null, query: '', filter: 'All',
    general: {}, info: {}, appUpdate: null, busy: {}, updMsg: '', menu: false, add: null, gp: { signedIn: false } };

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Built-in picture, else the mod's own thumb.svg, else a plain tile with its initial.
  const thumb = (m) => {
    const built = m && window.THUMBS && window.THUMBS[m.id];
    if (built) return `<div class="thumb">${built}</div>`;
    if (m && m.thumb) return `<div class="thumb"><img src="${esc(m.thumb)}" alt="" style="width:240px;height:150px;object-fit:cover;display:block"></div>`;
    return `<div class="thumb"><div class="nothumb">${esc(((m && m.name) || '?').trim().charAt(0).toUpperCase())}</div></div>`;
  };
  const SORTS = ['Newest', 'A to Z', 'Installed'];
  const STATUS = { running: 'Running', stopped: 'Stopped', failed: 'Stopped with an error. Open the log.', disabled: 'Disabled', paused: 'Paused', 'not-installed': 'Not installed', soon: 'Coming soon' };

  // ---------- hotkeys ----------
  // Stored in Electron's format ("Control+Shift+V"); shown the way people read them ("Ctrl + Shift + V").
  const CODE_KEYS = { Space: 'Space', Enter: 'Return', NumpadEnter: 'Return', Tab: 'Tab', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
    Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Insert: 'Insert', Delete: 'Delete', Backspace: 'Backspace', PrintScreen: 'PrintScreen',
    Semicolon: ';', Equal: '=', Comma: ',', Minus: '-', Period: '.', Slash: '/', Backquote: '`', BracketLeft: '[', Backslash: '\\', BracketRight: ']', Quote: "'",
    NumpadAdd: 'numadd', NumpadSubtract: 'numsub', NumpadMultiply: 'nummult', NumpadDivide: 'numdiv', NumpadDecimal: 'numdec' };
  function accelFromEvent(e) {
    const c = e.code || '';
    let key = '';
    if (/^Key[A-Z]$/.test(c)) key = c.slice(3);                 // by position, so it works on any keyboard language
    else if (/^Digit\d$/.test(c)) key = c.slice(5);
    else if (/^Numpad\d$/.test(c)) key = 'num' + c.slice(6);
    else if (/^F\d{1,2}$/.test(c)) key = c;
    else key = CODE_KEYS[c] || '';
    if (!key) return null;                                      // a modifier on its own, or a key we cannot register
    const mods = [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super'].filter(Boolean);
    if (!mods.length && !/^F\d{1,2}$/.test(key)) return null;   // a plain letter would block normal typing
    return [...mods, key].join('+');
  }
  const normAccel = (a) => String(a || '').split('+').map((p) => p.trim().toLowerCase()).map((p) => (p === 'commandorcontrol' || p === 'cmdorctrl' || p === 'ctrl' ? 'control' : p === 'enter' ? 'return' : p)).filter(Boolean).sort().join('+');
  const prettyAccel = (a) => String(a || '').split('+').map((p) => p.trim()).filter(Boolean).map((p) => (/^(commandorcontrol|cmdorctrl|control)$/i.test(p) ? 'Ctrl' : /^super$/i.test(p) ? 'Win' : /^return$/i.test(p) ? 'Enter' : p.length === 1 ? p.toUpperCase() : p)).join(' + ');
  function hotkeyOwner(accel, exceptMod, exceptKey) {
    const n = normAccel(accel); if (!n) return null;
    if (n === normAccel('Control+Alt+Shift+P')) return 'Emergency pause';
    for (const m of S.mods) {
      if (!m.installed) continue;
      for (const sc of m.schema) if (sc.type === 'hotkey' && !(m.id === exceptMod && sc.id === exceptKey) && normAccel(m.values[sc.id]) === n) return m.name;
    }
    return null;
  }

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
    if (s.type === 'hotkey') {
      const rec = S.rec && S.rec.mod === m.id && S.rec.key === s.id;
      return `<div class="row">${label}<div class="hk"><button class="hkbtn ${rec ? 'rec' : ''}" data-act="recHotkey" ${a} title="Click, then press the keys you want">${rec ? 'Press keys… (Esc to cancel)' : (v ? esc(prettyAccel(v)) : 'Not set')}</button>${v && !rec ? `<button class="hkx" data-act="clearHotkey" ${a} title="Turn this hotkey off" aria-label="Turn this hotkey off">×</button>` : ''}</div></div>`;
    }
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
  function statusDot(m) {
    if (m.needsApp) return `<span class="s failed">Needs MIKA Mods ${esc(m.needsApp)} or newer</span>`;
    if (m.warning) return `<span class="s warnline" title="${esc(m.warning)}">● Running · ${esc(m.warning)}</span>`;
    return `<span class="s ${m.status}">${m.status === 'running' ? '● ' : ''}${STATUS[m.status] || m.status}</span>`;
  }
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
  function updateChip(m, compact) {
    const u = m.update; if (!u) return '';
    if (compact && u.kind !== 'needs-app') { const busy = S.busy['upd-' + m.id]; return `<button class="btn small primary updbtn" data-act="updateOne" data-id="${esc(m.id)}" ${busy ? 'disabled' : ''} title="Update to ${esc(u.version)}${u.changes ? ': ' + esc(u.changes) : ''}">${busy ? 'Updating…' : 'Update'}</button>`; }
    if (u.kind === 'needs-app') return `<span class="chip warn updbtn" title="Version ${esc(u.version)} needs MIKA Mods ${esc(u.minApp)} or newer. Update the app first.">Update needs a newer app</span>`;
    const busy = S.busy['upd-' + m.id];
    return `<button class="btn small primary updbtn" data-act="updateOne" data-id="${esc(m.id)}" ${busy ? 'disabled' : ''} title="${esc(u.changes || '')}">${busy ? 'Updating…' : 'Update to ' + esc(u.version)}</button>`;
  }
  const realUpdates = () => S.mods.filter((m) => m.update && m.update.kind !== 'needs-app');

  // ---------- pages ----------
  function banners() {
    let h = '';
    if (S.info.safeModeNotice) h += `<div class="banner warn"><span>MIKA Mods stopped unexpectedly right after starting, so your mods were paused for safety.</span><button class="btn small primary" data-act="resumeAll">Start mods</button></div>`;
    if (S.paused && !S.info.safeModeNotice) h += `<div class="banner warn"><span>All mods are paused (Ctrl+Alt+Shift+P).</span><button class="btn small" data-act="resumeAll">Resume</button></div>`;
    if (S.info.settingsRecovered && !S.hideRecovered) h += `<div class="banner warn"><span>Your settings file was damaged, so MIKA Mods loaded the last good copy. Check that your mods and settings look right.</span><button class="btn small" data-act="dismissRecovered">OK</button></div>`;
    return h;
  }

  function pageMods() {
    const list = installed();
    if (!S.sel || !list.find((m) => m.id === S.sel)) S.sel = list[0] && list[0].id;
    const sel = mod(S.sel);
    const rows = list.map((m) => `
      <div class="mod-row ${m.id === S.sel ? 'sel' : ''}">
        <button class="pick" data-act="select" data-id="${m.id}">
          <div class="mini-thumb">${thumb(m)}</div>
          <div style="min-width:0"><div class="t">${esc(m.name)}</div><div class="d">${esc(m.tagline)}</div><div class="s">${statusDot(m)}</div></div>
        </button>
        ${updateChip(m, true)}
        ${toggle(m.enabled, `data-act="${m.enabled ? 'disable' : 'enable'}" data-id="${m.id}" aria-label="${m.enabled ? 'Disable' : 'Enable'} ${esc(m.name)}"`, S.busy[m.id])}
      </div>`).join('');
    const detail = sel ? `
      <div class="detail">
        <h2>${esc(sel.name)}</h2><div class="tag">${esc(sel.tagline)}</div>
        <div class="group-title">Settings</div>
        ${sel.schema.length ? `<div class="card-body" style="padding:0">${sel.schema.map((s) => settingRow(sel, s)).join('')}</div>` : '<div class="hint" style="padding:8px 0 16px">This mod has no settings.</div>'}
        <div class="actions">${actionButtons(sel)}<button class="btn" data-act="profile" data-id="${sel.id}">About</button>${sel.schema.length ? `<button class="btn" data-act="resetSettings" data-id="${sel.id}">Reset settings</button>` : ''}</div>
      </div>` : '';
    return `<h1>My mods</h1><div class="sub">${list.length ? `${list.filter((m) => m.status === 'running').length} of ${list.length} running` : 'Nothing installed yet'}</div>${banners()}
      <div class="split"><div class="mod-list">${rows}<button class="browse" data-act="nav" data-id="library">+ Browse library</button></div>${detail || '<div class="detail empty" style="flex:1">Install a mod from the library to get started.</div>'}</div>`;
  }

  function pageLibrary() {
    const tags = ['All', ...Array.from(new Set(S.mods.map((m) => m.tag).filter(Boolean)))];
    const q = S.query.toLowerCase();
    const sort = SORTS.includes(S.general.librarySort) ? S.general.librarySort : 'Newest';
    const byName = (a, b) => a.name.localeCompare(b.name);
    const order = sort === 'A to Z' ? byName
      : sort === 'Installed' ? (a, b) => (b.installed - a.installed) || byName(a, b)
      : (a, b) => ((b.added || 0) - (a.added || 0)) || byName(a, b);
    const list = S.mods.filter((m) => (S.filter === 'All' || m.tag === S.filter) && (!q || (m.name + ' ' + m.tagline + ' ' + (m.tag || '')).toLowerCase().includes(q)))
      .sort((a, b) => (a.soon - b.soon) || order(a, b));
    // The action sits next to the name: Install, or what state the mod is in.
    const action = (m) => (m.soon ? '<span class="chip muted">Coming soon</span>'
      : m.local ? '<span class="chip warn">Local only</span>'
      : m.installed ? '<span class="chip ok">Installed</span>'
      : `<button class="btn small primary" data-act="install" data-id="${esc(m.id)}" ${S.busy[m.id] ? 'disabled' : ''}>${S.busy[m.id] ? 'Installing…' : 'Install'}</button>`);
    const cards = list.map((m) => `
      <div class="card" data-act="profile" data-id="${esc(m.id)}" role="button" tabindex="0">
        <div class="thumb-wrap">${thumb(m)}${m.isNew ? '<span class="newtag">New</span>' : ''}</div>
        <div class="card-body">
          <div class="top"><span class="name">${esc(m.name)}</span>${action(m)}</div>
          <div class="desc">${esc(m.tagline)}</div>
        </div>
      </div>`).join('');
    const menu = S.menu ? `<div class="menu" id="addmenu"><button data-act="addFile"><span>Import from file…</span><small>folder or .zip</small></button><button data-act="addLink"><span>From a link</span><small>GitHub</small></button><button data-act="addClaude"><span>Create with Claude</span><small>copies a prompt</small></button></div>` : '';
    const sortMenu = S.sortMenu ? `<div class="menu sortmenu">${SORTS.map((o) => `<button data-act="sort" data-v="${esc(o)}" aria-pressed="${o === sort}"><span>${esc(o === 'Installed' ? 'Installed first' : o === 'Newest' ? 'Newest first' : o)}</span>${o === sort ? '<small>✓</small>' : ''}</button>`).join('')}</div>` : '';
    return `${banners()}<div class="libhead">
        <h1>Library</h1>
        <span class="sp"></span>
        <input class="search" id="q" type="text" placeholder="Search ${S.mods.length} mods" value="${esc(S.query)}" aria-label="Search mods">
        <div class="addwrap"><button class="addbtn" data-act="toggleMenu" id="addbtn"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>Add mod<i>▾</i></button>${menu}</div>
      </div>
      <div class="tagbar">
        <div class="tagrow">${tags.map((t) => `<button aria-pressed="${t === S.filter}" data-act="filter" data-v="${esc(t)}">${esc(t)}</button>`).join('')}</div>
        <div class="sortwrap"><button class="sortbtn" data-act="toggleSort" aria-haspopup="menu" aria-expanded="${!!S.sortMenu}">Sort: <b>${esc(sort)}</b><i>▾</i></button>${sortMenu}</div>
      </div>
      <div class="grid">${cards || '<div class="empty">No mods match.</div>'}</div>`;
  }

  function pageProfile() {
    const m = mod(S.profile);
    if (!m) return pageLibrary();
    const hk = m.schema.find((x) => x.type === 'hotkey');
    const facts = [['Version', m.version], ['Runs', m.runs], ['Hotkey', m.installed && hk ? (prettyAccel(m.values[hk.id]) || 'Not set') : m.hotkey]].filter((f) => f[1]);
    return `${banners()}<button class="back" data-act="nav" data-id="library">← Library</button>
      <div class="hero"><div class="thumb-wrap">${thumb(m)}</div>
        <div class="info"><h1>${esc(m.name)}</h1><div class="tagline">${esc(m.tagline)}</div>
          <div class="btns">${actionButtons(m, true)}${updateChip(m)}</div>
          <div class="facts">${facts.map((f) => `<div><small>${f[0]}</small><span>${esc(f[1])}</span></div>`).join('')}</div></div></div>
      ${m.update && m.update.changes ? `<div class="newbox"><b>New in ${esc(m.update.version)}</b><span>${esc(m.update.changes)}</span></div>` : ''}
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
        <div class="row"><div class="label">Emergency pause<div class="desc">${S.info.hotkeyTaken ? 'Ctrl+Alt+Shift+P is taken by another app, so use this button or the tray menu.' : 'Press Ctrl+Alt+Shift+P anywhere to stop every mod instantly.'}</div></div>
          <button class="btn small" data-act="${S.paused ? 'resumeAll' : 'pauseAll'}">${S.paused ? 'Resume all' : 'Pause all'}</button></div>
      </div>
      <div class="group-title">Appearance</div><div class="group">
        <div class="row"><div class="label">Theme</div>${seg(['Dark', 'Light', 'System'], g.theme, 'data-gen="theme" data-kind="seg"')}</div>
      </div>
      <div class="group-title">Updates</div><div class="group">
        ${t('autoCheck', 'Check automatically', 'Look for app and mod updates in the background, every few hours.')}
        ${t('autoUpdateMods', 'Install mod updates automatically', 'Updates for the mods you use install by themselves. New mods are never added without you.')}
        <div class="row"><div class="label">Updates repository<div class="desc">GitHub owner/name that mods and app updates come from.</div></div><input type="text" style="width:240px" value="${esc(g.updateRepo)}" data-gen="updateRepo" data-kind="text"></div>
        <div class="row"><div class="label">Access token<div class="desc">Needed to publish mods (write access) or if the repository is private.</div></div><input type="password" style="width:240px" value="${esc(g.updateToken)}" placeholder="optional" data-gen="updateToken" data-kind="text"></div>
        <div class="row"><div class="label">MIKA Mods ${esc(S.info.version || '')}<div class="desc">${esc(lastCheckText())}</div></div>
          <div style="display:flex;gap:8px"><button class="btn small" data-act="quickUpdate" ${S.busy.__check || S.busy.__all ? 'disabled' : ''}>${S.busy.__check ? 'Checking…' : 'Check for updates'}</button></div></div>
      </div>
      <div class="group-title" id="google">Google account</div>${googleCard()}
      <div class="group-title">Data</div><div class="group">
        <div class="row"><div class="label">Backup<div class="desc">Export or import all mod settings (token is never exported).</div></div><div style="display:flex;gap:8px"><button class="btn small" data-act="export">Export</button><button class="btn small" data-act="import">Import</button></div></div>
        <div class="row"><div class="label">Backup folder<div class="desc">${esc(g.backupDir || 'Not set. Pick a folder inside OneDrive or Dropbox to keep your added mods and settings in the cloud.')}</div></div><div style="display:flex;gap:8px"><button class="btn small" data-act="pickBackup">Choose</button><button class="btn small" data-act="backupNow" ${g.backupDir ? '' : 'disabled'}>Back up now</button><button class="btn small" data-act="restoreBackup" ${g.backupDir ? '' : 'disabled'}>Restore</button></div></div>
        <div class="row"><div class="label">Mods folder<div class="desc">${esc(S.info.modsDir || '')}</div></div><button class="btn small" data-act="openFolder">Open</button></div>
        <div class="row"><div class="label">App log<div class="desc">Messages from MIKA Mods itself, useful when something goes wrong.</div></div><button class="btn small" data-act="log" data-id="app">Open</button></div>
      </div>`;
  }

  function lastCheckText() {
    const c = S.info.lastCheck;
    if (!c || !c.at) return 'Updates have not been checked yet.';
    const when = new Date(c.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
    return c.ok ? `Last checked ${when}.` : `Last check failed (${when}): ${c.error}`;
  }
  function updateState() {
    const u = S.appUpdate;
    if (u && (u.state === 'downloaded' || u.state === 'ready')) return { k: 'ready', tip: `Update ${u.version || ''} ready: click to restart and update` };
    if (realUpdates().length) return { k: 'mods', tip: 'Mod updates available: click to update' };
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
    return `<button class="avatar" data-act="goGoogle" title="${esc(p.name)} · ${esc(p.email)}" aria-label="Google account">${p.picture ? `<img src="${esc(p.picture)}" alt="">` : ini}</button>`;
  }
  function googleCard() {
    const p = S.gp || {}; const g = S.general;
    if (p.signedIn) {
      const ini = esc((p.name || p.email || '?').trim().charAt(0).toUpperCase());
      return `<div class="gcard"><div class="gwho"><span class="avatar big">${p.picture ? `<img src="${esc(p.picture)}" alt="">` : ini}</span><div><b>${esc(p.name)}</b><small>${esc(p.email)}</small></div><button class="btn small" data-act="gSignOut">Sign out</button></div>
        <div class="row"><div class="label">Drive folder<div class="desc">${p.folder ? esc(p.folder.name) + ' (your mods and settings are stored here)' : 'Choose where your mods are stored in Google Drive.'}</div></div><button class="btn small ${p.folder ? '' : 'primary'}" data-act="gPick">${p.folder ? 'Change' : 'Choose folder'}</button></div>
        <div class="row"><div class="label">Sync to Google Drive<div class="desc">Added mods and settings are copied to that folder after every change.${p.last ? ' Last synced ' + new Date(p.last).toLocaleString() + '.' : ''}</div></div>${toggle(p.sync, 'data-act="gSync"')}</div>
        <div class="row"><div class="label">Manual sync<div class="desc">Back up now, or restore on a new PC.</div></div><div style="display:flex;gap:8px"><button class="btn small" data-act="gUpload">Back up now</button><button class="btn small" data-act="gRestore">Restore</button></div></div></div>`;
    }
    return `<div class="gcard"><div class="row" style="border:0"><div class="label">Sign in with Google<div class="desc">Show your avatar and sync mods and settings to your Google Drive. Only a hidden app folder is used, never your other files.</div></div><button class="btn primary" data-act="gSignIn" ${((g.googleClientId && g.googleClientSecret) || (S.gp && S.gp.builtin)) ? '' : 'disabled'}>Sign in</button></div>
      ${(S.gp && S.gp.builtin) ? '' : `<div class="row"><div class="label">Google client ID<div class="desc">From your Google Cloud project (OAuth client, type Desktop app).</div></div><input type="text" style="width:240px" value="${esc(g.googleClientId)}" placeholder="…apps.googleusercontent.com" data-gen="googleClientId" data-kind="text"></div>
      <div class="row"><div class="label">Google client secret<div class="desc">Stays on this PC.</div></div><input type="password" style="width:240px" value="${esc(g.googleClientSecret)}" data-gen="googleClientSecret" data-kind="text"></div>`}</div>`;
  }
  // One update control for everything (app and mods), in the sidebar above the running status.
  function updateSide() {
    const st = updateState(); const u = S.appUpdate || {};
    const arrow = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg>';
    const refresh = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 0 1 15.5-6.2L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 21v-5h5"/></svg>';
    const row = (cls, icon, label, extra, attrs) => `<button class="siderow sideupd ${cls}" ${attrs}><span class="lead">${icon}</span><span class="stxt">${label}</span>${extra || ''}</button>`;
    if (st.k === 'ready') return row('go', arrow, 'Restart to update', u.version ? `<b>${esc(u.version)}</b>` : '', `data-act="quickUpdate" title="${esc(st.tip)}"`);
    if (st.k === 'mods') { const ups = realUpdates(); return row('go', arrow, `Update ${ups.length} mod${ups.length === 1 ? '' : 's'}`, '', `data-act="quickUpdate" title="${esc(ups.map((m) => m.name + ' ' + m.update.version).join(', '))}"`); }
    if (st.k === 'busy') return row('busy', refresh, S.busy.__all ? 'Updating…' : 'Downloading update…', '', 'disabled');
    if (st.k === 'spin') return row('busy', refresh, 'Checking…', '', 'disabled');
    return row('', refresh, 'Check for updates', '', `data-act="quickUpdate" title="${esc(st.tip)}"`);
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
      <div class="eyebrow" style="margin-top:12px">It says it needs</div><div class="perms">${(p.permissions.length ? p.permissions : ['Nothing listed. Check the code before you trust it.']).map((x) => `<span class="perm">${esc(x)}</span>`).join('')}</div>
      <div class="eyebrow" style="margin-top:14px">From its code, it can</div><div class="perms">${((p.abilities || []).length ? p.abilities : ['Nothing powerful found in its code']).map((x) => `<span class="perm ${(p.abilities || []).length ? 'strong' : ''}">${esc(x)}</span>`).join('')}</div>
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
    if (S.sortMenu && !e.target.closest('.sortwrap')) { S.sortMenu = false; render(); }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && S.add) { S.add = null; renderAdd(); } if (e.key === 'Enter' && S.add && S.add.stage === 'pick' && e.target.id === 'addlink') { const v = e.target.value.trim(); if (v) inspect(v); } });

  // Which field is this? Used to put the cursor (and anything half-typed) back after a redraw.
  function fieldKey(el) {
    if (!el || !el.matches || !el.matches('input, textarea')) return null;
    if (el.id) return '#' + el.id;
    const d = el.dataset;
    if (d.snip) { const box = el.closest('.snip'); return `snip|${box ? box.dataset.i : ''}|${d.snip}`; }
    if (d.set) return `set|${d.mod}|${d.key}`;
    if (d.gen) return `gen|${d.gen}`;
    return null;
  }
  function findField(key) {
    for (const el of $app.querySelectorAll('input, textarea')) if (fieldKey(el) === key) return el;
    return null;
  }
  function fitThumbs() {
    document.querySelectorAll('.thumb-wrap, .mini-thumb').forEach((w) => {
      const t = w.querySelector('.thumb'); if (!t) return;
      const k = Math.min(w.clientWidth / 240, w.clientHeight / 150) || 1;
      t.style.transformOrigin = '0 0'; t.style.transform = `scale(${k})`;
      t.style.marginLeft = `${Math.max(0, (w.clientWidth - 240 * k) / 2)}px`;
    });
  }
  let lastHtml = '';
  function render() {
    const page = S.page === 'profile' ? pageProfile() : S.page === 'library' ? pageLibrary() : S.page === 'general' ? pageGeneral() : pageMods();
    const nav = (id, label) => `<button class="${(S.page === id || (S.page === 'profile' && id === 'library')) ? 'active' : ''}" data-act="nav" data-id="${id}" ${S.page === id ? 'aria-current="page"' : ''}>${label}</button>`;
    const running = installed().filter((m) => m.status === 'running').length;
    const html = `<div class="shell"><aside class="sidebar">
      <div class="brand"><span class="wm">MIKA <i>MODS</i></span>${S.info.version ? `<b class="vbadge">${esc(S.info.version)}</b>` : ''}</div>
      <nav class="nav" aria-label="Pages">${nav('mods', 'My mods')}${nav('library', 'Library')}${nav('general', 'General settings')}</nav><div class="spacer"></div>
      ${updateSide()}
      <div class="siderow status-card ${S.paused ? 'paused' : ''}"><span class="lead"><span class="dot ${running && !S.paused ? 'live' : 'off'}"></span></span><span class="stxt">${S.paused ? 'Paused' : `${running} mod${running === 1 ? '' : 's'} running`}</span>
      <button class="pbtn" data-act="${S.paused ? 'resumeAll' : 'pauseAll'}" title="${S.paused ? 'Resume all mods' : 'Pause all mods'}" aria-label="${S.paused ? 'Resume all mods' : 'Pause all mods'}">${S.paused ? '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l13-7.5z"/></svg>' : '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4.5" width="4.2" height="15" rx="1.2"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="1.2"/></svg>'}</button></div>
    </aside><main class="main ${S.page === 'library' && !banners() ? 'tight' : ''}">${page}</main><div class="topbar"><div class="upd-slot">${avatar()}</div></div></div>`;
    // Nothing changed on screen: leave the page alone (keeps animations, hover and typing undisturbed).
    if (html === lastHtml) return;
    lastHtml = html;
    const oldMain = document.querySelector('.main');
    const keepScroll = oldMain && oldMain.dataset.page === S.page + '|' + (S.profile || '') ? oldMain.scrollTop : 0;
    const active = document.activeElement;
    const key = fieldKey(active);
    const kept = key ? { key, value: active.value, a: active.selectionStart, b: active.selectionEnd } : null;
    $app.innerHTML = html;
    const main = document.querySelector('.main');
    if (main) { main.dataset.page = S.page + '|' + (S.profile || ''); main.scrollTop = keepScroll; }
    fitThumbs();
    if (kept) {
      const el = findField(kept.key);
      if (el) { el.value = kept.value; el.focus(); try { el.setSelectionRange(kept.a, kept.b); } catch { /* number fields have no selection */ } }
    }
  }
  window.addEventListener('resize', fitThumbs);

  // ---------- events ----------
  let logFor = null;
  function closeModal() { $modal.innerHTML = ''; logFor = null; }
  function showLog(id) {
    logFor = id;
    mm.getLog(id).then((t) => {
      if (logFor !== id) return;
      const name = id === 'app' ? 'MIKA Mods' : (mod(id) || {}).name;
      $modal.innerHTML = `<div class="modal-back" data-act="closeModal"><div class="modal" role="dialog" aria-modal="true" aria-label="Log"><b>${esc(name)} log</b><pre id="logtext" tabindex="0">${esc(t)}</pre><div class="mbtns" style="margin-top:0"><button class="btn small" data-act="copyLog">Copy</button><button class="btn small" data-act="log" data-id="${esc(id)}">Refresh</button><button class="btn small primary" data-act="closeModal">Close</button></div></div></div>`;
      const pre = document.getElementById('logtext'); if (pre) pre.scrollTop = pre.scrollHeight;
    });
  }
  // One in-app question box for everything that needs a yes/no (instead of grey system pop-ups).
  let pendingConfirm = null;
  function ask(title, text, okLabel, danger) {
    return new Promise((resolve) => {
      if (pendingConfirm) pendingConfirm(false);
      logFor = null;
      pendingConfirm = (v) => { pendingConfirm = null; $modal.innerHTML = ''; resolve(v); };
      $modal.innerHTML = `<div class="modal-back" data-act="askNo"><div class="modal small" role="dialog" aria-modal="true" aria-label="${esc(title)}"><b>${esc(title)}</b><p class="hint">${esc(text)}</p><div class="mbtns"><button class="btn small" data-act="askNo">Cancel</button><button class="btn small ${danger ? 'danger' : 'primary'}" data-act="askYes" id="askyes">${esc(okLabel)}</button></div></div></div>`;
      const b = document.getElementById('askyes'); if (b) b.focus();
    });
  }
  async function setHotkey(modId, key, accel) {
    const owner = accel ? hotkeyOwner(accel, modId, key) : null;
    S.rec = null;
    await mm.setSetting(modId, key, accel);
    await load();
    if (owner) toast(`${prettyAccel(accel)} is already used by ${owner}. Only one of them will work.`);
  }

  const friendly = (msg) => {
    const m = String(msg || 'unknown error');
    if (/ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ERR_NETWORK|ENOTFOUND|ETIMEDOUT|ERR_CONNECTION/i.test(m)) return 'no internet connection.';
    if (/\b404\b/.test(m)) return 'the updates repository was not found. Check it in General settings.';
    if (/\b40[13]\b/.test(m)) return 'GitHub refused access. Check the access token in General settings.';
    return m.length > 140 ? m.slice(0, 140) + '…' : m;
  };
  async function updateAllMods() {
    if (S.busy.__all) return;
    S.busy.__all = true; render();
    const r = await mm.updateAll();
    S.busy.__all = false; await load();
    if (!r.ok) return toast('Update failed: ' + friendly(r.error));
    const bad = r.failed || [];
    if (bad.length) return toast(`${r.result.length} updated, ${bad.length} failed (${bad.map((f) => (mod(f.id) || {}).name || f.id).join(', ')}). Open the mod's log for details.`);
    toast(r.result.length === 1 ? 'Mod updated.' : `${r.result.length} mods updated.`);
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
      case 'toggleSort': S.sortMenu = !S.sortMenu; S.menu = false; return render();
      case 'sort': S.sortMenu = false; S.general = await mm.setGeneral('librarySort', el.dataset.v); return render();
      case 'goGoogle': S.page = 'general'; render(); setTimeout(() => { const el = document.getElementById('google'); if (el) el.scrollIntoView({ behavior: 'smooth' }); }, 50); return;
      case 'gSignIn': { toast('Finish signing in in your browser…'); const r = await mm.googleSignIn(); if (r.ok) { S.gp = r.result; toast('Signed in as ' + r.result.name); render(); if (!r.result.folder) openDrive(); return; } else toast(r.error); return render(); }
      case 'gSignOut': { const r = await mm.googleSignOut(); S.gp = r.result || { signedIn: false }; toast('Signed out.'); return render(); }
      case 'gSync': S.gp = await mm.googleSetSync(!S.gp.sync); return render();
      case 'gUpload': { const r = await mm.googleUpload(); S.gp = await mm.googleProfile(); toast(r.ok ? 'Backed up to Google Drive.' : r.error); return render(); }
      case 'gRestore': { if (!(await ask('Restore from Google Drive?', 'Your mods and settings on this PC are replaced by the copy in Google Drive.', 'Restore'))) return; const r = await mm.googleRestore(); toast(r.ok ? `Restored ${r.result.mods} mod(s).` : r.error); await load(); return; }
      case 'updateOne': { const name = (mod(id) || {}).name || 'Mod'; S.busy['upd-' + id] = true; render(); const r = await mm.updateMod(id); S.busy['upd-' + id] = false; await load(); toast(r.ok ? `${name} updated to ${r.result.version}.` : 'Update failed: ' + friendly(r.error)); return; }
      case 'recHotkey': S.rec = { mod: el.dataset.mod, key: el.dataset.key }; return render();
      case 'clearHotkey': return setHotkey(el.dataset.mod, el.dataset.key, '');
      case 'resetSettings': { const m = mod(id); if (!m || !(await ask(`Reset ${m.name} settings?`, 'Every setting of this mod goes back to its default.', 'Reset'))) return; await mm.resetSettings(id); await load(); toast('Settings reset.'); return; }
      case 'askYes': if (pendingConfirm) pendingConfirm(true); return;
      case 'askNo': if (pendingConfirm && (e.target === el)) pendingConfirm(false); return;
      case 'copyLog': { const pre = document.getElementById('logtext'); try { await navigator.clipboard.writeText(pre ? pre.textContent : ''); toast('Log copied.'); } catch { toast("Couldn't copy the log"); } return; }
      case 'dismissRecovered': S.hideRecovered = true; return render();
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
      case 'deleteLocal': { if (!(await ask('Delete this mod?', 'It is removed from this PC. A copy you published to the Library is not affected.', 'Delete', true))) return; const r = await mm.deleteLocal(id); if (!r.ok) toast(r.error); else { S.page = 'library'; await load(); } return; }
      case 'pickBackup': { const p = await mm.pickFolder(); if (p) { S.general = await mm.setGeneral('backupDir', p); toast('Backup folder set.'); render(); } return; }
      case 'backupNow': { const r = await mm.backupNow(); toast(r.ok ? 'Backed up.' : r.error); return; }
      case 'restoreBackup': { if (!(await ask('Restore from the backup folder?', 'Your mods and settings on this PC are replaced by the backup.', 'Restore'))) return; const r = await mm.restoreBackup(); toast(r.ok ? `Restored ${r.result.mods} mod(s).` : r.error); await load(); return; }
      case 'install': return act(id, () => mm.install(id));
      case 'enable': return act(id, () => mm.enable(id));
      case 'disable': return act(id, () => mm.disable(id));
      case 'restart': return act(id, () => mm.restart(id));
      case 'remove': { const m = mod(id); if (!m || !(await ask(`Remove ${m.name}?`, 'The mod stops and leaves My mods. Its settings are kept, so you can install it again from the Library any time.', 'Remove', true))) return; return act(id, () => mm.remove(id)); }
      case 'log': return showLog(id);
      case 'closeModal': if (e.target === el || el.classList.contains('btn')) closeModal(); return;
      case 'pauseAll': await mm.pauseAll(); return load();
      case 'resumeAll': S.info.safeModeNotice = false; await mm.resumeAll(); return load();
      case 'dismissSafe': S.info.safeModeNotice = false; return render();
      case 'installApp': return mm.installAppUpdate();
      case 'quickUpdate': {
        const st = updateState();
        if (st.k === 'ready') return mm.installAppUpdate();
        if (st.k === 'mods') return updateAllMods();
        if (st.k === 'busy' || st.k === 'spin') return;
        S.busy.__check = true; render();
        const t0 = Date.now();
        const [ar, r] = await Promise.all([mm.checkAppUpdate().catch(() => null), mm.checkUpdates().catch((e) => ({ ok: false, error: String(e) }))]);
        const wait = 800 - (Date.now() - t0); if (wait > 0) await new Promise((res) => setTimeout(res, wait));
        S.busy.__check = false; await load();
        const as = ar && ar.state;
        if (realUpdates().length || as === 'downloading' || as === 'ready' || as === 'available') { render(); return; }
        if (r && !r.ok) { toast("Couldn't check for mod updates: " + friendly(r.error)); return; }
        if (as === 'error') { toast("Couldn't check for an app update: " + friendly(ar.message)); return; }
        toast("You're up to date");
        return;
      }
      case 'updateAll': return updateAllMods();
      case 'export': { const ok = await mm.exportSettings(); if (ok) toast('Settings exported.'); return; }
      case 'import': { const r = await mm.importSettings(); if (!r) return; if (r.ok) { toast('Settings imported.'); load(); } else toast(r.error); return; }
      case 'openFolder': return mm.openModsFolder();
    }
  });
  document.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.card')) { e.preventDefault(); e.target.click(); return; }
    if (e.key !== 'Escape' || S.rec || S.add) return;
    if (pendingConfirm) return pendingConfirm(false);
    if ($modal.innerHTML) return closeModal();
    if (S.menu || S.sortMenu) { S.menu = false; S.sortMenu = false; render(); }
  });
  // Recording a hotkey: the next key combination becomes the hotkey.
  window.addEventListener('keydown', (e) => {
    if (!S.rec) return;
    e.preventDefault(); e.stopPropagation();
    if (e.key === 'Escape') { S.rec = null; return render(); }
    const accel = accelFromEvent(e);
    if (accel) setHotkey(S.rec.mod, S.rec.key, accel);
  }, true);
  document.addEventListener('mousedown', (e) => { if (S.rec && !e.target.closest('.hkbtn')) { S.rec = null; render(); } });

  document.addEventListener('input', (e) => { if (e.target.id === 'q') { S.query = e.target.value; render(); } });
  document.addEventListener('change', async (e) => {
    const t = e.target;
    if (t.dataset.set === 'number') { await mm.setSetting(t.dataset.mod, t.dataset.key, t.value === '' ? NaN : Number(t.value)); await load(); const m = mod(t.dataset.mod); const el = findField(`set|${t.dataset.mod}|${t.dataset.key}`); if (m && el) el.value = m.values[t.dataset.key]; return; }
    if (t.dataset.set === 'text') { await mm.setSetting(t.dataset.mod, t.dataset.key, t.value); return load(); }
    if (t.dataset.gen && t.dataset.kind === 'text') {
      const v = t.value.trim();
      if (t.dataset.gen === 'updateRepo' && !/^[\w.-]+\/[\w.-]+$/.test(v)) { toast('The repository must look like owner/name.'); t.value = S.general.updateRepo || ''; return; }
      S.general = await mm.setGeneral(t.dataset.gen, v); return;
    }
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
  mm.on('toast', (msg) => toast(String(msg)));
  matchMedia('(prefers-color-scheme: light)').addEventListener('change', applyTheme);
  mm.googleProfile().then((p) => { S.gp = p; render(); }).catch(() => {});
  load();
})();
