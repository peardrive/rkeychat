# Removing, leaving, deleting

Guy's debug note 2026-11-30T16-43-12 ("I just need a universal delete"). What a person can take away, from where,
and what the others are left with.

## Conversations

Any conversation but the project's main one can be deleted, from any device in the space.

- Where: the conversation row's menu (its ⋯, a right click, a held finger), a slide to the left on a phone, the
  Conversation dialog, and the Archived list in the project panel.
- An empty conversation goes at once; one with messages asks first. Either way a toast offers **Undo**.
- What happens: a signed note marks the conversation deleted (`POST /api/convs/delete`). It leaves every list on
  every device. Its messages are not erased from the room's log: they are no longer shown, and Undo (or
  `deleted: false`) brings the conversation back. The note also archives it, so a device on an older version hides
  it too; a conversation brought back from the Archived list therefore comes back unarchived.

## Spaces (projects): what each device may do

| This device | In the menu | What it does |
|---|---|---|
| holds the space's owner key (the Mac it was made on) | **Remove from this device** | Takes the space off this device only. Nobody else is told. It also takes the owner key with it, so nobody can delete the space or change its roles afterwards; the dialog says so and points to Delete. |
| | **Delete space for everyone** | Signs a `close` note. The owner's other devices drop the space. Every member keeps a copy to read, greyed, with "@owner deleted this space on …" where the composer was. Cannot be undone. |
| is another of the owner's devices (the phone) | **Remove from this device** | Takes it off this device, and this device's keys leave the space. |
| | **Propose deleting the space** | Asks the device that holds the space. Nothing happens until a person there approves. |
| is a member's | **Leave this space** | Takes it off this device, and this device's keys leave the space. The other members keep it; the owner can invite the device back. |
| holds a space its owner deleted | **Remove from this device** | Takes the read-only copy off this device. |

The shell reads this from `removalRole(room)` (`app/src/store/selectors.ts`): `holder`, `owner-device`, `member`,
`closed`. The words of every question are in `app/src/store/removing.ts`, with tests.

## The project's folder

A project's folder is on one device (its home). It goes only when a person **at that device** says so, and it goes
to the **Trash**, never straight off the disk: it can be put back.

- The dialogs on the home device carry a switch, off by default: "Also move the folder to the Trash", with the path.
- On any other device there is no such switch for removing; the dialog says where the folder stays.
- `src/trash.js` refuses the home folder and anything holding it, its standing folders (Documents, Desktop, …),
  another project's folder, a folder projects are made in, the app's own data, and anything too close to the top of
  the disk. A refusal stops the whole removal before anything is touched.
- macOS: `~/.Trash`. Linux: `gio trash`, else the desktops' shared Trash folder. Windows is not set up: the folder
  is left alone and the toast says so.
- A folder that could not be moved after the space was removed is a warning toast with the reason, never silence.

## Proposals: the phone asks, the Mac decides

A device of the owner that does not hold the key cannot delete the space. It proposes:

1. On the phone: Propose deleting the space, optionally "Also propose moving its folder to the Trash".
   A signed `propose` note goes into the room (`POST /api/rooms/propose`).
2. On the phone, Activity shows "Waiting for <device>: deleting <space>", with **See** and **Take it back**.
3. On the Mac, Activity and Home's "Needs you" show "<device> proposed deleting <space> and its files", with
   **Review**. The dialog has **Approve and delete**, **Decline**, and, when the proposal asked for it and the
   folder is here, a switch for the folder (on as proposed; the person here can turn it off).
4. Approve: the Mac deletes the space for everyone, and moves the folder if the switch is on. Decline or Take it back:
   a signed `resolve` note settles it. Either way the line leaves Activity on every device.

Routes: `GET /api/proposals`, `POST /api/rooms/propose`, `POST /api/proposals/answer`; the `proposals` event carries
the open list. CLI: `rkeychat room remove <name>` (this device), `rkeychat room remove <name> --everyone` (delete the
space, from the device that holds it; the folder is never touched from the command line).

## People: removing somebody, and adding them back

Guy, 2026-12-02: "i should be able to kick my brother out and then immediately re-add him as a joke if i wish. i
want nothing to feel trapped or irrevocable in this system because technically it is all local decisions."

Only the device that holds a project's owner key removes people and adds them back.

- **Remove.** Project settings, Members, the ⋯ on a person, **Remove…**. The dialog asks **where**: this project,
  or every project of mine. It says that it can be undone at any moment.
- **What it does.** The person's keys are revoked in the project (in every owned project they are in, for
  "everywhere"). From then on nothing said there reaches their devices and nothing they write is taken.
