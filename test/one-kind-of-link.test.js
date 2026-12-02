// There is one kind of link: an invitation, a pearcore:// link (docs/links.md). The short tagged codes from before
// are gone from everything a person can see, type or read, and from everything an agent reads to learn the app.
// One file may still hold the old room code, for devices that have not updated yet: src/old-room-code.js.
//
// This fails when a tag of that family (r, k, a letter, 1, a dot) appears anywhere else, so it cannot come back
// by a copied line, an old habit or a restored file. The pattern is built from parts so this file passes itself.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const TAG = new RegExp('\\b' + 'rk' + '[a-z]' + '1' + '(\\.|\\b)')
const ALLOWED = new Set(['src/old-room-code.js'])
const WHERE = ['src', 'bin', 'electron', 'scripts', 'app/src', 'docs', 'test', 'README.md', 'AGENTS.md', 'package.json']
const SKIP = new Set(['node_modules', 'dist', 'assets', 'graphify-out', '.start'])
const TEXT = /\.(js|mjs|cjs|ts|tsx|json|md|html|css|sh|txt)$/

function * files (at) {
  if (!existsSync(at)) return
  if (statSync(at).isFile()) { if (TEXT.test(at)) yield at; return }
  for (const name of readdirSync(at)) { if (!SKIP.has(name) && !name.startsWith('.')) yield * files(join(at, name)) }
}

test('no old link tag anywhere but the one file that still speaks to devices not yet updated', () => {
  const found = []
  let seen = 0
  for (const top of WHERE) {
    for (const file of files(join(ROOT, top))) {
      const rel = relative(ROOT, file); seen++
      if (ALLOWED.has(rel)) continue
      readFileSync(file, 'utf8').split('\n').forEach((line, i) => { if (TAG.test(line)) found.push(`${rel}:${i + 1}`) })
    }
  }
  assert.ok(seen > 100, `the search looked at ${seen} files: it is not finding the source`)
  assert.deepEqual(found, [], `an old link tag is back (docs/links.md says what to use instead):\n  ${found.join('\n  ')}`)
})

test('the one file is still the one file: when it is deleted, this test and its note in docs/links.md go with it', () => {
  const file = join(ROOT, 'src/old-room-code.js')
  if (!existsSync(file)) return assert.fail('src/old-room-code.js is gone: delete this second test, and the "one place" section of docs/links.md')
  assert.ok(TAG.test(readFileSync(file, 'utf8')), 'src/old-room-code.js no longer holds the old tag: it can be deleted')
})

test('the routes and commands of the old codes stay gone', () => {
  const server = readFileSync(join(ROOT, 'src/server.js'), 'utf8')
  for (const route of ['/api/invite', '/api/request', '/api/approve', '/api/rooms/join']) assert.ok(!server.includes(`${route}'`), `${route} is back in src/server.js`)
  const shell = readFileSync(join(ROOT, 'app/src/api.ts'), 'utf8')
  assert.ok(!/['`/]invite\?room=/.test(shell), 'the shell asks for an old room code again')
  assert.ok(shell.includes("'login/offer'"), 'the shell makes invitations through login/offer')
})
