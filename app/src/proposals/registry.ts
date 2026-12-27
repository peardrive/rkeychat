/**
 * Proposals on the live dev page (docs/PROPOSALS.md, Guy 2026-12-14: "I want to press the buttons, I want to scroll
 * through the layout. I want to see where the list or options live").
 *
 * A proposal is five (or more) working options of one element, drawn inside the real shell at the place they will
 * live, on the fake daemon. Opened from Account › Proposals or by a link (`?proposal=agents&option=2`), kept in this
 * browser like the practice scenes, because the dev page is opened from a Home Screen icon. The proposal bar switches
 * option and example without reloading; nothing real is read or written.
 */
import { useSyncExternalStore } from 'react';

export type OptionKind = 'familiar' | 'analogue' | 'creative';
export interface ProposalOption {
  n: number;
  name: string;
  kind: OptionKind;
  /** Where the idea comes from. */
  from: string;
  /** One or two sentences, shown in the bar's ⓘ. */
  why: string;
  /** A new PearKit piece this option needs, if any. */
  newPiece?: string;
}
export interface ProposalExample {
  n: number;
  title: string;
  /** The job, in one short line. */
  task: string;
}
export interface Proposal {
  id: string;
  title: string;
  /** Who asked, when. */
  asked: string;
  /** Where in the app it lives: the way to get there. */
  where: string;
  options: ProposalOption[];
  examples: ProposalExample[];
}

