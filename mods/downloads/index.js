"use strict";
const path = require('path');
const fs = require('fs');
const CATS = {"Images": ["jpg", "jpeg", "png", "gif", "webp", "bmp", "svg", "heic", "tiff", "ico"], "Videos": ["mp4", "mkv", "mov", "avi", "wmv", "webm"], "Audio": ["mp3", "wav", "flac", "m4a", "aac", "ogg"], "Documents": ["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "csv", "rtf", "odt", "md"], "Archives": ["zip", "rar", "7z", "tar", "gz", "iso"], "Installers": ["exe", "msi", "msix", "appx"], "Design": ["psd", "ai", "fig", "sketch", "xd", "dwg", "stl", "obj", "blend"], "Code": ["js", "ts", "json", "html", "css", "py", "ps1", "bat", "sh"]};
const TEMP = /\.(crdownload|part|tmp|download|partial|opdownload)$/i;
let S = null;

function uniq(dir, name) {
  const ext = path.extname(name), base = path.basename(name, ext);
  let p = path.join(dir, name), n = 1;
  while (fs.existsSync(p)) p = path.join(dir, `${base} (${n++})${ext}`);
  return p;
}

exports.start = async (api, settings) => {
  const folder = settings.folder || api.electron.app.getPath('downloads');
  const delay = (Number(settings.delaySec) || 8) * 1000;
  const st = { api, seen: {}, failed: {} };
  S = st;
  const lookup = {};
  for (const [cat, exts] of Object.entries(CATS)) for (const e of exts) lookup[e] = cat;
  const sweep = () => {
    let list = [];
    try { list = fs.readdirSync(folder, { withFileTypes: true }); } catch (e) { return; }
    for (const e of list) {
      if (!e.isFile() || TEMP.test(e.name) || e.name.startsWith('.') || /^desktop\.ini$/i.test(e.name)) continue;
      const p = path.join(folder, e.name);
      let s; try { s = fs.statSync(p); } catch (x) { continue; }
      const prev = st.seen[p];
      st.seen[p] = s.size + ':' + s.mtimeMs;
      if (prev !== st.seen[p] || Date.now() - s.mtimeMs < delay) continue; // still changing
      const cat = lookup[path.extname(e.name).slice(1).toLowerCase()] || (settings.other ? 'Other' : null);
      if (!cat) continue;
      try {
        const dir = path.join(folder, cat); fs.mkdirSync(dir, { recursive: true });
        const to = uniq(dir, e.name); fs.renameSync(p, to);
        delete st.seen[p]; delete st.failed[p]; api.log(`Moved ${e.name} to ${cat}`);
      } catch (x) {
        // A file that is open in another app cannot be moved yet. Say so once, then keep trying quietly.
        if (!st.failed[p]) { st.failed[p] = true; api.log(`${e.name} is in use, it will be moved when it is free (${x.code || x.message})`); }
      }
    }
  };
  if (!fs.existsSync(folder)) (api.warn || api.log)('Folder not found: ' + folder);
  sweep(); st.timer = setInterval(sweep, 4000);
  api.log('Watching ' + folder);
  return st;
};

exports.stop = async () => { if (S) { clearInterval(S.timer); S = null; } };
