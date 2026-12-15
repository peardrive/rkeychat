/**
 * The mentions proposal (docs/PROPOSALS.md; registry id 'mentions'), Guy 2026-12-15. Five ways to name someone in a
 * message, in the real composer and the real message rows:
 *
 *   1 Your words  the @ list of who is here, filtered as you type; the name an embossed button in the message
 *   2 Slack       sections (here, bring in, everyone), Tab to finish, # for a project; names highlighted
 *   3 Party       the @ opens a strip of faces, as a game's party screen; the name keeps its face in the message
 *   4 Addressed   a letter's "To": who you name goes on the envelope, and only they answer
 *   5 Pings       a game's ping: every name shows if it is awake or answering, live; mentions of you wait in a badge
 *
 * Every option: tap or arrows + Enter/Tab to pick, Escape to close; a name not here (an agent, a team) comes in as a
 * visitor when the message goes; a tap on a name in a message opens its card (open, bring in, send back, mention).
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, View } from 'react-native';
import { Avatar, Button, Dialog, Icon, Kbd, MentionPill, MentionTextContext, StatusDot, Text, cn, useToast, type MentionLook, type MentionRender } from '../../kit';
import { useStore } from '../../store/context';
import { thinkingIn } from '../../store/selectors';
import type { TextInputRef } from '../../hooks';
import {
  ME, awake, bringIn, candidates, chatShown, homeWord, isHere, livesIn, mentionsIn, projectOf, projectsMatching, seeMention, sendBack, setMentionInserter,
  insertMention, useMentionsWorld, visiting, whoOf, type Who,
} from './world';

const I = (n: string) => n as never;
const web = Platform.OS === 'web';
// on the phone the proposal bar floats just over the field: the list sits above it (without the bar, on the field)
const LIFT = web && typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches ? 76 : 4;
const glass = web ? ({ backdropFilter: 'blur(22px) saturate(1.5)', WebkitBackdropFilter: 'blur(22px) saturate(1.5)', boxShadow: '0px 12px 32px -10px rgba(0,0,0,0.55)' } as object) : {};

// ── faces ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** A person, an agent (round, with its dot), a team (its agents in one bubble), everyone (a ring of three). */
function Face({ who, size = 28, dot = true }: { who: Who; size?: number; dot?: boolean }) {
  if (who.kind === 'team' || who.kind === 'group') {
    const m = (who.members ?? ['guy', 'movieroom', 'jeffrey']).slice(0, 3);
    const f = Math.round(size * 0.52);
    const spots: [number, number][] = m.length === 2 ? [[0.36, 0.36], [0.64, 0.64]] : [[0.5, 0.3], [0.3, 0.68], [0.7, 0.68]];
    return (
      <View style={{ width: size, height: size }} className={cn('rounded-full', who.kind === 'group' ? 'bg-primary/15' : 'bg-overlay/[0.10]')}>
        {m.map((a, i) => (
          <View key={a} style={{ position: 'absolute', left: spots[i][0] * size - f / 2, top: spots[i][1] * size - f / 2 }}>
            <Avatar seed={whoOf(a)?.kind === 'agent' ? `agent:${a}` : a} size={f} label={a.replace(/-/g, ' ')} />
          </View>
        ))}
      </View>
    );
  }
  if (who.kind === 'project') {
    return (
      <View style={{ width: size, height: size, borderRadius: Math.round(size * 0.28) }} className="items-center justify-center bg-overlay/[0.12]">
        <Icon name={I('folder-solid')} size={Math.round(size * 0.55)} tone="icon-strong" />
      </View>
    );
  }
  const agent = who.kind === 'agent';
  return (
    <View style={{ width: size, height: size }}>
      <Avatar seed={agent ? `agent:${who.key}` : who.key} size={size} label={who.name.replace(/-/g, ' ')} />
      {agent && dot ? (
        <View className="absolute -bottom-0.5 -right-0.5">
          <StatusDot tone={awake(who.key) ? 'success' : 'neutral'} size={size > 34 ? 10 : 7} accessibilityLabel={awake(who.key) ? 'awake' : 'asleep'} />
        </View>
      ) : null}
    </View>
  );
}

