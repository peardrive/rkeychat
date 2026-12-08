import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { AcpProcess, hermesAcpCommand } from '../src/acp.js'

// The end-to-end test runs Hermes itself: only on a machine that has it (the Zorin box), skipped elsewhere.
const HERMES = (() => {
  const { command } = hermesAcpCommand()
  if (command.includes('/')) return existsSync(command)
  return spawnSync('which', [command]).status === 0
})()

test('hermesAcpCommand resolves hermes-acp or profile args', () => {
  const base = hermesAcpCommand()
  assert.ok(base.command)
  const prof = hermesAcpCommand('work')
  assert.deepEqual(prof.args, ['--profile', 'work', 'acp'])
})

test('AcpProcess drives Hermes ACP end-to-end (systemPrompt, setModel, prompt, human backoff reset)', { skip: !HERMES && 'Hermes is not installed here' }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rkeychat-hermes-acp-'))
  const activities = []
  let savedSession = null
  const participant = {
    keyFile: null,
    sessions: {}
  }
  const room = {
    topic: 'test-topic-hermes-acp',
    grants: () => [],
    autoCap: () => null,
    emit: () => {}
  }
  const proc = new AcpProcess({
    name: 'hermes-test',
    room,
    participant,
    bridge: { kind: 'claude', via: 'acp', engine: 'hermes', dir, permissionMode: 'acceptEdits', model: 'google/gemini-4-neon' },
    system: 'You are @hermes-test in room Test.',
    onActivity: (line) => activities.push(line)
  })
  try {
    // 1. Prompt slash command /version — exercises full ACP spawn, initialize, session/new with systemPrompt, set_mode, set_config_option(model), prompt, and agent_message_chunk
    const res1 = await proc.prompt('/version', { human: true })
    assert.match(res1.reply, /Hermes Agent v/)
    assert.equal(res1.cancelled, false)
    assert.ok(activities.some((a) => a.includes('started Hermes over ACP')))
    savedSession = proc.sessionId
    assert.ok(savedSession)

    // 2. Verify /model reflects the model applied via set_config_option
    const res2 = await proc.prompt('/model', { human: true })
    assert.match(res2.reply, /google\/gemini-4-neon/)

    // 3. Verify human: true clears failure backoff instead of refusing for 5 minutes
    proc.failures = 3
    proc.lastFailAt = Date.now()
    const res3 = await proc.prompt('/version', { human: true })
    assert.match(res3.reply, /Hermes Agent v/)
    assert.equal(proc.failures, 0)
  } finally {
    proc.stop('idle')
    rmSync(dir, { recursive: true, force: true })
  }
})
