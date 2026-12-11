# How a device signs in to your account

Written 2026-12-09, the day the direction was turned around (Guy: "the linux should give a key that i can scan,
which gives me their public key and connection space, which i sign and then return in a handshake inside that
temporary space"). It follows the code step by step and assumes nothing. Line numbers are those of that day; the
function names are what to search for when they have moved.

Changed the same day: **the new device now asks its own person before it signs anything** (Guy: "I think a simple
'confirm' from the original device is safe and not too painful. Let's then check the details before signing the
opposite side of the handshake. Don't trust, verify and all that."). That is step 5 below.

Two devices are in the story:

- **the new device** (say, the Linux machine): has rKeyChat, is not on your account yet;
- **the account's device** (say, the MacBook): the one that holds your account key.

## The short version

1. The new device shows a code (a link and its QR). Nothing is typed or pasted on it.
2. The account's device scans or pastes that code. It learns the new device's key and where to meet it.
3. The account's device goes there and says "I am @guy's account", signed with the account key.
4. The new device checks that signature and shows you who answered: the account's name and key, the answering
   device's name and key. The account's device shows the same two keys. **You say yes or no on the new device.**
   Until that yes it has signed nothing and sent nothing but "I heard you".
5. On a yes, the new device sends a request: its own key, and the key of each name on it, each saying in writing
   "I agree to be under that account".
6. The account's device shows you the new device's name and key. **You say yes or no there.**
7. On a yes, the account key writes the new device into the member record of every project you own, and sends
   back where those projects are.
8. The new device joins them. The meeting place is thrown away.
9. Every project you make later reaches the new device by itself.

Two yeses, one on each device, each after looking at the other one's keys.

## The words

**A key.** A pair: a secret half that never leaves the device it was made on, and a public half anybody may see.
The secret half signs; the public half lets anyone check a signature. "A device's key", written out, means the
public half. Nothing in this whole process ever sends a secret half anywhere.

**The three kinds of key on a device.**

| Key | What it is | Made where | Kept where |
|---|---|---|---|
| **The device key** | The device itself. The same key the network layer (pearcore) uses to connect and to sign every message the device sends. | When the daemon first opens pearcore: `openCore`, `src/daemon.js:46`. pearcore makes an account and its key pair; `deviceSigner` (`src/config.js:161`) turns its secret into a signer. | In the data folder, under `pearcore/`. |
| **A name's key** (a session key) | One per name that lives on the device: you (`guy`), each agent. It signs that name's messages. | `addParticipant`, `src/config.js:71` (`generate('ed25519')`, line 75). | In `config.json` (a project agent's is in its project folder). |
| **The account key** (the root) | Your account. One key, made once, on your first device. Every project you make hangs off it, and it alone writes who is a member. | `root()`, `src/daemon.js:92`: made the first time it is needed (your first project), `generate('bip340')`. | In `config.json` of that one device, as `root`. It is never copied to another device. |

So "this device is on my account" does not mean it holds the account key. It means **the account key has signed a
statement that names this device's keys**, in each project's member record.

**A space.** pearcore's word for a shared place: a set of devices that find each other on the network under one
topic and pass signed messages. A project is a space that lasts. A sign-in uses a throwaway one.

**A link** (`pearcore://…`). The address of a space, as text. It holds three things: the public key of the device
that made the space, the space's name, and a random number made for that space. That is all (`readLink`,
`src/login.js:67`). rKeyChat puts the purpose in the space's name: `rkeychat-invite:…` is an invitation to a
project, `rkeychat-device:…` is a new device's sign-in code (`src/login.js:62-64`). So a device knows what a link
is for before it does anything with it.

**A project's member record** (the chain). A list, kept with each project (`chain.json` in the project's store),
where every line is a signed statement: "this key is a member, with these rights, under this label" (an
enrollment), or "this key is out" (a revocation). Lines are only ever added. Every device in the project holds
the list and checks every message against it: a message from a key the list does not name is dropped. Only the
account key that owns the project can add a line for a new member. The library that defines these statements and
checks them is rKey.

**A consent.** A short statement a key signs about itself: "I agree to be enrolled under this account key".
An enrollment is only valid with the consent of the key it names inside it. That is why a device cannot be put on
an account it never asked for.

**A room's card.** Four things: the project's name, its link, the account key it belongs to, its topic
(`roomCard`, `src/room-card.js:17`). Whoever holds a card can reach the project's traffic, so a card is only
handed to a device that has just been made a member.

## Step by step

### 0. Before anything: what each device already has

The new device has a device key (made the first time rKeyChat ran) and, usually, a name with its key, because the
first-run page asks for a name. It has no projects of yours and nothing signed by your account.

The account's device has its own device key, your name's key, and the account key.

Only the device with the account key can add a device. The shell knows which one that is from `device.root` in
`GET /api/state` (`src/server.js:265`); on any other device the Account page says "Devices are added from the
device that holds your account key".

### 1. The new device shows its code

*What you do:* Account, "Sign this device in", "Show code" (or on a first run, "Sign this device in" on the Ready
step; or `rkeychat login` in a terminal).

*What happens:* `POST /api/login/show` (`src/server.js:1013`) calls `show()` (`src/login.js:319`).

- It makes a throwaway space named `rkeychat-device:` plus three random bytes, open to read and to speak for
  anyone who holds its link (`permissionRead`, `permissionBroadcast`). pearcore makes the random number for the
  link at the same moment.
- It remembers: the space's topic, the link, that number, an expiry one hour away, status `waiting`.
- It gives the page the link and a QR picture of it (`withQr`).

*What you see:* the QR, the link, "This device: zorin, key 4665a6ec194a…", and "Waiting for your other device".
The code is good once and for an hour. "Take the code away" (`unshow()`, line 347) leaves the space, and the code
is dead; if a device had already answered, it is told so and stops waiting.

Only this device's own page can ask for the code or see it: the routes refuse a caller from another machine, and
the event that tells the pages the status changed carries no code (`src/server.js:209`, `1017`).

### 2. What is in the code

Decoded, the link says:

```
publicKey   the new device's key (it made the space)
spaceName   rkeychat-device:a1b2c3
nonce       a random number, made for this space, shown nowhere else
```

No account, no name, no secret. Three uses follow from it: the **key** tells the account's device who it must be
talking to; the **name** says this is a device asking to be signed in, not a project invitation; the **number**
is something only a device that saw this very code can know.

### 3. The account's device reads the code

*What you do:* Account, "Add a device". On a phone the camera opens; on a computer there is a field to paste the
link and a button for the computer's camera. Or `rkeychat device add 'LINK'`.

*What happens:* `POST /api/login/add` (`src/server.js:1026`) calls `add(code)` (`src/login.js:421`).

It refuses, with the reason on screen, when:

- the link is a project invitation (`"that is an invitation, not a new device's sign-in code"`);
- this device has no person on it, or does not hold the account key (line 428);
- the key in the code is this device's own (line 429: you scanned your own screen);
- the new device already said no to that code, or took it away ("that code is over … Show a new code on the new
  device"): said at once, without calling into an empty space.

Otherwise it joins the new device's space with the link (`core.space.join`), and writes down an entry for it
(an "offer", kept in `invitations.json` so it survives a restart): the space, the number from the code, and
`host`, **the key from the code**. That last one is the anchor for every later check.

### 4. The account's device says who it is

`#hail()` (`src/login.js:467`) sends one message into the space, type `device-hi`:

```
root        the account's public key
name        the account's name (guy)
device      this device's key, deviceName: its name (macbook)
proof       a signature, made BY THE ACCOUNT KEY, over this space's topic and the number from the code
```

`proof` is `signProof(root, topic, nonce)` (`src/login.js:82`). It says two things at once: "whoever sent this
holds the secret half of that account key" and "they saw your code" (the number is in what was signed, and the
topic ties the signature to this one space, so it cannot be reused anywhere else).

The two devices may take a few seconds to find each other on the network, and a message said into an empty space
is lost. So it is said again: every 3 seconds for the first minute, then every 30 seconds, until the new device
answers "I heard you" (`KNOCK_FAST`, `KNOCK_CALM`, `FAST_FOR`).

### 5. The new device checks it, and asks ITS person

`#onShown()` (`src/login.js:502`) receives `device-hi`.

1. **It checks the proof** (`checkProof`, line 512) against the account key the message names and its own number.
   A wrong or missing signature: ignored, without a word.
2. **Once only.** The first account to answer has the code. A second one is told "that code has already been
   used"; after the hour, "that code has expired".
3. **Could it take that account's name at all?** (`#loginRefusal`, line 732, which changes nothing.) If the device
   is already somebody else **and is in projects**, it refuses and both screens say why: "this device is already
   @bob and is in 1 room(s) …". (Until the turn-around that refusal went to a log file and both sides waited for
   ever. This is what "no activity or change" on the Linux machine was.)