/** One short tag after a name: where it stands with this project. */
function Tag({ project, who }: { project: string; who: Who }) {
  if (who.kind === 'agent' && !awake(who.key))
    return (
      <View className="flex-row items-center gap-1 rounded-full bg-warning/15 px-1.5 py-px">
        <Icon name={I('moon-solid')} size={9} tone="warning" />
        <Text variant="micro" weight="semibold" tone="warning">{who.device}</Text>
      </View>
    );
  if ((who.kind === 'agent' || who.kind === 'team') && !isHere(project, who.key))
    return (
      <View className="flex-row items-center gap-1 rounded-full bg-primary/15 px-1.5 py-px">
        <Icon name={I('plus-solid')} size={8} tone="primary-text" />
        <Text variant="micro" weight="semibold" tone="primary-text">visit</Text>
      </View>
    );
  if (visiting(project, who.key))
    return (
      <View className="rounded-full bg-warning/15 px-1.5 py-px">
        <Text variant="micro" weight="semibold" tone="warning">visiting</Text>
      </View>
    );
  return null;
}

const line = (who: Who) => (who.kind === 'team' ? `${who.members!.length} agents` : who.kind === 'agent' ? (who.home ? `home ${homeWord(who.home)}` : 'no home') : who.role ?? '');
const label = (who: Who, sign = '@') => (who.kind === 'project' ? `#${who.name}` : who.kind === 'person' ? `@${who.name}` : who.kind === 'team' ? `@${who.name}` : `${sign}${who.key}`);

// ── the trigger: the @ (or #) being typed, where it starts ─────────────────────────────────────────────────────────

type Trigger = { sign: '@' | '#'; query: string; start: number; end: number };
function caretOf(ref: React.RefObject<TextInputRef | null>, fallback: number) {
  const el = ref.current as unknown as { selectionStart?: number } | null;
  return typeof el?.selectionStart === 'number' ? el.selectionStart : fallback;
}
function triggerAt(text: string, caret: number, signs: string): Trigger | null {
  const before = text.slice(0, caret);
  const m = new RegExp(`(^|\\s)([${signs}])([\\w-]*)$`).exec(before);
  if (!m) return null;
  return { sign: m[2] as '@' | '#', query: m[3], start: caret - m[3].length - 1, end: caret };
}

// ── the layer over the composer ───────────────────────────────────────────────────────────────────────────────

export interface MentionLayerProps {
  option: number;
  project: string;
  draft: string;
  setDraft: (t: string) => void;
  inputRef: React.RefObject<TextInputRef | null>;
  /** Option 4 puts the names on the envelope: the message is sent with them in front. */
  sendHook: React.MutableRefObject<((text: string) => string) | null>;
}

