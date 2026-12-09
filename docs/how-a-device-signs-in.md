# How a device signs in to your account

Written 2026-12-09, the day the direction was turned around (Guy: "the linux should give a key that i can scan,
which gives me their public key and connection space, which i sign and then return in a handshake inside that
temporary space"). It follows the code step by step and assumes nothing. Line numbers are those of that day; the
function names are what to search for when they have moved.

Two devices are in the story:

- **the new device** (say, the Linux machine): has rKeyChat, is not on your account yet;
- **the account's device** (say, the MacBook): the one that holds your account key.

## The short version

1. The new device shows a code (a link and its QR). Nothing is typed or pasted on it.
2. The account's device scans or pastes that code. It learns the new device's key and where to meet it.
3. The account's device goes there and says "I am @guy's account", signed with the account key.
4. The new device answers with a request: its own key, and the key of each name on it, each saying in writing
   "I agree to be under that account".
5. The account's device shows you the new device's name and key. You say yes or no.
6. On a yes, the account key writes the new device into the member record of every project you own, and sends
   back where those projects are.
7. The new device joins them. The meeting place is thrown away.
8. Every project you make later reaches the new device by itself.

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
The code is good once and for an hour. "Take the code away" (`unshow()`, line 343) leaves the space, and the code
is dead.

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

*What happens:* `POST /api/login/add` (`src/server.js:1022`) calls `add(code)` (`src/login.js:363`).

It refuses, with the reason on screen, when:

- the link is a project invitation (`"that is an invitation, not a new device's sign-in code"`);
- this device has no person on it, or does not hold the account key (line 370);
- the key in the code is this device's own (line 371: you scanned your own screen).

Otherwise it joins the new device's space with the link (`core.space.join`), and writes down an entry for it
(an "offer", kept in `invitations.json` so it survives a restart): the space, the number from the code, and
`host`, **the key from the code**. That last one is the anchor for every later check.

### 4. The account's device says who it is

`#hail()` (`src/login.js:401`) sends one message into the space, type `device-hi`:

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
answers (`KNOCK_FAST`, `KNOCK_CALM`, `FAST_FOR`).

### 5. The new device checks it, and asks to be signed in

`#onShown()` (`src/login.js:436`) receives `device-hi`.

1. **It checks the proof** (`checkProof`, line 446) against the account key the message names and its own number.
   A wrong or missing signature: ignored, without a word.
2. **Once only.** The first account to answer has the code. A second one is told "that code has already been
   used"; after the hour, "that code has expired".
3. **It takes the account's name** (`#becomeIfLogin`, line 660). If the device has no person yet, or one with no
   projects, it gets a fresh key for the name `guy` (the old name's key is kept aside, never thrown away). If the
   device is already somebody else **and is in projects**, it refuses and both screens say why:
   "this device is already @bob and is in 1 room(s) …". (Until this change that refusal went to a log file and
   both sides waited for ever. This is what "no activity or change" on the Linux machine was.)
4. **It builds the request** (`joinRequest`, `src/room.js:1678`):

   ```
   device        the device key, the device's name, and the device key's consent to the account key
   participants  for each name on the device (you, each agent): its key, its name, human or agent,
                 and that key's consent to the account key
   ```

   Every consent is signed by the key it is about. Nothing here is signed by the account, and nothing gives the
   device any right yet: it is an application.
5. It sends the request in the space, type `device-req`, addressed to the device that answered (`to`), and says
   it again on the same rhythm until it is answered. Its screen changes to "macbook answered for @guy. Say yes
   there."

### 6. The account's device checks the request and asks you

`#onScanned()` (`src/login.js:507`) receives `device-req`. Three checks, all against the key from the code:

1. **The sender is that key.** pearcore signs every message with the sending device's key; a message from any
   other device in the space is ignored (line 510).
2. **It is addressed to this device** (line 516). Everything said in the space reaches everyone holding the code,
   so an answer meant for someone else is not taken.
3. **The key that asks to be enrolled is that key** (line 527). The device cannot ask on behalf of another key.

Then it stops repeating its hello and raises the question: the event `login-ask`, with the new device's name, its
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

Each line holds the consent from step 5 inside it. The rule that makes the new device *you* and not a second
person named guy is `ownDevice` (line 745): a human of the owner's own name, arriving through a device sign-in,
is enrolled as a key directly under the account key, labelled `guy@zorin`.

The member record travels with the project, so every device in each project learns of the new lines by itself
and starts accepting the new device's messages.

### 8. The projects are handed over, and the new device joins

Still in `#letIn()`: one message into the space, type `login-ok`, with the card of every project it just wrote
the device into. This is the only moment a project's link crosses the throwaway space, and it happens after the
device is already a member.

On the new device (`#onShown`, line 490): it keeps **only the cards whose account key is the one that answered
in step 4**, joins each (`#joinRooms`, line 421, then `joinRoom`, `src/daemon.js:1020`: join the project's space,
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
| 2 | new device | `device-req` | the request: device key and each name's key | each key's consent to the account key |
| 2' | new device | `device-refused` | the reason | |
| 3 | account's device | `login-ok` | the projects' cards | (the enrollments themselves are in each project's record) |
| 3' | account's device | `login-refused` | the reason | |

Every message is also signed by the sending device's key, by pearcore.

## What each check stops

| Someone who … | … is stopped by |
|---|---|
| found the space without seeing the code | not knowing the number: the proof fails (step 5.1) |
| saw the code but holds no account key | being unable to sign as an account (step 5.1) |
| saw the code and answers in the space as if they were the new device | the sender must be the key in the code (step 6.1) |
| is the new device, but asks for another key to be enrolled | the key asked for must be the key in the code (step 6.3) |
| scans the same code second | used once (step 5.2) |
| answers `login-ok` with cards of some other account | only cards of the account that answered are joined (step 8) |
| shows you a code from a machine that is not the one in front of you | you: the name and the key on both screens (step 6) |

## What it does not do, and open questions (2026-12-09)

1. **The new device does not ask its own person.** Whoever sees its code and holds *any* account key can sign it
   in to *their* account; the new device says who answered but does not wait for a yes. The page says "Show it
   only to your own device". Open: should the new device confirm the account's name before it sends its request?
2. **Only the device with the account key can add one.** A phone that was itself signed in holds no account key,
   so it cannot scan a new device's code today. Passing the code on to the key's device is not simple: the code
   is a credential and a project is read by all its members. It needs a channel only your own devices read, or
   the code sealed to the key device's key. Not built.
3. **Every name on the device comes with it** (its agents too). They are listed before the yes; they cannot be
   picked one by one yet.
4. **Only projects your account owns** are handed over. A project owned by someone else, that you are a guest
   in, is not: its owner decides who is in it.
5. **A device that had its own account key keeps it** after signing in to another account. It is not used for
   your projects, and it is not removed.
6. **The first run asks for a name before it offers to sign in**, so a new device makes a name it then replaces.

## Trying it

```
rkeychat login                      # on the new device: shows the QR and the link, waits
rkeychat device add 'LINK'          # on the account's device: shows the new device's name and key
rkeychat invitations grant TOPIC    # yes        (or: rkeychat device add 'LINK' --yes)
rkeychat invitations deny TOPIC     # no
rkeychat login cancel               # on the new device: take the code away
```

Without touching real data: the practice profile (`npm start -- --practice`) is one device with its own data and
its own network. A second practice device is a second daemon with its own data folder on that same network
(`RKEYCHAT_DATA=<folder> RKEYCHAT_BOOTSTRAP=127.0.0.1:<the practice network's port> rkeychat start`); that is how
the proof run below was made.

In the app: the new device, Account › Sign this device in › Show code. The account's device, Account › Add a
device. On the live dev page (`npm --prefix app run dev:phone`) both dialogs run on the fake daemon.

## Where it is tested

- `test/device-sign-in.test.js`: the handshake, the proof, used once, the refusals, the address on each answer,
  the wrong key.
- `app/src/store/deviceCode.test.ts`: what each status says on screen.
- `app/scripts/gui.test.mjs` ("add a device", "sign this device in", "devices on the desktop"): both dialogs on a
  phone and a desktop, with screenshots.
- Two practice daemons over a real pearcore network (the proof run of 2026-12-09): sign in, post from the new
  device, a project made afterwards arriving by itself, the refusal of a device that is already somebody.

Not proven until a ship: the Mac's own camera reading a code (the permission is asked under the app's name), and
the phone app.