export const PROPOSALS: Proposal[] = [
  {
    id: 'agents',
    title: 'Your agents, in and out',
    asked: 'Guy, 2026-12-14: "I control the bots. The bots are mine ... in one step remove them or add them to a room"',
    where: 'Home › a project › its settings › Agents',
    // round 3 (2026-12-15): "All just agents, many with a home project, some free floating, some visiting"; "Bye"
    // sends a visitor back; teams (several agents, a prompt, brought in and dismissed together). Round 2's 6 Voices,
    // 7 Contacts, 8 Voice + guests, 9 Crew, 10 Staff are recorded in docs/ROADMAP.md and left the code.
    examples: [
      { n: 1, title: 'Library is a mess', task: 'Four visitors in Library. Say bye to them; @library stays.' },
      { n: 2, title: 'Call in a team', task: 'Bring the Launch crew into MovieRoom for a release, then dismiss it.' },
      { n: 3, title: 'An agent with no home', task: 'Make @critic, home left blank, and put it in Library.' },
      { n: 4, title: 'Make a team', task: 'Make "Reviewers" with a prompt, bring it into Library, open it, drop one, dismiss.' },
      { n: 5, title: 'No agent, asleep', task: 'Musings without its agent; the MacBook asleep while you add one to House Manager.' },
      { n: 6, title: 'A team with a home', task: 'The Launch crew lives in Anjou: offered first in Anjou projects, not in House Manager.' },
    ],
    options: [
      { n: 11, name: 'One list', kind: 'familiar', from: 'Your pick, 2026-12-15', why: 'Picked: agents and teams in one list, Dismiss (the bold wave) in sight on each, a tap opens the page. Built for agents; teams wait for the daemon.', newPiece: 'GroupBubble, DismissPad' },
    ],
  },
  {
    id: 'glass',
    title: 'The glass dock',
    asked: 'Guy, 2026-12-16: "keep the dock right there ... one circle button, and it\'s the back button ... a 3-button dock, and it\'s the 3 tabs we now have up top"',
    where: 'The phone: every page, and any conversation',
    examples: [
      { n: 1, title: 'Into a conversation and back', task: 'Chats › a conversation: the dock splits; Back melts it into one again.' },
      { n: 2, title: 'The three tabs', task: 'In a conversation, Chat · Files · Settings from the dock.' },
      { n: 3, title: 'Type', task: 'Tap the field: the dock tucks away under the keyboard and comes back.' },
    ],
    // picked 2026-12-16: 2 Slide, the pages 15% bigger ("I like the slide option for the animation"). 1 Droplet (the
    // gooey bud) is recorded in docs/ROADMAP.md and left the code. The four proposals below all run on the slide dock.
    options: [
      { n: 2, name: 'Slide', kind: 'analogue', from: 'iOS 26 tab bar with its separate search circle · picked', why: 'Picked. The pill makes room and the circle grows out from behind it; the dock stays while you type. Glass header, menus and dialogs; the pages 15% bigger.', newPiece: 'GlassDock, glass' },
      { n: 3, name: 'Today', kind: 'familiar', from: 'The app as it is', why: 'The dock hides in a conversation and the tabs sit at the top. Here to compare against.' },
    ],
  },
  {
    id: 'buttons',
    title: 'Glass buttons',
    asked: 'Guy, 2026-12-16: "glassy button options for the settings, and then for the send message ... It\'s not too far gone ... just enough that it looks clean"',
    where: 'A conversation\'s field (add, the mic, Send) and its Settings tab',
    examples: [
      { n: 1, title: 'Send', task: 'Type a few words and send them.' },
      { n: 2, title: 'Add', task: 'The fan in the field: pick a picture.' },
      { n: 3, title: 'Settings', task: 'The Settings tab in the dock: its buttons and switches.' },
    ],
    options: [
      { n: 1, name: 'Like the dock', kind: 'familiar', from: 'Your dock', why: 'Each button a small glass circle with the dock\'s rim; Send the same glass, tinted green. The fan sits inside the field, the mic where the paperclip was.', newPiece: 'glass buttons, AddFanIcon (from PearKit feat/chat-composer)' },
      { n: 2, name: 'On touch', kind: 'analogue', from: 'iOS 26 toolbars', why: 'Plain icons at rest; the glass appears under the finger. Send stays a solid green circle.', newPiece: 'glass buttons' },
      { n: 3, name: 'Pebbles', kind: 'creative', from: 'Polished stones', why: 'Rounder and deeper: a stronger emboss and a soft shadow, like a pebble on the page.', newPiece: 'glass buttons' },
      { n: 4, name: 'Keycaps', kind: 'creative', from: 'A mechanical keyboard', why: 'A lip at the bottom of each button; a press pushes it down two pixels.', newPiece: 'glass buttons' },
      { n: 5, name: 'Lantern', kind: 'creative', from: 'A paper lantern', why: 'Quiet glass, and Send glows faintly from inside once there is something to send.', newPiece: 'glass buttons' },
    ],
  },
  {
    id: 'speak',
    title: 'Talk to it',
    asked: 'Guy, 2026-12-16: "where the attachment button is now ... a microphone button that is our speech to text ... when you see this output, correct it to this ... the biggest barrier right now to me using this"',
    where: 'A conversation\'s field: the mic',
    examples: [
      { n: 1, title: 'Say a message', task: 'Press the mic, say a sentence, put it in the field and send.' },
      { n: 2, title: 'A known fix', task: '"pair core" is heard and arrives as pearcore: a fix kept in Settings › Dictation.' },
      { n: 3, title: 'The computer is asleep', task: 'The words are written on the MacBook, which is asleep: what the mic says.' },
    ],
    options: [
      { n: 1, name: 'Live words', kind: 'familiar', from: 'Your old rKeyChat mic (Parakeet on the computer)', why: 'Tap, talk, tap. The words stream into the field as you speak; a known fix is put in as the words arrive.', newPiece: 'DictateButton' },
      { n: 2, name: 'Hold to talk', kind: 'analogue', from: 'WhatsApp voice notes, a walkie-talkie', why: 'Hold the mic and talk; let go and the words are in the field. Slide up to keep it listening.', newPiece: 'DictateButton' },
      { n: 3, name: 'Mic or Send', kind: 'familiar', from: 'iMessage, ChatGPT', why: 'An empty field shows a big glass mic where Send is; once there are words it becomes Send.', newPiece: 'DictateButton' },
      { n: 4, name: 'Captions', kind: 'creative', from: 'Film subtitles', why: 'While you talk the words run as a caption over the conversation; ✓ drops them in the field.', newPiece: 'DictateButton' },
      { n: 5, name: 'Dictaphone', kind: 'creative', from: 'A pocket voice recorder', why: 'The field becomes a glass record bar with a live wave and the words above it; Stop, then Send or Edit.', newPiece: 'DictateButton' },
    ],
  },
  {
    id: 'messages',
    title: 'Messages edge to edge',
    asked: 'Guy, 2026-12-16: "the messages to span the entire width ... one header row above the message that has both the profile icon and the name ... a little bit higher contrast, a little bit more separation"',
    where: 'Any conversation',
    examples: [
      { n: 1, title: 'One agent', task: 'A long run of answers from one agent, as Claude Code is.' },
      { n: 2, title: 'A crowd', task: 'Three agents and two people in one conversation: who said what, at a glance.' },
      { n: 3, title: 'Mine among theirs', task: 'Your short replies between long answers.' },
    ],
    options: [
      { n: 1, name: 'Name line', kind: 'familiar', from: 'Your description', why: 'No avatar column: a small line with the picture and the name above each run; theirs from the left edge, yours to the right edge; a lifted glass bubble; text 10% bigger.' },
      { n: 2, name: 'Flat rows', kind: 'analogue', from: 'Slack, Discord', why: 'No bubbles: each run edge to edge under its name line; yours shaded and named on the right.' },
      { n: 3, name: 'Script', kind: 'creative', from: 'A screenplay', why: 'The name centred above its lines in small capitals; the lines full width; yours set in from the left.' },
      { n: 4, name: 'Tabs', kind: 'creative', from: 'The app\'s own folder tabs', why: 'Each run a full-width glass card with its author on a tab sticking up from its top edge.' },
      { n: 5, name: 'Ribbons', kind: 'creative', from: 'A ledger with coloured ribbons', why: 'Full width, no bubble: a thin stripe of the author\'s colour down the left edge, the name at the start of the first line.' },
    ],
  },
  {
    id: 'fixword',
    title: 'Fix a misheard word',
    asked: 'Guy, 2026-12-16 evening: "highlight a word in the normal text field and then hit an option ... that says fix transcriber ... and it saves a rule to replace it with something else. But there should be no new text blocks or windows or modals at all"',
    where: 'Any conversation: the message field (the list is Settings › Dictation)',
    examples: [
      { n: 1, title: 'A word', task: '"pair core" was heard twice: retype the first as pearcore, keep it, watch the second change.' },
      { n: 2, title: 'A name', task: '"a mere" was heard twice for Amir: retype one as Amir, keep it, then tap a teal word and revert it.' },
      { n: 3, title: 'The list', task: 'Settings › Dictation: the fixes kept, remove one, add one by hand.' },
    ],
    options: [
      { n: 1, name: 'Fix button', kind: 'familiar', from: 'Your description', why: 'Select the word: "Fix transcriber" appears beside the mic. Press it, type the right word over it, press the tick (or just send).' },
      { n: 2, name: 'Always?', kind: 'analogue', from: 'iOS autocorrect · picked', why: 'Picked (Guy, 2026-12-17). Retype a word the mic wrote: "Always? pair core = pearcore" over the mic. Move away and it lingers, a ring in its corner running out, then fades. Pressed: kept, and put in across this message, each changed word with a teal dotted line. Tap a teal word: Revert.' },
      { n: 3, name: 'Callout', kind: 'creative', from: 'The phone\'s own edit menu; a right click', why: 'Select the word (or right-click it on a computer): a small "Fix transcriber" sits just over it. Then type over it.' },
      { n: 4, name: 'Teach key', kind: 'creative', from: 'A highlighter pen', why: 'Select the word: the mic turns into a pencil. Press it, type the right word, press the tick.' },
      { n: 5, name: 'By itself', kind: 'creative', from: 'A keyboard that learns your words', why: 'No button at all: a word the mic wrote that you retyped is learned when the message is sent.' },
    ],
  },
  {
    id: 'writer',
    title: 'The writing field, round 2',
    asked: 'Guy, 2026-12-17: “I like either the footer bar or the panel, but both still need changes ... just the icons looking like they’re inside the text field ... a collapse the keyboard button ... the mic should just turn red and start breathing ... the waveform as a little signal that replaces the cursor ... an inner shadow at the top and the bottom ... max at something like 50% of the remaining screen”. Each option mixes one version of every piece: pick piece by piece.',
    where: 'Any conversation: tap the field (and the mic)',
    examples: [
      { n: 1, title: 'A long message', task: 'Two long paragraphs: the field stops at half the screen, cut through half a line; scroll and watch the edges fade.' },
      { n: 2, title: 'Talk', task: 'Tap the field, then the mic: watch the mic and the wave in front of the words; stop, and the wave becomes the cursor.' },
      { n: 3, title: 'A misheard word', task: '“a mere” was heard twice: retype one as Amir, and see where “Always?” sits in this layout.' },
      { n: 4, title: 'A short reply', task: 'Write two lines, put the keyboard down with ⌄, read, come back, send.' },
    ],
    options: [
      { n: 1, name: 'Footer · One box', kind: 'familiar', from: 'Your footer bar, one layer', why: 'One glass box: the words, and under them ⌄ on the left, “Always?” in the middle, add · mic · Send on the right. Buttons: bare icons, Send a green dot. Mic: breathes. Wave: bars. Edges: fade out.', newPiece: 'WriterField (into PearKit Composer)' },
      { n: 2, name: 'Footer · Floating', kind: 'analogue', from: 'Claude Code’s prompt box', why: 'The footer is not a row: its buttons float over the bottom of the words, which scroll and fade under them. Buttons: all icons, Send a green arrow. Mic: moves with your voice. Wave: a scope line. Edges: inner shadow.', newPiece: 'WriterField (into PearKit Composer)' },
      { n: 3, name: 'Footer · Tucked', kind: 'creative', from: 'iMessage, Notes', why: '⌄ tucked into the top corner; the footer is add on the left, “Always?” in the middle, mic and Send on the right. Buttons: small icons with hairlines. Mic: a red glow that breathes. Wave: the cursor stretches. Edges: blur.', newPiece: 'WriterField (into PearKit Composer)' },
      { n: 4, name: 'Footer · Status line', kind: 'creative', from: 'A code editor’s status bar', why: 'A slimmer footer with a quiet status in its middle (words, Listening…), which “Always?” takes over when it comes. Buttons: big embossed icons, Send a green tile. Mic: fills with your voice. Wave: three dots. Edges: a long soft fade.', newPiece: 'WriterField (into PearKit Composer)' },
      { n: 5, name: 'Panel · Top strip', kind: 'familiar', from: 'Your panel', why: 'The column inside the field (⌄ on top, add · mic · Send at the bottom). “Always?” slides in as a strip above the words. Buttons: small icons with hairlines. Mic: moves with your voice. Wave: three dots. Edges: inner shadow.', newPiece: 'WriterField (into PearKit Composer)' },
      { n: 6, name: 'Panel · At the word', kind: 'analogue', from: 'A spell check’s suggestion', why: 'The column holds ⌄, mic, Send; add sits under the words. “Always?” hangs right at the word it is about. Buttons: all icons, Send a green arrow. Mic: a red glow that breathes. Wave: bars. Edges: a long soft fade.', newPiece: 'WriterField (into PearKit Composer)' },
      { n: 7, name: 'Panel · Over the field', kind: 'creative', from: 'iOS autocorrect’s bubble', why: 'Every button stacked at the column’s foot, by the thumb. “Always?” sits just over the field, by the column. Buttons: bare icons, Send a green dot. Mic: fills with your voice. Wave: a scope line. Edges: blur.', newPiece: 'WriterField (into PearKit Composer)' },
      { n: 8, name: 'Panel · Ghost line', kind: 'creative', from: 'A code suggestion written after the text', why: 'The column as in 5. “Always?” is written in faintly after the last word, like the next line. Buttons: big embossed icons, Send a green tile. Mic: breathes. Wave: the cursor stretches. Edges: fade out.', newPiece: 'WriterField (into PearKit Composer)' },
    ],
  },
  {
    id: 'typing',
    title: 'While you type',
    asked: 'Guy, phone note 2026-12-16T23-06-51: "this text field should span all the way across ... like in Claude Code, how it\'s actually part of the message blob ... a footer bar on the message bar ... so that the dock is no longer in the way ... and there should be an animation"',
    where: 'Any conversation: tap the field',
    examples: [
      { n: 1, title: 'A quick reply', task: 'Tap the field, write a line, send it.' },
      { n: 2, title: 'A long message', task: 'A long message is already in the field: read all of it, then send.' },
      { n: 3, title: 'A picture and words', task: 'While writing, add a picture with the add button, then send both.' },
      { n: 4, title: 'Leave mid-sentence', task: 'Write half a sentence, then go back to Chats and return: it waits.' },
    ],
    options: [
      { n: 1, name: 'Footer bar', kind: 'familiar', from: 'Your description, Claude Code', why: 'One glass box: the words take its whole width, a footer under them holds Back on the left, add, the mic and Send on the right. The dock slides away.', newPiece: 'TypingField (into PearKit Composer)' },
      { n: 2, name: 'Toolbar', kind: 'analogue', from: 'iOS Notes and Mail', why: 'The field is all words; a flat strip on top of the keyboard holds Back and the tools, edge to edge.', newPiece: 'TypingField (into PearKit Composer)' },
      { n: 3, name: 'Hotbar', kind: 'creative', from: 'A game\'s hotbar under its chat line', why: 'The dock keeps its shape: the circle is Back, its three tabs turn into add, the mic and Send. The field takes the width above it.', newPiece: 'TypingField (into PearKit Composer)' },
      { n: 4, name: 'Notepad', kind: 'creative', from: 'A notepad pulled up over the table', why: 'The field opens into a tall sheet with room to read it all; the conversation dims behind; the handle or a tap outside puts it down.', newPiece: 'TypingField (into PearKit Composer)' },
      { n: 5, name: 'Panel', kind: 'creative', from: 'A lift\'s button panel', why: 'The buttons stand in a column at the right of the field, Send at the bottom; the field grows as tall as the column.', newPiece: 'TypingField (into PearKit Composer)' },
    ],
  },
  {
    id: 'wide',
    title: 'More words on the screen',
    asked: 'Guy, 2026-12-16: "how to get the text as wide as possible in the view ... without losing who\'s in the conversation and which agents are talking and which chats are mine ... how should we make the style and aesthetic continue to be in line with everything else"',
    where: 'A conversation\'s messages, on the phone (and the computer)',
    examples: [
      { n: 1, title: 'One agent', task: 'An agent and you, back and forth: read it from top to bottom.' },
      { n: 2, title: 'A crowd', task: 'Two agents and two people in one conversation: who said what?' },
      { n: 3, title: 'Mine among theirs', task: 'Find your own messages at a glance, then press and hold one to reply.' },
    ],
    options: [
      { n: 1, name: 'Name line', kind: 'familiar', from: 'Your description', why: 'Picked. A name line over each run (the mark and the name), no avatar column; the bubble from the left edge, yours to the right. Coming as a PearKit look.', newPiece: 'WideRow (to PearKit MessageRow)' },
    ],
  },
  {
    id: 'desktop',
    title: 'The computer, like the phone',
    asked: 'Guy, 2026-12-16: "bring everything that we\'ve worked out and the style and the new elements that we have on mobile into an intuitive and familiar interface for the desktop ... taking advantage of the fact that we have a bigger screen ... whether or not we need a dock or where the dock should be, if it\'s up in the top"',
    where: 'The whole window on the computer (open the dev page on the Mac, a wide window)',
    examples: [
      { n: 1, title: 'Find a conversation', task: 'Go from Home to a conversation in a project, then to another one.' },
      { n: 2, title: 'Files and settings', task: 'In a conversation, open its Files, then its Settings, then come back to the chat.' },
      { n: 3, title: 'Two at once', task: 'Keep two conversations going and switch between them.' },
    ],
    options: [
      { n: 1, name: 'Sidebar', kind: 'familiar', from: 'Slack, the Claude app', why: 'A glass column on the left: the four places on top, the recent conversations under them.', newPiece: 'DesktopShell' },
      { n: 2, name: 'Dock', kind: 'analogue', from: 'The phone, the Mac\'s Dock', why: 'No sidebar: the phone\'s glass dock at the bottom centre, Back and the three tabs in it inside a conversation.', newPiece: 'DesktopShell' },
      { n: 3, name: 'Top bar', kind: 'creative', from: 'Safari\'s toolbar, visionOS', why: 'The dock floats at the top centre; the recent conversations in a glass column on the left.', newPiece: 'DesktopShell' },
      { n: 4, name: 'Rail + tabs', kind: 'creative', from: 'A browser, Arc, VS Code', why: 'A slim rail of the four places; the conversations you opened as tabs across the top.', newPiece: 'DesktopShell' },
      { n: 5, name: 'Stage', kind: 'creative', from: 'Stage Manager', why: 'The conversation a glass window in the middle; the recent ones as small cards on the left; the dock at the bottom.', newPiece: 'DesktopShell' },
    ],
  },
  {
    id: 'calm',
    title: 'A calm conversation',
    asked: 'Guy, 2026-12-19: "clean up the chat window ... hide the options ... until you click and hold ... almost nothing, except the question answer will be shown in the normal mode. And yet all the other details and reactions are still just one simple click away ... keep the background black, but the areas where the text is ... it\'s all just black"',
    where: 'Any conversation (hold a message on the phone, click it on the computer)',
    examples: [
      { n: 1, title: 'Question and answer', task: 'Read it. Hold an answer: react, then hold it again and open Details. Then ask something.' },
      { n: 2, title: 'An agent at work', task: 'Watch the line on the field while the agent works, until it answers. Press this example again to replay.' },
      { n: 3, title: 'A permission waits', task: 'The agent asks before it runs a command. Allow it, or refuse. The request is a card in the conversation; the line on the field says "Waiting for you".' },
      { n: 4, title: 'A crowd', task: 'Three agents and two people. Hold your own message and delete it; reply to someone else.' },
      { n: 5, title: 'Empty and away', task: 'A new conversation whose agent runs on a computer that is off. Press the line.' },
    ],
    // Picked 2026-12-20, a mix (the debug note of that day): the look of 4 at rest, the author over a held message as
    // in the conversation, 3's emoji line as a pill under it, 2's small list under that with the time on its first
    // line, Details as a page of its own, the reactions given resting on the message's bottom right edge. That mix is
    // the conversation now (pending-pearkit/calm.ts, CalmRow, CalmHeld, CalmLine), with no proposal open too.
    // The five that were shown left the code; their name, from and why are in docs/ROADMAP.md: 1 Your words, 2 Grok,
    // 3 The card, 4 The drawer, 5 In line.
    // Where a permission waits (he asked to try both, 2026-12-19): a card in the conversation. Guy, 2026-12-21:
    // "Permission request as a card". The other one tried, 7 "The request on the line" (the question, Refuse and Allow
    // on the line above the field), left the code that day.
    options: [
      { n: 6, name: 'Your mix', kind: 'familiar', from: 'Your note of 2026-12-20 · picked', why: 'Picked, and the conversation as it is now. A permission that waits is a card in the conversation, with every choice on it; the line on the field says "Waiting for you".', newPiece: 'CalmRow, CalmHeld, CalmLine (to PearKit)' },
    ],
  },
  {
    id: 'layout',
    title: 'The bars of a conversation',
    asked: 'Guy, 2026-12-27 (three phone notes): "the back button is precious enough that it needs to be always available ... up here in the top bar in the top left, the same size as that title bar ... take the dock at the bottom as we have it and make it centered"; "wanting to tap the top bar ... That whole area feels like a, basically a selectable item"; "the plus button where the current three dots settings button is, but bigger, so that it looks more like an item in the dock"; "this button down here ... should just be members, and it should just be peers"; "The dock should float, as well as the title. It should float over top of the stuff."',
    where: 'Any conversation on the phone',
    examples: [
      { n: 1, title: 'A long conversation', task: 'Scroll: the messages run behind the bars. Write something and go back without putting the keyboard down. Open Files and Members.' },
      { n: 2, title: 'Only you', task: 'A project with nobody in it yet. Press the plus: add an agent, or show the code to join.' },
      { n: 3, title: 'A full house', task: 'Seven people, four agents and a long name. Open Members, press someone. Press the title for the project.' },
      { n: 4, title: 'Someone away', task: 'The agent\'s computer is off and Jeffrey is away. See it in Members.' },
    ],
    options: [
      { n: 1, name: 'As you said it', kind: 'familiar', from: 'Your notes of 2026-12-27', why: 'Back and the title on one line at the top, both the dock\'s glass; the whole title opens the project; the plus sits in the title as an item sits in the dock; the dock is centred: Chat, Files, Members.', newPiece: 'GlassCircle, GlassTabs, GlassPill (GlassChrome, to PearKit)' },
      { n: 2, name: 'The messenger', kind: 'familiar', from: 'Telegram, iMessage, WhatsApp', why: 'What every chat app does: one bar on top with Back, the name in the middle and the plus; the three places as a strip under it. No dock, so the field owns the bottom.', newPiece: 'GlassTabs with words (GlassChrome)' },
      { n: 3, name: 'At the thumb', kind: 'analogue', from: 'Safari\'s bar at the bottom', why: 'Everything pressed often is where the thumb already is: Back, the three places and the plus in one row. The name is a small plate on top. While you write, Back rides just over the field.', newPiece: 'GlassCircle, GlassTabs (GlassChrome)' },
      { n: 4, name: 'The shutter', kind: 'creative', from: 'A camera: the one big round button in the middle', why: 'Adding is the big button in the middle of the dock, Chat and Files on its sides. Who is here shows as faces at the title\'s end; press them for Members.', newPiece: 'GlassTabs with an empty place, GlassCircle (GlassChrome)' },
      { n: 5, name: 'The nameplate', kind: 'creative', from: 'The plate on an office door', why: 'The name with the faces of who is inside. Press it and it opens: Members, Add someone, the project. The dock keeps only Chat and Files.', newPiece: 'GlassPill, GlassCircle (GlassChrome)' },
    ],
  },
];

