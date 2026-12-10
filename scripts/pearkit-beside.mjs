// Is the PearKit beside this repo the one rKeyChat is built on? Asked before the shell is bundled (app/vite.config.ts),
// so a wrong checkout says so in one sentence with the commands that mend it, instead of five "could not load" errors
// from the bundler (2026-12-10: on the Linux machine the folder held PearKit's main branch).
//
// The shell reads PearKit's SOURCE (app/vite.config.ts names these files) and, for pearkit/updates, its BUILT lib/
// (made by `npm ci` in PearKit: its prepare step). Both are checked. Nothing is run, only files are looked at.
import fs from 'node:fs'
import path from 'node:path'

export const PEARKIT_BRANCH = 'feat/chat-shell' // .github/workflows/linux.yml checks out the same one
export const PEARKIT_REPO = 'https://github.com/peardrive/pearkit'

const SOURCE = [
  'src/index.ts',
  'src/components/SyncBubble/syncState.ts',
  'src/components/Chat/askLogic.ts',
  'src/components/FileViews/fileViewLogic.ts',
  'src/components/ShareState/shareState.ts'
]
const BUILT = ['lib/module/updates/index.js']

/** The branch a checkout is on, read from its .git (a file, for a worktree); null when it cannot be told. */
export function branchOf (dir) {
  try {
    let git = path.join(dir, '.git')
    if (fs.statSync(git).isFile()) git = path.resolve(dir, fs.readFileSync(git, 'utf8').replace(/^gitdir:\s*/, '').trim())
    const head = fs.readFileSync(path.join(git, 'HEAD'), 'utf8').trim()
    return head.startsWith('ref: refs/heads/') ? head.slice(16) : null
  } catch { return null }
}

/** null when the folder is right; otherwise what is wrong and what to type, as one message. */
export function pearkitProblem (dir) {
  if (!fs.existsSync(path.join(dir, 'package.json'))) {
    return `PearKit is not beside this repo. rKeyChat's shell is built on it and looks for it at ${dir}\n` +
      `  git clone -b ${PEARKIT_BRANCH} ${PEARKIT_REPO} ${dir}\n  (cd ${dir} && npm ci)`
  }
  const missing = SOURCE.filter((f) => !fs.existsSync(path.join(dir, f)))
  let exportsUpdates = false
  try { exportsUpdates = !!JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).exports?.['./updates'] } catch {}
  if (missing.length || !exportsUpdates) {
    const on = branchOf(dir)
    return `The PearKit beside this repo is not the one rKeyChat is built on: ${dir}${on ? ` is on the branch "${on}"` : ''}, ` +
      `and rKeyChat needs "${PEARKIT_BRANCH}" (missing there: ${missing.length ? missing.join(', ') : 'the pearkit/updates module'}).\n` +
      `  cd ${dir} && git fetch origin && git checkout ${PEARKIT_BRANCH} && git pull && npm ci`
  }
  const unbuilt = BUILT.filter((f) => !fs.existsSync(path.join(dir, f)))
  if (unbuilt.length) {
    return `The PearKit beside this repo is not built yet (${unbuilt.join(', ')} is missing in ${dir}).\n  (cd ${dir} && npm ci)`
  }
  return null
}
