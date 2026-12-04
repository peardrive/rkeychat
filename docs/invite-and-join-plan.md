# Invite and join: the plan (2026-12-04)

Guy, 2026-12-04: "we have a way to invite them from the settings, but we actually have no way to join. So I have no
way to join a conversation if Jeffrey wants to invite me. I get a link. I have nowhere to put it in this app". And:
"I want to be able to invite my brother and have him join a conversation ... both of us have a conversation with our
agent from a project that's hosted on my computer".

## What exists today

- **Invite** works: project settings → Invite someone makes a `pearcore://` invitation (`src/login.js` `offer`),
  good once, for an hour (docs/links.md).
- **Join** works underneath: `POST /api/login/claim` takes that link, knocks, and the owner's yes lets the device in
  (`grant` → `room.approve`). The classic page had a field for it (`src/ui/index.html`, `form#heroJoin`). **The new
  app has no field and no call for it.** That is the whole reason nobody can join from this app.
- **The knock does not last.** Offers and claims live in memory only. If the owner is not online and does not say yes
  within about 3 minutes of the link being used, the claim gives up ("no answer after 3 minutes"); a restart on either
  side forgets it.
- **PearDrive already has all of this shape**, and its knock does last: the joiner is saved as "waiting" and asks again
  every 30 s, the owner's pending list is saved and looked at again every 10 s (`engine.js` `checkKnocks`,
  `pendingKnocks`, `approveMember`, `denyMember`). Its home page has the two tiles Guy means: "New Space" (plus) and
  "Join a Space" (key, "Paste a key someone sent you"), `homeTop()` / `.hm-starts` in `peardrive/src/ui/index.html`.
  PearKit has no such tiles and no field that takes a link in (its `LinkField` only shows one).
- **Scope, today:** a project is one room, one pearcore space, one key. Its conversations are records inside that
  space (`conv` field), so anyone in the project can read every conversation of it. An organization is only a name on
  each project (the signed `app` note); it has no members of its own.
- **What pearcore offers for scope:** one space at a time. A space has a read list and a write list (so a member who
  can read and not post exists: PearDrive's `approveMember(…, { canBroadcast })`). There are no spaces inside spaces,
  no folder-level access and no key derivation for sub-spaces.

## Part 1: invite my brother (build next; everything it needs exists)

1. **Home, at the very top of the sidebar: "Create new" on the left, "Join with key" on the right.** PearDrive's two
   tiles, narrowed to the sidebar. Staged as one piece in `app/src/pending-pearkit/` (StartTiles) and moved into
   PearKit after the develop move, so PearDrive and rKeyChat draw the same tiles.
2. **Join with key** opens the field: paste the link (or scan it on the phone). Before anything is sent, it says
   what it is for: "Memo by Anjou › General, from Guy". Then it knocks.
3. **The knock lasts until it is answered.** Joiner side: "Waiting to join Memo by Anjou › General" in Home (recents)
   and in Activity, after a restart too, until the owner says yes or no, or the joiner presses "Stop asking". Owner
   side: the request is kept on disk until answered. The link is still good once, for an hour, *to be used*; once used,
   the knock waits as long as it takes (what PearDrive does). Asking again is on reconnect, the way PearDrive does it,
   not on a 3-minute clock.
4. **The owner sees "Jeff is knocking" with Approve and Reject in three places, one piece drawn three times:** in the
   conversation the invitation was for, as a card in the feed; in Activity and Home's recents; and in the project's
   settings, just above the invite button. Answering in one place clears all three, and on the owner's other devices.
5. **One invite button everywhere:** "+ Invite", the same piece in the project's settings, the conversation's header
   and the members list.
6. **After the yes**, the brother is a member of the project: he reads and writes, and the project's agents, hosted
   on Guy's Mac, answer him within the project's budget, while Guy is away too.

## Part 2: scope (organization, project, conversation)

What Guy asked: invite to an organization (sees every project and conversation), to one project, or to one
conversation of one project; "the handshake of that invitation should basically give piecemeal access", perhaps a key
per level ("a master key to the entire organization ... a sub key for the project, or a sub key to the sub key").

- **Project:** what an invitation is today. Nothing to add.
- **Organization:** can be built from what exists, without new cryptography. The organization gets a members list
  of its own (a small room of its own, signed like every room). One yes adds the person to every project of that
  organization, and a project made in it later gets that organization's members as it is made. Read-only members are
  possible (pearcore's read list without the write list), for "joining and reading".
- **One conversation only:** not possible inside today's structure, because a conversation shares its project's space
  and key: whoever reads one reads all. Two ways:
  - **(a, recommended)** a conversation that someone is invited to on its own becomes its own room, still shown inside
    its project, with the project's agents seated in it and the project's folder. Every piece of that exists (rooms,
    seats, the folder grant). It is the "space within a space" Guy mentioned, done with spaces side by side.
  - **(b)** a key per conversation inside the project's space, derived from the project's key (the key-per-level idea).
    pearcore encrypts a space's messages with one secret and has no derivation; this means changing pearcore and every
    device's copy. Not now.
- **The key-per-level idea, in general:** keys derived downward (organization → project → conversation) give "one key
  opens everything below" nicely, but taking one person out of one level means a new key for that level and below
  anyway, which is what separate spaces already give. So: separate spaces, and the organization's members list says
  who is put into which.

## Part 3: the sidebar's foot (with Part 1)

- **Debug** moves from the top right to the bottom left, beside Settings, as in PearDrive.
- **Account** goes just above Settings: who this account is, its devices, and later friends and peers (the one
  universal peer list of the PearDrive note of 2026-12-04, 18:12). A PearKit piece, staged here first.

## Questions for Guy

1. One conversation only: its own room inside the project (a), as recommended?
2. A member of an organization: put into new projects of it by themselves?
3. The link: good once and for an hour to be used, and the knock then waits for ever. Right?
4. A guest wakes the project's agents (on Guy's machine and account) within the project's budget. Right?
