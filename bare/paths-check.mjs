// Run under Bare on the build machine (node_modules/bare/bin/bare paths-check.mjs): the phone's own pearcore keeps
// no whole path into the data folder, and finds its files again after the folder moved.
//
// An iPhone gives the app's folder a new place at every install. Until 2026-12-27 pearcore's records of files held
// whole paths, so after an install the phone no longer found what it had shared itself. Now a record holds
// `@data/the/way/from/there` (pearcore's src/utils/keptPath.utils.js; rKeyChat's test/kept-path.test.js proves the
// same on the computer's pearcore, under Node). This is that proof on the copy the phone runs, in the runtime it
// runs in: a folder of its own under the temp folder, nothing of rKeyChat's is read or written.
import './globals.js'
import fs from 'fs'
import os from 'os'
import path from 'path'

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'rkeychat-paths-check-'))
let failed = 0
const check = (ok, what) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`) }

try {
  const { createDatabase } = await import('pearcore/src/database/database.js')
  const { DRIZZLE_MIGRATIONS_PATH } = await import('pearcore/src/constants/database.constants.js')
  const { setKeptRoots } = await import('pearcore/src/utils/keptPath.utils.js')
  const { createfileRegistryRecord, getFileRegistryRecord, queryFileRegistryRecords, keepRegistryPaths } = await import('pearcore/src/utils/files.utils.js')

  const open = async (data) => {
    const at = path.join(data, 'pearcore', 'alice', '.account', 'db.sqlite')
    const { sqlite, db } = await createDatabase(at, DRIZZLE_MIGRATIONS_PATH)
    sqlite.pragma('foreign_keys = OFF') // no space is made here: only the file's own records are looked at
    return { sqlite, db }
  }
  const written = (sqlite, id) => sqlite.prepare('select file_path as p from file_registry where id = ?').get(id)?.p
  const record = (db, at, name, n) => createfileRegistryRecord(db, { fileSourcePath: at, spaceId: 1, spacePath: '/chat', spaceFilename: name, rootHash: String(n).repeat(64), metaHash: 'm', leafCount: 1, height: 1 })
  const put = (at) => { fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, 'x'.repeat(500)) }

  // 1. a record made now names the folder; the app reads a whole path; the folder moves; nothing is repaired
  let was = path.join(base, 'AAAA0001', 'Documents', 'rkeychat')
  let { sqlite, db } = await open(was)
  setKeptRoots(db, { data: was })
  const way = path.join('rooms', 'f512', 'files', 'incoming', 'a1', 'IMG_7903.png')
  put(path.join(was, way))
  const one = await record(db, path.join(was, way), 'IMG_7903.png', 1)
  check(written(sqlite, one.registryId) === '@data/rooms/f512/files/incoming/a1/IMG_7903.png', `a new record names the folder (${written(sqlite, one.registryId)})`)
  check((await getFileRegistryRecord(db, one.registryId)).fileSourcePath === path.join(was, way), 'and is read back as the whole path')
  check((await queryFileRegistryRecords(db, { fileSourcePath: path.join(was, way) })).length === 1, 'asked for by its whole path, it is found')
  sqlite.close()
  fs.renameSync(path.join(base, 'AAAA0001'), path.join(base, 'AAAA0002'))
  let now = was.replace('AAAA0001', 'AAAA0002')
  ;({ sqlite, db } = await open(now))
  setKeptRoots(db, { data: now })
  const none = await keepRegistryPaths(db)
  check(none.kept === 0 && none.found === 0, 'after the folder moved there is nothing to repair')
  const here = (await getFileRegistryRecord(db, one.registryId)).fileSourcePath
  check(here === path.join(now, way) && fs.existsSync(here), 'the record leads to the file where the folder is now')
  sqlite.close()

  // 2. records as the version before wrote them (whole paths), and the folder moved with the install that brings the rule
  was = path.join(base, 'BBBB0001', 'Documents', 'rkeychat')
  ;({ sqlite, db } = await open(was)) // no folder named
  put(path.join(was, way))
  const old = await record(db, path.join(was, way), 'IMG_7903.png', 2)
  const lost = await record(db, path.join(was, 'rooms', 'f512', 'files', 'gone', 'gone.bin'), 'gone.bin', 3)
  check(written(sqlite, old.registryId) === path.join(was, way), 'with no folder named, the path is written whole, as before')
  sqlite.close()
  fs.renameSync(path.join(base, 'BBBB0001'), path.join(base, 'BBBB0002'))
  now = was.replace('BBBB0001', 'BBBB0002')
  ;({ sqlite, db } = await open(now))
  setKeptRoots(db, { data: now })
  const did = await keepRegistryPaths(db)
  check(did.kept === 1 && did.found === 1, `the pass at sign-in finds the file and keeps its record by the folder's name (${JSON.stringify(did)})`)
  check(written(sqlite, old.registryId) === '@data/rooms/f512/files/incoming/a1/IMG_7903.png', 'the record names the folder now')
  check((await getFileRegistryRecord(db, old.registryId)).fileSourcePath === path.join(now, way), 'and leads to the file')
  check(written(sqlite, lost.registryId) === path.join(was, 'rooms', 'f512', 'files', 'gone', 'gone.bin'), 'a file that is nowhere is not given a made-up place')
  const again = await keepRegistryPaths(db)
  check(again.kept === 0 && again.found === 0, 'the pass does its work once')
  sqlite.close()
} catch (err) {
  failed++
  console.error(`paths-check: stopped:\n${err?.stack ?? err}`)
}
try { fs.rmSync(base, { recursive: true, force: true }) } catch {}
console.log(failed ? `paths-check: ${failed} FAILED` : 'paths-check: the phone\'s pearcore keeps no whole path into the data folder')
Bare.exit(failed ? 1 : 0)
