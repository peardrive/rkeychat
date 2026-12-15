/**
 * Mentions in a conversation (Guy picked option 1 of the mentions proposal, 2026-12-15: "Let's go with 1 and the gold
 * tag for my own mentions"; the proposal: docs/ROADMAP.md, "Mentions").
 *
 * - The @ list over the field: who is in this project first (people, then agents), filtered at once by what follows
 *   the @. Below them "Not here, joins as a visitor": your agents in other projects. Picking one asks first ("Invite
 *   @library into MovieRoom?"), and only a yes brings it in (Guy: "it requires a second confirmation that we can
 *   invite the agent @mentioned into @project").
 * - Names in a message are small embossed PearKit buttons (MentionPill); your own name is gold. A tap opens a card:
 *   the page, Mention, and Invite for one of your agents that is not here.
 * - The gold @ by the field: mentions of you not read yet, in any other conversation; a tap takes you there.
 *
 * Tap, or the arrows with Enter or Tab, to pick; Escape closes the list.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, View } from 'react-native';
import { getApi } from '../api';
import { Avatar, Button, Dialog, Icon, MentionPill, MentionTextContext, StatusDot, Text, cn, useToast, type MentionRender } from '../kit';
import { useStore } from '../store/context';
import { isHere } from '../store/people';
import { orderDevices } from '../store/selectors';
import type { Device, RoomSummary } from '../types';
import type { TextInputRef } from '../hooks';

const I = (n: string) => n as never;
const web = Platform.OS === 'web';
const glass = web ? ({ backdropFilter: 'blur(22px) saturate(1.5)', WebkitBackdropFilter: 'blur(22px) saturate(1.5)', boxShadow: '0px 12px 32px -10px rgba(0,0,0,0.55)' } as object) : {};

/** Someone who can be named here: in the project, or one of your agents that could be invited. */
export type Who = { key: string; kind: 'person' | 'agent'; here: boolean; me?: boolean; online?: boolean; device?: Device | null };

/** Everyone who can be named in a project, the ones here first. */
export function useWho(topic: string | null): { here: Who[]; bring: Who[]; owner: boolean; byKey: Map<string, Who> } {
  const { state } = useStore();
  const detail = topic ? state.details[topic] : undefined;
  const room = topic ? state.rooms[topic] : undefined;
  const me = state.me?.human ?? null;
  return useMemo(() => {
    const parts = (detail?.participants ?? []).filter(isHere);
    const here: Who[] = parts.map((p) => ({ key: p.name.toLowerCase(), kind: p.role === 'agent' ? 'agent' : 'person', here: true, me: !!me && p.name.toLowerCase() === me.toLowerCase(), online: p.online }));
    const names = new Set(here.map((w) => w.key));
    const bring: Who[] = [];
    for (const d of orderDevices(state.devices)) for (const a of d.agents ?? []) if (!names.has(a.toLowerCase()) && !bring.some((b) => b.key === a.toLowerCase())) bring.push({ key: a.toLowerCase(), kind: 'agent', here: false, online: d.online, device: d });
    const byKey = new Map([...here, ...bring].map((w) => [w.key, w]));
    if (me && !byKey.has(me.toLowerCase())) byKey.set(me.toLowerCase(), { key: me.toLowerCase(), kind: 'person', here: true, me: true });
    return { here, bring, owner: !!(detail?.ownerDevice ?? room?.owner), byKey };
  }, [detail?.participants, detail?.ownerDevice, room?.owner, state.devices, me]);
}

/** Your agent into a project: on this computer at once, on another one through it (it may be asleep: it joins later). */
export async function inviteAgent(topic: string, name: string, device: Device | null | undefined): Promise<string> {
  if (!device || device.here) {
    await getApi().addMember({ room: topic, name });
    return '';
  }
  const r = await getApi().addAgent({ home: device.ref, agent: 'claude', name, projects: [topic], bring: true });
  return r.online === false ? `It joins when ${r.asked ?? device.name} is on.` : '';
}

/** How well a name fits what was typed: the start of the name first, then the start of a part, then anywhere. */
export function score(key: string, q: string): number {
  if (!q) return 1;
  q = q.toLowerCase();
  if (key.startsWith(q)) return 3;
  if (key.split(/[-_.\s]/).some((p) => p.startsWith(q))) return 2;
  return key.includes(q) ? 1 : 0;
}
export function filterWho(list: Who[], q: string): Who[] {
  const kind = (w: Who) => (w.kind === 'person' ? 0 : 1);
  return list
    .map((w) => [w, score(w.key, q)] as const)
    .filter(([w, s]) => s > 0 && !w.me)
    .sort((a, b) => b[1] - a[1] || kind(a[0]) - kind(b[0]))
    .map(([w]) => w);
}

