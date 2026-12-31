// The counters of what the member lists cost a start (src/list-cost.js), shown in GET /api/debug. 2026-12-30.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkedList, helloSaid, listCost, resetListCost, clockMs } from '../src/list-cost.js'
import { startFastVerify } from '../src/fast-verify.js'
import { useFastVerify } from 'rkey'

test('a check is counted with its place, its length and its time, and gives what the check gave', () => {
  resetListCost()
  assert.equal(checkedList('disk', 12, () => 'the list'), 'the list')
  checkedList('heard', 12, () => { const end = performance.now() + 5; while (performance.now() < end); })
  checkedList('heard', 3, () => {})
  const c = listCost()
  assert.equal(c.lists, 3)
  assert.equal(c.entries, 27)
  assert.deepEqual([c.byPlace.disk.lists, c.byPlace.heard.lists], [1, 2])
  assert.ok(c.ms >= 5 && c.byPlace.heard.ms >= 5 && c.slowestMs >= 5 && c.slowestMs <= c.ms)
})

test('a check that throws is counted and still throws', () => {
  resetListCost()
  assert.throws(() => checkedList('heard', 4, () => { throw new Error('entry 2: bad signature') }), /entry 2/)
  assert.equal(listCost().lists, 1)
})

test('hellos and the lists they carried', () => {
  resetListCost()
  helloSaid(2); helloSaid(1); helloSaid()
  const c = listCost()
  assert.deepEqual([c.hellos, c.listsSent, c.lists], [3, 3, 0])
})

// The phone's JavaScript (Bare) has no `performance`. 2026-12-30: the first version called performance.now() and
// would have thrown at every member list on the phone, where no test runs.
test('without `performance`, as on the phone: the counters count and the compiled check is on', () => {
  const kept = Object.getOwnPropertyDescriptor(globalThis, 'performance')
  Object.defineProperty(globalThis, 'performance', { value: undefined, configurable: true, writable: true })
  try {
    assert.equal(typeof performance, 'undefined')
    assert.ok(clockMs() > 0)
    resetListCost()
    assert.equal(checkedList('disk', 2, () => 'the list'), 'the list')
    assert.equal(listCost().lists, 1)
    const s = startFastVerify()
    assert.equal(s.on, true, s.why ?? '')
  } finally {
    Object.defineProperty(globalThis, 'performance', kept)
    useFastVerify(null)
  }
})
