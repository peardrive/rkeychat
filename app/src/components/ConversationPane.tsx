/**
 * A conversation: its name, then three folder tabs drawn as icons (chat · files · the project's settings), and the
 * open tab's page under them, framed by the lit edge that runs on from the tab (PearKit FolderTabs, the tabs of
 * pearcast; Guy, 2026-12-01). The chat page is the messages as bubbles, who is thinking and the composer; the
 * files page is FilesView; the settings page is the project (`settings`), which before was a panel beside the
 * messages. In a space its owner deleted, the messages are greyed and a note stands where the composer was. A tap
 * on a message shows reply / copy / + and the six most-used emoji; selecting text offers a quote-reply of just the
 * selection.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, View } from 'react-native';
import { glassDockBottom, glassDockSpace } from '../pending-pearkit/GlassDock';
import { GLASS_EASE } from '../pending-pearkit/glass';
import { loadFixes, realEngine, useSpeak } from '../pending-pearkit/Dictate';
import { useProposal } from '../proposals/registry';
import { WIDE_CSS, WideRow } from '../proposals/WideRow';
import { MessageLooksRow } from '../proposals/MessageLooksRow';
import { awayWords, calmThread } from '../pending-pearkit/calm';
import { CalmRow } from '../pending-pearkit/CalmRow';
import { CalmHeld, type CalmHeldProps } from '../pending-pearkit/CalmHeld';
import { CalmLine } from '../pending-pearkit/CalmLine';
import { LONG_DRAFT, TYPING_CSS, TypingField, useTyping } from '../proposals/TypingField';
import { WriterField } from '../pending-pearkit/WriterField';
import { useFixWord } from '../proposals/FixWord';
import { RoomList } from './RoomList';
import { SAFE_BOTTOM, SAFE_TOP, isTouch, useKeyboardOpen, viewerInsets, type TextInputRef } from '../hooks';
import { JoinCodeDialog, KnocksAt } from './Invitations';
import { SilenceStrip } from './SilenceStrip';
import { DocumentViewer, ActivityFold, AddFilesSheet, AddStack, AppModal as Modal, AskCard, Button, Composer, DropZone, type DroppedItem, Dialog, EmptyState, FolderTabs, GlassBar, Icon, IconButton, MediaViewer, NoticeStrip, Pane, isHeart, placeOf, quotedMessages, sendReaction, standardAddItems, whenModalsSettled, SegmentedControl, StatusDot, Text, TextField, Toggle, copyToClipboard, useToast, viewableAttachments, type AskChoice, type ChatMessage, type FolderTab, type ChatAttachment } from '../kit';
import { attachmentIndex, threadAttachments } from '../store/attachments';
import { getApi } from '../api';
import { documentFailure, downloadFailure, waitingState } from '../files';
import { canSaveCopy, saveCopy } from './FilesView';
import { ShareFilesTo, type ShareFile } from './ShareFilesTo';
import type { Rec } from '../types';
import { useStore } from '../store/context';
import { bumpEmoji, readEmojiCounts, saveEmojiCounts, topEmoji } from '../store/emoji';
import { collapseActivity, inThread, mergeThread, pairAsks, toChatMessage, type PairedAsk } from '../store/mapping';
import { convKey } from '../store/reducer';
import { convTitle, selectedConv, selectedRoom, selectedThread, thinkingIn } from '../store/selectors';
import { MentionLayer, MentionsProvider } from './Mentions';
import { closedNotice } from '../store/removing';
import { FilesView } from './FilesView';
import { ProjectPeers } from './ProjectPeers';
import { ChromeRoom } from '../chromeRoom';
import { LayoutChrome, layoutRoom, useLayoutAdd } from '../proposals/LayoutChrome';
import { isHere } from '../store/people';
import { DebugButton } from './DebugButton';
import { MessageLinks, useMessageLinks } from './MessageLinks';
import { openOutside } from '../store/outside';
import { CONVERSATION_TABS, type ConversationTab } from '../store/nav';

export type { ConversationTab };

/** The three places of a conversation. The names are read by a screen reader; the tabs show the icons alone. */
const TABS: FolderTab[] = CONVERSATION_TABS.map((t) => ({ value: t.key, label: t.label, icon: t.icon }));

export interface ConversationPaneProps {
  phone: boolean;
  /** The glass dock carries the way back and the tabs (the proposal `glass`): a glass header of one line instead. */
  glass?: boolean;
  /** The open tab, kept by the shell (⌘I opens the settings; a debug note says which page it was made on). */
  tab: ConversationTab;
  onTab: (tab: ConversationTab) => void;
  onBack?: () => void;
  onOpenProfile: (name: string) => void;
  composerRef: React.RefObject<TextInputRef | null>;
  /** The page of the settings tab: the project. */
  settings?: React.ReactNode;
  /** Open the sign-in of the service the agents think with (the fix when nobody answers because it is signed out). */
  onSetup?: () => void;
}

const STEPS_KEY = 'rkc.app.all-steps';
const BAR = 56;

type Reply = { id: string; name: string; text: string; quote?: string };

/** The messages while Files or Settings shows: on the page, the same size, unseen and untouched. */
const MESSAGES_UNSEEN = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, visibility: 'hidden', pointerEvents: 'none' } as never;