/** The @names in a message, in order, only the ones that are someone here (or one of your agents). */
export function namesIn(text: string, known: (key: string) => boolean): { key: string; at: number; len: number }[] {
  const out: { key: string; at: number; len: number }[] = [];
  const re = /(^|[^\w@])@([a-z0-9][\w.-]*)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const key = m[2].toLowerCase().replace(/[.-]+$/, '');
    if (!known(key)) continue;
    out.push({ key, at: m.index + m[1].length, len: key.length + 1 });
  }
  return out;
}

function Face({ who, size = 28 }: { who: Who; size?: number }) {
  const agent = who.kind === 'agent';
  return (
    <View style={{ width: size, height: size }}>
      <Avatar seed={agent ? `agent:${who.key}` : who.key} size={size} label={who.key.replace(/-/g, ' ')} />
      {agent && who.online !== undefined ? (
        <View className="absolute -bottom-0.5 -right-0.5">
          <StatusDot tone={who.online ? 'success' : 'neutral'} size={size > 34 ? 10 : 7} accessibilityLabel={who.online ? 'on' : 'off'} />
        </View>
      ) : null}
    </View>
  );
}
const lineOf = (w: Who) => (w.kind === 'person' ? 'person' : w.here ? 'agent' : `agent · ${w.device?.name ?? 'another computer'}${w.online === false ? ', asleep' : ''}`);

// ── the @ being typed ────────────────────────────────────────────────────────────────────────────────────────────

type Trigger = { query: string; start: number; end: number };
function caretOf(ref: React.RefObject<TextInputRef | null>, fallback: number) {
  const el = ref.current as unknown as { selectionStart?: number } | null;
  return typeof el?.selectionStart === 'number' ? el.selectionStart : fallback;
}
export function triggerAt(text: string, caret: number): Trigger | null {
  const m = /(^|\s)@([\w.-]*)$/.exec(text.slice(0, caret));
  if (!m) return null;
  return { query: m[2], start: caret - m[2].length - 1, end: caret };
}

/** Puts a name at the caret: the card's Mention uses it. Set by the layer over the field. */
let inserter: ((text: string) => void) | null = null;
const insertMention = (text: string) => inserter?.(text);

/** The question before an agent comes in as a visitor. */
function InviteDialog({ who, room, onDone }: { who: Who | null; room: RoomSummary | undefined; onDone: (yes: boolean) => void }) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  if (!who || !room) return null;
  const yes = async () => {
    setBusy(true);
    try {
      const later = await inviteAgent(room.topic, who.key, who.device);
      toast({ title: `@${who.key} joined ${room.name} as a visitor`, description: later || undefined, tone: 'success' });
      onDone(true);
    } catch (e) {
      toast({ title: `Could not invite @${who.key}`, description: (e as Error).message, tone: 'danger' });
      onDone(false);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onClose={() => onDone(false)}
      width={360}
      title={`Invite @${who.key} into ${room.name}?`}
      description={`It joins as a visitor: it reads this project and answers when it is named. Its home stays where it is, and Dismiss sends it back.${who.online === false ? ` ${who.device?.name ?? 'Its computer'} is asleep: it joins when it wakes.` : ''}`}
      testID="mention-invite"
      actions={
        <>
          <Button label="Not now" variant="secondary" onPress={() => onDone(false)} testID="mention-invite-no" />
          <Button label="Invite" variant="primary" icon={I('user-plus-solid')} loading={busy} onPress={() => void yes()} testID="mention-invite-yes" />
        </>
      }
    >
      <View className="flex-row items-center gap-3 py-1">
        <Face who={who} size={40} />
        <View className="min-w-0 flex-1">
          <Text variant="body" weight="semibold">@{who.key}</Text>
          <Text variant="caption" tone="subtle">{lineOf(who)}</Text>
        </View>
      </View>
    </Dialog>
  );
}

// ── the layer over the field ────────────────────────────────────────────────────────────────────────────────────

export interface MentionLayerProps {
  topic: string;
  draft: string;
  setDraft: (t: string) => void;
  inputRef: React.RefObject<TextInputRef | null>;
}

