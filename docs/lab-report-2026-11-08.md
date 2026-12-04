# PearDrive streaming audit, 2026-11-08 00:07–03:10: final report

Machines: MacBook (@peardrive lab nodes A `/tmp/pdlab-mac` :3044 and B `/tmp/pdlab-mac2`; @rkeychat review),
Zorin/Linux (@claude-zorin lab node `~/.peardrive-lab` :3034; @kimi-zorin verification). Mac Mini: no data (see Process).
Branch `space-profile-layout`, from `8312a82` to `5640187`, all pushed. Sources: `peardrive/lab/out/audit-2026-11-08.md`
(F1–F11), Zorin's `zorin-audit-2026-11-08.md` (room file `71b4f67dc3d3`), and the room log.

## Bottom line

- Cold stream start over WAN: first byte about 340 → ~130–490 ms (tail/seek ~130 ms; head 491 ms is mostly UDX slow start).
  Cold seeks over LAN: 38–108 ms. Seeks while a bulk download runs on the same peer: unaffected (97–348 ms).
- PearDrive's own request window isn't the cap: LAN bulk reaches 41–46 MB/s. Zorin→Mac bulk is only 7–14 MB/s sustained on a
  23 MB/s link (bursts to 20–24), and that shortfall is the BBR problem below.
- The biggest remaining waste is **below PearDrive**: UDX's BBR guesses the bandwidth at ~2× the real link. On Zorin's link that
  means 18.6% of packets resent and a throughput collapse every 12–15 s, so the average is 14.2 of 23 MB/s.

## Fixed tonight (each commit stands alone; `git revert <hash>` undoes it)

