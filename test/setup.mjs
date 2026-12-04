// Every test process gets a data folder of its own unless the test names one: nothing a test does may write into
// the real ~/.rkeychat (2026-12-04: the invitation tests wrote knocks.json and invitations.json there).
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
if (!process.env.RKEYCHAT_DATA) process.env.RKEYCHAT_DATA = mkdtempSync(join(tmpdir(), 'rkc-test-data-'))
