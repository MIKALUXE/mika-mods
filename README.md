# MIKA Mods

Windows app that manages small productivity mods: library, per-mod settings, safe updates.

## Install (users)
Download `MIKA-Mods-Setup-x.y.z.exe` from the latest GitHub Release and run it.
Windows SmartScreen may warn because the installer is not code-signed: choose "More info", then "Run anyway".

To sign it: buy a Windows code-signing certificate, then add two repository secrets, `WIN_CSC_LINK` (the `.pfx` file as base64) and `WIN_CSC_KEY_PASSWORD`. The release workflow signs the installer automatically when they exist.

## Run from source
```
npm install
npm start
```

## How updates work
- **App**: electron-updater checks GitHub Releases and installs new versions on restart.
- **Mods**: `registry.json` lists a sha256 for every file of every mod, plus the commit it was built from. The app downloads only the files that changed, from that exact commit, one mod at a time. No reinstall needed.
  `registry.json` is rebuilt automatically when you push changes under `mods/` (workflow "Update mod registry").
- The app checks at start-up and every 4 hours. With "Install mod updates automatically" on (the default), updates for installed mods install by themselves; new mods are only downloaded when you press Install.
- A mod is stopped while its files are swapped. If anything fails, the old version keeps running. An update never replaces a newer local copy with an older one.

## Ship a mod update
1. Edit files in `mods/<id>/` and raise `version` in its `mod.json`.
2. Commit and push to `main`. The registry updates itself.
3. Installs pick it up within a few hours (or press the update button in the top bar).

Optional fields in `mod.json`: `"added"` (the date the mod was published, for example `"2026-12-06"`: it sorts to the top of the Library and wears a "New" label for three days), `"changes"` (one line shown as "New in x.y.z"), `"minApp"` (the mod is held back until the app is at least that version), `"backup"` (data file names to include in backups, for example `["notes.json"]`).

## Add a new mod
Create `mods/<id>/mod.json` plus its code. Two types:
- `"type": "script"`: a PowerShell script started with `-Config <settings.json>`; optional `"stopArgs"` run on stop for cleanup.
- `"type": "module"`: a Node file exporting `start(api, settings)` and `stop(handle)`; runs inside the app (Electron APIs via `api.electron`).

Settings rows in `mod.json` support `toggle`, `select`, `number`, `text`, `hotkey`, `folder`, `snippets`.

What a module mod gets in `api`: `electron`, `dir`, `dataDir`, `log(text)`, `warn(text)` (shown next to "Running", for example when a hotkey is taken), `settings()`, `paste()`, `shell(setupScript)` (a fast PowerShell session: `await shell.run(command)`), `mods`, `appVersion`.
`warn` and `shell` arrived in app 0.2.0. A mod that should also run on older installs checks for them first (`api.shell ? … : …`).
Mods with `"status": "soon"` show as "Coming soon" in the library.
A mod can bring its own Library picture: a `thumb.svg` in its folder (240 × 150, up to 200 KB), so a new mod does not need an app release to have one.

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

## Tests
```
npm test
```

## Known limits
- Developed without a Windows machine to test on: expect small bugs in the first releases.
- The text expander uses a keyboard hook, which some antivirus tools flag. It only matches your shortcuts; nothing is stored or sent.
- Capture "Window" mode lists open windows to pick from; automatic panel detection under the mouse is planned.
