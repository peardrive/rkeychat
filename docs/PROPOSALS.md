# Proposals: how a piece of interface is explored before it is built

Guy, 2026-12-14: "I want to press the buttons, I want to scroll through the layout. I want to see where the list or
options live. I want to use and see that portion of the interface with some brief description and reasons for why
this was chosen. And then I can go through and we can do more iterations or I'll pick my favorite."

This is the standard for every agent, in every app, whatever model or tool it runs on. It sits beside the test build,
ship and release words (`~/Anjou/AGENTS.md`): those say how an app is *run*; this says how a piece of it is *chosen*.

## Three words

| The word | What it is | Who says it's done |
|---|---|---|
| **proposal** | Five working options of one element, built inside the app on the live dev page, side by side behind one switch. Nothing real is touched: the fake daemon plays every state. | The agent, when every check below passes |
| **pick** | Guy chooses an option, a mix of options, or asks for another round ("five more", "more like 4"). | Guy |
| **build** | The pick made real: wired to the real daemon, tested, the other options removed from the code. From here on it is an ordinary change: test build, ship, release. | The agent, then Guy as always |

An agent says which one it is doing. "Show me options", "what could this look like", "give me a few designs",
"explore this" all mean **proposal**. A proposal is never built for real before the pick.

## Five options, always in this order

1. **The familiar one.** What the most popular apps that do the same job already do (iOS Mail's swipe, Spotify's
   "Add to playlist", AirDrop's device row), so it needs no learning. **If Guy described something precisely, option 1
   is his description, matched as closely as possible**, and the familiar one moves to 2.
2. **The analogue.** A different popular app, or something from the real world that does the same kind of job (a
   playlist, a guest list, a key ring, a coat check, a train board), carried over.
3. **Creative.** 4 and 5 too. Tangential but different ideas: how a major video game does this task or choice (party
   and summon screens, an inventory, a skill tree, a map, a loadout), a toy, a board game. Each of the three is a
   different idea, not a variation of the same one.

"More" adds options 6 to 10 under the same rules: 6 and 7 familiar or analogue from other apps, 8 to 10 creative.
"More like N" makes five variations of option N. Nothing is renumbered: an option keeps its number for good.

## Where a proposal lives: inside the app, not beside it

- **On the live dev page, in the app's real shell, at the place the element will live.** A proposal for project
  settings' agents is in project settings; Guy gets to it the way a user would (Home, a project, its settings), and
  that path is part of what is proposed. A new page or sheet is opened from the real button that will open it.
- **The proposal bar**: a small glass bar over the app while a proposal is open. It shows the numbered options (tap
  to switch, the page stays where it is), the examples, and an ⓘ that shows the option's name, where it comes from
  and why it was chosen in a sentence or two. It closes with one tap. A proposal is opened from Account › Proposals,
  or by a link (`?proposal=<id>&option=<n>`), so Guy's Home Screen icon opens it without typing.
- **Every option works.** Every button does what it says on the fake daemon: add, remove, undo, waiting, error.
  Nothing is a picture of a button. A gesture (swipe, drag) is a real gesture, with a tap way to do the same.
- **The fake daemon grows with it.** The states the proposal needs (a project with visitors, a sleeping computer, an
  empty list) are seeded by the proposal's examples, never drawn by hand inside an option.
- A standalone HTML page is only a companion (the side-by-side table, the reasons), never the proposal itself. A page
  is only handed over as a link that runs its code on Guy's phone; never as a file a viewer may show without its
  script (2026-12-14: the five phones arrived empty).

## The examples

Every proposal names **three to five examples**: the real situations the element must handle, taken from what Guy
said and what went wrong (2026-12-14: "Library holds 15 agents it shouldn't"). The proposal bar sets each one on
the fake daemon, so the same job is tried on every option. Always among them: the empty case, the crowded case,
and the case where a device or person is away.

## How every option looks: PearKit, visual over verbose

- **PearKit and its theme**, the glassy, embossed look of the other components, in dark and light. Bold filled icons
  only. The option explores **layout, size, shape and actions**; the styling comes from PearKit.
- **A new PearKit piece is allowed** when the form can't be reached otherwise: it is staged in the app's
  `pending-pearkit/`, drawn once, and the ⓘ says "new piece: <name>". It is never a one-off drawn inside the option.
- **The four-sentence rule.** If an explanation wants more than a short line, find a form that shows it instead:

  | Instead of | Show |
  |---|---|
  | "This is online" | a green dot |
  | "Nothing in this list yet" | empty space and an "Add +" |
  | "This agent lives in another project" | a "visiting" tag, its home project's mark |
  | "It will join when the MacBook wakes" | a gold clock on it |
  | "Are you sure? This cannot be undone" | an Undo for six seconds; typing the name only when it truly can't be undone |
  | "Tap here to add, swipe to remove" | the + at the end of the list; the swipe shows its buttons as it moves |

  A screen in an option holds at most one short line of text that is not a name or a label.
- Phone first (390 wide, the keyboard up and down, the top zone), then desktop the same day if the element exists there.

## What an option carries

In the proposal registry (rKeyChat: `app/src/proposals/`), each option has:

- a **name** of one or two words ("Swipe", "Party"), and **from**: where the idea comes from ("iOS Mail", "game party
  screens", "a coat check");
- **why**: one or two sentences, shown in the ⓘ;
- **weigh**: one short line per example (how this option does it), and one line of risk. These fill the side-by-side
  table, never the screen.

## The agent's checks before handing it over

1. Every option opens from the real entry point, and every button and gesture in it was pressed by a script
   (Playwright on the dev page), with no console error.
2. Every example was set and done on every option.
3. Screenshots at phone size, dark and light, looked at by the agent: nothing clipped, nothing overlapping, no
   paragraph.
4. The link works on the phone: the Tailscale address and the Wi-Fi address, with `?proposal=<id>`.

Then the hand-over, short: the link, one line per option (name, from, the idea), the agent's own pick and why, and
"try the examples in the bar". Guy answers with a debug note on the page, or in words.

## After the pick

- The pick (or the mix) is built for real. The other options leave the code the same day: the registry keeps
  their name, from and why in `docs/ROADMAP.md` under the entry ("Proposed 2026-12-14: 1 Swipe, 2 Switches …;
  picked 2 with 4's ribbons"), so nothing is lost and the code holds one way only.
- Another round keeps the earlier options' numbers and adds new ones.
