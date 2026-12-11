// Does the network of peers answer in THIS runtime? Prints "yes" or "no".
//
// One ping to each of hyperdht's own first nodes: the ones the app asks at every start anyway. No key, no topic,
// nothing announced, nothing read from the data folder.
//
// Why it exists (2026-12-10): a test build opened on the real data ran for ten minutes with no device connected,
// while the phone beside it reached the other two computers in six seconds. On that Mac the global Electron got no
// answer to anything it sent over UDP, under its own name and under "rKeyChat Beta"; node, a few lines away, did. A
// network filter on the Mac (Little Snitch was running) knew node and the installed rKeyChat and had no allow for
// the test build's program. Nothing in the app says so: it looks like every other device is off. scripts/start.sh
// runs this in the Electron the window will run in, then in node, and says which of the two is deaf.
const DHT = require('hyperdht')

const nodes = (DHT.BOOTSTRAP ?? []).map((s) => {
  const [host, name] = s.includes('@') ? s.split('@') : [null, s]
  const [named, port] = name.split(':')
  return { host: host ?? named, port: Number(port) }
}).filter((n) => n.host && n.port)

const dht = new DHT({ bootstrap: [] })
let said = false
const say = (word) => {
  if (said) return
  said = true
  console.log(word)
  dht.destroy().catch(() => {}).finally(() => process.exit(0))
}
setTimeout(() => say('no'), Number(process.env.RKEYCHAT_NETWORK_WAIT_MS) || 4000)
if (!nodes.length) say('no')
else Promise.any(nodes.map((n) => dht.ping(n))).then(() => say('yes'), () => say('no'))
