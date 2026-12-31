// What the member lists cost this device since its start: how many were checked, the time that took, how many
// hellos were said. Shown in GET /api/debug.
//
// Why (Guy, 2026-12-30, phone debug note 19-14-48, "run some tests and figure out why there is a delay"): a project
// made on the MacBook reached the phone after 52 s, and 19 s of that went into checking member lists the phone
// already held, which nobody could see without reading its log line by line. With these numbers a start can be
// measured on any device, and a change to it proven (scripts/proof-list-cost.mjs).
//
// No room and no rkey in here.

// The lists checked as they were before 2026-12-30 (the whole list every time one arrives, in JavaScript), so the
// proof can measure before and after on the same devices. Only on a practice network, never on a real device.
export const OLD_LISTS = !!process.env.RKEYCHAT_PRACTICE_OLD_LISTS && !!process.env.RKEYCHAT_BOOTSTRAP?.startsWith('127.0.0.1')

// The clock. The phone's JavaScript (Bare) has no `performance`: found 2026-12-30 by running this under Bare before
// any bundle was made; a bare `performance.now()` here would have stopped every project from opening on the phone.
// So it is looked for at each call, and a whole millisecond is the worst it gets.
export function clockMs () {
  const p = globalThis.performance
  if (typeof p?.now === 'function') return p.now()
  try { const h = globalThis.process?.hrtime?.bigint?.(); if (typeof h === 'bigint') return Number(h) / 1e6 } catch {}
  return Date.now()
}

const cost = { since: Date.now(), lists: 0, entries: 0, ms: 0, slowestMs: 0, hellos: 0, listsSent: 0, byPlace: {} }

/**
 * Run one check of a member list (rkey's `new Chain(entries)` or `chain.merge(entries)`) and count it.
 * @param {string} place - where it was checked: 'disk' (at the start), 'heard' (a list another device sent), 'own'
 * @param {number} entries - how long the list is
 * @param {() => T} fn
 * @returns {T}
 * @template T
 */
export function checkedList (place, entries, fn) {
  const t = clockMs()
  try { return fn() } finally {
    const ms = clockMs() - t
    cost.lists++; cost.entries += entries || 0; cost.ms += ms
    if (ms > cost.slowestMs) cost.slowestMs = ms
    const p = (cost.byPlace[place] ??= { lists: 0, ms: 0 })
    p.lists++; p.ms += ms
  }
}

/** A hello was said in one project, with this many member lists in it. */
export function helloSaid (lists = 0) { cost.hellos++; cost.listsSent += lists }

const round = (ms) => Math.round(ms * 10) / 10

/** @returns {object} the numbers since the start (or since `resetListCost`), times in ms */
export function listCost () {
  return {
    since: cost.since,
    lists: cost.lists,
    entries: cost.entries,
    ms: round(cost.ms),
    slowestMs: round(cost.slowestMs),
    byPlace: Object.fromEntries(Object.entries(cost.byPlace).map(([k, v]) => [k, { lists: v.lists, ms: round(v.ms) }])),
    hellos: cost.hellos,
    listsSent: cost.listsSent
  }
}

export function resetListCost () {
  Object.assign(cost, { since: Date.now(), lists: 0, entries: 0, ms: 0, slowestMs: 0, hellos: 0, listsSent: 0, byPlace: {} })
}
