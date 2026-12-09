#!/usr/bin/env node
/**
 * The practice profile's own network (`npm start -- --practice`): one meeting point, on this computer only.
 * A practice copy of rKeyChat is given this address and nothing else (RKEYCHAT_BOOTSTRAP → pearcore's `bootstrap`),
 * so it can meet another practice copy and can never meet a real device. scripts/start.sh starts it when nothing
 * answers on the port yet. It ends with that run: the second argument is the process to watch (the test build's
 * window, which takes the start script's process over), and when that is gone this ends too.
 */
import DHT from 'hyperdht'

const port = Number(process.argv[2] || 49748)
const node = DHT.bootstrapper(port, '127.0.0.1')
await node.ready()
if (node.address().port !== port) { console.error(`practice network: port ${port} is taken`); process.exit(1) }
// Three more nodes beside the meeting point (2026-12-09). With one node alone a device cannot learn whether it can
// be reached directly, so two practice copies on this computer tried to reach each other the long way round: the
// connection opened on one side, never arrived on the other, and timed out every 13 seconds (a new device's sign-in
// code went unanswered for minutes). With four nodes they meet within a second.
const more = []
for (let i = 0; i < 3; i++) { const n = new DHT({ bootstrap: [{ host: '127.0.0.1', port }], ephemeral: false, firewalled: false }); await n.ready(); more.push(n) }
console.log(`practice network ready on 127.0.0.1:${port}`)
const watched = Number(process.argv[3] || 0)
if (watched > 0) setInterval(() => { try { process.kill(watched, 0) } catch { process.exit(0) } }, 1000)
