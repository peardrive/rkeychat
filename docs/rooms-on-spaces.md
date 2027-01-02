# Rooms on the new model: spaces and account trees, beside the rooms of today

Guy, 2027-01-01: "On rKeyChat I think we should do A. Make sure we don't cause ourselves problems having 2 different
systems though. This isn't ideal. I want to test it quickly and then migrate." And before: "This is how we will
unify the access and permissions system so that pearcast can easily and reliably join an rKeyChat space and see the
files and interact with the agents. The agents are just members in this new space like anyone else."

The model: proposal 16 and v3.3 / r4 (Obsidian, PearCore proposals, "2027-01-01 - 16 - ..."), built in rKey's
`auth` branch (`Space`, `Directory`, `warmShapeOk`).

## What changes, in one line each

- **An account is one tree, for every room.** Its root (today: `config.root`), its devices' keys (`device:<name>`)
  and its person's key on each device (`<name>@<device>`), in one rKey chain kept as `account.json`. Signing a device
  in is done once, in the tree, not once per room.
- **An agent is an account of its own** (it already is: `accountSigner`), whose tree holds its session key. In a
  room it is granted `contribute` with `operatedBy` the account of the person whose computer runs it. It is never an
  admin, never above that person, and out when that person is out.
- **A room of the new model is a space**: a set of signed statements (`create`, `grant`, `remove`, `ban`, `unban`,
  `transfer`). Who is in follows from the set alone, in any order, with no clock and no wait.
- **pearcore asks the same answers** through its access policy (`createCore({ accessPolicy })`): the Directory
  answers for the spaces it knows and says "not mine" (`undefined`) for every other, so a room of today keeps its
  read list exactly as before.

## Two systems, one shape (how they do not fight)

1. **A room has exactly one model, fixed when it is made** (`model: 'space'` in its entry in the config and in its
   card). Nothing turns a room of today into one of the new model by itself, and nothing writes both kinds of
   statement for one room.
2. **Everything rKeyChat reads about members reads one shape.** A room of the new model works out, from the
   Directory and its space, a member list of exactly the shape a room's chain gives today (`SpaceState`,
   `src/space-state.js`): the owner's root at the top; the owner's keys under it; each other account's root under it
   with that account's keys beneath; scopes in rKeyChat's words (`host`, `chat`, `admin`, `agent`). So the fifteen
   places that decide (who may post, who is the owner, who reads the space, who may wake an agent) are the same code
   for both kinds of room.
3. **Only what writes is different**, and each such place says which model it serves. A way of changing members not
   yet written for the new model refuses, in words ("not yet in a room of the new model"), never half works.
4. **pearcore's policy answers only for new rooms.** The read list is still written for them too (from the same
   member list), so a device whose pearcore has no policy yet is not shut out.
5. **One vocabulary on the wire for anyone**: the space's statements and the account trees travel as
   `{ app: 'rkey', type: 'space' }`, a format of rKey's, not rKeyChat's. pearcast and PearDrive read the same
   message; none of them needs to understand another app's records to know who is in.

## What the migration will be (later, its own step)

A room's chain of today already has this shape: the owner's root, the owner's devices and person keys under it, and
the root of each other account under it with its keys beneath. So an old room becomes a new one by reading its
chain once: the owner's keys go into the owner's tree, every other account root becomes a `grant` (its role from
its scope: `admin` → admin, `chat` → contribute, an agent → contribute with `operatedBy`), every removal a `remove`,
every ban a `ban`. Its records, conversations and files do not change: they name keys, and the keys are the same.

## The first slice (what is built now)

1. rKeyChat on the shared pearcore (pearcore-mobile `rkey`, 0.1.0-bare.8) and rKey `auth`. Done (1b826f9).
2. `SpaceState`, the account tree on disk, and the `rkey` lane: tested alone.
3. A room of the new model: made, its owner's devices in, a person invited and let in, an agent signed in, a person
   removed. Tested with two devices.
4. pearcast joins such a room as a device of its person's account, lists its files and talks in it.

Not in the first slice, and refused in a room of the new model until written: moving the account to a new key
(that is `moved`/`adopt` now), the lists of before, and taking over a room.
