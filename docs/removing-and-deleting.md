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