export function MentionLayer({ option, project, draft, setDraft, inputRef, sendHook }: MentionLayerProps) {
  useMentionsWorld();
  const [trigger, setTrigger] = useState<Trigger | null>(null);
  const [active, setActive] = useState(0);
  const [closedAt, setClosedAt] = useState<string | null>(null);
  const [to, setTo] = useState<string[]>([]);
  const signs = option === 2 ? '@#' : '@';

  // what is being typed at the caret, each time the words change (and after a click moves the caret)
  const read = useCallback(() => {
    const t = triggerAt(draft, caretOf(inputRef, draft.length), signs);
    const id = t ? `${t.start}:${t.sign}${t.query}` : null;
    setTrigger(t && id !== closedAt ? t : null);
  }, [draft, inputRef, signs, closedAt]);
  useEffect(() => {
    const h = setTimeout(read, 0);
    return () => clearTimeout(h);
  }, [read]);
  useEffect(() => setActive(0), [trigger?.query, trigger?.sign]);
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

  const { here, bring } = useMemo(() => (trigger?.sign === '@' ? candidates(project, trigger.query) : { here: [] as Who[], bring: [] as Who[] }), [trigger, project]);
  const projects = useMemo(() => (trigger?.sign === '#' ? projectsMatching(trigger.query) : []), [trigger]);
  const flat = trigger?.sign === '#' ? projects : [...here, ...bring];

  const put = useCallback(
    (text: string, start: number, end: number) => {
      const next = draft.slice(0, start) + text + draft.slice(end);
      setDraft(next);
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
    (who: Who) => {
      if (!trigger) return;
      if (option === 4 && who.kind !== 'project') {
        setTo((l) => (l.includes(who.key) ? l : [...l, who.key]));
        put('', trigger.start, trigger.end);
      } else put(`${who.kind === 'project' ? '#' : '@'}${who.key} `, trigger.start, trigger.end);
      setTrigger(null);
    },
    [trigger, option, put],
  );

  // the card and the toast's "mention" put a name at the caret
  useEffect(() => {
    setMentionInserter((text) => {
      if (option === 4 && text.startsWith('@')) return setTo((l) => (l.includes(text.slice(1)) ? l : [...l, text.slice(1)]));
      const c = caretOf(inputRef, draft.length);
      const pad = c > 0 && !/\s/.test(draft[c - 1]) ? ' ' : '';
      put(`${pad}${text} `, c, c);
    });
    return () => {
      setMentionInserter(null);
    };
  }, [option, put, draft, inputRef]);

  // the envelope goes in front of the words when the message is sent
  useEffect(() => {
    sendHook.current =
      option === 4
        ? (text) => {
            if (!to.length) return text;
            const head = to.map((k) => `@${k}`).join(' ');
            setTo([]);
            return `${head} ${text}`;
          }
        : null;
    return () => {
      sendHook.current = null;
    };
  }, [option, to, sendHook]);

  // the keys, while the list is open: ahead of the field (Enter would send)
  const open = !!trigger && flat.length > 0;
  useEffect(() => {
    if (!web || !trigger) return;
    const onKey = (e: KeyboardEvent) => {
      const k = e.key;
      const across = option === 3;
      const next = across ? 'ArrowRight' : 'ArrowDown';
      const prev = across ? 'ArrowLeft' : 'ArrowUp';
      if (k === 'Escape') {
        setClosedAt(`${trigger.start}:${trigger.sign}${trigger.query}`);
        setTrigger(null);
      } else if (!flat.length) return;
      else if (k === next || (across && k === 'ArrowDown')) setActive((a) => (a + 1) % flat.length);
      else if (k === prev || (across && k === 'ArrowUp')) setActive((a) => (a - 1 + flat.length) % flat.length);
      else if (k === 'Enter' || k === 'Tab') pick(flat[Math.min(active, flat.length - 1)]);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [trigger, flat, active, pick, option]);

  const props = { project, here, bring, projects, active, pick, query: trigger?.query ?? '', sign: trigger?.sign ?? '@' };
  return (
    <>
      {option === 5 ? <PingBadge project={project} /> : null}
      {option === 4 ? <Envelope project={project} to={to} onDrop={(k) => setTo((l) => l.filter((x) => x !== k))} /> : null}
      {/* nobody to name: say so where the list would be */}
      {trigger && !flat.length ? (
        <View className="relative z-20">
          <View style={[glass, { bottom: LIFT }] as never} className="absolute left-0 right-0 flex-row items-center gap-2 rounded-[18px] border border-overlay/15 bg-pane/85 px-3 py-2.5" testID="mention-none">
            <Icon name={I('search-solid')} size={13} tone="subtle" />
            <Text variant="caption" tone="subtle">Nobody called “{trigger.query}”</Text>
          </View>
        </View>
      ) : null}
      {open ? (
        <View className="relative z-20" testID="mention-popup">
          <View className="absolute left-0 right-0" style={{ bottom: LIFT }}>
            {option === 1 ? <ListPopup {...props} /> : option === 2 ? <SlackPopup {...props} /> : option === 3 ? <PartyPopup {...props} /> : option === 4 ? <ListPopup {...props} envelope /> : <ListPopup {...props} live />}
          </View>
        </View>
      ) : null}
    </>
  );
}

type PopupProps = { project: string; here: Who[]; bring: Who[]; projects: Who[]; active: number; pick: (w: Who) => void; query: string; sign: '@' | '#' };

function Row({ who, project, on, onPress, live, right }: { who: Who; project: string; on: boolean; onPress: () => void; live?: boolean; right?: React.ReactNode }) {
  const { state } = useStore();
  const topic = state.selected.topic;
  const busy = live && topic ? thinkingIn(state, topic, state.selected.conv ?? 'main').includes(who.key) : false;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label(who)}
      accessibilityState={{ selected: on }}
      testID={`mention-pick-${who.key}`}
      className={cn('flex-row items-center gap-2.5 rounded-xl px-2 py-1.5', on ? 'bg-primary/20' : web && 'hover:bg-overlay/[0.06]')}
    >
      <Face who={who} size={28} dot={!live} />
      <View className="min-w-0 flex-1">
        <View className="flex-row items-center gap-1.5">
          <Text variant="body" weight="semibold" numberOfLines={1} className="shrink">{label(who)}</Text>
          <Tag project={project} who={who} />
        </View>
        <Text variant="micro" tone="subtle" numberOfLines={1}>{line(who)}</Text>
      </View>
      {live && who.kind === 'agent' ? (
        <View className="flex-row items-center gap-1">
          <StatusDot tone={busy ? 'primary' : awake(who.key) ? 'success' : 'neutral'} size={8} pulse={busy} />
          <Text variant="micro" tone="subtle">{busy ? 'answering' : awake(who.key) ? 'awake' : 'asleep'}</Text>
        </View>
      ) : null}
      {right}
    </Pressable>
  );
}

/** 1 (and 4, 5): one list, who is here first, then what could come; the filter is what follows the @. */
function ListPopup({ project, here, bring, projects, active, pick, query, sign, envelope, live }: PopupProps & { envelope?: boolean; live?: boolean }) {
  const all = sign === '#' ? projects : [...here, ...bring];
  return (
    <View className="overflow-hidden rounded-[20px] border border-overlay/15 bg-pane/85 p-1.5" style={glass}>
      <View className="flex-row items-center gap-1.5 px-2 pb-1 pt-0.5">
        <Icon name={I('search-solid')} size={12} tone="subtle" />
        <Text variant="caption" weight="semibold" tone={query ? 'primary-text' : 'subtle'} testID="mention-filter">{sign}{query || ''}</Text>
        <View className="flex-1" />
        {envelope ? <Text variant="micro" tone="subtle">to the envelope</Text> : <Text variant="micro" tone="subtle">{all.length}</Text>}
      </View>
      <ScrollView style={{ maxHeight: 248 }} keyboardShouldPersistTaps="always">
        {here.map((w, i) => <Row key={w.key} who={w} project={project} on={i === active} onPress={() => pick(w)} live={live} />)}
        {bring.length ? (
          <View className="mx-2 my-1 flex-row items-center gap-1.5">
            <View className="h-px flex-1 bg-overlay/15" />
            <Text variant="micro" tone="subtle" weight="semibold">NOT HERE · COMES AS A VISITOR</Text>
            <View className="h-px flex-1 bg-overlay/15" />
          </View>
        ) : null}
        {bring.map((w, i) => <Row key={w.key} who={w} project={project} on={here.length + i === active} onPress={() => pick(w)} live={live} />)}
        {projects.map((w, i) => <Row key={w.key} who={w} project={project} on={i === active} onPress={() => pick(w)} />)}
      </ScrollView>
    </View>
  );
}

/** 2: as Slack and Discord: sections, the keys shown, # for a project. */
function SlackPopup({ project, here, bring, projects, active, pick, sign }: PopupProps) {
  const people = here.filter((w) => w.kind !== 'group');
  const groups = here.filter((w) => w.kind === 'group');
  const order = sign === '#' ? projects : [...here, ...bring];
  const idx = (w: Who) => order.indexOf(w);
  const section = (title: string, list: Who[]) =>
    list.length ? (
      <View key={title}>
        <Text variant="micro" tone="subtle" weight="semibold" className="px-2 pb-0.5 pt-1.5">{title}</Text>
        {list.map((w) => (
          <Pressable key={w.key} onPress={() => pick(w)} testID={`mention-pick-${w.key}`} accessibilityRole="button" accessibilityLabel={label(w)} className={cn('flex-row items-center gap-2 rounded-md px-2 py-1', idx(w) === active ? 'bg-primary' : web && 'hover:bg-overlay/[0.06]')}>
            <Face who={w} size={20} />
            <Text variant="caption" weight="bold" tone={idx(w) === active ? 'primary-foreground' : 'foreground'} numberOfLines={1}>{w.kind === 'project' ? `# ${w.name}` : w.kind === 'group' ? `@${w.key}` : w.kind === 'person' ? w.name : w.kind === 'team' ? w.name : w.key}</Text>
            <Text variant="micro" tone={idx(w) === active ? 'primary-foreground' : 'subtle'} numberOfLines={1} className="flex-1">{w.kind === 'group' ? w.name : w.kind === 'project' ? w.role : line(w)}</Text>
            <Tag project={project} who={w} />
          </Pressable>
        ))}
      </View>
    ) : null;
  return (
    <View className="overflow-hidden rounded-xl border border-overlay/15 bg-pane/90 p-1" style={glass}>
      <ScrollView style={{ maxHeight: 260 }} keyboardShouldPersistTaps="always">
        {sign === '#'
          ? section('PROJECTS', projects)
          : [section('IN THIS PROJECT', people), section('BRING IN', bring), section('EVERYONE', groups)]}
      </ScrollView>
      {web ? (
        <View className="flex-row items-center gap-1.5 border-t border-overlay/10 px-2 pt-1">
          <Kbd>↑↓</Kbd>
          <Kbd>Tab</Kbd>
          <Kbd>Esc</Kbd>
          <View className="flex-1" />
          <Text variant="micro" tone="subtle"># for a project</Text>
        </View>
      ) : null}
    </View>
  );
}

/** 3: a game's party screen: faces in a strip, the party here, then who can be called in. */
function PartyPopup({ project, here, bring, active, pick, query }: PopupProps) {
  const face = (w: Who, i: number) => (
    <Pressable key={w.key} onPress={() => pick(w)} testID={`mention-pick-${w.key}`} accessibilityRole="button" accessibilityLabel={label(w)} className="w-[60px] items-center gap-1">
      <View className={cn('rounded-full p-[3px]', i === active ? 'bg-primary' : 'bg-transparent')}>
        <View style={{ opacity: w.kind === 'agent' && !awake(w.key) ? 0.5 : 1 }}>
          <Face who={w} size={44} />
        </View>
      </View>
      <Text variant="micro" weight="semibold" numberOfLines={1} tone={i === active ? 'primary-text' : 'foreground'}>{w.kind === 'person' || w.kind === 'team' ? w.name : w.key}</Text>
      {w.kind === 'agent' && !awake(w.key) ? <Icon name={I('moon-solid')} size={10} tone="warning" /> : visiting(project, w.key) ? <View className="h-1 w-4 rounded-full bg-warning" /> : null}
    </Pressable>
  );
  return (
    <View className="rounded-[22px] border border-overlay/15 bg-pane/85 px-2 pb-1.5 pt-1" style={glass}>
      <View className="flex-row items-center gap-1.5 px-1 pb-1">
        <Text variant="micro" weight="semibold" tone="subtle">PARTY</Text>
        {query ? <Text variant="micro" weight="semibold" tone="primary-text">@{query}</Text> : null}
        <View className="flex-1" />
        {bring.length ? <Text variant="micro" weight="semibold" tone="primary-text">CALL IN →</Text> : null}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" contentContainerStyle={{ gap: 6, alignItems: 'flex-start' }}>
        {here.map((w, i) => face(w, i))}
        {bring.length ? <View className="mx-1 w-px self-stretch bg-overlay/20" /> : null}
        {bring.map((w, i) => (
          <View key={w.key} className="items-center">
            {face(w, here.length + i)}
            <View className="absolute right-2 top-0 h-4 w-4 items-center justify-center rounded-full bg-primary">
              <Icon name={I('plus-solid')} size={9} tone="primary-foreground" />
            </View>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

/** 4: the envelope, above the field: who this message is for. Only they answer. */
function Envelope({ project, to, onDrop }: { project: string; to: string[]; onDrop: (k: string) => void }) {
  useMentionsWorld();
  // with nobody named, the project's own agent answers, as it does today
  const own = ['movieroom', 'library', 'house-manager', 'marketing', 'pearkit', 'musings'].find((k) => livesIn(k, project) && isHere(project, k));
  return (
    <View className="flex-row flex-wrap items-center gap-1.5 px-1 pt-0.5" testID="envelope">
      <View className="flex-row items-center gap-1 rounded-md bg-overlay/[0.08] px-1.5 py-0.5">
        <Icon name={I('send-solid')} size={10} tone="subtle" />
        <Text variant="micro" weight="semibold" tone="subtle">TO</Text>
      </View>
      {to.length ? null : <Text variant="micro" tone="subtle">{own ? `@ someone · or @${own} answers` : '@ someone · or nobody answers'}</Text>}
      {to.map((k) => {
        const w = whoOf(k)!;
        return (
          <Pressable key={k} onPress={() => onDrop(k)} accessibilityLabel={`Take ${label(w)} off`} testID={`to-${k}`} className="flex-row items-center gap-1 rounded-full bg-primary/20 py-0.5 pl-0.5 pr-1.5" style={{ boxShadow: 'inset 0px 1px 1px rgba(255,255,255,0.12), inset 0px -1px 1px rgba(0,0,0,0.2)' } as object}>
            <Face who={w} size={16} dot={false} />
            <Text variant="micro" weight="bold" tone="primary-text">{label(w)}</Text>
            <Icon name={I('x-solid')} size={8} tone="primary-text" />
          </Pressable>
        );
      })}
    </View>
  );
}

/** 5: mentions of you, waiting: a gold @ with a number; a tap goes through them, one project at a time. */
function PingBadge({ project }: { project: string }) {
  const w = useMentionsWorld();
  const { state, actions } = useStore();
  const [open, setOpen] = useState(false);
  const waiting = w.inbox.filter((p) => !p.seen);
  if (!w.inbox.length) return null;
  const go = (p: (typeof w.inbox)[number]) => {
    seeMention(p.id);
    setOpen(false);
    const r = Object.values(state.rooms).find((x) => x.name === p.project);
    if (r && p.project !== project) void actions.select(r.topic, 'main');
  };
  return (
    <View className="relative z-30">
      <View className="absolute right-0 items-end gap-1.5" style={{ bottom: LIFT }}>
        {open ? (
          <View className="w-[300px] max-w-[92vw] rounded-[18px] border border-warning/30 bg-pane/90 p-1.5" style={glass} testID="ping-list">
            {w.inbox.map((p) => (
              <Pressable key={p.id} onPress={() => go(p)} testID={`ping-${p.id}`} className={cn('flex-row items-center gap-2 rounded-xl px-2 py-1.5', !p.seen && 'bg-warning/[0.08]')}>
                <Face who={whoOf(p.from)!} size={26} />
                <View className="min-w-0 flex-1">
                  <Text variant="caption" weight="semibold" numberOfLines={1}>{p.project}</Text>
                  <Text variant="micro" tone="subtle" numberOfLines={1}>{p.text}</Text>
                </View>
                {p.seen ? null : <StatusDot tone="warning" size={8} pulse />}
              </Pressable>
            ))}
          </View>
        ) : null}
        <Pressable onPress={() => setOpen((x) => !x)} accessibilityRole="button" accessibilityLabel={`${waiting.length} mentions of you`} testID="ping-badge" className={cn('h-9 min-w-[36px] flex-row items-center justify-center gap-1 rounded-full px-2.5', waiting.length ? 'bg-warning' : 'bg-overlay/15')} style={{ boxShadow: 'inset 0px 1px 1.5px rgba(255,255,255,0.25), inset 0px -1px 1.5px rgba(0,0,0,0.25), 0px 4px 12px rgba(0,0,0,0.35)' } as object}>
          <Icon name={I('at-solid')} size={15} color={waiting.length ? '#1b1405' : undefined} tone="icon-strong" />
          {waiting.length ? <Text variant="caption" weight="bold" style={{ color: '#1b1405' }}>{waiting.length}</Text> : null}
        </Pressable>
      </View>
    </View>
  );
}

// ── names in the messages, and the card a name opens ──────────────────────────────────────────────────────────

const LOOK: Record<number, MentionLook> = { 1: 'pill', 2: 'mark', 3: 'face', 4: 'ink', 5: 'pill' };

export function MentionsProvider({ option, project, onOpenProfile, children }: { option: number | null; project: string; onOpenProfile: (name: string) => void; children: React.ReactNode }) {
  const w = useMentionsWorld();
  const { state, actions } = useStore();
  const [card, setCard] = useState<Who | null>(null);
  const topic = state.selected.topic;
  const thinking = topic ? thinkingIn(state, topic, state.selected.conv ?? 'main') : [];
  const busyKey = thinking.join(',');
  const goProject = useCallback(
    (name: string) => {
      const r = Object.values(state.rooms).find((x) => x.name === name);
      if (r) void actions.select(r.topic, 'main');
    },
    [state.rooms, actions],
  );

  const render = useMemo<MentionRender | null>(() => {
    if (!option) return null;
    const look = LOOK[option];
    return (text) => {
      const found = mentionsIn(text);
      if (!found.length) return null;
      // 4: the names in front are the envelope, drawn above the words
      let head: string[] = [];
      let body = text;
      let marks = found;
      if (option === 4) {
        const lead = /^((?:@[a-z0-9-]+\s+)+)/i.exec(text);
        if (lead) {
          head = found.filter((f) => !f.hash && f.at < lead[1].length).map((f) => f.key);
          body = text.slice(lead[1].length);
          marks = mentionsIn(body);
        }
      }
      const parts: React.ReactNode[] = [];
      let at = 0;
      marks.forEach((f, i) => {
        if (f.at > at) parts.push(body.slice(at, f.at));
        const who = f.hash ? projectOf(f.key)! : whoOf(f.key)!;
        const busy = thinking.includes(f.key) || (who.kind === 'team' && who.members!.some((a) => thinking.includes(a)));
        const asleep = who.kind === 'agent' && !awake(who.key);
        parts.push(
          <MentionPill
            key={`${f.at}-${i}`}
            label={f.hash ? `#${who.name}` : label(who)}
            look={look}
            self={who.key === ME}
            faint={asleep}
            testID={`mention-${who.key}`}
            leading={look === 'face' ? <Face who={who} size={16} dot={false} /> : f.hash && option === 2 ? null : undefined}
            trailing={option === 5 && (who.kind === 'agent' || who.kind === 'team') ? <StatusDot tone={busy ? 'primary' : asleep ? 'neutral' : 'success'} size={6} pulse={busy} /> : undefined}
            onPress={() => (f.hash ? goProject(who.name) : setCard(who))}
          />,
        );
        at = f.at + f.len;
      });
      if (at < body.length) parts.push(body.slice(at));
      return (
        <View>
          {head.length ? (
            <View className="mb-1 flex-row flex-wrap items-center gap-1" testID="envelope-head">
              <Icon name={I('send-solid')} size={10} tone="subtle" />
              {head.map((k) => (
                <Pressable key={k} onPress={() => setCard(whoOf(k))} testID={`mention-${k}`} className="flex-row items-center gap-1 rounded-full bg-overlay/[0.10] py-px pl-px pr-1.5">
                  <Face who={whoOf(k)!} size={14} dot={false} />
                  <Text variant="micro" weight="bold" tone={k === ME ? 'warning' : 'primary-text'}>{label(whoOf(k)!)}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          <Text variant="body" tone="foreground" selectable style={{ lineHeight: 22 }}>
            {parts}
          </Text>
        </View>
      );
    };
    // the world and who is answering change how the names look
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [option, w, busyKey, goProject]);

  if (!option) return <>{children}</>;
  return (
    <MentionTextContext.Provider value={render}>
      {children}
      <MentionCard who={card} project={project} onClose={() => setCard(null)} onOpenProfile={onOpenProfile} />
    </MentionTextContext.Provider>
  );
}

/** A name pressed in a message: who, where they stand here, and the one or two things to do. */
function MentionCard({ who, project, onClose, onOpenProfile }: { who: Who | null; project: string; onClose: () => void; onOpenProfile: (name: string) => void }) {
  useMentionsWorld();
  const { toast } = useToast();
  if (!who) return null;
  const here = isHere(project, who.key);
  const canBring = (who.kind === 'agent' || who.kind === 'team') && !here;
  const canSend = (who.kind === 'agent' && visiting(project, who.key)) || (who.kind === 'team' && here);
  return (
    <Dialog open onClose={onClose} width={360} testID="mention-card">
      <View className="items-center gap-1 pb-2">
        <Face who={who} size={56} />
        <Text variant="title" weight="semibold">{label(who)}</Text>
        <View className="flex-row items-center gap-1.5">
          <Text variant="caption" tone="subtle">{who.kind === 'group' ? who.role : line(who)}</Text>
          <Tag project={project} who={who} />
        </View>
        {who.kind === 'team' ? (
          <View className="flex-row gap-1.5 pt-1">
            {who.members!.map((a) => <Face key={a} who={whoOf(a)!} size={26} />)}
          </View>
        ) : null}
      </View>
      <View className="flex-row flex-wrap justify-center gap-2">
        {who.kind === 'person' || who.kind === 'agent' ? <Button label={who.kind === 'agent' ? 'Open its page' : 'Profile'} size="sm" variant="secondary" icon={I(who.kind === 'agent' ? 'robot-solid' : 'user-solid')} testID="card-open" onPress={() => { onClose(); onOpenProfile(who.key); }} /> : null}
        {canBring ? <Button label="Bring in" size="sm" variant="primary" icon={I('user-plus-solid')} testID="card-bring" onPress={() => { toast({ title: bringIn(project, who.key) }); onClose(); }} /> : null}
        {canSend ? <Button label={who.kind === 'team' ? 'Dismiss' : 'Send back'} size="sm" variant="secondary" icon={I('sign-out-solid')} testID="card-send-back" onPress={() => { sendBack(project, who.key); toast({ title: who.kind === 'team' ? `${who.name} dismissed` : `@${who.key} went back${who.home ? ` to ${homeWord(who.home)}` : ''}` }); onClose(); }} /> : null}
        {who.key !== ME ? <Button label="Mention" size="sm" variant="ghost" icon={I('reply-solid')} testID="card-mention" onPress={() => { insertMention(`@${who.key}`); onClose(); }} /> : null}
      </View>
      {who.kind === 'agent' && !awake(who.key) ? (
        <View className="mt-2 flex-row items-center justify-center gap-1.5">
          <Icon name={I('clock-solid')} size={11} tone="warning" />
          <Text variant="micro" tone="warning">answers when the {who.device} wakes</Text>
        </View>
      ) : livesIn(who.key, project) ? (
        <Text variant="micro" tone="subtle" className="mt-2 text-center">lives here</Text>
      ) : null}
    </Dialog>
  );
}

/** The bar's examples open a project's settings; the mentions happen in the chat, so it turns to the chat. */
export function useShowChat(open: boolean, onTab: (t: 'chat') => void) {
  const w = useMentionsWorld();
  useEffect(() => {
    if (!open || !w.showChat) return;
    const t = setTimeout(() => {
      onTab('chat');
      chatShown();
    }, 260);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, w.showChat]);
}
