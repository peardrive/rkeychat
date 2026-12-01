// The boot log is how the Mac reads why the phone failed (xcrun devicectl … copy from … Documents/boot.log), and
// that copy stops at 20 MB: on 2026-11-30 the log was 23.5 MB, written since October, and its newest week could
// not be read on the day it was needed. So at each start a log past `max` keeps only its last `keep` bytes, from
// the first whole line.
import fs from 'fs'

export function trimLog (file, { max = 8_000_000, keep = 2_000_000 } = {}) {
  try {
    const { size } = fs.statSync(file)
    if (size <= max) return false
    const buf = Buffer.alloc(Math.min(keep, size))
    const fd = fs.openSync(file, 'r')
    try { fs.readSync(fd, buf, 0, buf.length, size - buf.length) } finally { fs.closeSync(fd) }
    const nl = buf.indexOf(10)
    fs.writeFileSync(file, buf.subarray(nl + 1))
    return true
  } catch { return false }
}