- **They cannot ask to come back.** An invitation used by a removed device is refused at once with "the owner
  removed you from … : only they can add you back", and the owner is not asked. Removed from one project, they still
  ask and are let into the others as before. Removed from every project, no invitation of the owner's lets them in.
- **They stay in the list.** Under the members: **No longer here**, with what happened ("You removed them, 2 days
  ago.", "You removed them from every project, today.", "Left on their own, …") and, on the ones the owner removed,
  **Add back**.
- **Add back has no wait.** It is the undo: the same keys are in again a moment later, with what they could do
  before. Somebody removed everywhere is added back to this project only, or to all of them (the dialog asks).
  Settings lists everybody removed from every project, with Add back there too. A person who left on their own is
  not added back by the owner: they are invited again.
- **Delete from this list.** The ✕ on a row takes it off this device's list ("2 deleted from this list. Show" brings
  them into view again, and Show puts a row back). It changes nothing else: a removed person stays removed.
- **A wait, if there is ever one, belongs to asking,** not to the owner. Today there is none: asking needs an
  invitation the owner made, and a removed key is refused.

How: rKey's member rules 2 (`vendor/rkey-*.tgz`, its branch `reinstate`): no wait before a key is let in again, and
a signed `reinstate` statement that undoes one revocation. `src/room.js` (`removePerson`, `addBack`, `gone`,
`hideGone`, `olderDevices`), `src/daemon.js` (`removePerson`, `addBack`, `addBackEverywhere`, `removedEverywhere`),
`src/login.js` (the refusal). The shell: `app/src/store/people.ts` (the words and the rules, with tests),
`app/src/components/ProjectMembers.tsx`, and the Settings block. CLI: `rkeychat remove NAME --room ROOM
[--everywhere]`, `rkeychat add-back NAME --room ROOM [--everywhere]`, `rkeychat removed [--hide|--show NAME]`.

Kept on this device: `removedEverywhere` in the config (names, keys, dates), and per room `hidden-members.json`
(the rows deleted from the list) and `device-rules.json` (which member rules each device said it knows).

**Devices on an older version.** A device that has not updated does not know the `reinstate` statement. It stops
following who is in that project at the first one it meets, until it updates: for it, the person stays removed and
later member changes do not arrive. Add back says which devices in the project are still older. A device that meets
a statement it does not know says so above its members list ("This device runs an older rKeyChat than the owner: update it to follow who is in
this project.").

Not built yet: the same lines in History with their Undo; the "everywhere" list carried to the owner's other
devices (it is kept on the device that removed); a screen on a removed **guest's** device that says it was removed
(it keeps the project in its list and sees nothing new).

## Your own devices: sign out, remove, sign in again

Built 2026-12-10 (Guy: "the device itself can "sign out" or the main/warm key can also kick it out. leaving should
work from both sides"). The same rule as for people: nothing is final, the way back is beside each way out, and it
has no wait.

- **Sign out** (Account › Leave this account, on the device that leaves; `rkeychat logout`): the account's projects
  go from that device, the folders stay.
- **Remove** (Account › Your devices, on the device that holds the account key; `rkeychat device remove NAME`): the
  same, decided from the other side. A device that was off is told when it comes back.
- **Sign in again**: the ordinary sign-in. The device's page says "This device signed out of / was removed from
  @account" with the button; the account's device lists the devices that left with "Sign in again".
- **Everything that runs on the device goes with it, at once** (Guy, 2026-12-10: "if a device is getting removed
  from an account, it should be assumed that ALL access to the chats should be removed"): its agents are locked out
  in the same act, whichever side pressed. **Keep the agents** beside the device (or the switch in the Remove
  dialog, or `rkeychat device agents NAME keep`) lets them back in at once, in the projects they were in; **Lock
  out** is the other way. Only the device that holds the account key says either; a device that signs out can ask.
  Signing the device in again brings back what was locked out with it; the yes names them first and has the
  switch to leave them out.

Step by step: docs/how-a-device-signs-in.md, "Leaving an account".

## Gestures

- Desktop: a right click anywhere on a row opens the same menu as its ⋯, hanging from the ⋯. A conversation row
  shows its ⋯ on hover.
- Phone: hold a row for the menu; slide it left for its actions (conversation: More, Archive, Delete; project: More,
  Remove or Leave). One row is open at a time. Sliding no longer switches organization: that is a tap on the tabs
  at the top.

## Not built yet

- Leaving a space as a person, on all of one's devices at once. Today each device leaves for itself.
- Passing the owner key to another device before removing the space from the one that holds it.
- The Trash on Windows.
- Erasing a deleted conversation's messages from the log.
