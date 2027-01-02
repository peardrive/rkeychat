// Who is in a space, as it travels between devices: rKey's own message, not rKeyChat's (docs/rooms-on-spaces.md,
// point 5). pearcast and PearDrive read the same message, so none of them needs another app's records to know who
// may read and write a space.
//
//   { app: 'rkey', v: 1, type: 'space', topic, creator, statements: [...], accounts: [[entries], ...] }
//
// `statements`: the space's signed statements (rKey Space). `accounts`: the account trees those statements name, each
// a whole rKey chain (public keys, consents and signatures only). Everything in it is checked by whoever takes it.
export const LANE_APP = 'rkey'
export const LANE_V = 1

export const isLane = (payload) => !!payload && typeof payload === 'object' && payload.app === LANE_APP && payload.v === LANE_V

/** The message for one space. */
export function laneMessage ({ topic, creator, statements = [], accounts = [] }) {
  return JSON.parse(JSON.stringify({ app: LANE_APP, v: LANE_V, type: 'space', topic, creator, statements, accounts }))
}
