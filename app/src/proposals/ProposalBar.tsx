/**
 * The proposal bar (docs/PROPOSALS.md): a small glass pill over the app while a proposal is open. The numbers switch
 * option where you are; ⓘ opens why this option, the examples (each sets the fake daemon and takes you to where it
 * happens) and anything the proposal can switch (a computer asleep). × closes the proposal.
 */
import React, { useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { Icon, Text, Toggle, cn } from '../kit';
import { openProposalPage, proposalById, setExample, setOption, useProposal } from './registry';
import { isAsleep, resetWorld, setAsleep, useWorld } from './agents/world';

const glass = Platform.OS === 'web' ? ({ backdropFilter: 'blur(22px) saturate(1.5)', WebkitBackdropFilter: 'blur(22px) saturate(1.5)' } as object) : {};

/** Where an example happens: the shell opens that project's settings (set by App). */
let goTo: ((project: string) => void) | null = null;
export const setProposalNavigator = (f: ((project: string) => void) | null) => (goTo = f);

const EXAMPLE_PROJECT: Record<string, Record<number, string>> = {
  agents: { 1: 'Library', 2: 'MovieRoom', 3: 'Library', 4: 'Library', 5: 'Musings', 6: 'House Manager' },
  messages: { 1: 'One agent', 2: 'A crowd', 3: 'Mine among theirs' },
  wide: { 1: 'One agent', 2: 'A crowd', 3: 'Mine among theirs' },
  calm: { 1: 'Question and answer', 2: 'An agent at work', 3: 'A permission waits', 4: 'A crowd of five', 5: 'Empty and away' },
  layout: { 1: 'House Manager', 2: 'Only you', 3: 'Winter cabin renovation and budget 2027', 4: 'Someone away' },
};
/** The examples that happen in the conversation itself, not in its settings: the Chat tab is pressed once it opens. */
const EXAMPLE_IN_CHAT = new Set(['messages', 'wide', 'calm', 'layout']);

export function runExample(id: string, n: number) {
  setExample(n);
  if (id === 'agents') resetWorld(n);
  const p = EXAMPLE_PROJECT[id]?.[n];
  if (p) goTo?.(p);
  // the navigator opens the project's settings; these examples are read in the chat (the dock's tab, or the folder tab)
  if (p && EXAMPLE_IN_CHAT.has(id) && typeof document !== 'undefined') {
    setTimeout(() => (document.querySelector('[data-testid="glass-tab-chat"], [role="tab"][aria-label="Chat"]') as HTMLElement | null)?.click(), 400);
  }
  // an example with a story in it (an agent at work) plays again when it is pressed again: the fake daemon listens
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('rkc-proposal-example', { detail: { id, n } }));
}

export function ProposalBar({ bottom = 16, top }: { bottom?: number; top?: string }) {
  const open = useProposal();
  const [info, setInfo] = useState(false);
  useWorld(); // the asleep switch follows the world
  const p = proposalById(open?.id);
  if (!open || !p) return null;
  const opt = p.options.find((o) => o.n === open.option) ?? p.options[0];
  const kindWord = { familiar: 'Familiar', analogue: 'Analogue', creative: 'Creative' }[opt.kind];
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, ...(top ? { top } : { bottom }), zIndex: 900, alignItems: 'center', flexDirection: top ? 'column-reverse' : 'column' } as object} testID="proposal-bar">
      {info ? (
        <View className="mb-2 w-[340px] max-w-[94%] gap-2 rounded-[20px] border border-overlay/15 bg-pane/80 p-3.5" style={[glass, { boxShadow: '0px 12px 32px -8px rgba(0,0,0,0.6)' } as object]} testID="proposal-info">
          <View className="flex-row items-center gap-2">
            <Text variant="overline" tone="subtle" className="flex-1" numberOfLines={1}>{p.title}</Text>
            <Pressable onPress={() => openProposalPage(null)} accessibilityRole="button" accessibilityLabel="Close the proposal" testID="proposal-close" className="flex-row items-center gap-1 rounded-full bg-overlay/10 px-2 py-1">
              <Icon name={'x-solid' as never} size={10} tone="subtle" />
              <Text variant="micro" tone="subtle" weight="semibold">Close</Text>
            </Pressable>
          </View>
          <View>
            <View className="flex-row items-center gap-2">
              <Text variant="title">{opt.n} · {opt.name}</Text>
              <View className={cn('rounded-full px-1.5', opt.kind === 'creative' ? 'bg-primary/20' : 'bg-success/15')}>
                <Text variant="micro" weight="semibold" tone={opt.kind === 'creative' ? 'primary-text' : 'success'}>{kindWord}</Text>
              </View>
            </View>
            <Text variant="caption" tone="subtle">{opt.from}</Text>
            <Text variant="caption" className="mt-1">{opt.why}</Text>
            {opt.newPiece ? <Text variant="micro" tone="primary-text" weight="semibold" className="mt-1">New piece: {opt.newPiece}</Text> : null}
          </View>
          <View className="gap-1">
            {p.examples.map((e) => (
              <Pressable key={e.n} onPress={() => { runExample(p.id, e.n); setInfo(false); }} testID={`proposal-example-${e.n}`} className={cn('flex-row items-center gap-2 rounded-xl px-2 py-1.5', open.example === e.n ? 'bg-primary/15' : 'bg-overlay/[0.05]')}>
                <View className={cn('h-5 w-5 items-center justify-center rounded-full', open.example === e.n ? 'bg-primary' : 'bg-overlay/15')}>
                  <Text variant="micro" weight="semibold" tone={open.example === e.n ? 'primary-foreground' : 'muted'}>{e.n}</Text>
                </View>
                <View className="min-w-0 flex-1">
                  <Text variant="caption" weight="semibold" numberOfLines={1}>{e.title}</Text>
                  {open.example === e.n ? <Text variant="micro" tone="subtle">{e.task}</Text> : null}
                </View>
              </Pressable>
            ))}
          </View>
          {p.id === 'agents' ? (
            <View className="flex-row items-center gap-2 px-1">
              <Icon name={'moon-solid' as never} size={14} tone="subtle" />
              <Text variant="caption" className="flex-1">MacBook asleep</Text>
              <Toggle value={isAsleep()} onValueChange={setAsleep} accessibilityLabel="MacBook asleep" />
            </View>
          ) : null}
        </View>
      ) : null}
      <View className="flex-row items-center gap-1 rounded-full border border-overlay/15 bg-pane/75 p-1" style={[glass, { boxShadow: '0px 10px 28px -8px rgba(0,0,0,0.6)' } as object]}>
        {p.options.map((o) => (
          <Pressable key={o.n} onPress={() => setOption(o.n)} accessibilityRole="button" accessibilityLabel={`Option ${o.n}, ${o.name}`} testID={`proposal-option-${o.n}`} className={cn('h-9 min-w-[36px] items-center justify-center rounded-full px-2', o.n === opt.n ? 'bg-primary' : 'bg-overlay/[0.06]')}>
            <Text variant="caption" weight="bold" tone={o.n === opt.n ? 'primary-foreground' : 'muted'}>{o.n === opt.n ? `${o.n} ${o.name}` : o.n}</Text>
          </Pressable>
        ))}
        <Pressable onPress={() => setInfo((x) => !x)} accessibilityRole="button" accessibilityLabel="Why, and the examples" testID="proposal-info-button" className={cn('h-9 w-9 items-center justify-center rounded-full', info ? 'bg-overlay/20' : 'bg-overlay/[0.06]')}>
          <Icon name={'info-solid' as never} size={16} tone="icon" />
        </Pressable>
      </View>
    </View>
  );
}
