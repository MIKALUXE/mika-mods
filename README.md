# MIKA Mods

Windows app that manages small productivity mods: library, per-mod settings, safe updates.

## Install (users)
Download `MIKA-Mods-Setup-x.y.z.exe` from the latest GitHub Release and run it.
Windows SmartScreen may warn because the installer is not code-signed: choose "More info", then "Run anyway".

## Run from source
```
npm install
npm start
```

## How updates work
- **App**: electron-updater checks GitHub Releases and installs new versions on restart.
- **Mods**: `registry.json` lists a sha256 for every file of every mod. The app downloads only the files that changed, one mod at a time. No reinstall needed.
  `registry.json` is rebuilt automatically when you push changes under `mods/` (workflow "Update mod registry").

## Ship a mod update
1. Edit files in `mods/<id>/` and raise `version` in its `mod.json`.
2. Commit and push to `main`. The registry updates itself.
3. Users see "Update available" in the app within a few hours (or press "Check for mod updates").

## Add a new mod
Create `mods/<id>/mod.json` plus its code. Two types:
- `"type": "script"`: a PowerShell script started with `-Config <settings.json>`; optional `"stopArgs"` run on stop for cleanup.
- `"type": "module"`: a Node file exporting `start(api, settings)` and `stop(handle)`; runs inside the app (Electron APIs via `api.electron`).

Settings rows in `mod.json` support `toggle`, `select`, `number`, `text`, `folder`, `snippets`.
Mods with `"status": "soon"` show as "Coming soon" in the library.

## Ship an app release
```
npm version patch
git push --follow-tags
```
The tag triggers the "Release app" workflow, which builds the Windows installer and publishes it to a GitHub Release.

## Private repository
Updates work out of the box for a public repo. For a private one, paste a read-only GitHub token under General settings, Updates.

## Safety
- If the app closed uncleanly, mods do not auto-start next time (safe start).
- Crashed mods restart up to 3 times.
- `Ctrl+Alt+Shift+P` stops every mod instantly.

## Known limits (v1)
- Developed without a Windows machine to test on: expect small bugs in the first releases.
- The text expander uses a keyboard hook, which some antivirus tools flag. It only matches your shortcuts; nothing is stored or sent.
- Capture "Window" mode lists open windows to pick from; automatic panel detection under the mouse is planned.
