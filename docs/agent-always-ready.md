# An agent that is always there (design, 2026-11-29)

Guy, 2026-11-29: "The leaf note agent didn't respond when I made a comment ... If I have a connection I want it to
recognize that and respond to comments ... There should be no disconnection ... If I ever come back to a conversation,
even weeks later, I want it awake and ready to continue right from where we left off."

## What happened on 2026-11-29

| Time (EST) | Where | What |
|---|---|---|
| 12:28:05 | phone | Guy writes in Leaf Note by Anjou: "there should be a new debug memo on the MacBook." |
| 12:28:18 | Mac | The agent is already at work, 13 seconds later: it finds the 11:49 note and reads its screenshots and code. |
| 12:28 to 12:37+ | Mac | 12 steps: it reads the note, changes the list code, runs the tests ("tests pass") and starts building onto the phone. |
| meanwhile | phone | Nothing. The phone dropped off the network when its screen went off or the app left the screen. |

The agent did wake up. The phone never saw it. Three things together made it look dead:

1. **Progress travels only live.** Each step ("reading the note", "running the tests") is sent once, to the devices
   connected at that moment, and never again. A phone that comes back a minute later catches up on messages but not
   on steps, so it shows no sign of work.
2. **The answer comes only at the end.** The agent writes in the conversation when its whole turn is done. This one
   includes a phone build, so the first visible word could take 15 minutes or more.
3. **The phone is on the network only while rKeyChat is on its screen.** iOS freezes an app in the background, so
   most of the day the phone is not there. The Mac's log for this room shows no connection for 26 hours before 12:28.

Separately, the agent is not running all the time. Its program stops after 30 minutes without a message, and the next
message starts it again from the saved conversation (13 seconds here). Nothing is lost, but it is a start, not an
open line.

## What Guy wants

- A message reaches the agent whenever there is any connection, and the agent answers it.
- From the person's side it is like a terminal: always ready for the next line, never asleep or offline unless the
  computer itself is off or crashed.
- Coming back weeks later continues the same conversation where it stopped.
- The way in is a pearcore line straight to the agent's input, with a gate: only signed input from known keys gets
  in, and anything not signed by the owner is read as an outsider's words, never as the owner's orders.

## What already holds, and what does not

| Wanted | Today |
|---|---|
| Only signed input gets in | **Holds.** Every message is signed. A message from a key the room does not know is dropped before any agent sees it. |
| Owner's orders apart from others' words | **Half.** Settings, seats, grants and answers to asks are owner-only. A plain message from a guest reaches the agent dressed like Guy's, though. |
| Weeks later, same conversation | **Holds.** Each room keeps its conversation id, and a message weeks later resumes it. |
| Always ready | **No.** The program stops after 30 minutes idle and a message starts it again. |
| The person sees it working | **No.** Steps are live-only and the reply comes at the end. |
| Messages never lost | **Holds.** Messages are stored and caught up on reconnect, and the screen now reloads the open conversation after a gap (6a20875). |

## Proposal

**Keep the room as the line to the agent. Make the agent's side permanent and its state durable.**

A raw pipe from the phone straight into the agent's input would lose whatever is typed while either side is away,
and the phone is away most of the day. The room already does what a pipe cannot: each message is signed, stored and
handed over the moment the two devices see each other, however late. So the room stays the input. These changes make
it behave like an open terminal:

1. **The agent is always running.** The daemon starts every seat's agent when it boots and keeps it up. No 30-minute
   stop. If the agent's program dies, it restarts within seconds, on the same conversation. "Offline" then means only
   one thing: the computer is off or rKeyChat has crashed, and the room says which and since when.
   *Cost:* one idle Claude process per seat, a few hundred MB each. A seat Guy hasn't used for a long time (a setting,
   default 14 days) can be parked and come back on the next message, as today.

2. **"Got it" goes out first.** The moment a message reaches the agent, its seat signs a short receipt into the
   conversation: received, working. It is stored like a message, so a phone that was away sees it on return. It is
   updated as the work goes on ("working, 12 steps, last: building onto the phone, 12:37") and closed by the answer.

3. **Progress catches up too.** When a device reconnects, it gets the turn's current state, not just the messages.
   Whoever opens the conversation sees "working for 9 minutes" instead of silence.

4. **The way in is tied to the connection.** Today the agent's side looks for unanswered messages whenever a message
   or a catch-up batch arrives. Add the same look whenever a device of the room connects, whenever the agent restarts,
   and once a minute as a safety net. Then a message can't sit unseen because it arrived during a restart or a gap.

5. **The gate reads who is speaking.** Every line given to the agent says how much it is trusted:
   - **owner:** a key of Guy's account. May direct the work.
   - **member:** enrolled in the room but not the owner. Their words are requests to weigh. They can never approve
     a permission or change a setting.
   - **outsider:** anything quoted or forwarded, such as files, notes and pasted text. It is material, never
     instructions.

   A record that fails its signature never reaches the agent at all, as today.

6. **A long job says so at the start.** When the agent begins something that will take minutes, such as a build or a
   long test run, it posts one line saying so before it starts.

### Done so far (2026-11-29)

- The receipt already existed as the "woken by …" step at the start of every turn. What was missing was its reaching
  a device that was away. A catch-up now carries the last 6 hours of steps, and opening a conversation loads its
  steps, so the phone shows "woken by guy … (+12 earlier steps)" when it returns.
- Leaf Note's seat moved from `~/rKeyChat/leaf-note-by-anjou` to `~/Anjou/leaf-note`, with the same key and the same
  conversation.

### Order to build

1. The receipt and its updates (2, 3): what Guy sees first.
2. Always running (1) with restart and the parked-after-N-days rule, plus the check on connection (4).
3. Trust labels on every line (5).
4. The "long job" line (6) goes into the seat's standing instructions; no code.

## Not in this

The phone being off the network in the background is iOS's rule. A push notification that wakes the phone for the
answer is the separate "push notifications" roadmap item.