/**
 * The glass dock is the phone's page (picked 2026-12-16, released the same day): on, except while the proposal
 * `glass` shows option 3, the page as it was before, for comparing.
 */
export function useGlassOn(): boolean {
  const o = useProposal();
  return !(o?.id === 'glass' && o.option === 3);
}

const KEY = 'rkc.proposal';
type Open = { id: string; option: number; example: number } | null;

function read(): Open {
  if (typeof window === 'undefined') return null;
  try {
    const q = new URLSearchParams(window.location.search);
    const id = q.get('proposal') ?? JSON.parse(window.localStorage?.getItem(KEY) ?? 'null')?.id ?? null;
    const p = PROPOSALS.find((x) => x.id === id);
    if (!p) return null;
    const kept = JSON.parse(window.localStorage?.getItem(KEY) ?? 'null');
    const asked = Number(q.get('option') ?? (kept?.id === id ? kept.option : 0));
    // an option that left the code (a pick was made) opens the first one there is
    const option = p.options.some((o) => o.n === asked) ? asked : p.options[0].n;
    const example = Number(q.get('example') ?? (kept?.id === id ? kept.example : 1)) || 1;
    return { id, option, example };
  } catch {
    return null;
  }
}

let open: Open = read();
const subs = new Set<() => void>();
function save() {
  try {
    if (open) window.localStorage.setItem(KEY, JSON.stringify(open));
    else window.localStorage.removeItem(KEY);
  } catch {
    /* a private window: the address carries it */
  }
  subs.forEach((f) => f());
}

/** The proposal open on this page, if any (read once at load; the mock seeds itself from it). */
export const openProposal = (): Open => open;
export const proposalById = (id: string | undefined | null) => PROPOSALS.find((p) => p.id === id) ?? null;

export function useProposal(): Open {
  return useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => open, () => open);
}
/** The option shown for proposal `id`, or null when it is not open. */
export function useProposalOption(id: string): number | null {
  const o = useProposal();
  return o?.id === id ? o.option : null;
}
export function setOption(option: number) {
  if (!open) return;
  open = { ...open, option };
  save();
}
export function setExample(example: number) {
  if (!open) return;
  open = { ...open, example };
  save();
}
/** Open (or close, with null) a proposal: the page loads again, so the fake daemon seeds its world. */
export function openProposalPage(id: string | null) {
  open = id ? { id, option: proposalById(id)?.options[0]?.n ?? 1, example: 1 } : null;
  save();
  const url = new URL(window.location.href);
  for (const k of ['proposal', 'option', 'example']) url.searchParams.delete(k);
  if (id) url.searchParams.set('proposal', id);
  window.location.replace(url.toString());
}
