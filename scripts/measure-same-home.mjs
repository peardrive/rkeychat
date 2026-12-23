// Can two devices in this home connect through the home's public address alone? Two throwaway nodes on the public
// network (no rKeyChat data, no kept keys), once with the same-network shortcut and twice without it: what a device
// on another of the home's networks (a phone on the outer Wi-Fi, this computer behind a second router) has to do.
//   node scripts/measure-same-home.mjs
// Measured on Guy's MacBook 2026-12-23: with the shortcut 1.0 s; without it HOLEPUNCH_ABORTED after 11 s, twice.
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const DHT = require('hyperdht')
async function once (label, shortcut) {
  const a = new DHT(); const b = new DHT()
  await Promise.all([a.fullyBootstrapped(), b.fullyBootstrapped()])
  const server = a.createServer({ shareLocalAddress: shortcut }, (s) => { s.on('error', () => {}); s.end('hi') })
  const kp = DHT.keyPair()
  await server.listen(kp)
  await new Promise((r) => setTimeout(r, 3000))
  const t0 = Date.now()
  const res = await new Promise((resolve) => {
    const s = b.connect(kp.publicKey, { localConnection: shortcut })
    const timer = setTimeout(() => { s.destroy(); resolve('no connection after 40 s') }, 40000)
    s.on('open', () => { clearTimeout(timer); resolve(`connected in ${((Date.now() - t0) / 1000).toFixed(1)} s to ${s.rawStream?.remoteHost?.replace(/^(\d+\.\d+)\.\d+\.\d+$/, '$1.x.x')}`); s.destroy() })
    s.on('error', (e) => { clearTimeout(timer); resolve(`failed after ${((Date.now() - t0) / 1000).toFixed(1)} s: ${e.code ?? e.message}`) })
  })
  console.log(label, '→', res)
  await server.close().catch(() => {}); await Promise.all([a.destroy(), b.destroy()])
}
await once('with the same-network shortcut   ', true)
await once('without it (public address only) ', false)
await once('without it, second try           ', false)
