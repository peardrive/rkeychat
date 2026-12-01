// The installed rKeyChat is found by its executable, never by a path named in some process's arguments
// (scripts/installed-app.sh; lesson a-process-is-found-by-its-executable, 2026-12-01).
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, chmodSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))

// run the sourced functions against a pretend `ps` whose answer is `lines` (what `ps -axo pid=,comm=` prints)
function ask (lines) {
  const dir = mkdtempSync(path.join(tmpdir(), 'rkc-ps-'))
  try {
    writeFileSync(path.join(dir, 'ps'), `#!/bin/sh\ncat <<'END'\n${lines.join('\n')}\nEND\n`)
    chmodSync(path.join(dir, 'ps'), 0o755)
    const out = execFileSync('/bin/bash', ['-c', '. scripts/installed-app.sh; installed_rkeychat_running && echo yes || echo no; installed_rkeychat_pids'],
      { cwd: root, encoding: 'utf8', env: { ...process.env, PATH: `${dir}:/usr/bin:/bin` } }).trim().split('\n')
    return { running: out[0] === 'yes', pids: out.slice(1).filter(Boolean) }
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

test('the installed app is its executable: the helpers, the test build and a shell naming the path are not it', () => {
  assert.deepEqual(ask([
    '  412 /Applications/rKeyChat.app/Contents/MacOS/rKeyChat',
    '  413 /Applications/rKeyChat.app/Contents/Frameworks/rKeyChat Helper (Renderer).app/Contents/MacOS/rKeyChat Helper (Renderer)',
    '60609 /Users/guy/Applications/rKeyChat Beta.app/Contents/MacOS/Electron',
    ' 9001 /bin/zsh'
  ]), { running: true, pids: ['412'] })
  // 2026-12-01: only a shell whose ARGUMENTS named the path was there, and the start took it for the app
  assert.deepEqual(ask([
    ' 9001 /bin/zsh',
    '60609 /Users/guy/Applications/rKeyChat Beta.app/Contents/MacOS/Electron',
    '60700 /Users/guy/Applications/rKeyChat Beta.app/Contents/Frameworks/Electron Helper.app/Contents/MacOS/Electron Helper'
  ]), { running: false, pids: [] })
  // a copy kept somewhere else is still the shipped app
  assert.deepEqual(ask(['  77 /Users/guy/Downloads/rKeyChat.app/Contents/MacOS/rKeyChat']).pids, ['77'])
})

test('no script looks for the app, or ends it, by searching command lines', () => {
  for (const f of ['scripts/start.sh', 'scripts/ship-app.sh']) {
    const s = readFileSync(path.join(root, f), 'utf8')
    assert.match(s, /\. "\$HERE\/scripts\/installed-app\.sh"/, `${f} asks scripts/installed-app.sh`)
    const code = s.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n')
    assert.doesNotMatch(code, /p(grep|kill)\s+-f\s+['"][^'"^]*rKeyChat/, `${f}: pgrep/pkill -f on the app's name`)
    // the quit sentence only ever sits behind the check
    for (const m of code.matchAll(/osascript[^\n]*to quit/g)) {
      const before = code.slice(0, m.index).split('\n').slice(-3).join('\n')
      assert.match(before, /if installed_rkeychat_running; then/, `${f}: "to quit" without the process seen`)
    }
  }
})
