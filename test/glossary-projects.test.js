// Dictation fixes kept per project (Guy, 2026-12-16): a fix taught in one project applies there, over the shared
// ones, and nowhere else.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { learn, glossaryFor, applyFor, applyGlossary, loadGlossary } from '../src/glossary.js'

test('a fix taught in a project applies there and not in another', () => {
  assert.deepEqual(learn([['zorin box', 'Zorin']], 'Lab'), [['zorin box', 'Zorin']])
  assert.equal(applyFor('check the zorin box', 'Lab').text, 'check the Zorin')
  assert.equal(applyFor('check the zorin box', 'Notes').text, 'check the zorin box')
  assert.equal(loadGlossary()['zorin box'], undefined, 'the shared fixes are untouched')
})

test("a project's own fix wins over the shared one", () => {
  assert.equal(applyGlossary('pair core').text, 'pearcore')
  learn([['pair core', 'PearCore Mobile']], 'Phone')
  assert.equal(glossaryFor('Phone')['pair core'], 'PearCore Mobile')
  assert.equal(applyFor('pair core', 'Phone').text, 'PearCore Mobile')
  assert.equal(applyFor('pair core', 'Lab').text, 'pearcore')
})
