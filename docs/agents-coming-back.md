# Agents coming back, and a computer that signs its agents in

Guy, 2026-12-12, after the MacBook came back to the account as a new device and no agent answered in House Manager:
"how do we spin these back up or start them in the chat? We don't seem to have any UX for that." His answers the same
day: "bring old key back"; "agents come back automatically, but notifies with an undo button"; "let the warm keys sign
them in if they are part of the project (which they should be by default), with root able to ban or override"; and,
on which key signs: "I agree the devices own key is the signer. Otherwise the chain of approvals becomes harder to
easily check."

The roadmap entry is "Getting an agent back, and adding one in two or three steps" (`docs/ROADMAP.md`). This page is
how pieces 1 to 3 work.

## The picture

```
the account's key (the root, on the phone)
├── device:phone            the computer the key is on
├── device:macbook          a computer of the account: carries the project, and may sign agents in
│   └── house-manager       the agent's own account, signed in by the MacBook's key
│       └── house-manager@macbook    the agent's key, signed by its account, as always
├── guy@phone
└── guy@macbook
```

The record says by its shape which computer let an agent in: the agent's account hangs under that computer's key.
The root is above all of it: its ban takes any agent out, its "allow again" puts it back, and "Remove device" takes
the computer out with everything under it.

## What a computer's key may do (`src/device-signs.js`)

- It carries the project (`host`), and may give an agent what an agent needs (`chat`, `agent`, `delegate`). It
  never holds `admin`: it is not a person.
- It never writes in a conversation, and is never a row in the list of people and agents.
- It may not sign another device in, may not sign anybody in under a person's name, or under the name of another
  agent that is in already, and may not give more than an agent needs. Every device checks this; a statement that
  breaks it is honoured nowhere.

## A computer gets the right (piece 2a, 2b)

A computer signed in from now on gets the right at the sign-in. One signed in before (the MacBook, in 24 projects)
gets it the first time it has an agent to sign in: it asks, the account's device answers. rKey changes what a key
may do only by taking it out and letting it in again with the key's own fresh yes anchored to that very taking-out,
so: the account's device signs the "out" and keeps it to itself, the computer signs its yes to that statement, and
the account's device writes both together, or neither. The person on that computer is never touched. A device
with an older rKeyChat as the account's device never answers; the computer waits, and says so.

## Agents found again (piece 1)

At the start, and when a project changes, a computer looks for agents' folders (`<folder>/.rkeychat/agent.json`):
in the projects' folders, the places new projects go, and on the real device the person's home, three folders
down. Only what is public is read from the file: the agent's name, its keys' public halves, and the projects its
conversations were in. An agent comes back by itself when its file shows it was in a conversation of a project
here: under its own key (never a new one), as a Claude agent in its folder, run the way this computer runs new
agents, and signed into those projects by this computer's key. Any other (a listener started in a terminal, one that
never spoke, one whose name is taken here) is listed as found and left as it is. Its project's folder is set to the
agent's folder when that is the one way to read it. No key file is written, moved or removed.

## The account is told, and can undo (piece 2d, 2e)

The device with the account's key lists every agent its computers signed in: "@house-manager is back in House
Manager, signed in by MacBook", with Undo. Undo is a ban: that computer cannot sign it in again until the account
says Allow again. Per computer there is a switch: off bans every agent it signed in and bans on sight what it signs
from then on; on lets the ones the switch took out back in. The switch does not take the right from the computer's
key in the record: Remove device is the hard stop. Other devices honour a computer's sign-in the moment it
arrives, before the account's device has written it; one made while switched off is out again as soon as the
account's ban arrives.

The computer has an Undo of its own (signed by its own key, so it can bring the agent back by itself), and Bring it
back.

## Why nobody answers (piece 3)

A project's page says, above the field, why nobody answers and the one thing to do: no agent here (Add agent), its
computer is off (which one, since when), on its way back (waiting for the account's device), taken out (by whom; Allow
again on the account's device), Claude signed out on this computer (Sign in), it stopped (what it said; Start again).
The words are `app/src/store/silence.ts`; the reason is `App.silenceOf` in `src/daemon.js`.

## Statements are honoured once

rKey keeps no count of statements. A computer's own "out", kept in what it had pending, would take its agent out
again after it was let back in. A statement already in the record is never taken again, and what is pending is
cleaned when the record grows (`#tidyPending`, `src/room.js`).

## Proofs

- `test/agents-come-back.test.js` (in `npm test`).
- `node scripts/proof-agents-back.mjs`: two practice devices on a network of their own, never the real one.