4. **It stops there and asks you.** It writes down who answered (the account key, the account's name, the
   answering device's key and name), sets its status to `confirm`, and sends one small message back, type
   `device-seen`: "I heard you, my person is looking". At this point the new device has **taken no name, signed
   no consent and sent no request**. The only things it has said are that it exists and that it heard.

*What you see on the new device:* "Is this your account?", `@guy  account key 9c41d07be25a…`, "Answered from:
macbook, key 71f3a8c02d6e…", with **No** and **Yes, sign in**. In a terminal, `rkeychat login` prints the same two
lines and asks `[y/N]`.

*What you see on the account's device:* "Say yes on the new device first", and its own two lines: `@guy  account
key 9c41d07be25a…`, `macbook  key 71f3a8c02d6e…` (`add()` returns them as `self` once it has `device-seen`).
**The two screens show the same two keys, or something is wrong.** The names are only what the other side says;
the keys are what it proved: the account key by the proof in step 4, the device key because pearcore signs every
message with it.

A **no** (`refuse()`, line 398; `POST /api/login/show/refuse`) ends the code. The account's device is told ("the
person at the new device said no") and stops waiting. Nothing was signed, so there is nothing to undo. The same
happens if the code is taken away or its hour runs out while the question is open.

### 5b. Your yes on the new device: it asks to be signed in

`confirm()` (`src/login.js:363`; `POST /api/login/show/confirm`; `rkeychat login confirm`, or `rkeychat login --yes`
for a script that has no person to ask).

1. **It takes the account's name** (`#becomeIfLogin`, line 740). If the device has no person yet, or one with no
   projects, it gets a fresh key for the name `guy` (the old name's key is kept aside, never thrown away).
2. **It builds the request** (`joinRequest`, `src/room.js:1678`):

   ```
   device        the device key, the device's name, and the device key's consent to the account key
   participants  for each name on the device (you, each agent): its key, its name, human or agent,
                 and that key's consent to the account key
   ```

   Every consent is signed by the key it is about. Nothing here is signed by the account, and nothing gives the
   device any right yet: it is an application. This is "the opposite side of the handshake", and it is signed
   only now.
3. It sends the request in the space, type `device-req`, addressed to the device that answered (`to`), and says
   it again on the same rhythm until it is answered. Its screen changes to "You said yes here. Now say yes on
   macbook, after comparing this device's name and key with its screen."

A "you are in" (`login-ok`) from the account's device counts only after this yes (line 551): an account that
answers and at once says "you are in" signs nothing in.

### 6. The account's device checks the request and asks you

`#onScanned()` (`src/login.js:568`) receives `device-req`. Three checks, all against the key from the code:

1. **The sender is that key.** pearcore signs every message with the sending device's key; a message from any
   other device in the space is ignored (line 571).
2. **It is addressed to this device** (line 577). Everything said in the space reaches everyone holding the code,
   so an answer meant for someone else is not taken.
3. **The key that asks to be enrolled is that key** (line 598). The device cannot ask on behalf of another key.

Then it raises the question: the event `login-ask`, with the new device's name, its
key and the names that would sign in.

*What you see:* `Sign "zorin" in to your account?`, the key `4665a6ec194a…`, "Signs in with: guy (human)", and
the same question under Home, Needs you. **Compare the name and the key with the new device's screen.** That
comparison is the human half of the check: it is how you know the code you scanned came from the machine in front
of you.

Nothing has been given at this point. "No" (`deny()`, line 293) tells the new device it was refused.

### 7. Yes: the account key writes the device into every project

`POST /api/login/grant` calls `grant()` (`src/login.js:226`), then `#letIn()` (line 253).

For **every project this account owns**, it calls `room.approve(request, { asOwner: true })`
(`src/room.js:720`). In each one, the account key signs and adds lines to the member record:

| Line | Label | Rights | Meaning |
|---|---|---|---|
| the device key | `device:zorin` | `bind`, `host` | this machine may carry the project's traffic |
| your name's key on that device | `guy@zorin` | `bind`, `chat`, `admin` | messages signed by this key are yours: it may post and steer |
| each agent's key on that device | its name | `bind`, `chat`, `agent` | that agent may post |

Each line holds the consent from step 5b inside it. The rule that makes the new device *you* and not a second
person named guy is `ownDevice` (`src/room.js:745`): a human of the owner's own name, arriving through a device sign-in,
is enrolled as a key directly under the account key, labelled `guy@zorin`.

The member record travels with the project, so every device in each project learns of the new lines by itself
and starts accepting the new device's messages.

### 8. The projects are handed over, and the new device joins

Still in `#letIn()`: one message into the space, type `login-ok`, with the card of every project it just wrote
the device into. This is the only moment a project's link crosses the throwaway space, and it happens after the
device is already a member.

On the new device (`#onShown`, line 551): it keeps **only the cards whose account key is the one that answered
in step 4**, joins each (`#joinRooms`, line 487, then `joinRoom`, `src/daemon.js:1020`: join the project's space,
write it to `config.json`, open it), and its screen says "Signed in to @guy: 5 projects". Five seconds later it
leaves the throwaway space; the account's device closes its side after thirty.

From here the new device is in each project as itself: it reads the member record, sees its own lines there, and
its messages are accepted by everyone.

### 9. Afterwards: a project made later

`createRoom` ends with `enrollOwnDevices` (`src/daemon.js:852`, `861`). It looks, in the other projects of the
same account, for every device enrolled as `device:…` with a `guy@…` beside it, writes the same lines into the
new project (the consents are the ones already on record, nothing is asked again), and sends that device the new
project's card through a project it is already in (`sendInvite`, `src/room.js:1033`). The device takes the card
only if it comes from the same account (`src/daemon.js:158-165`) and joins. Account, "Bring every device into
every project" runs the same thing by hand.

## The messages, in order

| # | From | Type | Holds | Signed proof inside |
|---|---|---|---|---|
| 1 | account's device | `device-hi` | account key, account name, its device key and name | the account key over (topic, number) |
| 2 | new device | `device-seen` | nothing: "I heard you, my person is looking" | |
| | | *the yes on the new device* | | |
| 3 | new device | `device-req` | the request: device key and each name's key | each key's consent to the account key |
| 3' | new device | `device-refused` | the reason (already somebody else; its person said no; the code was taken away or ran out) | |
| | | *the yes on the account's device* | | |
| 4 | account's device | `login-ok` | the projects' cards | (the enrollments themselves are in each project's record) |
| 4' | account's device | `login-refused` | the reason | |

Every message is also signed by the sending device's key, by pearcore.

## What each check stops

| Someone who … | … is stopped by |
|---|---|
| found the space without seeing the code | not knowing the number: the proof fails (step 5.1) |
| saw the code but holds no account key | being unable to sign as an account (step 5.1) |
| saw the code and answers in the space as if they were the new device | the sender must be the key in the code (step 6.1) |
| is the new device, but asks for another key to be enrolled | the key asked for must be the key in the code (step 6.3) |
| scans the same code second | used once (step 5.2) |
| saw the code and holds an account key of their own (a real account, but not yours) | you, on the new device: the account's name and key and the answering device's key are shown, and nothing is signed before your yes (step 5.4) |
| answers and says "you are in" without waiting for your yes | a `login-ok` counts only after the yes on the new device (step 5b) |
| answers `login-ok` with cards of some other account | only cards of the account that answered are joined (step 8) |
| shows you a code from a machine that is not the one in front of you | you: the name and the key on both screens (step 6) |

## Leaving an account

Built 2026-12-10. Guy: "lets go ahead and build the way to EXIT an account and then sign back in", and: "by exit i
mean the device itself can "sign out" or the main/warm key can also kick it out. leaving should work from both
sides". It follows the removal rule of 2026-12-02 ("i want nothing to feel trapped or irrevocable in this system"):
both ways out have the way back beside them, and the way back has no wait.

### The short version

- **Sign out** is pressed on the device that leaves. **Remove** is pressed on the device that holds the account key.
- Both end in the same place: in every project the account owns, the account key cuts that device and the owner's
  person on it. The device stops receiving those projects, nothing it says there is accepted, and it takes them off
  its own list. The folders on it stay.
- **Signing in again is the ordinary sign-in** (the code on the device, a yes on each side). The same keys are let
  in again, with no wait, as often as you like.
- The devices that left stay listed on the account's device, with what happened and "Sign in again" beside them.
- **Everything that runs on the device leaves with it, at once**: its agents are locked out in the same act. The
  owner can say "keep the agents" on the device that holds the account key, at the removal or afterwards, and lock
  them out again, each with one press and no wait ("The agents on the device", below).

### What "in the account" means in the record

There is no account record. A device is in the account because, in each project the account owns, two lines stand
under the account key: `device:<name>` (the device's own key) and `<person>@<device>` (the owner's person on it).
Leaving is the account key's cut of those two lines, in every owned project (`Room.removeDevice`, src/room.js).
Only the account key writes to a project's record, so only the device that holds it can make the cut.

The member rules know three reasons for a cut (removed, compromised, banned) and none was added. Both ways of
leaving are a plain "removed". **Which way it was** is kept outside the record: on the account's device in
`devicesOut` (a name, a date, "signed out" or "removed": nothing else), on the leaving device in `signedOut`.

### Remove: from the device that holds the account key

Account › Your devices › **Remove** on a device's row, or `rkeychat device remove NAME`
(`Daemon.removeDevice`, `POST /api/devices/remove`).

1. The dialog says where it applies (every project you own), that the folders on that device stay, and that it can
   be signed in again at any moment.
2. For each owned project: the cut is written, **sent**, and only then is the device taken off the list of who may
   read (pearcore sends nothing to a device that is off that list, so the order matters: the device has to hear
   that it is out).
3. The removed device reads the cut in the record (`Room.leftAccount`), writes down "removed from @account", takes
   the account's projects off its list, and its Account page says so with **Sign this device in again**.
4. The account's device lists it under the devices: "You removed it today · not in your account", with **Sign in
   again**.

Never itself: the device that holds the key cannot remove itself. Never sideways: a device that was signed in holds
no account key and removes nobody. Never a guest's computer: that is "Remove…" on the person, in the project.

### Sign out: from the device that leaves

Account › Leave this account › **Sign out**, or `rkeychat logout` (`Daemon.signOut`, `POST /api/account/signout`).

1. The device writes a signed note, `device-out`, into every project of the account: "this device signs itself
   out", with the device's key and a number for this sign-out. Only the owner's own person on that very device may
   write it (`Room.personOn`); a note from anybody else is not admitted.
2. It takes the account's projects off its own list at once. It does not wait for an answer.
3. The device that holds the account key reads the note and makes the same cut as a Remove, recorded as "signed
   out" (`#deviceOutSaid`).
4. If no device of the account was connected to hear the note, the device says so. It is out on its own side; the
   account goes on listing it until the note is heard or it is removed there.

The device does not cut itself in the record. A key that cut itself has to give a fresh consent to come back; one
the account key cut is simply let in again.

### Coming back

The ordinary sign-in, steps 1 to 8 above. Two things make it safe to do at once:

- **An old sign-out cannot put the device out again.** The request carries the numbers of the device's earlier
  sign-outs; the account's device marks them as done (`voidOuts`). A note that arrives late is then ignored.
- **A grace of five minutes after a sign-in.** For a moment the new device can hold a record that still says "out"
  (the old one, before the newer one arrives). In that time such a record is taken for an old one and looked at
  again when the time is up (`#leftAccount`, `SIGN_IN_GRACE`).

### A device that was off when it was removed

A device that is connected hears the cut just before it is taken off the list of readers. One that was off never
hears it: from then on nothing is sent to it, the record that says it is out included. It would go on listing the
projects, and saying "signed in", for ever. (The first two-device proof of 2026-12-10 showed exactly that: 90 seconds
after its start it still listed three projects.)

So when a device that the record says is out connects and announces that it holds a project, **any device still in
that project tells it**, on that one connection (`Room.#tellOut`, src/space-tell.js): the member record up to the
statement that took it out, and nothing written after. The record is signed by the project's key, so the device
checks it like any other. No agent, no person, nothing to press.

- A device that has just started connects before its projects listen. So the telling is said again after 5 and
  25 seconds, while that device is still connected and still out.
- It is told once per removal, at most every half minute. A device let back in and removed again a moment later is
  told again at once.

### The agents on the device

- **At a sign-in** the device and its person are signed in. Its agents are **not** put into every project unless
  the one who says yes switches "Also put its agents into every project" on (`rkeychat invitations grant TOPIC
  --with-agents`, `rkeychat device add 'LINK' --with-agents`). An agent that is already in a project stays there.
- **At a Remove or a Sign out everything that runs on the device is locked out with it** (2026-12-10; Guy: "we
  should consider a sign out as equal to a "key is compromised." It certainly won't be that 99% of the time, but it
  needs to work for the 1% of the time too ... The act of signing out should trigger an instance and total lockdown
  on that device's messages and agents", and: "2 different communications from the same device should be treated
  the same according to the device, not the kind of communication"). In every project the account owns, in the same
  act as the cut of the device: each agent that runs there and is in the project in its own right (one that was
  invited, one a sign-in brought along, a seat of one conversation), and an agent's own account when all its keys
  ran on that device. Nothing they say is accepted from that moment and the device receives nothing.
- **"Let's keep the agents"** is the owner's own word, on the device that holds the account key: the switch "Keep
  its agents" in the Remove dialog (off unless switched on), the button **Keep the agents** beside the device in
  the list of devices that left, or `rkeychat device agents NAME keep`. The agents are back at once, in the projects
  they were in and nowhere else, and the device with them **as their host only** (an agent cannot speak without its
  computer, so that computer receives those projects again). The owner's person on it stays out and the device is
  not in the account. **Lock out** (`rkeychat device agents NAME lock`) is the other way, at once. As often as
  wanted, neither waits.
- **A device that signs out can ask** ("Ask to keep the agents that run here", `rkeychat logout --keep-agents`). It
  is a wish, carried in its signed note, never the answer: its agents are locked out like everything else, the
  account's device shows "zorin asked to keep them" beside the button, and the yes is given there. A device in the
  wrong hands cannot keep its own agents in.
- **Signing the device in again brings back what was locked out with it**, in the projects where it was, without
  the "into every project" switch: the lock followed the device, so does the unlock (`#letIn`, src/login.js). An
  agent the owner had removed by hand **before** the device left stays out. The one who says yes reads who comes
  back **before** the yes: the dialog has the switch "Let hermes-mini back in with it", on, with "It was locked out
  with this device when it left your account" under it (`LoginAsk.comesBack`, from `App.lockedWith`). Switched off
  (`--leave-locked` on the command line), the device and its person are signed in and those agents stay out; they
  are added back by hand in the project, like anybody who was removed.
- **The device that is out** keeps the projects its agents were in on its list, closed, so the answer can reach
  it: it reads "kept" or "locked" in the record itself (`Room.lockedOn`), and its Account page says which.

How it is written: the lock is the account key's plain "removed" cut, not the member rules' "compromised" (that
one is final; Guy, 2026-12-02: "i want nothing to feel trapped or irrevocable in this system"). "Keep" is the
account key's `reinstate` of exactly what it cut on that device after it last cut the owner's person there
(`Room.#locked`, `Room.keepOnDevice`), read from the order of the record: no clock, and nothing new kept on disk
but one word beside the device that left (that it asked). One consequence: an agent removed by hand **after** the
device left (while it was kept) counts as locked with the device, and a later "keep" brings it back.

### What is proven, and where

Two practice devices on a private network on the MacBook, 2026-12-10, in two proofs.

**Leaving and coming back** (run three times; the third run passes all 34 checks, made before the lockdown of the
agents): sign in (its agent in no project); `rkeychat logout` (the projects go, the account lists "signed out", a
project made meanwhile does not reach it); sign in again (all three projects, read and heard, still in half a minute
later); `rkeychat device remove` while connected (the projects go from it in the same second, nothing it says is
heard); back in at once; removed **while it was off** (it learns it within a second of its start, and the project
made after the removal never reaches it, nor anything said after); back in (it now reads what was said while it was
out); the yes "with agents".

**The lockdown of the agents** (run twice; the second run passes all 39 checks; the first failed one, the wish of
a device that signs out, which `makeControl` in src/proto.js dropped from the note):

| Step | What was done | What was seen |
|---|---|---|
| 1 | The second device signs in with its agent in two projects | The agent is heard on the first device. |
| 2 | `rkeychat device remove` on the first | Locked: the agent. The second device reads it in the same second. Nothing the agent or the person there says is accepted ("your key is not an active chat member"), and nothing said in the project during the lock reaches that device. |
| 3 | `rkeychat device agents NAME keep` | The agent is heard again within a second and its device receives the project again, **including what was said during the lock**. The person there is still refused; the device is not in the account. |
| 4 | `rkeychat device agents NAME lock` | Refused again at once. |
| 5 | The device signs in again, the device and its person only | The agent is back in the project with it. |
| 6 | `rkeychat logout --keep-agents` on the second | The first lists "signed out, locked: the agent, asked to keep". The agent stays refused until the first says keep; then it is heard. |
| 7 | Removed while it was **off**, started again | It learns within a second of its start that it and its agent are out; reads nothing said after the removal; "keep" reaches it a second after the word. |

Not in that run: the yes with "Let … back in with it" switched off (`--leave-locked`). That one is tried in
test/device-sign-in.test.js only (the yes makes no unlock) and on the dev page.

The tests: test/leaving-an-account.test.js, test/device-sign-in.test.js ("Leaving an account and coming back").
The page: the live dev page with `?signin=member`, `?signin=out`, `?signin=removed`, `?signin=kept`,
`?signin=agents` (the yes to a device that signs in again, with who comes back), on a phone
and a desktop.

**Not proven:** anything on the real devices. The MacBook has the code after a ship, the phone after an install,
the Linux machine after a pull.

### Still open

- A sign-out nobody of the account heard: the account lists the device until its note is heard or it is removed
  there. The note is not said again later by itself.
- A device that dropped a project goes on naming it to the devices it connects to until it is started again
  (pearcore keeps the name). It costs a telling, nothing else.
- A device nobody has seen for a long time, the record "between time X and Y, this key was me", and a final
  "this device is stolen": Guy's ideas of 2026-12-10, on the roadmap ("A sign-out the other devices complete").

## What it does not do, and open questions (2026-12-09)

1. ~~The new device does not ask its own person.~~ **Closed the same day**: it asks, with both keys, and signs
   nothing before the yes (step 5). What is left of it: the comparison is by eye, twelve characters of each key.
   A person who says yes without looking is signed in to whoever answered.
2. **Only the device with the account key can add one.** A phone that was itself signed in holds no account key,
   so it cannot scan a new device's code today. Passing the code on to the key's device is not simple: the code
   is a credential and a project is read by all its members. It needs a channel only your own devices read, or
   the code sealed to the key device's key. Not built.
3. ~~Every name on the device comes with it (its agents too).~~ **Changed 2026-12-10**: the device and its person
   come; its agents only when the one who says yes switches that on ("Leaving an account", the agents). They still
   cannot be picked one by one.
4. **Only projects your account owns** are handed over. A project owned by someone else, that you are a guest
   in, is not: its owner decides who is in it.
5. **A device that had its own account key keeps it** after signing in to another account. It is not used for
   your projects, and it is not removed.
6. **The first run asks for a name before it offers to sign in**, so a new device makes a name it then replaces.

## Trying it

```
rkeychat login                      # on the new device: shows the QR and the link, waits
rkeychat device add 'LINK'          # on the account's device: prints its own account key and device key
                                    # the new device prints who answered and asks [y/N]
rkeychat login confirm              # that yes, from another terminal   (rkeychat login refuse: the no;
                                    #   rkeychat login --yes: no question, for a script)
rkeychat invitations                # on the account's device: the request, with the new device's name and key
rkeychat invitations grant TOPIC    # yes        (or: rkeychat device add 'LINK' --yes)
                                    #   --with-agents: also put its agents into every project
                                    #   --leave-locked: a device that signs in again; the agents locked out with it stay out
rkeychat invitations deny TOPIC     # no
rkeychat login cancel               # on the new device: take the code away

rkeychat account                    # where this device stands: holds the key, signed in, signed out, removed
rkeychat logout                     # on a signed-in device: sign it out of the account (--keep-agents: ask the
                                    #   account to keep its agents; they are locked out until the yes there)
rkeychat device list                # on the account's device: the devices in the account, and the ones that left
rkeychat device remove NAME         # take a device out, and everything that runs on it (--keep-agents: not them)
rkeychat device agents NAME keep    # let the agents of a device that left back in        (lock: out again)
```

Without touching real data: the practice profile (`npm start -- --practice`) is one device with its own data and
its own network. A second practice device is a second daemon with its own data folder on that same network
(`RKEYCHAT_DATA=<folder> RKEYCHAT_BOOTSTRAP=127.0.0.1:<the practice network's port> rkeychat start`); that is how
the proof run below was made.

In the app: the new device, Account › Sign this device in › Show code. The account's device, Account › Add a
device. On the live dev page (`npm --prefix app run dev:phone`) both dialogs run on the fake daemon.

## Where it is tested

- `test/device-sign-in.test.js`: the handshake, the proof, used once, the refusals, the address on each answer,
  the wrong key; that nothing but `device-seen` leaves the new device before its person's yes; the no on the new
  device; a "you are in" nobody asked for; a second answer while the person looks; a refused code tried again.
- `app/src/store/deviceCode.test.ts`: what each status says on screen.
- `app/scripts/gui.test.mjs` ("add a device", "sign this device in", "the answer came while the code waited in
  the background", "devices on the desktop"): both dialogs on a phone and a desktop, with screenshots.
- Two practice daemons over a real pearcore network (the proof runs of 2026-12-09): sign in with both yeses,
  nothing at the account's device before the first one, post from the new device, a project made afterwards
  arriving by itself, the refusal of a device that is already somebody, the no on the new device. The classic
  page (`src/ui/index.html`) the same way, in a browser.
- Leaving (2026-12-10): `test/leaving-an-account.test.js` (remove, sign out, sign in again, a guest's computer with
  the same name, the lockdown of the agents with "keep", "lock" and the sign-in again, the telling of a device that
  was off) and the GUI tests named "leaving, phone" and "leaving, desktop". The two-device proof is under "Leaving an account", above.

Not proven until a ship: the Mac's own camera reading a code (the permission is asked under the app's name), and
the phone app.
