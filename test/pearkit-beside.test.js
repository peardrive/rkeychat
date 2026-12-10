// The shell is built on the PearKit checkout beside this repo. A wrong one (another branch, not built, not there) is
// said in one message with the commands that mend it (lesson the-pearkit-beside-the-repo-was-on-another-branch).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pearkitProblem, branchOf, PEARKIT_BRANCH } from '../scripts/pearkit-beside.mjs'

function checkout ({ branch = PEARKIT_BRANCH, source = true, updates = true, built = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pearkit-beside-'))
  const put = (f, s = '') => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), s) }
  put('package.json', JSON.stringify({ name: 'pearkit', exports: { '.': './src/index.ts', ...(updates ? { './updates': {} } : {}) } }))
  put('.git/HEAD', `ref: refs/heads/${branch}\n`)
  put('src/index.ts')
  if (source) for (const f of ['SyncBubble/syncState.ts', 'Chat/askLogic.ts', 'FileViews/fileViewLogic.ts', 'ShareState/shareState.ts']) put(`src/components/${f}`)
  if (built) put('lib/module/updates/index.js')
  return dir
}

test('the right checkout, built: nothing to say', () => {
  assert.equal(pearkitProblem(checkout()), null)
})

test('another branch (the Linux machine, 2026-12-10): names the branch it is on, the one needed and the commands', () => {
  const dir = checkout({ branch: 'main', source: false, updates: false, built: false })
  const said = pearkitProblem(dir)
  assert.match(said, /is on the branch "main"/)
  assert.match(said, new RegExp(`needs "${PEARKIT_BRANCH}"`))
  assert.match(said, new RegExp(`git checkout ${PEARKIT_BRANCH} && git pull && npm ci`))
  assert.equal(branchOf(dir), 'main')
})

test('the right source, not built: asks for npm ci in PearKit, not for another branch', () => {
  const said = pearkitProblem(checkout({ built: false }))
  assert.match(said, /not built yet/)
  assert.doesNotMatch(said, /git checkout/)
})

test('no PearKit there at all: says where it is looked for and how to get it', () => {
  const dir = path.join(os.tmpdir(), 'pearkit-beside-none-' + process.pid)
  const said = pearkitProblem(dir)
  assert.match(said, /not beside this repo/)
  assert.ok(said.includes(`git clone -b ${PEARKIT_BRANCH}`) && said.includes(dir))
})

test('a checkout with no branch (the build on GitHub checks out a commit) passes when the files are there', () => {
  const dir = checkout()
  fs.writeFileSync(path.join(dir, '.git/HEAD'), '0489397aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\n')
  assert.equal(branchOf(dir), null)
  assert.equal(pearkitProblem(dir), null)
})

test('the PearKit this repo is built on here passes (when it is beside the repo)', { skip: !fs.existsSync(path.resolve(import.meta.dirname, '../../pearkit--projects-shell/package.json')) }, () => {
  assert.equal(pearkitProblem(path.resolve(import.meta.dirname, '../../pearkit--projects-shell')), null)
})
