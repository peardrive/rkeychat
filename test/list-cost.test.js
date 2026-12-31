// The counters of what the member lists cost a start (src/list-cost.js), shown in GET /api/debug. 2026-12-30.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkedList, helloSaid, listCost, resetListCost } from '../src/list-cost.js'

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
