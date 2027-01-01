// The iOS project is generated (mobile/ios is git-ignored) and is not made again for a phone build: the one on this
// Mac dates from 2026-12-16. So a line added to `expo.ios.infoPlist` in mobile/app.json since then is not in the app
// that is installed, and a permission the phone asks for without its sentence ends the app on the spot. Found
// 2027-01-01 with "Save or send…": saving a picture to Photos from the share list needs
// NSPhotoLibraryAddUsageDescription.
//
// This puts every sentence of app.json's infoPlist (the `…UsageDescription` keys, plain strings) into the generated
// Info.plist, and changes nothing else: not the app's identifier, not its version, not its signing team. A full
// `expo prebuild` would take those from app.json too, and app.json names another identifier than the app on Guy's
// iPhone carries: that is his decision, not a side effect of a build.
// Run by scripts/install-iphone.sh; `node scripts/patch-ios.mjs [a plist]` by hand.
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const plist = process.argv[2] ?? path.join(here, '..', 'mobile', 'ios', 'rKeyChat', 'Info.plist')
if (!fs.existsSync(plist)) { console.error(`no ${plist}: the iOS project has to be generated first`); process.exit(1) }
const wanted = JSON.parse(fs.readFileSync(path.join(here, '..', 'mobile', 'app.json'), 'utf8')).expo?.ios?.infoPlist ?? {}
const has = (key) => { try { return execFileSync('plutil', ['-extract', key, 'raw', '-o', '-', plist], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).replace(/\n$/, '') } catch { return null } }

let changed = 0
for (const [key, value] of Object.entries(wanted)) {
  if (!/^NS\w+UsageDescription$/.test(key) || typeof value !== 'string') continue
  if (has(key) === value) { console.log('ok     ', key); continue }
  execFileSync('plutil', ['-replace', key, '-string', value, plist])
  if (has(key) !== value) { console.error(`✗ ${key} could not be written to ${plist}`); process.exit(1) }
  console.log('patched', key); changed++
}
console.log(changed ? `${changed} sentence(s) put into the iOS project` : 'the iOS project has every sentence of app.json')
