// Animated thumbnails: pure CSS/SVG, no GIF files. One distinct scene per mod.
(() => {
  const box = (l, t, w, h, bg, x = '') => `<div style="position:absolute;left:${l}px;top:${t}px;width:${w}px;height:${h}px;background:${bg};${x}"></div>`;
  const line = (l, t, w, bg = '#2a2e37', x = '') => box(l, t, w, 6, bg, `border-radius:3px;${x}`);
  const txt = (l, t, s, c, size = 11, x = '') => `<div style="position:absolute;left:${l}px;top:${t}px;font:600 ${size}px 'Segoe UI',sans-serif;color:${c};white-space:nowrap;${x}">${s}</div>`;
  const key = (l, t, s, c) => `<div style="position:absolute;left:${l}px;top:${t}px;font:600 9px 'Segoe UI',sans-serif;color:${c};border:1px solid ${c};border-radius:4px;padding:2px 5px;opacity:.85">${s}</div>`;
  const appWin = (l = 16, t = 14, w = 208, h = 100) => box(l, t, w, h, '#1d2027', 'border-radius:6px');

  const T = {};

  T.taskbar = appWin() + line(28, 30, 90, '#3a3f49') + line(28, 46, 140) + line(28, 62, 110)
    + box(176, 138, 50, 5, '#00aaff', 'border-radius:3px;animation:blink 1.6s infinite')
    + `<div style="position:absolute;left:0;bottom:0;width:240px;height:24px;background:#262a33;border-top:1px solid #343944;animation:slideUp 4s infinite">`
    + box(92, 6, 12, 12, '#00aaff', 'border-radius:3px') + box(112, 6, 12, 12, '#3a3f49', 'border-radius:3px') + box(132, 6, 12, 12, '#3a3f49', 'border-radius:3px') + `</div>`;

  T.capture = box(0, 0, 240, 150, '#161a21') + appWin(14, 14, 130, 100) + appWin(152, 14, 74, 100)
    + line(26, 28, 70, '#3a3f49') + line(26, 44, 100) + line(26, 60, 84) + box(26, 78, 100, 26, '#262b35', 'border-radius:4px')
    + `<div style="position:absolute;left:20px;top:22px;--w:120px;--h:90px;border:2px solid #ff5d8f;background:rgba(255,93,143,.14);border-radius:3px;box-shadow:0 0 14px rgba(255,93,143,.5);animation:selBox 4s infinite"></div>`
    + box(0, 0, 240, 150, '#fff', 'opacity:0;animation:flash 4s infinite')
    + `<div style="position:absolute;right:10px;bottom:10px;padding:4px 9px;border-radius:12px;background:#ff5d8f;color:#1a0a10;font:700 10px 'Segoe UI',sans-serif;animation:fadeIn 4s infinite">Saved</div>`
    + `<div style="position:absolute;right:14px;top:14px;width:26px;height:26px;border-radius:50%;border:2px solid #ff5d8f;box-sizing:border-box"></div>${box(22, 22, 0, 0, 'transparent')}`
    + `<div style="position:absolute;right:21px;top:21px;width:12px;height:12px;border-radius:50%;background:#ff5d8f;opacity:.7"></div>`;

  T.expander = appWin(16, 16, 208, 118) + box(16, 16, 208, 20, '#232731', 'border-radius:6px 6px 0 0') + line(26, 23, 60, '#3a3f49')
    + line(28, 48, 120, '#2e333d')
    + txt(28, 62, ';rfq', '#3ddc97', 14, "font-family:Consolas,monospace;animation:fadeSwap 4.5s infinite")
    + `<div style="position:absolute;left:62px;top:63px;width:2px;height:14px;background:#3ddc97;animation:cursorBlink .9s infinite,fadeSwap 4.5s infinite"></div>`
    + `<div style="position:absolute;left:28px;top:62px;animation:fadeIn 4.5s infinite">`
    + txt(0, 0, 'Hello, please quote', '#e8eaee', 10.5) + txt(0, 15, '500 pcs, MOQ and lead', '#aab0bb', 10.5) + txt(0, 30, 'time. Thank you.', '#aab0bb', 10.5) + `</div>`
    + key(172, 112, 'SPACE', '#3ddc97');

  T.launcher = box(0, 0, 240, 150, '#14171d') + box(24, 22, 142, 32, '#1f232c', 'border-radius:16px;border:1.5px solid #a78bfa;box-shadow:0 0 18px rgba(167,139,250,.35)')
    + `<div style="position:absolute;left:40px;top:32px;width:12px;height:12px;border:2px solid #a78bfa;border-radius:50%;box-sizing:border-box"></div>`
    + `<div style="position:absolute;left:62px;top:35px;height:6px;--w:60px;border-radius:3px;background:#e8eaee;animation:typeW 4s infinite"></div>`
    + key(174, 31, 'ALT+SP', '#a78bfa')
    + `<div style="position:absolute;left:24px;top:64px;width:192px;animation:fadeIn 4s infinite">`
    + box(0, 0, 192, 22, 'rgba(167,139,250,.2)', 'border-radius:8px;animation:hiMove 4s infinite;transform-origin:0 0;height:22px')
    + [0, 26, 52].map((y, i) => box(8, y + 8, 6, 6, ['#a78bfa', '#00aaff', '#3ddc97'][i], 'border-radius:2px') + line(24, y + 8, [90, 120, 70][i], '#3a3f49')).join('') + `</div>`;

  T.clipboard = box(0, 0, 240, 150, '#14171d')
    + box(18, 18, 100, 112, '#1d2027', 'border-radius:8px;border:1px solid #2a2e37') + line(28, 30, 70, '#3a3f49') + line(28, 44, 80) + line(28, 58, 56)
    + `<div style="position:absolute;left:104px;top:26px;width:122px;height:106px;border-radius:10px;background:#20242d;border:1px solid #ffb84d;box-shadow:0 10px 24px rgba(0,0,0,.5);animation:pop 4s infinite">`
    + box(8, 8, 106, 14, '#14171d', 'border-radius:7px') + box(8, 28, 106, 22, 'rgba(255,184,77,.24)', 'border-radius:6px;animation:hiMove 4s infinite;transform:none')
    + [0, 1, 2].map((i) => line(16, 35 + i * 26, [70, 86, 56][i], i === 1 ? '#ffb84d' : '#454b57')).join('') + `</div>`
    + key(24, 124, 'ALT+V', '#ffb84d');

  T.currency = box(0, 0, 240, 150, '#14171d') + box(20, 18, 200, 36, '#1f232c', 'border-radius:10px;border:1px solid #e9c46a')
    + txt(32, 26, '250', '#e8eaee', 18) + txt(76, 31, 'USD', '#e9c46a', 12)
    + [['₪', '912.50', 'ILS'], ['¥', '1,790.00', 'CNY'], ['€', '231.40', 'EUR']].map((r, i) =>
      `<div style="position:absolute;left:20px;top:${64 + i * 28}px;width:200px;height:22px;border-radius:7px;background:#1b1f27;opacity:0;animation:fadeIn 4s infinite;animation-delay:${i * .15}s">`
      + txt(10, 3, r[0], '#e9c46a', 13) + txt(34, 4, r[1], '#e8eaee', 12) + txt(160, 5, r[2], '#8b919c', 10) + `</div>`).join('');

  T.focus = box(0, 0, 240, 150, '#12151a')
    + `<svg style="position:absolute;left:70px;top:14px" width="100" height="100" viewBox="0 0 100 100"><circle cx="50" cy="50" r="28" fill="none" stroke="#262a33" stroke-width="7"/>`
    + `<circle cx="50" cy="50" r="28" fill="none" stroke="#ff7a59" stroke-width="7" stroke-linecap="round" stroke-dasharray="176" stroke-dashoffset="176" transform="rotate(-90 50 50)" style="animation:ring 5s linear infinite"/></svg>`
    + txt(92, 53, '25:00', '#e8eaee', 15) + txt(96, 118, 'FOCUS', '#ff7a59', 10, 'letter-spacing:.18em')
    + box(0, 140, 240, 10, '#1b1f27', 'opacity:.9') + txt(8, 134, '', '#fff') + `<div style="position:absolute;right:8px;top:8px;width:7px;height:7px;border-radius:50%;background:#ff7a59;animation:blink 1.2s infinite"></div>`;

  T.downloads = box(0, 0, 240, 150, '#14171d')
    + [['#4dd4ff', 22, 'DOCS'], ['#ffb84d', 90, 'IMAGES'], ['#a78bfa', 158, 'SETUP']].map((f) =>
      box(f[1], 92, 60, 40, '#1d2027', `border-radius:6px;border:1px solid ${f[0]}`) + box(f[1], 86, 26, 8, f[0], 'border-radius:4px 4px 0 0;opacity:.9') + txt(f[1] + 8, 107, f[2], f[0], 9.5)).join('')
    + [['#4dd4ff', 36, 0], ['#ffb84d', 104, 1.2], ['#a78bfa', 172, 2.2]].map((f) =>
      `<div style="position:absolute;left:${f[1]}px;top:18px;width:26px;height:32px;border-radius:4px;background:${f[0]};--y:46px;opacity:0;animation:fall 4.5s infinite,fallOut 4.5s infinite;animation-delay:${f[2]}s"><div style="margin:8px 5px;height:3px;background:rgba(0,0,0,.35)"></div><div style="margin:5px;height:3px;background:rgba(0,0,0,.25)"></div></div>`).join('');

  T.shutdown = box(0, 0, 240, 150, '#14171d')
    + `<svg style="position:absolute;left:70px;top:14px" width="100" height="100" viewBox="0 0 100 100"><circle cx="50" cy="50" r="34" fill="none" stroke="#2a2f38" stroke-width="7"/><circle cx="50" cy="50" r="34" fill="none" stroke="#ff5c5c" stroke-width="7" stroke-linecap="round" stroke-dasharray="214" stroke-dashoffset="214" transform="rotate(-90 50 50)" style="animation:ring 5s linear infinite"/><path d="M50 32v18" stroke="#e8eaee" stroke-width="6" stroke-linecap="round"/><path d="M39 40a16 16 0 1 0 22 0" fill="none" stroke="#e8eaee" stroke-width="6" stroke-linecap="round"/></svg>`
    + txt(84, 128, '02:00:00', '#ff8a8a', 12) + `<div style="position:absolute;right:8px;top:8px;font:700 9px sans-serif;color:#8b919c;border:1px solid #2f343d;border-radius:5px;padding:2px 6px">CTRL+ALT+P</div>`;

  T.notes = box(0, 0, 240, 150, '#161a21') + appWin(14, 14, 212, 118) + line(26, 28, 100, '#3a3f49') + line(26, 44, 150) + line(26, 60, 120)
    + `<div style="position:absolute;left:70px;top:44px;width:140px;height:90px;border-radius:8px;background:#ffd166;box-shadow:0 12px 26px rgba(0,0,0,.55);animation:cardIn 4.5s infinite">`
    + box(0, 0, 140, 16, 'rgba(0,0,0,.12)', 'border-radius:8px 8px 0 0')
    + `<div style="position:absolute;left:12px;top:28px;height:5px;--w:100px;border-radius:3px;background:#5a4210;animation:typeW 4.5s infinite"></div>`
    + `<div style="position:absolute;left:12px;top:44px;height:5px;--w:60px;border-radius:3px;background:#7a5a18;animation:typeW 4.5s infinite;animation-delay:.3s"></div>`
    + `<div style="position:absolute;left:12px;top:60px;height:5px;--w:84px;border-radius:3px;background:#7a5a18;animation:typeW 4.5s infinite;animation-delay:.6s"></div></div>`;

  T.layouts = box(0, 0, 240, 150, '#12151a')
    + box(10, 10, 110, 130, 'rgba(124,156,255,.16)', 'border-radius:6px;border:1.5px dashed #7c9cff;animation:snapZone 4.5s infinite')
    + box(126, 10, 104, 62, '#1b1f27', 'border-radius:6px;border:1px dashed #333945') + box(126, 78, 104, 62, '#1b1f27', 'border-radius:6px;border:1px dashed #333945')
    + `<div style="position:absolute;border-radius:6px;background:#7c9cff;box-shadow:0 8px 20px rgba(0,0,0,.5);animation:dragSnap 4.5s infinite">${box(6, 6, 30, 5, 'rgba(0,0,0,.35)', 'border-radius:3px')}</div>`
    + key(150, 122, 'SHIFT+DRAG', '#7c9cff');

  const bars = [0, .15, .3, .1, .25, .05, .2].map((d, i) => box(78 + i * 12, 100, 6, 26, '#ff5d5d', `border-radius:3px;transform-origin:50% 100%;animation:bar .9s ease-in-out infinite;animation-delay:${d}s;top:${98 - 0}px`)).join('');
  T.mute = box(0, 0, 240, 150, '#14171d')
    + `<svg style="position:absolute;left:92px;top:14px" width="56" height="70" viewBox="0 0 56 70"><rect x="18" y="4" width="20" height="36" rx="10" fill="#e8eaee"/><path d="M8 32a20 20 0 0 0 40 0M28 52v10M18 64h20" stroke="#e8eaee" stroke-width="4" fill="none" stroke-linecap="round"/></svg>`
    + `<div style="position:absolute;left:84px;top:6px;width:72px;height:80px;opacity:0;animation:muteOn 4s infinite"><svg width="72" height="80" viewBox="0 0 72 80"><circle cx="36" cy="40" r="34" fill="rgba(255,93,93,.22)"/><path d="M14 66L58 14" stroke="#ff5d5d" stroke-width="6" stroke-linecap="round"/></svg></div>`
    + `<div style="animation:unmuteOn 4s infinite">${[0, .15, .3, .1, .25, .05, .2].map((d, i) => box(78 + i * 12, 100, 6, 28, '#3ddc97', `border-radius:3px;transform-origin:50% 100%;animation:bar .9s ease-in-out infinite;animation-delay:${d}s`)).join('')}</div>`
    + txt(96, 132, 'MUTED', '#ff5d5d', 10, 'letter-spacing:.2em;opacity:0;animation:muteOn 4s infinite') + key(160, 8, 'CTRL+ALT+M', '#8b919c');

  T.pin = box(0, 0, 240, 150, '#12151a')
    + `<div style="position:absolute;left:14px;top:14px;width:150px;height:110px;border-radius:7px;background:#232731;border:1px solid #333945;box-shadow:0 6px 16px rgba(0,0,0,.4);animation:bobBig 4.5s infinite">${box(10, 12, 100, 6, '#454b57', 'border-radius:3px')}${box(10, 30, 120, 6, '#3a3f49', 'border-radius:3px')}${box(10, 46, 80, 6, '#3a3f49', 'border-radius:3px')}</div>`
    + `<div style="position:absolute;left:110px;top:56px;width:112px;height:76px;border-radius:7px;background:#1a2733;border:1.5px solid #00aaff;box-shadow:0 10px 24px rgba(0,170,255,.3)">`
    + box(10, 12, 60, 6, '#00aaff', 'border-radius:3px') + box(10, 28, 80, 5, '#34506a', 'border-radius:3px') + box(10, 42, 54, 5, '#34506a', 'border-radius:3px')
    + `<svg style="position:absolute;right:-8px;top:-10px;animation:tick 2s infinite" width="22" height="22" viewBox="0 0 22 22"><circle cx="11" cy="11" r="10" fill="#00aaff"/><path d="M8 6h6l-1 5 2 2H7l2-2z M11 13v4" stroke="#04121a" stroke-width="1.6" fill="none" stroke-linejoin="round" stroke-linecap="round"/></svg></div>`;

  // Clipboard strip: a window above, a row of cards along the bottom, the lit card moving along.
  T.clipstrip = box(0, 0, 240, 150, '#161a21') + appWin(40, 10, 160, 62) + line(52, 24, 70, '#3a3f49') + line(52, 38, 110) + line(52, 52, 86)
    + box(8, 88, 224, 54, '#1d2027', 'border-radius:9px;border:1px solid #343944')
    + [0, 1, 2, 3, 4].map((i) => box(16 + i * 42, 98, 36, 34, i === 1 ? '#3a4656' : '#262a33', 'border-radius:6px' + (i === 3 ? ';background:linear-gradient(135deg,#2c5a7a,#3f7f6a)' : ''))).join('')
    + box(16, 98, 36, 34, 'transparent', 'border-radius:6px;border:2px solid #00aaff;animation:stripstep 4s steps(1) infinite')
    + key(176, 14, 'ALT+`', '#7fd0ff');

  window.THUMBS = T;
})();
