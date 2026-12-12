# Moving an account to a new key

A proposal, 2026-12-11, drawn on the live dev page first (Account, "Practice scenes"). **Since the evening of
2026-12-11 the move is built in the daemon and the page**, and proven on practice devices: see "What is built, and
what the practice proof showed" below, which also says where the built thing differs from the drawing. It has not
been run on a real device. That run is Guy's.

Guy, 2026-12-11: "figure out what the process is for migrating an account ... kicking out the MacBook key as a part
of this account, having my phone become the new root key for the account, and then signing back in with my
MacBook ... lay out the edge cases and the attack vectors here so that this feels foolproof."

## The picture

An account is one key and a tree under it.

```
ACCOUNT KEY   held on MacBook Pro 6          can add and remove anything below
  ├─ Guy phone        (signed in by the account key)
  ├─ mac-mini         (signed in by the account key)
  │    └─ kimi, an agent that runs there
  └─ zorin
```

- Authority only goes down. The account key can remove any device. A device can remove what runs on it. No device
  can remove the device beside it, and nothing below can touch the account key.
- In every project you own, the list of who is in it is written by the account key and by nothing else.
- A project somebody else owns lists your account key as "this person", with your devices under it.
- Every device remembers, per project, the account key it was told at the invitation. It accepts a member list
  signed by that key only. Nothing sent over the network can change which key a device trusts. This is the fact the
  whole plan stands on.

What is true today and the page does not show: which device holds the account key is not written anywhere the other
devices can read. The phone lists its devices flat because it does not know. Piece 1 fixes that.

Also true today, found while reading for this: a device that makes a project while it holds no account key makes
itself one. So a phone on which projects were made already holds a key of its own for those projects. Before the
real move, that is read on the phone (names and counts only), because it decides whether the phone "gets" a key or
"already has" one.

## What losing the key means, exactly

| | Still works | Stopped |
|---|---|---|
| Projects you own | every device and person already in them talks, sends files, runs agents | adding or removing anyone, ever again. The MacBook, back as a new device, cannot be let in |
| Projects others own | your other devices are still in them | the owner sees your account as before; your new MacBook cannot be put under it |
| The MacBook | its folders, its files, the records of every conversation | it cannot prove it is the MacBook: its own keys were in the same file |

Nothing that was said or shared is lost. What is lost is the pen that edits the lists.

## The move, step by step

Rule for every step: **the move only adds.** No record, key, project or file is deleted on any device at any step.
The old lists stay where they are, readable, and what was said under them stays verified against them.

1. **On a device that is in the account** (the phone): Account, the three dots on the account key's own row,
   "This key is lost…". (Also at the bottom of the page, under Emergency, for now.)
2. **The words first.** If the 12 or 24 words exist, type them on the device that should hold the key. The same key
   is back, nothing else changes, nobody else has to do anything. (The words are decided and not built: piece 7.
   Until then this step says so and goes on.)
3. **Where the new key lives.** This device, or another device of the account (that device shows a code and this
   one answers it: the same turned-around handshake as a sign-in, so a computer with no camera can receive it).
4. **What is carried**, shown as the tree before and the tree after, with numbers: the projects you own, the
   projects others own, the agents, and for each one what happens to it.
5. **The yes.** Both keys first: the old one with the device it is on, the new one with "this device", each as
   its first six and last six characters, so the person sees the key they are about to put their name on (Guy,
   2026-12-11: "this is at least one of the scenarios where I should actually see part of the key"). Then the risks
   in three lines, the name of the device whose key is being retired typed by hand, and a wait of a few seconds
   before the button answers. Friction on purpose.
6. **What happens then, by itself:**
   - A new account key is made on the chosen device and never leaves it. It is made when the yes step is shown
     (so the step can show it) and kept in memory only: nothing is written or announced before the yes, and a move
     that is left throws it away. When the key is made on another device, it is shown on both screens before the
     yes counts.
   - For each project you own, a new member list is started under the new key, in the same project: same name,
     same conversations, same files. It names the old list and the point where it takes over, so history is one
     line and not two.
   - The device that made the move is in at once, with the agents that run on it.
   - Every other device of yours is told. It does nothing until its person says yes on that device (step 7).
   - Every other person is told. They see nothing new from you until they verify (step 8).
   - Every owner of a project you are a guest in gets an ask: "this account moved to a new key".
