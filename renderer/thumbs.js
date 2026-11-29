// Generated from the approved design. Animated thumbnails (pure CSS, no GIF files).
window.THUMBS = {
  taskbar: `<div style="position:absolute;left:16px;top:14px;width:208px;height:100px;border-radius:6px;background:#1d2027"></div>
<div style="position:absolute;left:28px;top:30px;width:90px;height:6px;border-radius:3px;background:#3a3f49"></div>
<div style="position:absolute;left:28px;top:46px;width:140px;height:6px;border-radius:3px;background:#2a2e37"></div>
<div style="position:absolute;left:28px;top:62px;width:110px;height:6px;border-radius:3px;background:#2a2e37"></div>
<div style="position:absolute;right:14px;bottom:6px;width:40px;height:5px;border-radius:3px;background:#00aaff;animation:blink 1.6s infinite"></div>
<div style="position:absolute;left:0;bottom:0;width:240px;height:24px;background:#262a33;border-top:1px solid #343944;animation:slideUp 4s infinite">
<div style="position:absolute;left:92px;top:6px;width:12px;height:12px;border-radius:3px;background:#00aaff"></div>
<div style="position:absolute;left:112px;top:6px;width:12px;height:12px;border-radius:3px;background:#3a3f49"></div>
<div style="position:absolute;left:132px;top:6px;width:12px;height:12px;border-radius:3px;background:#3a3f49"></div>
</div>`,
  capture: `<div style="position:absolute;left:16px;top:14px;width:130px;height:100px;border-radius:6px;background:#1d2027"></div>
<div style="position:absolute;left:154px;top:14px;width:62px;height:100px;border-radius:6px;background:#1d2027"></div>
<div style="position:absolute;left:28px;top:28px;width:70px;height:6px;border-radius:3px;background:#3a3f49"></div>
<div style="position:absolute;left:28px;top:44px;width:100px;height:30px;border-radius:4px;background:#262a33"></div>
<div style="position:absolute;left:16px;top:14px;width:130px;height:100px;box-sizing:border-box;border:2px solid #00aaff;border-radius:6px;background:rgba(0,170,255,0.15);animation:pop 4s infinite"></div>
<div style="position:absolute;left:16px;top:14px;width:130px;height:100px;border-radius:6px;background:#ffffff;animation:flash 4s infinite"></div>
<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="#ffffff" stroke="#0b0c0f" stroke-width="1.5" style="position:absolute;left:60px;top:70px;--x:18px;--y:-14px;animation:roam 4s infinite"><path d="M5 3l14 8-6 2-3 6z"/></svg>
<div style="position:absolute;right:8px;top:94px;width:28px;height:28px;border-radius:50%;box-sizing:border-box;border:2px solid #00aaff;background:#1b1e25;box-shadow:0 0 12px rgba(0,170,255,0.5)"></div>`,
  expander: `<div style="position:absolute;left:20px;top:14px;width:200px;height:122px;border-radius:8px;background:#1d2027"></div>
<div style="position:absolute;left:34px;top:28px;width:60px;height:5px;border-radius:3px;background:#3a3f49"></div>
<div style="position:absolute;left:34px;top:46px;height:18px;padding:0 8px;border-radius:5px;background:rgba(0,170,255,0.18);color:#00aaff;font:600 11px/18px 'Segoe UI',system-ui,sans-serif;animation:blink 2s infinite">;rfq</div>
<div style="position:absolute;left:34px;top:76px;width:150px;height:5px"><div style="height:5px;border-radius:3px;background:#5a606c;animation:grow 4s infinite"></div></div>
<div style="position:absolute;left:34px;top:88px;width:170px;height:5px"><div style="height:5px;border-radius:3px;background:#4a505c;animation:grow 4s .15s infinite"></div></div>
<div style="position:absolute;left:34px;top:100px;width:140px;height:5px"><div style="height:5px;border-radius:3px;background:#4a505c;animation:grow 4s .3s infinite"></div></div>
<div style="position:absolute;left:34px;top:112px;width:90px;height:5px"><div style="height:5px;border-radius:3px;background:#4a505c;animation:grow 4s .45s infinite"></div></div>`,
  launcher: `<div style="position:absolute;left:30px;top:20px;width:180px;height:32px;border-radius:10px;background:#232731;border:1px solid #343944;box-sizing:border-box;animation:pop 4s infinite">
<div style="position:absolute;left:10px;top:9px;width:9px;height:9px;border-radius:50%;box-sizing:border-box;border:2px solid #00aaff"></div>
<div style="position:absolute;left:28px;top:13px;width:110px;height:5px"><div style="height:5px;border-radius:3px;background:#5a606c;animation:grow 4s infinite"></div></div>
</div>
<div style="position:absolute;left:30px;top:62px;width:180px;height:22px;border-radius:7px;background:rgba(0,170,255,0.16);animation:pop 4s .3s infinite"></div>
<div style="position:absolute;left:30px;top:90px;width:180px;height:22px;border-radius:7px;background:#1d2027;animation:pop 4s .45s infinite"></div>
<div style="position:absolute;left:30px;top:118px;width:180px;height:22px;border-radius:7px;background:#1d2027;animation:pop 4s .6s infinite"></div>`,
  clipboard: `<div style="position:absolute;left:30px;top:16px;width:180px;height:32px;border-radius:8px;background:#1d2027;border:1px solid #00aaff;box-sizing:border-box;animation:pop 4s infinite"><div style="position:absolute;left:12px;top:13px;width:90px;height:5px;border-radius:3px;background:#5a606c"></div><div style="position:absolute;right:10px;top:10px;width:10px;height:10px;border-radius:50%;background:#00aaff"></div></div>
<div style="position:absolute;left:30px;top:56px;width:180px;height:32px;border-radius:8px;background:#1d2027;border:1px solid #2a2e37;box-sizing:border-box;animation:pop 4s .25s infinite"><div style="position:absolute;left:12px;top:13px;width:120px;height:5px;border-radius:3px;background:#3a3f49"></div></div>
<div style="position:absolute;left:30px;top:96px;width:180px;height:32px;border-radius:8px;background:#1d2027;border:1px solid #2a2e37;box-sizing:border-box;animation:pop 4s .5s infinite"><div style="position:absolute;left:12px;top:13px;width:70px;height:5px;border-radius:3px;background:#3a3f49"></div></div>`,
  currency: `<div style="position:absolute;left:24px;top:14px;width:192px;height:122px;border-radius:10px;background:#1d2027"></div>
<div style="position:absolute;left:42px;top:30px;font:600 12px/14px 'Segoe UI',system-ui,sans-serif;color:#aab0bb">USD</div>
<div style="position:absolute;left:96px;top:34px;width:100px;height:7px"><div style="height:7px;border-radius:4px;background:#00aaff;animation:grow 4s infinite"></div></div>
<div style="position:absolute;left:42px;top:64px;font:600 12px/14px 'Segoe UI',system-ui,sans-serif;color:#aab0bb">ILS</div>
<div style="position:absolute;left:96px;top:68px;width:100px;height:7px"><div style="height:7px;border-radius:4px;background:#5a606c;animation:grow 4s .2s infinite"></div></div>
<div style="position:absolute;left:42px;top:98px;font:600 12px/14px 'Segoe UI',system-ui,sans-serif;color:#aab0bb">CNY</div>
<div style="position:absolute;left:96px;top:102px;width:100px;height:7px"><div style="height:7px;border-radius:4px;background:#5a606c;animation:grow 4s .4s infinite"></div></div>`,
  focus: `<div style="position:absolute;left:85px;top:20px;width:70px;height:70px;border-radius:50%;box-sizing:border-box;border:4px solid #2a2e37"></div>
<div style="position:absolute;left:85px;top:20px;width:70px;height:70px;border-radius:50%;box-sizing:border-box;border:4px solid transparent;border-top-color:#00aaff;animation:spin 4s linear infinite"></div>
<div style="position:absolute;left:85px;top:47px;width:70px;text-align:center;font:600 16px/16px 'Segoe UI',system-ui,sans-serif;color:#e8eaee">25:00</div>
<div style="position:absolute;left:44px;top:106px;width:72px;height:16px;border-radius:8px;background:#232731"><div style="position:absolute;left:8px;top:5px;width:6px;height:6px;border-radius:50%;background:#00aaff"></div><div style="position:absolute;left:20px;top:6px;width:40px;height:4px;border-radius:2px;background:#3a3f49"></div></div>
<div style="position:absolute;left:124px;top:106px;width:72px;height:16px;border-radius:8px;background:#232731"><div style="position:absolute;left:8px;top:5px;width:6px;height:6px;border-radius:50%;background:#00aaff"></div><div style="position:absolute;left:20px;top:6px;width:40px;height:4px;border-radius:2px;background:#3a3f49"></div></div>`,
  downloads: `<div style="position:absolute;left:158px;top:20px;width:60px;height:28px;border-radius:6px;background:#1d2027;border:1px solid #2a2e37;box-sizing:border-box"><div style="margin:10px 0 0 8px;width:28px;height:4px;border-radius:2px;background:#3a3f49"></div></div>
<div style="position:absolute;left:158px;top:60px;width:60px;height:28px;border-radius:6px;background:#1d2027;border:1px solid #00aaff;box-sizing:border-box"><div style="margin:10px 0 0 8px;width:28px;height:4px;border-radius:2px;background:#3a3f49"></div></div>
<div style="position:absolute;left:158px;top:100px;width:60px;height:28px;border-radius:6px;background:#1d2027;border:1px solid #2a2e37;box-sizing:border-box"><div style="margin:10px 0 0 8px;width:28px;height:4px;border-radius:2px;background:#3a3f49"></div></div>
<div style="position:absolute;left:30px;top:24px;width:16px;height:20px;border-radius:3px;background:#4a505c;--x:122px;--y:0px;animation:drop 4s infinite"></div>
<div style="position:absolute;left:30px;top:50px;width:16px;height:20px;border-radius:3px;background:#00aaff;--x:122px;--y:4px;animation:drop 4s .2s infinite"></div>
<div style="position:absolute;left:30px;top:76px;width:16px;height:20px;border-radius:3px;background:#5a606c;--x:122px;--y:28px;animation:drop 4s .4s infinite"></div>
<div style="position:absolute;left:30px;top:102px;width:16px;height:20px;border-radius:3px;background:#3a3f49;--x:122px;--y:-38px;animation:drop 4s .6s infinite"></div>`,
  notes: `<div style="position:absolute;left:16px;top:14px;width:208px;height:122px;border-radius:6px;background:#1d2027"></div>
<div style="position:absolute;left:28px;top:28px;width:80px;height:6px;border-radius:3px;background:#3a3f49"></div>
<div style="position:absolute;left:28px;top:44px;width:60px;height:6px;border-radius:3px;background:#2a2e37"></div>
<div style="position:absolute;left:112px;top:30px;width:100px;height:84px;border-radius:6px;background:#e9c46a;box-shadow:0 8px 18px rgba(0,0,0,0.4);animation:pop 4s infinite"></div>
<div style="position:absolute;left:124px;top:46px;width:76px;height:5px"><div style="height:5px;border-radius:3px;background:#7a6a2f;animation:grow 4s .2s infinite"></div></div>
<div style="position:absolute;left:124px;top:60px;width:66px;height:5px"><div style="height:5px;border-radius:3px;background:#7a6a2f;animation:grow 4s .35s infinite"></div></div>
<div style="position:absolute;left:124px;top:74px;width:46px;height:5px"><div style="height:5px;border-radius:3px;background:#7a6a2f;animation:grow 4s .5s infinite"></div></div>`,
  layouts: `<div style="position:absolute;left:16px;top:14px;width:100px;height:122px;box-sizing:border-box;border:1.5px solid #00aaff;border-radius:6px;background:rgba(0,170,255,0.13);animation:pop 4s infinite"></div>
<div style="position:absolute;left:124px;top:14px;width:100px;height:58px;box-sizing:border-box;border:1.5px solid #00aaff;border-radius:6px;background:rgba(0,170,255,0.13);animation:pop 4s .2s infinite"></div>
<div style="position:absolute;left:124px;top:78px;width:100px;height:58px;box-sizing:border-box;border:1.5px solid #00aaff;border-radius:6px;background:rgba(0,170,255,0.13);animation:pop 4s .4s infinite"></div>`,
  mute: `<div style="position:absolute;left:90px;top:28px;width:60px;height:60px;border-radius:50%;box-sizing:border-box;border:2px solid #00aaff;animation:pulse 2s infinite"></div>
<div style="position:absolute;left:90px;top:28px;width:60px;height:60px;border-radius:50%;box-sizing:border-box;border:2px solid #00aaff;background:#1b1e25;display:flex;align-items:center;justify-content:center">
<svg aria-hidden="true" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#00aaff" stroke-width="2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3"/></svg>
</div>
<div style="position:absolute;left:118px;top:24px;width:3px;height:68px;border-radius:2px;background:#ff5d5d;transform:rotate(45deg);animation:blink 2s infinite"></div>
<div style="position:absolute;left:70px;top:108px;width:100px;height:6px;border-radius:3px;background:#2a2e37"></div>`,
  pin: `<div style="position:absolute;left:20px;top:20px;width:130px;height:90px;border-radius:6px;background:#1d2027;--x:70px;--y:20px;animation:roam 4s infinite"><div style="margin:14px 0 0 12px;width:60px;height:5px;border-radius:3px;background:#3a3f49"></div></div>
<div style="position:absolute;left:96px;top:44px;width:122px;height:86px;box-sizing:border-box;border:1.5px solid #00aaff;border-radius:6px;background:#262a33"><div style="margin:14px 0 0 12px;width:56px;height:5px;border-radius:3px;background:#5a606c"></div><div style="margin:10px 0 0 12px;width:80px;height:5px;border-radius:3px;background:#3a3f49"></div><div style="position:absolute;right:8px;top:8px;width:9px;height:9px;border-radius:50%;background:#00aaff;animation:blink 1.6s infinite"></div></div>`,
};