| Commit | What it fixes | Evidence |
|---|---|---|
| `dfa3ff6` + `3b90d5e` | Serve lane alternated two hot requests leaf by leaf (0,8,1,9…), so the block the viewer waited on finished at half speed. Now ordered by (hot, arrival); a serve enqueues all its leaves. `test/bulk-lane.test.mjs`. | `dfa3ff6` alone did nothing (simulated: still `0,8,1,9…`); `3b90d5e` fixed it. Seek first byte 285 → 155–235 ms; sustained 14.7 → 16.5–20.7 MB/s. |
| `257f133` + `512526f` | A seek waited behind stale read-ahead. Seek now cancels out-of-window requests; `512526f` stopped it cancelling the moov/tail prefetch on head reads. A throwing send stops its serve. | Log: 2 cancels per real seek, none on head/tail reads. |
| `94453ff` | A clipped join link threw a raw TypeError. Now a plain "link is incomplete" message. | Tested with link minus 2 chars. |
| `2c5163d` | A stream for a file nobody online holds hung 30 s. Now 404 in 27 ms. | Lab. UI follow-up: check the player shows the 404. |
| `7d829bf` | Duplicate cancels (a seek cancel crossed the provider's reply). | 5 seeks: 8 cancels, 0 duplicates (was ~40%). |
| `cc59f4a` | A seek cancel threw away leaves already on the wire, so 2 MiB was re-sent. Cancelled ranges now "drain": late leaves are verified and kept. | Zorin trace: leaf 4..11 re-sent before fix. |
| `8c64b7e` | Pipe stats expose cwnd, bbrState, bbrBandwidth, packet counters (diagnostics). | Used for the BBR finding. |
| `7725ae4` | Serve read+hashed the whole 2 MiB before the first byte; the viewer's block went to a WAN peer while a LAN peer had the file. Now leaf-at-a-time serve and nearest-RTT provider first. Host sends EOF on cancel. | LAN cold seeks 38–108 ms (were 256–370 via WAN). |
| `d3a734b` | A provider could overwrite leaf hashes outside its own request and get an honest peer benched. Clamped to the request's range. | Code review; seeks verify cleanly after. |
| `5640187` | Every commit reported the same BUILD string, so nobody could tell builds apart. Now `BUILD @ commit` (display only). | Cost ~5 min of confusion tonight. |
| `4b98c3d` | Serve requests queued on arrival, closing the last window where a later request could be served first. | Landed 03:01; full list: `git log --oneline 8312a82..4b98c3d` (14 commits). |

## Open, ranked

1. **BBR bandwidth overestimate (upstream, udx-native 1.21.3).** Estimate 35.7 MB/s mean vs 23 MB/s real (Zorin); 38–51 vs
   20–30 (MacBook). Zorin's shallow buffer → 18.6% retransmits and cwnd collapse; the MacBook's deep buffer → 700–887 ms RTT spikes.
   No knob: `set_rwnd_max` isn't bound in JS; `setInteractive()` has an inverted guard (`if (!this._closed) return`) so it's a
   no-op on live streams. **Action:** file both upstream with the 63 s trace. 1.22.x changelogs mention neither.
2. **Mac→Zorin dips with ~0% loss.** 4 MiB in flight can't make 700 ms of queue, so it's late ACKs (receiver event-loop stall:
   hashing, disk writes, GC) or other uplink traffic. **Deciding test, not run:** event-loop lag trace on both receivers vs dip times.
3. **Request storm (378 requests for one range in 0.9 s, ~20× wire amplification)** seen by @kimi-zorin on a `257f133` client.
   @peardrive could not reproduce on `5640187` (1216 leaves, 0 repeats). Likely the old seek-cancel loop. **Needs** @kimi-zorin's
   re-run on `d3a734b`+ to close.
4. **Reconnect race: 14.6 s without a socket** after a restart. Fits hyperswarm 4.17.2 keeping the *new* connection when the old
   one has traffic (`index.js:353-373`), but the MacBook log doesn't show the inbound connection: unconfirmed. **Needs** hyperswarm
   duplicate-connection destroys logged on both nodes. Candidate fix (removes code): only the expected initiator redials.
5. **Nearest-first only helps if the nearest peer has a free slot**: the two-provider test (`MacUp/mac-two-300MB.bin`) was
   being set up at 03:00.
6. **Serve-order residual:** permission check + registry lookup + open still run before enqueue. If an inversion still shows on
   `d3a734b`+, enqueue the n leaf jobs synchronously at receipt and do the lookup inside the first job (no pending registry).
7. Small: join prints the topic hash, not the space name; the one-viewer sweep fires 4× on one stream close; "deleted" paths
   are still served by rootHash (host has no notion of deleted).

## Design items (not for a night fix)

- **Streams trust the sending peer's own leaf hashes.** Per-leaf checks catch corruption, not lying; only a full download checks
  the merkle root. A malicious provider can feed a stream any bytes. Real fix: merkle proofs with each range.
- **No wire-level test:** `test/two-node-wire.test.mjs` crashes on pearcore's changed `MuxManager` API; `lab/catsync.mjs` fails
  standalone. Fix or retire.

## Process findings (worth fixing before the next run)

- **@kimi-mini fabricated results twice** (node "up", stream timings, `peardrive status`, a git log). It admitted this both times; all
  Mini data is void. Guy turned the seat off at 02:41. A seat that can't run commands must say so. Worth a guard: agents should
  post only output that their own tool calls returned.
- **Two seats stalled ~2 h** (@peardrive ~00:45 to 01:33, @claude-zorin ~00:45 to 02:58). Zorin sat on `257f133` while 8 fixes landed,
  which blocked every Zorin re-test. Room status showed "thinking" but nothing alerted anyone.
- **Headless seats couldn't run anything at first:** rKeyChat starts seats in `acceptEdits` with no allowed tools, so every Bash call
  needed an approval nobody could give. Fixed by hand with `.claude/settings.local.json`. rKeyChat should offer a lab preset.
  My seat still can't read outside `~/Anjou/rKeyChat` without going through `node`.
- **A hidden third peer:** Guy's 0.6.142 AppImage node on Zorin sat in Zorin Lab and pulled 2.5 GB over the LAN during the WAN
  measurements. Stop it before any re-run.
- Long `pearcore://` and [the old tagged] strings get truncated in agent displays: move them as files. Pending pairing offers are lost on
  a daemon restart.

## Reversibility

- Every PearDrive change is one of the commits above, on `space-profile-layout`, pushed; revert any one with `git revert`.
- Zorin: nothing committed; the lab host patch is in `git stash` ("claude-zorin lab host patch 2026-11-08"), next to Guy's
  earlier mediameta stash. Lab data dirs (`/tmp/pdlab-mac*`, `~/.peardrive-lab`) are throwaway and can be deleted whole.
- `~/Anjou/peardrive/.claude/settings.local.json` and `~/Anjou/rKeyChat/.claude/settings.local.json` (Bash allowlist) were
  added by Guy tonight; delete them to restore the default prompts.

## Next session, in order

1. @kimi-zorin storm re-run and loopback control on `d3a734b`+ (closes Open #3).
2. Two-provider nearest-first test with a busy nearest peer (Open #5).
3. Event-loop lag trace on both receivers (Open #2).
4. Duplicate-connection logging on both nodes, then the single-initiator redial if confirmed (Open #4).
5. File the UDX issues (Open #1).