export function ConversationPane({ phone, glass, tab, onTab, onBack, onOpenProfile, composerRef, settings, onSetup }: ConversationPaneProps) {
  const { state, actions, dispatch } = useStore();
  const { toast } = useToast();
  const room = selectedRoom(state);
  const conv = selectedConv(state);
  const thread = selectedThread(state);
  const topic = state.selected.topic;
  const convId = state.selected.conv;
  const key = topic && convId ? convKey(topic, convId) : null;
  const touch = isTouch();
  const keyboard = useKeyboardOpen();
  const proposal = useProposal();
  // the proposal `wide` (more words on the screen): every message drawn by WideRow, which needs to know where a run
  // by one author starts and ends
  const wide = proposal?.id === 'wide' ? proposal.option : 0;
  // the proposal `messages` (messages edge to edge): its five looks are drawn by the old row (proposals/MessageLooks)
  const looks = proposal?.id === 'messages';
  // The calm conversation (Guy's pick of 2026-12-20, pending-pearkit/calm.ts): each message drawn by CalmRow with only
  // its reactions on its edge, the steps kept behind the answer they led to, one line on the field. It is the
  // conversation's way; PearKit's row with its tools under every message stays only under the two proposals about it.
  const calm = !wide && !looks;
  // A permission that waits is a card in the conversation (Guy's pick, 2026-12-21: "Permission request as a card").
  // calm: the message that is held (open), and where it is on the screen; why nobody answers
  const [held, setHeld] = useState<{ id: string; rect: DOMRect } | null>(null);
  const [awayOpen, setAwayOpen] = useState(false);

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [reply, setReply] = useState<Reply | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [runtimeOpen, setRuntimeOpen] = useState(false);
  const [allSteps, setAllSteps] = useState(() => localStorage.getItem(STEPS_KEY) === '1');
  const [emojiCounts, setEmojiCounts] = useState(readEmojiCounts);
  const drafts = useRef<Record<string, string>>({});

  useEffect(() => {
    setDraft(key ? drafts.current[key] ?? '' : '');
    setReply(null);
    setRenaming(false);
    setHeld(null);
    setAwayOpen(false);
  }, [key]);
  useEffect(() => setHeld(null), [calm]);
  const changeDraft = (t: string) => {
    setDraft(t);
    if (key) drafts.current[key] = t;
  };

  const activity = key ? state.activity[key] : undefined;
  // Files that wait for a touch (this device's rule keeps the big ones, Settings › Downloads): which were asked for
  // here, and which have arrived since the thread was loaded. The set changes only when a download ends, so a
  // progress number does not draw the whole thread again.
  const [asked, setAsked] = useState<Record<string, true>>({});
  const [got, setGot] = useState<Record<string, true>>({});
  const doneKey = useMemo(() => (topic ? Object.keys(state.transfers).filter((k) => k.startsWith(`${topic}/`) && state.transfers[k]?.done).join(' ') : ''), [state.transfers, topic]);
  const arrived = useMemo(() => new Set([...Object.keys(got), ...doneKey.split(' ').filter(Boolean).map((k) => k.slice(k.indexOf('/') + 1))]), [got, doneKey]);
  const download = useCallback(
    async (a: ChatAttachment) => {
      const hash = a.id;
      if (!topic || !hash) return;
      setAsked((x) => ({ ...x, [hash]: true }));
      try {
        await getApi().fetchFile({ room: topic, hash });
        setGot((x) => ({ ...x, [hash]: true }));
      } catch (e) {
        // a file no device holds, or whose device is off, says that: nothing "could not" be done (2026-12-30)
        toast({ ...downloadFailure(a.name, (e as Error).message), tone: 'danger' });
      } finally {
        setAsked(({ [hash]: _done, ...rest }) => rest);
      }
    },
    [topic, toast],
  );
  // the agents' asks in this thread, each with its answer when one came (the first admitted 'answer' control)
  const asks = useMemo(() => pairAsks(thread?.items ?? []), [thread]);
  const { messages, folds, calmed } = useMemo(() => {
    if (!thread || !key) return { messages: [] as ChatMessage[], folds: new Map<string, Rec>(), calmed: null };
    const reactions = topic ? state.details[topic]?.reactions : undefined;
    // a seat's settings and the answers to asks are not lines of their own (the profile and the ask's card carry them)
    // a message deleted for me is not shown here (it stays in the log, and for everyone else)
    const merged = mergeThread(thread.items.filter((r) => inThread(r) && !r.hidden), activity ?? []);
    const calmed = calm ? calmThread(merged, asks, { me: state.me?.human ?? null }) : null;
    const shown = calmed ? calmed.shown : allSteps ? merged : collapseActivity(merged, asks);
    // a file that waits for a touch says so, and stops saying so once it is here
    const fileState = (a: { hash: string; waits?: boolean; kind?: string }) => waitingState(a, { arrived: arrived.has(a.hash), asked: !!asked[a.hash] });
    return { messages: shown.map((r) => toChatMessage(r, { me: state.me?.human ?? null, reactions, topic, fileState })), folds: new Map(shown.filter((r) => r.kind === 'fold').map((r) => [r.id, r])), calmed };
  }, [thread, key, topic, activity, state.details, state.me, allSteps, asks, arrived, asked, calm]);
  // every attachment of the thread, for the viewer to page through; the pressed one opens it
  const attachments = useMemo(() => threadAttachments(messages), [messages]);
  const [viewing, setViewing] = useState<number | null>(null);
  const [reading, setReading] = useState<ChatAttachment | null>(null);
  const [sharing, setSharing] = useState<ShareFile[] | null>(null);
  useEffect(() => setViewing(null), [key]);
  const byId = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages]);
  // the addresses in the messages: a web one opens in the browser, a space link is a block that asks before it joins
  const links = useMessageLinks(messages, state.me?.human ?? undefined);
  const [answering, setAnswering] = useState<string | null>(null);
  // one of the owner's own devices (the daemon's own test, so the phone counts); an older daemon says only `owner`
  const canAnswer = !!state.me?.human && !!(topic && (state.details[topic]?.ownerDevice ?? state.details[topic]?.owner));
  const answerAsk = async (id: string, choice: AskChoice) => {
    if (!topic) return;
    setAnswering(id);
    try {
      await actions.answerAsk(topic, id, choice);
    } catch (e) {
      toast({ title: 'Could not answer', description: (e as Error).message, tone: 'danger' });
    } finally {
      setAnswering(null);
    }
  };
  const hasSteps = !!activity?.length || asks.size > 0;
  const replyTo = (id: string) => {
    const m = byId.get(id);
    if (m) setReply({ id: m.id, name: m.author.name, text: m.text });
    composerRef.current?.focus();
  };
  const replyToSelection = (m: ChatMessage, text: string) => {
    setReply({ id: m.id, name: m.author.name, text, quote: text });
    composerRef.current?.focus();
  };
  const copied = (_text: string, ok: boolean) => toast({ title: ok ? 'Copied' : 'Could not copy', duration: 1200 });
  const openAttachment = (a: ChatAttachment) => {
    // not on this device: the touch brings it; the next one opens it
    if (a.state === 'fetching') return;
    if (a.state === 'away') return void download(a);
    const i = attachmentIndex(attachments, a);
    // a touch opens the file: media in the media viewer, everything else in the document viewer
    if (i >= 0 && viewableAttachments(attachments).some((v) => v.index === i)) setViewing(i);
    else setReading(a);
  };
  // seven: what stands on the one line of a held message (CalmHeld)
  const favourites = useMemo(() => topEmoji(emojiCounts, 7), [emojiCounts]);

  const thinking = topic && convId ? thinkingIn(state, topic, convId) : [];

  // PearKit's MessageActions sends the heart as '+' (the like, Chat/USING.md); a heart of mine that came as the red heart emoji is
  // taken back as it was stored
  const react = (id: string, picked: string) => {
    const same = (e: string) => (isHeart(picked) ? isHeart(e) : e === picked);
    const had = byId.get(id)?.reactions?.find((r) => r.mine && same(r.emoji));
    const emoji = had ? had.emoji : sendReaction(picked);
    const mine = !!had;
    if (!mine) {
      const next = bumpEmoji(emojiCounts, emoji);
      setEmojiCounts(next);
      saveEmojiCounts(next);
    }
    actions.react(topic!, id, emoji, !mine).catch((e) => toast({ title: 'Could not react', description: (e as Error).message, tone: 'danger' }));
  };

  // Delete under a message, two kinds (PearKit Chat/USING.md; Guy, 2026-12-16, AGENTS.md): anyone may delete any
  // message for themselves (gone from this device only), and its author or the project's owner for everyone (it reads
  // "Message removed" everywhere). PearKit's set decides which to offer (deleteKinds) and asks before either.
  const mayDeleteAny = !!(topic && (state.details[topic]?.ownerDevice || state.details[topic]?.owner));
  const roomOwnerId = mayDeleteAny ? (state.me?.human ?? undefined) : undefined;
  const deleteForEveryone = async (id: string) => {
    if (!topic) return;
    try {
      await getApi().redact({ room: topic, target: id });
      dispatch({ type: 'redacted', topic, id, by: state.me?.human ?? '', ts: Date.now() });
    } catch (e) {
      toast({ title: 'Could not delete it', description: (e as Error).message, tone: 'danger' });
    }
  };
  const deleteForMe = async (id: string) => {
    if (!topic) return;
    try {
      await getApi().hideMessage({ room: topic, target: id });
      dispatch({ type: 'hidden', topic, id, hidden: true });
      toast({
        title: 'Deleted for you',
        description: 'Only on this device; everyone else still has it.',
        action: { label: 'Undo', onPress: () => void getApi().hideMessage({ room: topic, target: id, hidden: false }).then(() => dispatch({ type: 'hidden', topic, id, hidden: false })) },
      });
    } catch (e) {
      toast({ title: 'Could not delete it', description: (e as Error).message, tone: 'danger' });
    }
  };
  // where each message sits in its run (the first shows the name, the last the time), for the rows the app draws
  const indexOf = useMemo(() => new Map(messages.map((m, i) => [m.id, i])), [messages]);

  // the add window: open with what was dropped, or empty from the paperclip
  const [adding, setAdding] = useState<{ files: File[] } | null>(null);
  const dropFiles = (items: DroppedItem[]) => {
    const files = items.filter((i) => i.kind === 'file' && i.file).map((i) => i.file as File);
    if (files.length) setAdding({ files });
    else if (items.length) toast({ title: 'Only files for now', description: 'A folder dropped here is not added yet; drop the files in it.' });
  };

  // The add button's picks (PearKit's AddStack, AddMenu/USING.md: "a pick calls that item's handler ... as a rule the
  // system's file or photo picker"): what is picked waits over the field and goes with the next Send.
  const [tray, setTray] = useState<File[]>([]);
  const pick = (accept?: string) => {
    if (typeof document === 'undefined') return;
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    if (accept) input.accept = accept;
    // in the page while it is open: the phone app's web view (WKWebView) opens no picker for an input that is not in
    // the page, and can drop the answer of one that is not held (Guy's phone note 2026-12-16T23-06-51: "Photos and
    // video", then nothing)
    input.style.cssText = 'position:fixed;left:-9999px;width:1px;height:1px;opacity:0';
    document.body.appendChild(input);
    const done = () => input.remove();
    input.onchange = () => {
      const files = [...(input.files ?? [])];
      if (files.length) setTray((t) => [...t, ...files]);
      done();
    };
    input.addEventListener('cancel', done);
    // the picker opens as the add stack closes: on an iPhone it waits for the stack to be gone (PearKit's
    // whenModalsSettled), or iOS drops it; on a page (the web, the phone app's web view) it opens in the press itself,
    // which a browser asks of a file picker
    if (Platform.OS === 'ios') void whenModalsSettled().then(() => input.click());
    else input.click();
  };
  // words that came from the mic: the message is signed as dictated, so the agents read it as spoken
  const spoken = useRef(false);

  const send = async (given?: string) => {
    const text = given ?? draft;
    if (!topic || !convId || (!text.trim() && !tray.length)) return;
    fixword.beforeSend();
    setSending(true);
    const body = reply?.quote ? `> ${reply.quote.replace(/\n/g, '\n> ')}\n\n${text}` : text;
    const re = reply ? [reply.id] : undefined;
    const files = tray;
    const voice = spoken.current;
    spoken.current = false;
    changeDraft('');
    setReply(null);
    setTray([]);
    try {
      if (files.length) {
        const r = await actions.sendFiles(topic, convId, files.map((file) => ({ file, name: file.name })), body);
        if (r.failed.length) toast({ title: 'Some files were not added', description: r.failed.join('\n'), tone: 'danger' });
      } else await actions.send(topic, convId, body, re, voice);
    } catch (e) {
      setTray(files);
      changeDraft(text);
      toast({ title: 'Could not send', description: (e as Error).message, tone: 'danger' });
    } finally {
      setSending(false);
      composerRef.current?.focus();
    }
  };

  const loadOlder = useCallback(() => {
    if (topic && convId) actions.loadOlder(topic, convId).catch((e) => toast({ title: 'Could not load earlier messages', description: (e as Error).message, tone: 'danger' }));
  }, [topic, convId, actions, toast]);

  const rename = async (title: string) => {
    setRenaming(false);
    const t = title.trim();
    if (!topic || !convId || !conv || !t || t === convTitle(conv)) return;
    try {
      await actions.renameConversation(topic, convId, t);
    } catch (e) {
      toast({ title: 'Could not rename', description: (e as Error).message, tone: 'danger' });
    }
  };

  const archive = async () => {
    if (!topic || !convId) return;
    try {
      await actions.archiveConversation(topic, convId, true);
      toast({ title: 'Conversation archived', description: 'Find it under Archived in the project.', action: { label: 'Undo', onPress: () => void actions.archiveConversation(topic, convId, false) } });
      void actions.select(topic, 'main');
    } catch (e) {
      toast({ title: 'Could not archive', description: (e as Error).message, tone: 'danger' });
    }
  };

  const remove = async () => {
    if (!topic || !convId || !conv) return;
    const name = convTitle(conv);
    try {
      await actions.deleteConversation(topic, convId);
      toast({ title: 'Conversation deleted', description: name, action: { label: 'Undo', onPress: () => void actions.deleteConversation(topic, convId, false).catch((e) => toast({ title: 'Could not bring it back', description: (e as Error).message, tone: 'danger' })) } });
    } catch (e) {
      toast({ title: 'Could not delete', description: (e as Error).message, tone: 'danger' });
    }
  };

  // a space its owner deleted: what is here can be read, nothing more
  const closed = (topic ? state.details[topic]?.closed : null) ?? room?.closed ?? null;
  const title = convTitle(conv);
  // Under the composer: the home bar's inset while the keyboard is down; with the keyboard up the inset is covered,
  // so only a hair of space, and the field sits right on the keyboard.
  // the mic of the glass page (proposal `speak`; Live words everywhere else the glass is on)
  // where a run of messages by one author starts and ends (the name goes over its first)
  const runs = useMemo(() => {
    const out = new Map<string, { first: boolean; last: boolean }>();
    if (!wide && !calm) return out;
    const plain = messages.filter((m) => !folds.has(m.id) && !m.system);
    plain.forEach((m, i) => out.set(m.id, { first: plain[i - 1]?.author.name !== m.author.name, last: plain[i + 1]?.author.name !== m.author.name }));
    return out;
  }, [wide, calm, messages, folds]);
  useEffect(() => {
    if (!wide || typeof document === 'undefined' || document.getElementById('rkc-wide-css')) return;
    const tag = document.createElement('style');
    tag.id = 'rkc-wide-css';
    tag.textContent = WIDE_CSS;
    document.head.appendChild(tag);
  }, [wide]);
  // the proposal `typing` (while you write, the field takes the width and the dock steps aside; Guy's phone note
  // 2026-12-16T23-06-51): its five shapes are TypingField's; example 2 starts with a long message in the field
  const typingOption = proposal?.id === 'typing' ? proposal.option : 0;
  // The writing field (pending-pearkit/WriterField.tsx): Guy picked option 4 of the proposal `writer`, the footer, on
  // 2026-12-17 ("yes lets do option 4 as the real field"), with the "Always?" of a misheard word in its middle. The
  // proposal still shows its eight options; the proposals about the older field (typing, speak, fixword) keep PearKit's
  // Composer so they can still be compared.
  const oldField = proposal?.id === 'typing' || proposal?.id === 'speak' || proposal?.id === 'fixword';
  const writerOption = proposal?.id === 'writer' ? proposal.option : oldField ? 0 : 4;
  const [composerH, setComposerH] = useState(0);
  const writing = useTyping() && (!!typingOption || !!writerOption);
  // The proposal `layout` (the bars of a conversation; Guy's phone notes of 2026-12-27: "The dock should float, as
  // well as the title. It should float over top of the stuff."): the bars are LayoutChrome's and float over the page,
  // which runs behind them and leaves them the room `layoutRoom` says.
  const layoutOption = glass && proposal?.id === 'layout' ? proposal.option : 0;
  const layout = layoutOption ? layoutRoom(layoutOption, { keyboard, writing }) : null;
  const chromeRoom = useMemo(() => (layout ? { top: layout.top, bottom: layout.lift } : null), [layout?.top, layout?.lift]);
  // "Invite someone" at the top of a conversation (Guy, 2026-12-28): the code to join this project, naming this
  // conversation. Only the owner's device can make one.
  const mayInvite = !!room?.owner && !closed;
  const [inviting, setInviting] = useState(false);
  const inviteWindow = topic && mayInvite ? <JoinCodeDialog topic={topic} conv={convId} open={inviting} title={`Join ${room?.name ?? 'this project'}`} onClose={() => setInviting(false)} /> : null;
  const layoutAdd = useLayoutAdd({ topic: topic ?? null, mayInvite });
  useEffect(() => {
    if (!typingOption || typeof document === 'undefined' || document.getElementById('rkc-typing-css')) return;
    const tag = document.createElement('style');
    tag.id = 'rkc-typing-css';
    tag.textContent = TYPING_CSS;
    document.head.appendChild(tag);
  }, [typingOption]);
  const typingExample = proposal?.id === 'typing' ? proposal.example : 0;
  useEffect(() => {
    if (typingExample === 2) changeDraft(LONG_DRAFT);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typingExample]);
  const writerExample = proposal?.id === 'writer' ? proposal.example : 0;
  useEffect(() => {
    if (writerExample === 1) changeDraft(`${LONG_DRAFT}\n\n${LONG_DRAFT}`);
    if (writerExample === 3) {
      changeDraft('Tell a mere the build is ready, and a mere can test it tonight');
      spoken.current = true;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [writerExample]);
  const speakOption = proposal?.id === 'speak' ? proposal.option : 1;
  const project = room?.name ?? '';
  const engine = useMemo(() => realEngine(project, proposal?.id === 'speak' ? proposal.example : 1), [project, proposal?.id, proposal?.example]);
  useEffect(() => void loadFixes(project), [project]);
  const speak = useSpeak(speakOption, {
    project,
    draft,
    setDraft: (t, sp) => {
      spoken.current = true;
      fixword.spokenIn(t, sp);
      changeDraft(t);
    },
    sendText: (t) => {
      spoken.current = true;
      void send(t);
    },
    engine,
  });
  // the proposal `fixword` (Guy, 2026-12-16 evening): a misheard word put right in the field itself, kept as a fix in
  // Settings › Dictation; its examples start with a dictated message holding a misheard word
  const fixOption = proposal?.id === 'fixword' ? proposal.option : writerOption ? 2 : 0;
  const fixword = useFixWord(fixOption, {
    field: composerRef,
    draft,
    setDraft: changeDraft,
    spoken: () => spoken.current,
    onSaved: (h, m) => toast({ title: `Kept: ${h} → ${m}`, duration: 1800 }),
  });
  const fixExample = proposal?.id === 'fixword' ? proposal.example : 0;
  useEffect(() => {
    const said = fixExample === 1 ? 'Ask pair core to sync the files from the Mac, then tell pair core to restart' : fixExample === 2 ? 'Tell a mere the build is ready, and a mere can test it tonight' : null;
    if (!said) return;
    changeDraft(said);
    spoken.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fixExample]);
  // the glass page: the dock already holds the bottom of the page, so the field sits right on it
  const composerStyle = glass ? { paddingBottom: 2 } : phone ? ({ paddingBottom: keyboard ? 4 : `calc(8px + ${SAFE_BOTTOM})` } as never) : { paddingBottom: 10 };
  // The glass bar is absolute inside a box of its own height, so it reads as a pinned bar under the safe area.
  const barBox = phone ? ({ height: `calc(${BAR}px + ${SAFE_TOP})`, paddingTop: SAFE_TOP } as never) : { height: BAR };
  const back = onBack ? <IconButton icon="chevron-left" size="sm" hitSlop={10} accessibilityLabel="Back" onPress={onBack} className="-ml-1 app-region-no-drag" /> : undefined;

  // the bar of a pane with no conversation in it: no tabs, there is nothing for them to open
  const bar = (titleText: string, subtitle?: string) => (
    <View className="relative w-full" style={phone ? ({ height: `calc(${BAR}px + ${SAFE_TOP})` } as never) : { height: BAR }}>
      <GlassBar inset={phone ? SAFE_TOP : 0} className="app-region-drag">
        {back}
        <View className="min-w-0 flex-1">
          <Text variant={phone ? 'body-lg' : 'title'} numberOfLines={1}>
            {titleText}
          </Text>
          {subtitle ? (
            <Text variant="caption" tone="subtle" numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        <View className="flex-row items-center gap-1 app-region-no-drag">
          <DebugButton className="ml-1" expanded={!phone} />
        </View>
      </GlassBar>
    </View>
  );

  if (!room || !conv) {
    return (
      <Pane glow>
        {bar('rKeyChat', state.ready ? (state.roomOrder.length ? 'Pick a conversation' : 'No projects yet') : 'Connecting…')}
        {state.error ? (
          <EmptyState icon="wifi-slash" title="The daemon is not answering" description={state.error} actions={<Button label="Retry" onPress={() => void actions.reload()} />} />
        ) : state.ready ? (
          <EmptyState icon="message" title={state.roomOrder.length ? 'Pick a conversation' : 'Start with a project'} description={state.roomOrder.length ? 'Choose one on the left, or press ⌘N for a new one.' : 'Press + on the left to start a project.'} />
        ) : (
          <View className="flex-1 items-center justify-center">
            <ActivityIndicator />
          </View>
        )}
      </Pane>
    );
  }

  // Before the tabs: the way back (a phone), the conversation's name (a press renames it), and what is left of the
  // row, which is where the window is dragged from on a desktop. The distance from the row's ends is kept here and
  // on the debug button, not on the row: the row carries the page's top edge and is as wide as the page.
  const leading = (
    <View className="min-w-0 flex-1 flex-row items-center gap-1 pl-2">
      {back}
      <Pressable accessibilityRole="button" accessibilityLabel="Conversation" onPress={() => setRenaming(true)} className={`min-w-0 shrink app-region-no-drag ${Platform.OS === 'web' ? 'cursor-pointer' : ''}`}>
        <Text variant={phone ? 'body-lg' : 'title'} numberOfLines={1}>
          {title}
        </Text>
        <Text variant="caption" tone="subtle" numberOfLines={1}>
          {room.name}
        </Text>
      </Pressable>
      <View className="min-w-0 flex-1 self-stretch app-region-drag" />
    </View>
  );

  const overlays = (
    <>
      <AddFilesSheet
        open={!!adding}
        initial={adding?.files}
        onClose={() => setAdding(null)}
        where={room ? `To ${room.name} · ${convTitle(state.convs[topic!]?.find((c) => c.conv === convId) ?? null) || 'this conversation'}` : undefined}
        onAdd={async (items, text) => {
          const r = await actions.sendFiles(topic!, convId!, items, text);
          if (r.failed.length) toast({ title: `${r.added} added, ${r.failed.length} could not be`, description: r.failed.join('; '), tone: 'danger', duration: 12_000 });
          if (!r.added) throw new Error('nothing added');
        }}
      />
      <MediaViewer open={viewing !== null} items={attachments} index={viewing ?? 0} onIndexChange={setViewing} onClose={() => setViewing(null)} onShare={canSaveCopy() ? saveCopy : undefined} shareLabel="Save a copy" insets={viewerInsets()} />
      <ShareFilesTo open={sharing !== null} onClose={() => setSharing(null)} from={topic ?? null} conv={convId} files={sharing ?? []} />
      <DocumentViewer
        open={reading !== null}
        item={reading}
        onClose={() => setReading(null)}
        onSave={canSaveCopy() ? saveCopy : undefined}
        onCopyCode={(_code, ok) => toast({ title: ok ? 'Copied' : 'Could not copy', duration: 1200 })}
        onLinkPress={(url) => void openOutside(url)}
        failureText={documentFailure}
        insets={viewerInsets()}
      />
      {links.dialog}
      <Dialog
        open={renaming}
        onClose={() => setRenaming(false)}
        icon="document"
        title="Conversation"
        actions={
          <>
            <Button label="Delete" variant="ghost" disabled={convId === 'main'} onPress={() => { setRenaming(false); void remove(); }} />
            <Button label="Archive" variant="ghost" disabled={convId === 'main'} onPress={() => { setRenaming(false); void archive(); }} />
            <Button label="Runtime…" variant="ghost" onPress={() => { setRenaming(false); setRuntimeOpen(true); }} />
          </>
        }
      >
        {renaming ? <RenameField initial={title} onDone={rename} onCancel={() => setRenaming(false)} /> : null}
      </Dialog>
      <RuntimeDialog
        open={runtimeOpen}
        onClose={() => setRuntimeOpen(false)}
        value={conv.runtime}
        onSave={async (rt) => {
          setRuntimeOpen(false);
          try {
            await actions.setRuntime(topic!, convId!, rt);
            toast({ title: rt ? `Runtime switched to ${rt}` : 'Runtime set to the seat default', description: 'The next turn starts a fresh session with the same history.' });
          } catch (e) {
            toast({ title: 'Could not switch the runtime', description: (e as Error).message, tone: 'danger' });
          }
        }}
      />
    </>
  );
  const askCard = (a: PairedAsk, id: string) => (
    <AskCard agent={a.rec.name} tool={a.rec.tool ?? ''} what={a.rec.what ?? ''} detail={a.rec.input} ts={a.rec.ts} expires={a.rec.expires ?? 0} always={a.rec.rule ? (a.rec.ruleLabel ?? a.rec.rule) : null} answer={a.answer} canAnswer={canAnswer} lockHint="Only the owner's own devices can answer" busy={answering === id} onAnswer={(c) => void answerAsk(id, c)} className="my-1" />
  );
  // calm: what a held message can do (CalmHeld, over the page)
  const isMine = (m: ChatMessage) => !!state.me?.human && m.author.id === state.me.human;
  const heldProps = (m: ChatMessage, rect: DOMRect): CalmHeldProps => ({
    m,
    mine: isMine(m),
    rect,
    quoted: quotedMessages(m, byId),
    steps: calmed?.steps.get(m.id) ?? [],
    favourites,
    touch,
    can: { react: !!state.me?.human && !closed, reply: !!state.me?.human && !closed, forMe: !!state.me?.human, forEveryone: !closed && (isMine(m) || mayDeleteAny) },
    onClose: () => setHeld(null),
    onReact: (e) => react(m.id, e),
    onReply: () => replyTo(m.id),
    onCopy: () => void copyToClipboard(m.text).then((ok) => copied(m.text, ok)),
    onDeleteForMe: () => void deleteForMe(m.id),
    onDeleteForEveryone: () => void deleteForEveryone(m.id),
    onLinkPress: links.onLinkPress,
    onOpenAttachment: openAttachment,
    // files that are known by their hash can go into another project or conversation
    onShareTo: (m.attachments ?? []).some((a) => a.id) ? () => setSharing((m.attachments ?? []).filter((a) => a.id).map((a) => ({ hash: a.id!, name: a.name }))) : undefined,
  });
  const heldMessage = calm && held ? byId.get(held.id) : undefined;
  const silence = topic ? state.details[topic]?.silence : null;
  const away = calm ? awayWords(silence) : null;
  // an agent on its way is said as that, alive, not as "nobody here" (Guy, 2026-12-21: the notice "makes the UX feel
  // like things are broken"); and what was opened about one reason closes when the reason changes (Add agent pressed)
  const coming = silence?.why === 'starting' && silence.on !== false && !silence.error;
  const silenceKey = silence ? `${silence.why}/${silence.agent ?? ''}/${silence.on ?? ''}/${silence.error ?? ''}` : '';
  useEffect(() => setAwayOpen(false), [silenceKey, topic]);
  const body = (
    <>
      {/* one pixel in from the page's frame, and clipped to its corners, so what scrolls never covers the lit edge */}
      {/* files dropped on the chat or the files tab open the add window with them (Guy, 2026-12-08) */}
      <DropZone onDrop={dropFiles} disabled={tab === 'settings' || !!closed || !state.me?.human} overlay="Drop files to add them to this conversation" className="m-px min-h-0 flex-1 overflow-hidden rounded-[11px]">
      <View className="min-h-0 flex-1" {...({ dataSet: { folderPage: tab } } as object)}>
      {tab === 'settings' ? (
        settings
      ) : tab === 'members' ? (
        <ProjectPeers onOpenProfile={onOpenProfile} onAdd={layoutAdd.openAt} />
      ) : tab === 'files' ? (
        <FilesView topic={topic!} phone={phone} />
      ) : !thread?.loaded ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator />
        </View>
      ) : null}
      {/* The messages stay on the page under Files and Settings, unseen, so they are where they were on the way back
          (Guy, 2026-12-24: "perfectly consistent if you go ... to the files list and back, or the settings and back").
          One list per conversation: another conversation opens at its own end. */}
      {thread?.loaded ? (
        <View
          key={`${topic}:${convId}`}
          className={closed ? 'min-h-0 flex-1 opacity-60' : 'min-h-0 flex-1'}
          style={tab === 'chat' ? undefined : MESSAGES_UNSEEN}
          {...({ dataSet: { messages: tab === 'chat' ? 'seen' : 'unseen' } } as object)}
        >
          {/* names in the messages are buttons (Mentions.tsx) */}
          <MentionsProvider topic={topic} onOpenProfile={onOpenProfile}>
          <MessageLinks describe={links.describe}>
          <RoomList
            look="bubbles"
            messages={messages}
            currentUserId={state.me?.human ?? undefined}
            renderMessage={(m) => {
              if (calm) {
                // a change in the project: one small grey line, where it happened
                const note = calmed?.notes.get(m.id);
                if (note) {
                  return (
                    <div className="rkc-calm-note" data-testid="calm-note">
                      <span className="rkc-calm-t is-small is-subtle">{note}</span>
                    </div>
                  );
                }
                // a permission that waits, where it is kept in the conversation
                const waits = asks.get(m.id);
                if (waits) return askCard(waits, m.id);
                if (m.system) return null;
                const signedIn = !!state.me?.human && !closed;
                return (
                  <CalmRow
                    m={m}
                    mine={isMine(m)}
                    quoted={quotedMessages(m, byId)}
                    first={runs.get(m.id)?.first ?? true}
                    touch={touch}
                    away={held?.id === m.id}
                    onHold={(rect) => setHeld((h) => (h?.id === m.id ? null : { id: m.id, rect }))}
                    onReact={signedIn ? (e) => react(m.id, e) : undefined}
                    onAuthorPress={onOpenProfile}
                    onReplyToSelection={signedIn ? (text) => replyToSelection(m, text) : undefined}
                    onLinkPress={links.onLinkPress}
                    onOpenAttachment={openAttachment}
                  />
                );
              }
              // the permissions of one stretch of work, as one block (collapseActivity)
              const f = folds.get(m.id);
              if (f?.fold) return <ActivityFold agent={f.name} line={f.text ?? ''} items={f.fold.items ?? []} live={f.fold.live ?? null} className="my-0.5" />;
              const a = asks.get(m.id);
              if (!a) {
                const run = wide ? runs.get(m.id) : undefined;
                if (run) {
                  return (
                    <WideRow
                      m={m}
                      mine={m.author.name === state.me?.human}
                      first={run.first}
                      last={run.last}
                      option={wide}
                      onAuthorPress={(n) => onOpenProfile(n)}
                      onReply={(x) => {
                        setReply({ id: x.id, name: x.author.name, text: x.text });
                        composerRef.current?.focus();
                      }}
                      onLinkPress={(u) => links.onLinkPress?.(u)}
                    />
                  );
                }
                // every other message: PearKit's own row (RoomList gives it the names, links, blocks and fold); the
                // app's old row only while the `messages` proposal shows its looks
                if (!looks) return undefined;
                const i = indexOf.get(m.id) ?? 0;
                const { first, last } = placeOf(messages, i);
                const mine = !!state.me?.human && m.author.id === state.me.human;
                return (
                  <MessageLooksRow
                    message={m}
                    mine={mine}
                    first={first}
                    last={last}
                    quoted={quotedMessages(m, byId)}
                    look="bubbles"
                    onReact={react}
                    recentReactions={favourites}
                    onReply={replyTo}
                    onDelete={(id) => void deleteForEveryone(id)}
                    canDelete={(_m, mine) => !!state.me?.human && (mine || mayDeleteAny)}
                    onReplyToSelection={replyToSelection}
                    onAuthorPress={(au) => onOpenProfile(au.name)}
                    onCopy={copied}
                    onOpenAttachment={openAttachment}
                    onLinkPress={links.onLinkPress}
                  />
                );
              }
              return askCard(a, m.id);
            }}
            onReact={react}
            recentReactions={favourites}
            onDeleteForMe={(id) => void deleteForMe(id)}
            onDeleteForEveryone={(id) => void deleteForEveryone(id)}
            roomOwnerId={roomOwnerId}
            onAuthorPress={(au) => onOpenProfile(au.name)}
            onReply={replyTo}
            onReplyToSelection={replyToSelection}
            onCopy={copied}
            onOpenAttachment={openAttachment}
            onLinkPress={links.onLinkPress}
            header={
              !thread.hasOlder && messages.length ? (
                <View className="items-center py-2">
                  <Text variant="micro" tone="subtle">
                    The beginning of this conversation
                  </Text>
                </View>
              ) : undefined
            }
            // calm: the last line of the conversation says who is at work and on what, only when there is something to say
            footer={
              calm || writerOption ? (
                <>
                  {calm ? (
                    <CalmLine
              thinking={thinking}
              live={calmed?.live ?? new Map()}
              open={calmed?.open ?? []}
              canAnswer={canAnswer}
              away={away}
              coming={coming}
              onAway={() => setAwayOpen((o) => !o)}
              onOpenProfile={onOpenProfile}
            />
                  ) : null}
                </>
              ) : undefined
            }
            // the writing field lies over the end of the list: the list leaves it room and moves with it (FeedList)
            inset={(writerOption ? composerH : 0) + (layout?.lift ?? 0)}
            topRoom={layout?.top ?? 0}
            onReachTop={thread.hasOlder ? loadOlder : undefined}
            loadingOlder={thread.loadingOlder}
            emptyState={<EmptyState icon="message" title="New conversation." description="Say what you want to work on." />}
          />
          </MessageLinks>
          </MentionsProvider>
          {/* calm: the held message over the page */}
          {heldMessage && held && tab === 'chat' ? <CalmHeld {...heldProps(heldMessage, held.rect)} /> : null}
        </View>
      ) : null}
      {tab === 'chat' && closed ? (
        <View className="px-3" style={layout ? ({ ...composerStyle, marginBottom: layout.lift } as never) : composerStyle} {...({ dataSet: { closed: '' } } as object)}>
          <NoticeStrip icon="alert-circle" title={closedNotice(closed, state.me?.human)} />
        </View>
      ) : tab === 'chat' ? (
        // the writing field of the proposal `writer` lies over the conversation, which runs on behind its rounded corners
        // (Guy, 2026-12-17: "the text field should just look like it's resting over top of everything")
        <View
          className="gap-1 px-3"
          style={writerOption ? ({ ...composerStyle, position: 'absolute', left: 0, right: 0, bottom: layout?.lift ?? 0, zIndex: 5, transition: layout ? `bottom .42s ${GLASS_EASE}` : undefined } as never) : layout ? ({ ...composerStyle, marginBottom: layout.lift } as never) : composerStyle}
          onLayout={writerOption ? (e) => setComposerH(Math.ceil(e.nativeEvent.layout.height)) : undefined}
        >
          {/* someone knocking at this conversation: let them in here (Invitations.tsx, KnockCard) */}
          <KnocksAt topic={topic} conv={convId ?? 'main'} />
          {/* nobody answers here: why, and the one thing to do about it */}
          {!calm || awayOpen ? <SilenceStrip topic={topic} onSetup={onSetup} /> : null}
          {/* a guest the owner has not let use the agents: they talk, the agents wait (room.mayWake) */}
          {state.details[topic ?? '']?.canWake === false ? (
            <Text variant="micro" tone="subtle" className="px-1" testID="guest-no-wake">
              The agents here answer you once the owner lets you use them. People here can still read and answer you.
            </Text>
          ) : null}
          {/* the status line only when there is something to say: otherwise the messages run right down to the field */}
          {calm ? null : thinking.length || hasSteps ? (
          <View className="h-5 flex-row items-center gap-1.5 px-1">
            {thinking.length ? (
              <>
                <StatusDot tone="primary" size={6} pulse />
                <Pressable onPress={() => onOpenProfile(thinking[0])} className="min-w-0 flex-1">
                  <Text variant="micro" tone="subtle" numberOfLines={1}>
                    {thinking.map((n) => `@${n}`).join(', ')} {thinking.length === 1 ? 'is' : 'are'} thinking…
                  </Text>
                </Pressable>
              </>
            ) : (
              <View className="flex-1" />
            )}
            {hasSteps ? (
              <Toggle
                size="sm"
                label="All steps"
                value={allSteps}
                onValueChange={(v) => {
                  setAllSteps(v);
                  localStorage.setItem(STEPS_KEY, v ? '1' : '0');
                }}
              />
            ) : null}
          </View>
          ) : null}
          {/* the @ list over the field, and the gold @ of mentions of you elsewhere (Mentions.tsx) */}
          {topic ? <MentionLayer topic={topic} draft={draft} setDraft={changeDraft} inputRef={composerRef} /> : null}
          {/* what is picked waits over the field; the mic's words and its fixes (Dictate.tsx) */}
          {tray.length ? <Tray files={tray} onRemove={(i) => setTray((t) => t.filter((_, j) => j !== i))} /> : null}
          {speak.above}
          {/* a record bar that takes the field's place (proposal speak, option 5) stands over the field instead */}
          {speak.field ? <View className="flex-row">{speak.field}</View> : null}
          {/* PearKit's Composer (AddMenu/USING.md): the field with the add button inside its right end, the Dock stack
              (Guy, 2026-12-16), then the mic (rKeyChat's live dictation, Dictate.tsx), then Send */}
          {writerOption ? (
            <WriterField
              option={writerOption}
              value={draft}
              onChangeText={changeDraft}
              onSend={() => void send()}
              sending={sending}
              sendable={tray.length > 0}
              disabled={!state.me?.human}
              placeholder={`Message ${room.name}`}
              replyTo={reply ? { name: reply.name, text: reply.quote ? `“${reply.quote}”` : reply.text } : null}
              onCancelReply={() => setReply(null)}
              addItems={standardAddItems({ files: () => pick(), media: () => pick('image/*,video/*') })}
              addDisabled={!state.me?.human || !!closed}
              talk={speak.live}
              fix={{ chip: fixword.chip, at: fixword.chipAt ?? null, marks: fixword.callout }}
              inputRef={composerRef as React.MutableRefObject<unknown>}
            />
          ) : typingOption ? (
            <TypingField
              option={typingOption}
              value={draft}
              onChangeText={changeDraft}
              onSend={() => void send()}
              sending={sending}
              sendable={tray.length > 0}
              disabled={!state.me?.human}
              placeholder={`Message ${room.name}`}
              replyTo={reply ? { name: reply.name, text: reply.quote ? `“${reply.quote}”` : reply.text } : null}
              onCancelReply={() => setReply(null)}
              addItems={standardAddItems({ files: () => pick(), media: () => pick('image/*,video/*') })}
              addDisabled={!state.me?.human || !!closed}
              mic={speak.trailing}
              onBack={onBack}
              inputRef={composerRef as React.MutableRefObject<unknown>}
            />
          ) : (
          <Composer
            ref={composerRef}
            value={draft}
            onChangeText={changeDraft}
            onSend={() => void send()}
            sending={sending}
            placeholder={`Message ${room.name}`}
            replyTo={reply ? { name: reply.name, text: reply.quote ? `“${reply.quote}”` : reply.text } : null}
            onCancelReply={() => setReply(null)}
            disabled={!state.me?.human}
            add={
              <View testID="composer-attach">
                <AddStack
                  size="sm"
                  accessibilityLabel="Add to the message"
                  disabled={!state.me?.human || !!closed}
                  items={standardAddItems({ files: () => pick(), media: () => pick('image/*,video/*') })}
                />
              </View>
            }
            trailing={
              <>
                {fixword.trailing}
                {fixword.mic ?? speak.trailing}
                {speak.send}
                {fixword.callout}
              </>
            }
            // the field sits on the page, not on a band of its own: one height with the mic and Send (44), dark glass
            size="lg"
            fieldClassName="rkc-field-glass"
            // picked files are enough to send, with no words
            sendable={tray.length > 0}
            className="border-t-0 bg-transparent"
            // a long message: ten lines, then it scrolls inside the field (Guy's note 2026-12-16T17-43-59)
            maxLines={10}
          />
          )}
        </View>
      ) : null}
      </View>
      </DropZone>
    </>
  );

  if (glass && layout) {
    const here = (state.details[topic ?? '']?.participants ?? []).filter(isHere);
    return (
      <Pane glow>
        <ChromeRoom.Provider value={chromeRoom}>
          <View className="min-h-0 flex-1">{body}</View>
        </ChromeRoom.Provider>
        <LayoutChrome
          option={layoutOption}
          title={title}
          project={room.name}
          tab={tab}
          onTab={onTab}
          onBack={onBack ?? (() => onTab('chat'))}
          keyboard={keyboard}
          writing={writing}
          composerH={composerH}
          faces={here.map((p) => ({ name: p.name, agent: p.role === 'agent' }))}
          onAdd={layoutAdd.openAt}
        />
        {layoutAdd.node}
        {overlays}
      </Pane>
    );
  }

  if (glass) {
    // Guy, 2026-12-16: "the top of the page just has one big line, and it's the header with the name and a little
    // debug note in the top right ... I don't think we need the name to be editable from that window" (a rename is
    // still in the project list's menu). The way back and the three tabs are in the dock.
    return (
      <Pane glow>
        <View style={{ paddingTop: SAFE_TOP } as never} className="px-3 pb-2 pt-1">
          <View className="rkc-glass-surface mt-1.5 flex-row items-center gap-2 rounded-full pl-5 pr-2" style={{ height: 58 }} testID="glass-header">
            <View className="min-w-0 flex-1">
              <Text variant="body-lg" weight="bold" numberOfLines={1} style={{ fontSize: 19, lineHeight: 24 }}>
                {title}
              </Text>
              <Text variant="caption" tone="subtle" numberOfLines={1}>
                {room.name}
              </Text>
            </View>
            {mayInvite ? <IconButton icon={'user-plus-solid' as never} size="sm" variant="subtle" accessibilityLabel="Invite someone" onPress={() => setInviting(true)} testID="glass-conv-invite" /> : null}
            <IconButton icon="more" size="sm" variant="subtle" accessibilityLabel="Conversation" onPress={() => setRenaming(true)} testID="glass-conv-menu" />
            <DebugButton />
          </View>
        </View>
        {/* the dock stays while typing (Guy, 2026-12-16), so the page always ends where the dock begins */}
        <View className="min-h-0 flex-1" style={{ paddingBottom: (writing ? glassDockBottom(keyboard) : glassDockSpace(keyboard)) as never, transition: `padding-bottom .42s ${GLASS_EASE}` } as never}>
          {body}
        </View>
        {overlays}
        {inviteWindow}
      </Pane>
    );
  }

  return (
    <Pane glow>
      <FolderTabs
        tabs={TABS}
        value={tab}
        onChange={(t) => onTab(t as ConversationTab)}
        iconOnly
        iconSize={phone ? 20 : 18}
        padded={false}
        accessibilityLabel="Chat, files, project settings"
        leading={leading}
        trailing={
          <View className="mb-1 mr-1 flex-row items-center gap-1 self-end app-region-no-drag">
            {mayInvite ? <IconButton icon={'user-plus-solid' as never} size="sm" variant="subtle" tooltip="Invite someone" accessibilityLabel="Invite someone" onPress={() => setInviting(true)} testID="conv-invite" /> : null}
            <DebugButton expanded={!phone} />
          </View>
        }
        className={phone ? 'min-h-0 flex-1 px-1' : 'min-h-0 flex-1 px-2 pb-2'}
        rowStyle={barBox}
        pageClassName="min-h-0 flex-1 overflow-hidden"
      >
      {body}
      </FolderTabs>
      {overlays}
      {inviteWindow}
    </Pane>
  );
}

function RenameField({ initial, onDone, onCancel }: { initial: string; onDone: (t: string) => void; onCancel: () => void }) {
  const [value, setValue] = useState(initial);
  const ref = useRef<TextInputRef>(null);
  useEffect(() => {
    const t = setTimeout(() => ref.current?.focus(), 60);
    return () => clearTimeout(t);
  }, []);
  const onKeyDown = (e: { key: string; preventDefault: () => void }) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      onDone(value);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onCancel();
    }
  };
  return <TextField ref={ref} label="Title" value={value} onChangeText={setValue} onSubmitEditing={() => onDone(value)} selectTextOnFocus accessibilityLabel="Conversation title" hint="Enter saves." {...({ onKeyDown } as object)} />;
}

