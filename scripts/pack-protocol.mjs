#!/usr/bin/env node
// Packs rKeyChat's wire protocol for another app that joins its rooms (pearcast, 2027-01-02; docs/rooms-on-spaces.md,
// point 5): the records (src/proto.js), the invitation handover (src/handover.js) and joining a space safely
// (src/space-ask.js: leave by topic, ask again until the space has arrived), the very files rKeyChat runs,
// into `rkeychat-protocol-<commit>.tgz`. The app holds that archive by commit, as it holds rKey's, so there is one
// source and no copy to drift. rKey, pearcore and @noble/hashes are the app's own (peer dependencies).
//
//   node scripts/pack-protocol.mjs <folder>     writes the archive into <folder> and prints its name
import { mkdtempSync, copyFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
const tree = new URL('..', import.meta.url).pathname
const out = resolve(process.argv[2] || '.')
const sha = execFileSync('git', ['-C', tree, 'rev-parse', '--short', 'HEAD']).toString().trim()
const dirty = execFileSync('git', ['-C', tree, 'status', '--porcelain', 'src/proto.js', 'src/handover.js', 'src/space-ask.js']).toString().trim()
if (dirty) { console.error('src/proto.js, src/handover.js or src/space-ask.js has changes that are not committed: commit first, so the archive names what it holds'); process.exit(1) }
const dir = mkdtempSync(join(tmpdir(), 'rkc-protocol-'))
for (const f of ['proto.js', 'handover.js', 'space-ask.js']) copyFileSync(join(tree, 'src', f), join(dir, f))
writeFileSync(join(dir, 'package.json'), JSON.stringify({
  name: 'rkeychat-protocol',
  version: `0.0.0-${sha}`,
  description: "rKeyChat's records and invitation handover, as rKeyChat runs them, for an app that joins its rooms",
  type: 'module',
  exports: { './proto.js': './proto.js', './handover.js': './handover.js', './space-ask.js': './space-ask.js' },
  peerDependencies: { rkey: '*', pearcore: '*', '@noble/hashes': '*' },
  license: 'MIT'
}, null, 2))
const name = execFileSync('npm', ['pack', '--pack-destination', out], { cwd: dir }).toString().trim().split('\n').pop()
rmSync(dir, { recursive: true, force: true })
console.log(name)
