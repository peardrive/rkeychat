# How a new project reaches your other devices

Written 2026-12-10, the day a project made on the MacBook stayed empty on the phone (Guy: "i added a project in the
Bitcoin Audible organization i created on my macbook didn't sync or get added to my phone", and: "find out and
understand the reason it failed and build or propose a SOLUTION and then have that new code AUTOMATICALLY and properly
download and sync the project"). It follows the code step by step. The function names are what to search for when
the lines have moved.

## The short version

1. You make a project on one device. That device writes the project's rules (who is in it, who may read and write)
   and adds your account's other devices to them.
2. It tells each of your other devices, in a project both already hold, "here is a new one, and how to reach it".
3. The other device joins: it writes the project down and says to every device it is connected to "I hold this one
   now".
4. A device that holds the project hears that and answers with the project's rules. Only from then on can the
   joining device read or say anything there. The history follows.

Step 3's sentence was said **once**. When it was lost, step 4 never happened and nothing tried again: the project
was on the list, empty, until the app was started again or the connection happened to drop and come back.

Since 2026-12-10 a project whose rules have not arrived **asks again by itself**, until they are there.

## The steps in the code

| Step | Where | What happens |
|---|---|---|
| 1 | `createProject` → `createRoom` → `enrollOwnDevices` (src/daemon.js) | The account's other devices are approved in the new project's record. |
| 2 | `enrollOwnDevices`, then `Room.#ingest` on the other device (`kind === 'invite'`, src/room.js) | An invite record goes into a project the two devices share; the other device raises `'invite'`. |
| 3 | `room.on('invite')` → `joinRoom` (src/daemon.js) → pearcore's `space.join` → `connection.update()` | The log line `joined "<name>" (invited via "<from>")`. pearcore sends one list of everything this device holds (a `SpaceHashList`) to one connection per connected device. |
| 4 | pearcore's `SpaceHashListHandler` on the holder | For each project both hold, the holder sends its rules (a `SpaceSync`). `Room.space()` gives the project only after that. |

Until step 4, everything the project tries to send is dropped on the joining device itself: with `RKEYCHAT_DEBUG=1`
each try is a line `[tx] <kind> (no space)`.

## What happened on 2026-12-10

From the phone's log and the MacBook's log, times in UTC:

- 16:39:54. The project is made on the MacBook (rKeyChat 0.3.22).
- 16:45:54. The phone joins it and sends its one announcement. A device that does not hold the project answers with
  its own list. The MacBook, the only device that holds it, sends nothing back: no rules, no refusal.
- The phone logs "no space" for the project thirteen times. It never says the announcement a second time.
- 16:44:54 to 16:53:14. The MacBook writes, four times, that it sees no device on that project.
- Between 16:53:14 and 16:55:09 the phone's connection drops and comes back. The first greeting of a new connection
  always carries the whole list. The MacBook answers, the project fills in.

**What is known:** the one announcement went unanswered, and nothing asked again. That is the fault, whatever lost
the announcement.

**What is not known:** why the MacBook did not answer. The likeliest reason is the next section, and the logs of that
day cannot settle it: the MacBook's pearcore wrote nothing when it dropped a message.

## A second fault, found on the way: the MacBook dropped messages by count

The desktop's pearcore (156a268) counts the messages each device sends and stops listening to a device that sends
too many: more than 100 puts it aside for one second, with no word to either side. The count was meant to start
again every second. It was set back once, when the app started, and never again. So **every hundredth message from a
device cost that device a second of silence, at any pace**: at ten messages a second, messages 101 to 110 and 211 to
220 were dropped (test/pearcore-rate-limit.test.js, which fails on the old copy).

The phone had sent the MacBook more than 150 messages in its first half minute. Its announcement falling into one of
those seconds is possible, and not proven.

The phone's pearcore and PearDrive's already carried the correction (a second that starts again with the first
message after it, per device). The desktop's vendored copy now has it too
(`vendor/pearcore-156a268-resume-rate-files-paths.tgz`, as the archive is named since 2026-12-27), and a drop writes one line, `Message dropped: sender is throttled`, on
the first and on every hundredth, so the next time can be read from the log.

## The ask-again (src/space-ask.js)

Every project, on every start, looks whether its rules are there (`askUntilArrived`, started at the end of
`Room.start`). A project that has them, which is every project but one just joined, stops at that first look.

One that does not have them says the announcement again and looks again:

- after 4 seconds, then 8, 15, 30, 60 seconds, 2, 5 and 10 minutes, and every 10 minutes from then on;
- on **every live connection** (`announceToAll`), not only on the one pearcore keeps on record for a device. Two
  devices that dial each other at the same moment each close one of the two connections as a duplicate, and each side
  can keep a different one on record; what is written to the other goes nowhere. (The same fault `#healSockets` in
  src/room.js works around for messages.)
- several projects waiting at once (a device that just signed in joins them all) share one announcement;
- with nobody connected nothing is sent and nothing is counted: the greeting of the next connection carries the whole
  list anyway.

It writes one line per ask, `[<project>] its rules have not arrived: asked again (n), on c connections`, and one when
they come, `[<project>] its rules arrived after asking n times`. When they come after an ask, the project says hello
at once, so the other devices see this one there.

No agent, no person, nothing to press, and nothing that costs a token: it is the app's own code on the desktop and
on the phone (the phone runs a copy of `src/`).

## What is proven, and where

On two practice devices on a private network on the MacBook (2026-12-10), one signed in to the other's account. The
first makes a project while the second is off; the second starts and joins.

| Run | The announcement after the join | Result |
|---|---|---|
| The code before | lost on purpose | On the list, empty after 90 seconds, "no space" 10 times. It filled in only when the second device was started again. |
| The code now | lost on purpose | Filled in 4 seconds after it was listed: `asked again (1), on 1 connection`. What the second device said there was heard on the first. |
| The code now | not lost | Filled in after 1 second, with no ask. |

The tests: test/rules-ask-again.test.js (the waits, the stop, every live connection, one shared announcement) and
test/pearcore-rate-limit.test.js.

**Not proven:** anything on the real devices. The MacBook has the code after a ship, the phone after an install, the
Linux machine after a pull. And the real cause of that one unanswered announcement stays a likelihood.

## Still open

- pearcore on the desktop keeps one connection on record per device and can pick the dead one. The phone's copy has a
  correction for that (keep the first live one, merge what each holds); the desktop's does not. The ask-again and
  `#healSockets` go around it. Bringing the correction over is on the roadmap.
- The roadmap's "A new project reaches the phone late and incomplete" (2026-12-04) has four pieces of its own (the
  card carries the organization, "catching up" on the page, asking for exactly the missing records, a log line per
  history request). They are not this.
