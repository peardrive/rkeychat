# Links: there is one kind

*2026-12-02. Guy: "we changed back to pearcore:// links a long time ago and yet we STILL are seeing these old
links. We need to remove ALL reference to those old link types."*

## The rule

**The only link or code rKeyChat ever gives a person is an invitation, and an invitation is a `pearcore://` link.**

- It is made by a room's owner: the project's settings → **Invite someone**, the classic page's Invite, or
  `rkeychat invite --room R`.
- It is good **once**, and can be used for **an hour**.
- The other person pastes it into **Join with key** (Home, top right), or runs `rkeychat room join LINK`.
- The owner is asked to approve the device that used it, always (Guy, 2026-12-04: "Link is good once, but always
  requires approval"): a card "… is knocking" in the conversation the link was made from, in the project's settings
  above the invite button, and in Activity. Nothing is granted before that, and nothing is ever sent back by hand.
- **The knock waits for the answer, however long it takes**, on both sides and across restarts: the joining device
  shows "Waiting to join …" under Home and in Activity until the owner says yes or no, or its person presses "Stop
  asking" (`src/login.js`, `knocks.json` and `invitations.json` in the data folder). Until 2026-12-04 it gave up after
  three minutes and lived in memory only.
- The owner lets them in either way: **Let in** (they talk; the project's agents wait) or **Let in, with the agents**
  (their messages wake the agents). Members › "Let them use the agents" changes it later. Whatever an agent does for
  a guest still asks the owner first: Auto does not answer for a turn a guest's message started.

A device signs in to your own account with the same kind of link, going the other way (since 2026-12-09): **the
new device shows the code** (Account › Sign this device in), and the device that holds your account key scans or
pastes it (Account › Add a device), sees the new device's name and key, and says yes. Nothing is pasted on the
new device. The link says what it is by the name of the throwaway space under it: `rkeychat-invite:` (a project
invitation) or `rkeychat-device:` (a new device's sign-in code), and the app says which before it does anything.
A link named `rkeychat-login:` is the old direction (the account's device made it and the new device pasted it):
still read, so a device on an older version can finish, never made by the app. Step by step:
`docs/how-a-device-signs-in.md`; the invitation underneath: `docs/how-an-invitation-works.md`, `src/login.js`.

The other `pearcore://` links in the app are the same kind of thing, a pearcore sharelink: a debug note shared to
another device, and the update channel. There is no second format anywhere.

## What was removed

Before invitations there were four short tagged codes: one that carried a room, one that a joining device sent
back for the owner to paste, and two for pairing. Invitations replaced them in October and November, but the
room code was never taken out: the project's settings went on showing it under "Invite", the classic page offered
it as "Send a code instead", and the CLI and several documents still described pasting codes back and forth.

On 2026-12-02 all of that left:

- the project's settings, the classic page and the CLI make and accept invitations only;
- `rkeychat request` and `rkeychat approve` are gone (they answer with the one way that exists);
- the routes that made and read the codes are gone (`/api/invite`, `/api/request`, `/api/approve`,
  `/api/rooms/join`);
- the README and the setup documents describe the invitation.

Where the pasted request was the only way to do something (a seat added later on a device that does not own the
room; keys made again after being removed), the way is now the same as for anyone: the owner makes an invitation
and the device uses it. A device that already holds the room builds its request on the room as it stands.

One exception, since 2026-12-02: a key **the owner removed** is not let back in by an invitation. Its request is
refused at once ("only they can add you back") and the owner is not asked; the owner adds the person back from the
members list, at any moment (`docs/removing-and-deleting.md`, "People"). A key that left on its own is invited
again like anyone.

## What devices tell each other: the room's card

When a device is let into a room, the owner's device tells it how to reach the room: the room's **card**,
`{ name, sharelink, root, topic }` (`src/room-card.js`). It is plain data inside messages between devices: the
answer to an approved invitation, and a signed record that one of the owner's rooms carries when the owner adds
someone to another room. A person never sees it, and it is never logged: it holds the room's sharelink.

## The one place the old code still exists, and when it goes

Devices that have not updated yet (the phone, the Mac Mini, friends' copies) only understand the old room code in
those two device-to-device messages. So for now this version sends **both**: the card, and beside it the old code.
It reads the card when there is one and the old code otherwise.

- All of it is in **one file**, `src/old-room-code.js`. No other file may contain the old tags.
- `test/one-kind-of-link.test.js` fails when any of them appears anywhere else in the source, the shell, the
  documents or the tests.
- The file is deleted, with its three callers, in the first version after every device has updated
  (`docs/ROADMAP.md`, "Delete the old room code").

## The prefix

It stays `pearcore://`. Every link already made has it, and a second prefix would be a second kind of link again,
which is the thing being removed. The prefix is not part of what a link means: pearcore reads whatever stands
before `://` and ignores it (`decodeShareLink`), and writes `pearcore` by default
(`encodeShareLink(space, prefix = 'pearcore')`).

If rKeyChat is ever to own its links (so that a tap on one opens rKeyChat rather than whichever pearcore app the
system picks), that is one decision made in one place: the prefix pearcore is asked to write, and the system's
link handler registered for it. Every reader in this repo already accepts any prefix (`isInvitationLink` in the
shell and the classic page, `readLink` in `src/login.js`), so nothing else would change.

## For whoever adds a feature that needs a link

Use an invitation (`Login.offer`) or a pearcore sharelink. Do not invent a tagged code, and do not show a person
anything they are expected to copy back.