const RUNTIMES = [
  { value: 'default', label: 'Seat default' },
  { value: 'acp', label: 'acp' },
  { value: 'cli', label: 'cli' },
];

function RuntimeDialog({ open, onClose, value, onSave }: { open: boolean; onClose: () => void; value: string | null; onSave: (rt: string | null) => void }) {
  const [pick, setPick] = useState(value ?? 'default');
  useEffect(() => setPick(value ?? 'default'), [value, open]);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      icon="refresh"
      title="Switch runtime"
      description="How this conversation's seat is driven. Switching retires the current session; the next turn re-reads the thread in the new runtime."
      actions={
        <>
          <Button label="Cancel" variant="ghost" onPress={onClose} />
          <Button label="Switch" variant="primary" onPress={() => onSave(pick === 'default' ? null : pick)} />
        </>
      }
    >
      <SegmentedControl options={RUNTIMES} value={pick} onChange={setPick} fullWidth />
    </Dialog>
  );
}

/**
 * What the add button picked, waiting over the field for the next Send: a row of small cards, each with a ✕. PearKit's Send
 * sends them (`sendable`), with words or without.
 */
function Tray({ files, onRemove }: { files: File[]; onRemove: (i: number) => void }) {
  const urls = useMemo(() => files.map((f) => (f.type.startsWith('image/') ? URL.createObjectURL(f) : null)), [files]);
  useEffect(() => () => urls.forEach((u) => u && URL.revokeObjectURL(u)), [urls]);
  return (
    <View className="flex-row flex-wrap gap-2 px-1 pb-1.5" testID="composer-tray">
      {files.map((f, i) => (
        <View key={`${f.name}-${i}`} className="rkc-glass-dark flex-row items-center gap-2 rounded-2xl py-1.5 pl-1.5 pr-1" style={{ maxWidth: 220 }}>
          {urls[i] ? (
            <img src={urls[i]!} alt="" style={{ width: 30, height: 30, borderRadius: 9, objectFit: 'cover' }} />
          ) : (
            <View className="h-[30px] w-[30px] items-center justify-center rounded-[9px] bg-overlay/10">
              <Icon name={(f.type.startsWith('video/') ? 'video-solid' : 'document-solid') as never} size={16} tone="icon-strong" />
            </View>
          )}
          <Text variant="caption" tone="foreground" numberOfLines={1} className="min-w-0 shrink">{f.name}</Text>
          <IconButton icon="close" size="xs" variant="ghost" accessibilityLabel={`Take ${f.name} off`} onPress={() => onRemove(i)} />
        </View>
      ))}
    </View>
  );
}