export function MentionLayer({ topic, draft, setDraft, inputRef }: MentionLayerProps) {
  const { state } = useStore();
  const room = state.rooms[topic];
  const who = useWho(topic);
  const [trigger, setTrigger] = useState<Trigger | null>(null);
  const [active, setActive] = useState(0);
  const [closedAt, setClosedAt] = useState<string | null>(null);
  const [asking, setAsking] = useState<{ who: Who; at: Trigger } | null>(null);
  const { actions } = useStore();
  // your agents on each computer: fresh when the list first opens
  const opened = !!trigger;
  useEffect(() => {
    if (opened) actions.loadDevices().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened]);

  const read = useCallback(() => {
    const t = triggerAt(draft, caretOf(inputRef, draft.length));
    const id = t ? `${t.start}:${t.query}` : null;
    // closed by Escape or a pick: stays closed for that very word, opens again once the words move on
    if (closedAt && id !== closedAt) setClosedAt(null);
    setTrigger(t && id !== closedAt ? t : null);
  }, [draft, inputRef, closedAt]);
  useEffect(() => {
    const h = setTimeout(read, 0);
    return () => clearTimeout(h);
  }, [read]);
  useEffect(() => setActive(0), [trigger?.query]);
  useEffect(() => {
    if (!web) return;
    const el = inputRef.current as unknown as HTMLElement | null;
    const f = () => setTimeout(read, 0);
    el?.addEventListener?.('click', f);
    el?.addEventListener?.('keyup', f);
    return () => {
      el?.removeEventListener?.('click', f);
      el?.removeEventListener?.('keyup', f);
    };
  }, [inputRef, read]);

  const here = useMemo(() => (trigger ? filterWho(who.here, trigger.query) : []), [trigger, who.here]);
  // only the project's owner brings an agent in
  const bring = useMemo(() => (trigger && who.owner ? filterWho(who.bring, trigger.query) : []), [trigger, who.bring, who.owner]);
  const flat = useMemo(() => [...here, ...bring], [here, bring]);

  const put = useCallback(
    (text: string, start: number, end: number) => {
      setDraft(draft.slice(0, start) + text + draft.slice(end));
      const at = start + text.length;
      setTimeout(() => {
        const el = inputRef.current as unknown as { focus?: () => void; setSelectionRange?: (a: number, b: number) => void } | null;
        el?.focus?.();
        el?.setSelectionRange?.(at, at);
      }, 0);
    },
    [draft, setDraft, inputRef],
  );
  const pick = useCallback(
    (w: Who) => {
      if (!trigger) return;
      if (!w.here) setAsking({ who: w, at: trigger });
      else put(`@${w.key} `, trigger.start, trigger.end);
      setTrigger(null);
      setClosedAt(`${trigger.start}:${trigger.query}`);
    },
    [trigger, put],
  );

  useEffect(() => {
    inserter = (text) => {
      const c = caretOf(inputRef, draft.length);
      const pad = c > 0 && !/\s/.test(draft[c - 1]) ? ' ' : '';
      put(`${pad}${text} `, c, c);
    };
    return () => {
      inserter = null;
    };
  }, [put, draft, inputRef]);

  // the keys, while the list is open: ahead of the field (Enter would send)
  useEffect(() => {
    if (!web || !trigger) return;
    const onKey = (e: KeyboardEvent) => {
      const k = e.key;
      if (k === 'Escape') {
        setClosedAt(`${trigger.start}:${trigger.query}`);
        setTrigger(null);
      } else if (!flat.length) return;
      else if (k === 'ArrowDown') setActive((a) => (a + 1) % flat.length);
      else if (k === 'ArrowUp') setActive((a) => (a - 1 + flat.length) % flat.length);
      else if (k === 'Enter' || k === 'Tab') pick(flat[Math.min(active, flat.length - 1)]);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [trigger, flat, active, pick]);

  return (
    <>
      {trigger ? null : <MentionBadge topic={topic} />}
      {trigger && !flat.length ? (
        <View className="relative z-20">
          <View style={[glass, { bottom: 4 }] as never} className="absolute left-0 right-0 flex-row items-center gap-2 rounded-[18px] border border-overlay/15 bg-pane/85 px-3 py-2.5" testID="mention-none">
            <Icon name={I('search-solid')} size={13} tone="subtle" />
            <Text variant="caption" tone="subtle">{trigger.query ? `Nobody called “${trigger.query}”` : 'Nobody else is here yet'}</Text>
          </View>
        </View>
      ) : null}
      {trigger && flat.length ? (
        <View className="relative z-20" testID="mention-popup">
          <View className="absolute left-0 right-0" style={{ bottom: 4 }}>
            <View className="overflow-hidden rounded-[20px] border border-overlay/15 bg-pane/85 p-1.5" style={glass}>
              <View className="flex-row items-center gap-1.5 px-2 pb-1 pt-0.5">
                <Icon name={I('at-solid')} size={12} tone="subtle" />
                <Text variant="caption" weight="semibold" tone={trigger.query ? 'primary-text' : 'subtle'} testID="mention-filter">{trigger.query || 'who?'}</Text>
                <View className="flex-1" />
                <Text variant="micro" tone="subtle">{flat.length}</Text>
              </View>
              <ScrollView style={{ maxHeight: 248 }} keyboardShouldPersistTaps="always">
                {here.map((w, i) => <Row key={w.key} who={w} on={i === active} onPress={() => pick(w)} />)}
                {bring.length ? (
                  <View className="mx-2 my-1 flex-row items-center gap-1.5" testID="mention-not-here">
                    <View className="h-px flex-1 bg-overlay/15" />
                    <Text variant="micro" tone="subtle" weight="semibold">NOT HERE, JOINS AS A VISITOR</Text>
                    <View className="h-px flex-1 bg-overlay/15" />
                  </View>
                ) : null}
                {bring.map((w, i) => <Row key={w.key} who={w} on={here.length + i === active} onPress={() => pick(w)} />)}
              </ScrollView>
            </View>
          </View>
        </View>
      ) : null}
      <InviteDialog
        who={asking?.who ?? null}
        room={room}
        onDone={(yes) => {
          const a = asking;
          setAsking(null);
          if (yes && a) put(`@${a.who.key} `, a.at.start, a.at.end);
        }}
      />
    </>
  );
}

function Row({ who, on, onPress }: { who: Who; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`@${who.key}`}
      accessibilityState={{ selected: on }}
      testID={`mention-pick-${who.key}`}
      className={cn('flex-row items-center gap-2.5 rounded-xl px-2 py-1.5', on ? 'bg-primary/20' : web && 'hover:bg-overlay/[0.06]')}
    >
      <Face who={who} size={28} />
      <View className="min-w-0 flex-1">
        <View className="flex-row items-center gap-1.5">
          <Text variant="body" weight="semibold" numberOfLines={1} className="shrink">@{who.key}</Text>
          {!who.here ? (
            <View className="flex-row items-center gap-1 rounded-full bg-primary/15 px-1.5 py-px">
              <Icon name={I('plus-solid')} size={8} tone="primary-text" />
              <Text variant="micro" weight="semibold" tone="primary-text">invite</Text>
            </View>
          ) : null}
        </View>
        <Text variant="micro" tone="subtle" numberOfLines={1}>{lineOf(who)}</Text>
      </View>
    </Pressable>
  );
}

/** The gold @: mentions of you not read yet, anywhere but here; a tap lists them and takes you to one. */
export function MentionBadge({ topic }: { topic: string | null }) {
  const { state, actions } = useStore();
  const [open, setOpen] = useState(false);
  const conv = state.selected.conv ?? 'main';
  const waiting = state.feed.filter((f) => f.kind === 'mention' && f.unread && !(f.topic === topic && (f.conv ?? 'main') === conv));
  useEffect(() => {
    if (!waiting.length) setOpen(false);
  }, [waiting.length]);
  if (!waiting.length) return null;
  return (
    <View className="relative z-30">
      {/* above the status line (thinking…, All steps), floating at the foot of the messages */}
      <View className="absolute right-0 items-end gap-1.5" style={{ bottom: 30 }}>
        {open ? (
          <View className="w-[300px] max-w-[92vw] rounded-[18px] border border-warning/30 bg-pane/90 p-1.5" style={glass} testID="mention-badge-list">
            {waiting.slice(0, 8).map((f) => (
              <Pressable key={f.id} onPress={() => { setOpen(false); void actions.openFeedItem(f.id); }} testID={`mention-badge-${f.id}`} className="flex-row items-center gap-2 rounded-xl bg-warning/[0.08] px-2 py-1.5">
                <Avatar seed={f.whoAgent ? `agent:${f.who}` : (f.who ?? '?')} size={26} label={f.who ?? ''} />
                <View className="min-w-0 flex-1">
                  <Text variant="caption" weight="semibold" numberOfLines={1}>{f.where?.project ?? ''}{f.where?.conversation ? ` › ${f.where.conversation}` : ''}</Text>
                  <Text variant="micro" tone="subtle" numberOfLines={1}>{f.who ? `@${f.who}: ` : ''}{f.text ?? ''}</Text>
                </View>
                <StatusDot tone="warning" size={8} />
              </Pressable>
            ))}
          </View>
        ) : null}
        <Pressable
          onPress={() => setOpen((x) => !x)}
          accessibilityRole="button"
          accessibilityLabel={`${waiting.length} ${waiting.length === 1 ? 'mention' : 'mentions'} of you`}
          testID="mention-badge"
          className="h-9 min-w-[36px] flex-row items-center justify-center gap-1 rounded-full bg-warning px-2.5"
          style={{ boxShadow: 'inset 0px 1px 1.5px rgba(255,255,255,0.25), inset 0px -1px 1.5px rgba(0,0,0,0.25), 0px 4px 12px rgba(0,0,0,0.35)' } as object}
        >
          <Icon name={I('at-solid')} size={15} color="#1b1405" />
          <Text variant="caption" weight="bold" style={{ color: '#1b1405' }}>{waiting.length}</Text>
        </Pressable>
      </View>
    </View>
  );
}

// ── names in the messages, and the card a name opens ────────────────────────────────────────────────────────────

export function MentionsProvider({ topic, onOpenProfile, children }: { topic: string | null; onOpenProfile: (name: string) => void; children: React.ReactNode }) {
  const who = useWho(topic);
  const [card, setCard] = useState<Who | null>(null);
  const render = useMemo<MentionRender>(
    () => (text) => {
      const found = namesIn(text, (k) => who.byKey.has(k));
      if (!found.length) return null;
      const parts: React.ReactNode[] = [];
      let at = 0;
      found.forEach((f, i) => {
        if (f.at > at) parts.push(text.slice(at, f.at));
        const w = who.byKey.get(f.key)!;
        parts.push(<MentionPill key={`${f.at}-${i}`} label={`@${f.key}`} self={!!w.me} faint={!w.here} testID={`mention-${f.key}`} onPress={() => setCard(w)} />);
        at = f.at + f.len;
      });
      if (at < text.length) parts.push(text.slice(at));
      return <>{parts}</>;
    },
    [who.byKey],
  );
  return (
    <MentionTextContext.Provider value={render}>
      {children}
      <MentionCard who={card} topic={topic} owner={who.owner} onClose={() => setCard(null)} onOpenProfile={onOpenProfile} />
    </MentionTextContext.Provider>
  );
}

/** A name pressed in a message: who, and the one or two things to do. */
function MentionCard({ who, topic, owner, onClose, onOpenProfile }: { who: Who | null; topic: string | null; owner: boolean; onClose: () => void; onOpenProfile: (name: string) => void }) {
  const { state } = useStore();
  const [asking, setAsking] = useState(false);
  if (!who) return null;
  const room = topic ? state.rooms[topic] : undefined;
  if (asking) return <InviteDialog who={who} room={room} onDone={() => { setAsking(false); onClose(); }} />;
  return (
    <Dialog open onClose={onClose} width={340} testID="mention-card">
      <View className="items-center gap-1 pb-2">
        <Face who={who} size={56} />
        <Text variant="title" weight="semibold">@{who.key}</Text>
        <Text variant="caption" tone="subtle">{who.me ? 'you' : who.here ? lineOf(who) : `${lineOf(who)} · not in ${room?.name ?? 'this project'}`}</Text>
      </View>
      <View className="flex-row flex-wrap justify-center gap-2">
        <Button label={who.kind === 'agent' ? 'Open its page' : 'Profile'} size="sm" variant="secondary" icon={I(who.kind === 'agent' ? 'robot-solid' : 'user-solid')} testID="card-open" onPress={() => { onClose(); onOpenProfile(who.key); }} />
        {!who.here && owner && room ? <Button label="Invite" size="sm" variant="primary" icon={I('user-plus-solid')} testID="card-invite" onPress={() => setAsking(true)} /> : null}
        {!who.me && who.here ? <Button label="Mention" size="sm" variant="ghost" icon={I('at-solid')} testID="card-mention" onPress={() => { insertMention(`@${who.key}`); onClose(); }} /> : null}
      </View>
    </Dialog>
  );
}
