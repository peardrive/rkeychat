import sub from 'bare-subprocess'
export const spawn = (...a) => sub.spawn(...a)
const unavailable = (cmd) => { const e = new Error(`${cmd} isn't available on this device`); e.code = 'ENOENT'; throw e }
export const execFileSync = (cmd) => unavailable(cmd)
export const execSync = (cmd) => unavailable(cmd)
export const execFile = (cmd, ...rest) => { const cb = rest.find((x) => typeof x === 'function'); queueMicrotask(() => cb?.(Object.assign(new Error(`${cmd} isn't available`), { code: 'ENOENT' }))) }
// like Node's: it does not throw, it answers with the error (src/trash.js asks for `gio` this way on Linux)
export const spawnSync = (cmd) => ({ pid: 0, status: null, signal: null, stdout: '', stderr: '', error: Object.assign(new Error(`${cmd} isn't available on this device`), { code: 'ENOENT' }) })
export const exec = (cmd, ...rest) => execFile(cmd, ...rest)
export default { spawn, spawnSync, execFileSync, execSync, execFile, exec }
