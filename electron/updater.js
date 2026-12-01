// Where an update may be installed: the bundle of the SHIPPED app, and nowhere else.
//
// The swap itself is pearkit's (pearkit/electron: installUpdate, revertUpdate). Its own installedAt() answers "the
// .app this process is in", which is right for the shipped app and wrong for a test build (`npm start`): there this
// process is in the one global Electron, or in the "rKeyChat Beta" launcher the shared tool made, and Install would
// put a shipped rKeyChat where Electron or the launcher is (lesson an-update-would-have-replaced-the-shared-electron,
// 2026-12-01). So main.js asks this file first and hands pearkit nothing to do when the answer is null.
//
// No import from 'electron': the lessons check (source-run-never-updates-itself) and test/updater.test.js ask this
// file under plain Node.
import { existsSync } from 'node:fs'
import path from 'node:path'

/** The mark of a test build ("projects, 4ed629c"), set by scripts/start.sh; null in the shipped app. */
export const fromSource = (env = process.env) => env.RKEYCHAT_FROM_SOURCE || null

/**
 * The installed copy this process is (the .app bundle on macOS, the AppImage on Linux), or null when this is a run
 * from source: started as `electron <folder>` (defaultApp), marked by the start script, inside a bundle still named
 * Electron.app, or inside a launcher (a bundle holding Contents/Resources/test-build.json).
 */
export function installedAt({ execPath = process.execPath, defaultApp = !!process.defaultApp, platform = process.platform, env = process.env } = {}) {
  if (defaultApp || fromSource(env)) return null
  if (platform === 'darwin') {
    const m = String(execPath).match(/^(.*?\.app)\/Contents\//)
    if (!m) return null
    const bundle = m[1]
    if (path.basename(bundle) === 'Electron.app') return null
    if (existsSync(path.join(bundle, 'Contents', 'Resources', 'test-build.json'))) return null
    return bundle
  }
  if (platform === 'linux') return env.APPIMAGE && existsSync(env.APPIMAGE) ? env.APPIMAGE : null
  return null
}

/** What Install says in a test build, in place of doing anything. */
export const NOT_INSTALLED_HERE = (file) => `this is a test build (rKeyChat from source): nothing is installed into it. The new version is at ${file}; the shipped rKeyChat in /Applications takes it by itself.`
