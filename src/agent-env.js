// An agent's own room and seat, for the `rkeychat` it runs in its shell.
//
// On 2026-12-23 a project's agent ran `rkeychat send --file PATH TEXT` as its instructions said, with no --room and
// no --as: the picture went to the first room on the device, under the person's name, and woke the agent there.
// So: the device that starts an agent puts the agent's room, name and conversation in its environment (seatEnv),
// and `rkeychat` reads them back for the flags left out (seatOptions). In any other agent's shell (a session that
// listens with `rkeychat wait`) nothing says which seat it is, so the commands that speak refuse until both are named.
// No imports: the phone carries this file too.

export const SEAT_ENV = { room: 'RKEYCHAT_ROOM', roomName: 'RKEYCHAT_ROOM_NAME', as: 'RKEYCHAT_AS', conv: 'RKEYCHAT_CONV' }
// what a coding agent's shell carries: a command run there is run by an agent, not by a person at a terminal
export const AGENT_MARKS = ['CLAUDECODE', 'AI_AGENT']

// the variables for an agent's process: the room by its topic (a name can change, and two rooms can share one), and
// its name as the agent was told it, so that typing it is still "my own room"
export function seatEnv ({ room, roomName, name, conv } = {}) {
  const env = {}
  if (room) env[SEAT_ENV.room] = String(room)
  if (roomName) env[SEAT_ENV.roomName] = String(roomName)
  if (name) env[SEAT_ENV.as] = String(name)
  if (conv) env[SEAT_ENV.conv] = String(conv)
  return env
}

// a person's terminal: no seat, no agent's marks (a proof run by an agent still plays a person)
export function personEnv (env = {}) {
  const out = { ...env }
  for (const k of [...Object.values(SEAT_ENV), ...AGENT_MARKS]) delete out[k]
  return out
}

// The flags as they stand once the environment has filled what was left out.
//   room, as  what was typed, else the agent's own
//   conv      what was typed; else the agent's own conversation, only in its own room
//   agent     run by an agent (its own seat is known, or the shell is an agent's)
export function seatOptions (opt = {}, env = {}) {
  const own = { room: env[SEAT_ENV.room] || undefined, roomName: env[SEAT_ENV.roomName] || undefined, as: env[SEAT_ENV.as] || undefined, conv: env[SEAT_ENV.conv] || undefined }
  const room = opt.room ?? own.room
  const as = opt.as ?? own.as
  const mine = !!own.room && as === own.as && (room === own.room || room === own.roomName)
  const conv = opt.conv ?? (mine ? own.conv : undefined)
  const agent = !!own.as || AGENT_MARKS.some((k) => !!env[k])
  return { room, as, conv, agent }
}

// What a command that speaks says instead of going to the first room under the person's name; null when it may go.
// `seat: false` for a command that only reads a room (files, get): the room is enough.
export function seatRefusal (cmd, { room, as, agent }, { seat = true } = {}) {
  if (!agent) return null
  if (room && (as || !seat)) return null
  if (!seat) return `rkeychat ${cmd}: run by an agent, name your room: rkeychat ${cmd} --room "<your room>" ...  (without it this reads the first room on this device)`
  return `rkeychat ${cmd}: run by an agent, name your room and your seat: rkeychat ${cmd} --room "<your room>" --as <your name> ...  (without them it goes to the first room on this device, under the person's name)`
}