7. **Each of your other devices asks its person:** "Your account moved to a new key on Guy phone. Was this you?"
   with the new key's short code to compare against the phone's screen. Yes: it follows, with its agents. "It was
   not me": it stays where it is and marks the moving device as not trusted.
8. **Each other person** gets a security alert, and your new key waits for their approval (below). On your side
   each of them is a line, "waiting for verification", that opens what to do with that person and the words their
   own screen shows; it turns to "verified" with what they checked.
9. **The MacBook comes back as a new device.** It shows its code, the phone scans it, both say yes. Then the
   MacBook looks at what it has: for each project it finds the folder that belongs to it and the files already in
   it, checks them by their hashes, and downloads only what is missing. The old database is moved aside, kept, and
   never deleted.

## The other person's side

For them your new key is a stranger using your name. That is the right first reading, and the software keeps it
until they decide otherwise.

- **Waiting for their approval.** From the moment the move is announced, nothing from the new key is shown as
  yours, wakes an agent, or gets a file, on their device. They see one line: "@guy is changing their account key",
  and behind it: "You need to approve this. Are you certain this is still guy?" (The first drawing said "held
  back"; Guy, 2026-12-11: "I don't really know if holds you back. I think it's just as waiting for approval or
  waiting for verification." The mechanism is the same, the word is theirs to act on.)
- **The same steps on both sides.** Reach each other a way used before today; read the six digits from the
  mover's screen; tick what was done; approve. The mover's screen shows the friend's words, so both read the same
  thing during the call.
- **Verify.** Four boxes and a meter, with the three answers (approve, decide later, refuse) always on screen:
  - We compared the new key's short code, and it matches. *(the only box that proves the KEY)*
  - We spoke on a call, on a number I already had.
  - I saw them in person.
  - They confirmed on another channel I already used with them.
- **Why the code matters most.** The other three prove your friend is moving a key. They do not prove THIS key is
  the one. Someone who knows you are about to move can announce their own key the same hour. Only the code tells
  the two apart. So: no code compared, never more than "weak", however many other boxes are ticked.
- **Allowed with a warning.** They can let you in with nothing ticked. The button is red, says what it is, and asks
  twice. Their project, their choice.
- **In twenty projects with twenty people** you wait twenty times and each person verifies once (not once per
  project). Nobody can do it for them.
- **Undo.** Letting a moved account in is an ordinary line in the list. It can be taken back the same way, at once.

## The agents

- An agent on a device that says yes comes along with its own key. Nothing new to make.
- An agent of a project keeps its key in the project's folder. The MacBook's project folders are intact, so those
  agents come back as themselves when the MacBook is back, with their sessions.
- An agent whose key was in the lost file gets a new key and the same name. It reads the history and the files like
  anyone who joins late. (Guy: "a fresh key with context".)
- Until its device has said yes, an agent is held back like the device.

## What can go wrong, and what answers it

| # | The case | The answer |
|---|---|---|
| 1 | A stolen or tampered device of yours says "the key is lost, I am the account now" | No device follows by itself. Each asks its person, on its own screen, with a code to compare. The real key, if it still exists, removes the liar in one press |
| 2 | The key is truly lost AND one of your devices is hostile | Nothing above the two exists to judge. Each device and each friend chooses by verifying you. This is why the words (piece 7) come before anything else: with them there is always a judge |
| 3 | Someone talks you into doing the move ("support needs you to press this") | The yes screen says: nobody ever needs you to do this. The typed name and the wait give the second thought time to arrive |
| 4 | A false app asks for your words | The words are typed in one place only, on the device that will hold the key, and the app never asks for them at any other moment: not at start, not in a message, not at an update. The page that takes them says so |
| 5 | A friend is tricked into verifying a false "you" | The meter is honest about what was proven; the code box is the gate to "strong"; a weak yes is theirs to undo |
| 6 | The old key turns up after the move (a backup, the old Mac) | Every device that followed the move shows an alarm if the old key signs anything after the takeover point: either it is you and the move was not needed, or someone has it. Never merged in silence |
| 7 | A device was off during the move | It is asked when it returns. Until then it stays on the old list, which still works among the devices that are on it |
| 8 | A friend never verifies | You stay held back there. Your other devices that have not moved still speak for you in that project under the old key |
| 9 | Two of your devices both start a move | Two new keys. Each device follows the one its person confirms; the page shows both and says which one this device took. The other is retired by the first one's holder |
| 10 | The move is started and abandoned half way | Nothing was deleted. A device that has not said yes is exactly where it was. The new lists stay unused |
| 11 | The phone itself breaks during or after the move | The same loss again, one device later. The words (piece 7) or a second device able to receive the key must exist before the real run counts as safe |
| 12 | The save of the new key fails or is cut off | The config is written beside and renamed, and the one before is kept (built today). The move reads the key back from disk before it tells anyone |
| 13 | An agent on a device that has not confirmed acts in a project | Held back with its device, on the devices that moved; unchanged on those that did not |
| 14 | An owner lets the new key in, and the old key was not lost but stolen | The owner's yes also cuts the old key in their project, as "removed" (undoable). If you say stolen, that is the separate "this device is stolen" cut, which cannot be undone |

## What is built, and what the practice proof showed (2026-12-11)

Guy, 2026-12-11: "build 3 virtual devices, do a normal account creation with one as root, create a bunch of rooms
and projects. then "lose" the root key, and do the migration to get all of the rooms, spaces, agents, and the rest
updated and synced to a new set of devices with one of the old keys as the new root. Without losing any data."

**The proof.** Five daemons on a network of their own (`scripts/practice-network.mjs`), never the real one: the
account made on `mac`; `phone` and `zorin` signed in the normal way; four projects with conversations, messages
from every device, files and three agents; a friend, `bob`, on a device of his own in one of them; a project the
phone made by itself, so the phone already held a key of its own. The mac's config was then overwritten the way it
really happened. The move was made **through the Account page on the phone**, with zorin switched off, and was cut
off twice on purpose. Zorin answered "was this you?" on its page, bob verified on his, a tablet was signed in under
the new key, and the mac came back as a new device. Every device ended with the same conversations, messages and
files; nothing was fetched twice; no file under any data folder was smaller or gone.

It is kept and can be run again: `node scripts/proof-account-move.mjs` (about two and a half minutes, 123 checks,
its own temporary folder and network; `UI=0` uses the terminal tool instead of the page). Not part of `npm test`.

**How it is built** (`src/account-move.js`, and "moving the account to a new key" in `src/daemon.js`):

- **The new key is the key the device already has**, when it has one (a device makes a key of its own with the
  first project it creates). Otherwise one is made. It is saved and read back from disk before anything is said.
- **Each project gets a new member list and a new pearcore space**, and keeps its identity, name, conversations,
  records and files. A new space is not a choice: only the device that made a space can change who reads it, and
  that device is the lost one. The old list and the old space are kept, beside the new ones, for ever.
- **A signed statement** joins the two: "list <new key> takes over this project from list <old key> at entry N",
  with the keys that do not come along (the lost key and what was on the lost device). It is said in the project
  as a record every device already in it can hear.
- **Another device of the account** hears the statement and does nothing but ask its person. Yes: it follows in
  every project, with its agents, and the mover lets it into the new spaces. No: it stays, and says so on its page.
- **A friend's device** shows "is changing their account key" and waits. Approving is one answer per person and
  covers every project the two share. It can be approved with nothing ticked (red, asked twice); the six digits
  are the gate to "strong".
- **The lost computer** starts as a new device (`rkeychat init`, or the first-run page): what was in its data
  folder is moved aside by the app and kept, it is signed in like any device, and it takes in the records it
  already had without fetching them again.

**Where the built thing differs from the drawing. To decide, not hidden:**

- **"Waiting for verification" withholds less than the drawing said.** Until a friend approves, their device
  takes nothing that only the new key vouches for: the new member list, a device signed in after the move, an add
  or a removal. It goes on hearing the devices it already knew, the mover's phone among them, because the old list
  still names them. The drawing (and the section above) says nothing from the mover is shown at all. Silencing a
  device the friend already trusted would cut a conversation in the middle for a move that takes nothing from
  them; the full quarantine is one rule away if Guy wants it. The page says what is built ("they hear the devices
  they already knew, and nothing the new key adds"), not what was drawn.
- **There is no separate dry run.** The plan step (step 4 of the flow; `rkeychat account move plan`) reads
  everything, shows what would be carried and both keys, and writes nothing. Nothing is written before the yes.
- **No waiting time; any device of the account may start a move; one verification per person; the retired key
  stays in the tree.** The five open questions below were taken as drawn.

**Faults the proof found, all fixed, each with its test** (the first two and the last are older than the move;
the first two explain projects that stayed empty before today, the last a file that stayed "Not downloaded"):

1. A guest who joined by an invitation never got the project: leaving the invitation's space deleted the
   project's link (lesson `leaving-one-space-deleted-the-link-of-the-next`).
2. Two changes to a space's read list at the same moment left every reader in it twice, and no device accepted
   that space again (lesson `two-changes-to-a-space-at-once-broke-its-signature`).
3. A device stopped between writing the move and saying it would have held a moved project nobody was told
   about. Every opening of a project now looks, and says it.
4. A move that could not reach every project left the rest with no way to finish from the page. The page now
   says how many are still on the old key, and "Move them too" takes them. A project that fails stays whole on the
   old key.
5. The page took any device with a key of its own for the holder of the account key, so a phone that had ever
   made a project was never offered "This key is lost…" (lesson `a-key-of-its-own-was-taken-for-the-account-key`).
6. A file shared while the move was going on stayed "Not downloaded" on one device until another device connected:
   its message had come before the word of who holds it, and nothing looked again when that word came. Older than
   the move too (lesson `a-shared-file-waited-for-the-next-device-to-connect`).

**What the proof does not show, and what is not built:**

- The real network, the real phone (the daemon there runs in Bare, not Node), and 22 projects instead of 4.
- Every device has to run this version to follow. An older one hears a record it does not know and stays put.
- The mover is not told when a sibling answers "it was not me". The alarm for the old key signing after the
  takeover is raised in the daemon and has no screen yet.
- Projects somebody else owns (the guest case): the owner is not asked yet. The mover is still in them under its
  device's old standing.
- A second move, a host-only device as the mover, the key made on another device, the 12 or 24 words, a waiting
  time, taking back an approval after the switch, and removing a member who never followed: not built.
- The lost key stays on the read list of the old spaces until everyone has followed. If it was stolen and not
  lost, it reads what is still said there.
- Records only the lost device held and never sent are not taken in. On a returned computer, each project is
  bound to its folder again by hand, and an agent whose key was in the lost file is added again by name.
- A project's seat with a coding agent on the lost device was not part of the proof.

## Guards for the real run

The phone is the record everything is restored from. So, in order:

1. The whole move is proven on the practice profile and with two practice devices on the practice network, with
   the "lost config" made the way it really happened, before any real device runs it.
2. A dry run on the phone: the same screens, ending in a list of exactly what would be written, and nothing written.
   (As built: the steps before the yes are that. The plan reads everything and writes nothing; leaving the window
   at any step before the yes leaves the phone exactly as it was.)
3. The phone's config is kept before the first write (built today: every save keeps the one before, and one a day).
4. Add only. The move has no delete in it. A test fails if any file under the data folder is smaller or gone after it.
5. The MacBook is not touched until the phone's move is confirmed by a second device.

## Open questions for Guy

(Not answered before the build. Each was taken the way it is drawn: 1 no wait, 2 any device of the account, 3 a
friend may approve with nothing ticked, 4 per person, 5 shown for good. Each is a small change to turn.)

1. **A waiting time?** Should a move take effect on your own devices only after, say, a day, during which the old
   key can cancel it with one press? It costs an honest person a day and takes case 1 from "each device must be
   careful" to "the real key just says no". My lean: no wait when you confirm on each device by hand, since that
   is already the check.
2. **Who may start a move?** Any device of the account, or only ones you marked "may receive the key" in advance?
   The second is safer against case 1 and needs you to have thought of it before the loss.
3. **Strong by default?** May a friend let you in with nothing ticked (your words: "like a password that says
   123"), or is the code comparison required and only the other three optional?
4. **One verification per person, or per project?** Drawn as per person.
5. **The old key after the move:** shown forever in the tree as "retired", or folded away after a time?

## The pieces

0. The shared pieces every screen of this is made of: a window that never leaves the screen, a process in steps,
   the two keys, a name typed to confirm, numbered instructions, a line with its standing. (staged for PearKit,
   2026-12-11, after the first walk-through)
1. The tree on the Account page, and each device saying who signed it in. (drawn)
2. "The account key is lost": the flow on the device that takes the key. (drawn)
3. The new member list that takes over from the old one in a project you own. (built 2026-12-11, with a new
   space beside it; pieces 1, 2, 4, 5 and 6 built the same day, on practice devices only so far)
4. Your other devices' "was this you?". (drawn, built)
5. The other person's alert, hold and verification. (drawn, built: see what "waiting" withholds, above)
6. The MacBook back: sign in, find its folders and files, download only what is missing. (drawn; built except
   binding the folders again, which is by hand)
7. The 12 or 24 words.
8. The config never written blind. (built 2026-12-11)
