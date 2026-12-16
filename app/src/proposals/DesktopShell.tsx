/**
 * The computer, the way the phone now is (Guy, 2026-12-16: "how to bring everything that we've worked out and the
 * style and the new elements that we have on mobile into an intuitive and familiar interface for the desktop, because
 * the desktop is still basically the old implementation ... taking advantage of the fact that we have a bigger screen
 * and we can deal better with whatever the tabs or whatnot, and whether or not we need a dock or where the dock should
 * be, if it's up in the top, etc. ... make 5 proposals on what that ought to look like").
 *
 * The proposal `desktop` (proposals/registry.ts), at the computer's width on the live dev page. Every option is made of
 * the app's own pages (Home, Chats, Peers, Account, a conversation with its Chat · Files · Settings) and the phone's
 * glass; only where they sit changes:
 *  1 Sidebar    (Slack, the Claude app): a glass column on the left, the four places on top and the recent
 *               conversations under them; the page or conversation fills the rest.
 *  2 Dock       (the phone, the Mac's Dock): no sidebar; the phone's glass dock at the bottom centre, Back and the
 *               three tabs in it inside a conversation; the page centred, the conversation the whole width.
 *  3 Top bar    (Safari's toolbar, visionOS's ornament): the dock floats at the top centre; the recent conversations
 *               in a glass column on the left.
 *  4 Rail + tabs (a browser, Arc, VS Code): a slim rail of the four places on the left; the conversations you opened
 *               as tabs across the top, closed with ✕; the conversation's own three tabs in its header.
 *  5 Stage      (Stage Manager): the conversation is a glass window in the middle; the recent ones wait as small
 *               cards on the left, a press brings one onto the stage; the dock at the bottom.
 */
import React, { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Icon, Text, cn } from '../kit';
import { useStore } from '../store/context';
import { convTitle, orderedRooms } from '../store/selectors';
import { GlassDock } from '../pending-pearkit/GlassDock';
import { CONVERSATION_TABS, type ConversationTab, type DockPage } from '../store/nav';

export interface DockEntry { key: string; label: string; icon: ReactNode; badge?: number }

export interface DesktopShellProps {
  option: number;
  /** The page of a place (Home, Chats, Peers, Account). */
  page: (k: DockPage) => ReactNode;
  /** The open conversation, drawn with the glass header (its tabs in the dock) or with its own tabs. */
  conversation: (glassHeader: boolean) => ReactNode;
  inConv: boolean;
  place: DockPage;
  onPlace: (k: DockPage) => void;
  items: DockEntry[];
  tab: ConversationTab;
  onTab: (t: ConversationTab) => void;
  onOpenConv: () => void;
  onLeaveConv: () => void;
}

type Recent = { topic: string; conv: string; title: string; room: string; last: { ts: number; name: string; text: string } | null };

/** The conversations, most recent first, across every project. */
function useRecent(n = 14): Recent[] {
  const { state } = useStore();
  return useMemo(() => {
    const out: Recent[] = [];
    for (const r of orderedRooms(state)) for (const c of state.convs[r.topic] ?? []) if (!c.archived && !c.deleted) out.push({ topic: r.topic, conv: c.conv, title: convTitle(c), room: r.name, last: c.last });
    return out.sort((a, b) => (b.last?.ts ?? 0) - (a.last?.ts ?? 0)).slice(0, n);
  }, [state, n]);
}

const GLASS = 'rkc-glass-surface';
const tabIcons = (tab: ConversationTab) => CONVERSATION_TABS.map((t) => ({ key: t.key, label: t.label, icon: <Icon name={t.icon as never} size={24} tone={tab === t.key ? 'primary' : 'icon-strong'} emboss /> }));

/** One recent conversation as a row. */
function RecentRow({ r, on, onPress, compact }: { r: Recent; on: boolean; onPress: () => void; compact?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${r.room}, ${r.title}`} testID="desk-recent" className={cn('rounded-2xl px-3', compact ? 'py-1.5' : 'py-2', on ? 'bg-primary/15' : 'hover:bg-overlay/[0.06]')}>
      <View className="flex-row items-baseline" style={{ gap: 6 }}>
        <Text variant="body-sm" weight="semibold" numberOfLines={1} className="min-w-0 flex-1">{r.title}</Text>
        <Text variant="micro" tone="subtle">{r.room}</Text>
      </View>
      {!compact && r.last ? <Text variant="caption" tone="muted" numberOfLines={1}>{r.last.name}: {r.last.text}</Text> : null}
    </Pressable>
  );
}

/** The four places in a row of glass, the one open lit. */
function Places({ items, value, onPress, vertical, size = 44 }: { items: DockEntry[]; value: string | null; onPress: (k: string) => void; vertical?: boolean; size?: number }) {
  return (
    <View className={cn(vertical ? 'flex-col' : 'flex-row', 'items-center')} style={{ gap: 6 }}>
      {items.map((it) => (
        <Pressable key={it.key} onPress={() => onPress(it.key)} accessibilityRole="tab" accessibilityLabel={it.label} accessibilityState={{ selected: value === it.key }} testID={`desk-place-${it.key}`} className={cn('items-center justify-center rounded-full', value === it.key ? 'bg-overlay/[0.12]' : 'hover:bg-overlay/[0.06]')} style={{ width: size, height: size }}>
          {it.icon}
          {it.badge ? <View className="absolute right-0.5 top-0.5 h-4 min-w-4 items-center justify-center rounded-full bg-orange-500 px-1"><Text variant="micro" weight="bold" style={{ color: '#fff', fontSize: 10 }}>{it.badge}</Text></View> : null}
        </Pressable>
      ))}
    </View>
  );
}

export function DesktopShell({ option, page, conversation, inConv, place, onPlace, items, tab, onTab, onOpenConv, onLeaveConv }: DesktopShellProps) {
  const { state, actions } = useStore();
  const recent = useRecent();
  const sel = state.selected;
  const open = async (r: Pick<Recent, 'topic' | 'conv'>) => {
    await actions.select(r.topic, r.conv);
    onOpenConv();
  };
  const goPlace = (k: string) => {
    onLeaveConv();
    onPlace(k as DockPage);
  };
  // 4: the conversations opened, as tabs
  const [tabs, setTabs] = useState<{ topic: string; conv: string }[]>([]);
  useEffect(() => {
    if (!inConv || !sel.topic || !sel.conv) return;
    setTabs((t) => (t.some((x) => x.topic === sel.topic && x.conv === sel.conv) ? t : [...t, { topic: sel.topic!, conv: sel.conv! }].slice(-7)));
  }, [inConv, sel.topic, sel.conv]);
  const isSel = (r: { topic: string; conv: string }) => inConv && sel.topic === r.topic && sel.conv === r.conv;
  const placeValue = inConv ? null : place;
  const main = inConv ? null : <View className="min-h-0 flex-1" testID="desk-page">{page(place)}</View>;

  if (option === 2 || option === 5) {
    const dock = (
      <GlassDock
        mode={inConv ? 'conversation' : 'home'}
        items={items}
        value={place}
        onChange={(k) => goPlace(k)}
        travels="projects"
        tabs={tabIcons(tab)}
        tab={tab}
        onTab={(k) => onTab(k as ConversationTab)}
        onBack={onLeaveConv}
        backIcon={<Icon name="chevron-left" size={26} tone="icon-strong" emboss />}
        bottom="18px"
        side={0}
      />
    );
    return (
      <View className="relative min-h-0 flex-1 flex-row" testID={`desk-${option}`}>
        {option === 5 ? (
          // the stage: the recent ones as small cards down the left
          <ScrollView className="h-full" style={{ width: 250, flexGrow: 0 }} contentContainerStyle={{ padding: 18, paddingBottom: 110, gap: 12 }}>
            {recent.slice(0, 8).map((r, i) => (
              <Pressable key={`${r.topic}/${r.conv}`} onPress={() => void open(r)} testID="desk-card" accessibilityRole="button" accessibilityLabel={`${r.room}, ${r.title}`} className={cn(GLASS, 'rounded-2xl p-3')} style={{ transform: [{ perspective: 600 } as never, { rotateY: isSel(r) ? '0deg' : '14deg' }, { scale: isSel(r) ? 1 : 0.94 }], opacity: isSel(r) ? 1 : 0.85, transitionProperty: 'transform, opacity', transitionDuration: '.3s' } as object}>
                <Text variant="micro" tone="subtle">{r.room}</Text>
                <Text variant="body-sm" weight="semibold" numberOfLines={1}>{r.title}</Text>
                {r.last ? <Text variant="caption" tone="muted" numberOfLines={2}>{r.last.name}: {r.last.text}</Text> : null}
                {i === 0 && !inConv ? null : null}
              </Pressable>
            ))}
          </ScrollView>
        ) : null}
        <View className="min-h-0 flex-1 items-center" style={{ paddingBottom: 96 }}>
          {inConv ? (
            <View className={cn('min-h-0 w-full flex-1', option === 5 && GLASS)} style={option === 5 ? ({ maxWidth: 900, margin: 18, marginBottom: 0, borderRadius: 26, overflow: 'hidden' } as object) : undefined}>
              {conversation(true)}
            </View>
          ) : (
            <View className="min-h-0 w-full flex-1" style={{ maxWidth: 920 }}>{main}</View>
          )}
        </View>
        <View pointerEvents="box-none" className="absolute inset-x-0 bottom-0 items-center" style={{ height: 100 }}>
          <View style={{ width: inConv ? 420 : 380, height: 100, position: 'relative' }}>{dock}</View>
        </View>
      </View>
    );
  }

  if (option === 3) {
    return (
      <View className="relative min-h-0 flex-1" testID="desk-3">
        <View className="z-10 items-center" style={{ paddingTop: 12, paddingBottom: 8 }}>
          <View className={cn(GLASS, 'flex-row items-center rounded-full px-1.5')} style={{ height: 56, gap: 4 }}>
            {inConv ? (
              <>
                <Pressable onPress={onLeaveConv} accessibilityRole="button" accessibilityLabel="Back" testID="desk-back" className="h-11 w-11 items-center justify-center rounded-full hover:bg-overlay/[0.06]">
                  <Icon name="chevron-left" size={24} tone="icon-strong" emboss />
                </Pressable>
                <View className="mx-1 h-6 w-px bg-overlay/15" />
                <Places items={tabIcons(tab)} value={tab} onPress={(k) => onTab(k as ConversationTab)} />
                <View className="mx-1 h-6 w-px bg-overlay/15" />
              </>
            ) : null}
            <Places items={items} value={placeValue} onPress={goPlace} size={inConv ? 38 : 44} />
          </View>
        </View>
        <View className="min-h-0 flex-1 flex-row" style={{ gap: 12, padding: 12, paddingTop: 0 }}>
          <View className={cn(GLASS, 'rounded-3xl')} style={{ width: 290 }}>
            <Text variant="micro" weight="semibold" tone="subtle" className="px-4 pb-1 pt-3 uppercase tracking-wider">Recent</Text>
            <ScrollView contentContainerStyle={{ padding: 6, gap: 2 }}>
              {recent.map((r) => <RecentRow key={`${r.topic}/${r.conv}`} r={r} on={isSel(r)} onPress={() => void open(r)} />)}
            </ScrollView>
          </View>
          <View className="min-h-0 flex-1 overflow-hidden rounded-3xl">{inConv ? conversation(true) : main}</View>
        </View>
      </View>
    );
  }

  if (option === 4) {
    const titleOf = (t: { topic: string; conv: string }) => {
      const c = (state.convs[t.topic] ?? []).find((x) => x.conv === t.conv);
      return `${convTitle(c)} · ${state.rooms[t.topic]?.name ?? ''}`;
    };
    return (
      <View className="min-h-0 flex-1 flex-row" testID="desk-4">
        <View className={cn(GLASS, 'items-center')} style={{ width: 68, paddingTop: 16, borderRadius: 0 }}>
          <Places items={items} value={placeValue} onPress={goPlace} vertical size={46} />
        </View>
        <View className="min-h-0 flex-1">
          <View className="flex-row items-end px-2" style={{ height: 46, gap: 2 }}>
            {tabs.map((t) => (
              <Pressable key={`${t.topic}/${t.conv}`} onPress={() => void open(t)} testID="desk-tab" accessibilityRole="tab" accessibilityState={{ selected: isSel(t) }} className={cn('h-9 flex-row items-center rounded-t-xl pl-3 pr-1', isSel(t) ? GLASS : 'hover:bg-overlay/[0.05]')} style={{ maxWidth: 230, gap: 4 }}>
                <Text variant="caption" weight={isSel(t) ? 'semibold' : 'regular'} tone={isSel(t) ? 'foreground' : 'muted'} numberOfLines={1} className="min-w-0 shrink">{titleOf(t)}</Text>
                <Pressable onPress={() => { setTabs((x) => x.filter((y) => y !== t)); if (isSel(t)) onLeaveConv(); }} accessibilityRole="button" accessibilityLabel="Close the tab" hitSlop={4} className="h-6 w-6 items-center justify-center rounded-md hover:bg-overlay/10">
                  <Icon name="close" size={12} tone="subtle" />
                </Pressable>
              </Pressable>
            ))}
            <Pressable onPress={() => goPlace('projects')} accessibilityRole="button" accessibilityLabel="Open another" className="mb-1 h-8 w-8 items-center justify-center rounded-lg hover:bg-overlay/[0.06]">
              <Icon name="add" size={14} tone="icon-strong" />
            </Pressable>
          </View>
          <View className="min-h-0 flex-1">{inConv ? conversation(false) : main}</View>
        </View>
      </View>
    );
  }

  // 1, Sidebar: the places on top, the recent conversations under them
  return (
    <View className="min-h-0 flex-1 flex-row" testID="desk-1" style={{ padding: 10, gap: 10 }}>
      <View className={cn(GLASS, 'rounded-3xl')} style={{ width: 300 }}>
        <View className="items-center px-2 pb-2 pt-3"><Places items={items} value={placeValue} onPress={goPlace} /></View>
        <View className="mx-3 h-px bg-overlay/10" />
        <Text variant="micro" weight="semibold" tone="subtle" className="px-4 pb-1 pt-3 uppercase tracking-wider">Recent</Text>
        <ScrollView contentContainerStyle={{ padding: 6, gap: 2 }}>
          {recent.map((r) => <RecentRow key={`${r.topic}/${r.conv}`} r={r} on={isSel(r)} onPress={() => void open(r)} />)}
        </ScrollView>
      </View>
      <View className="min-h-0 flex-1 overflow-hidden rounded-3xl">{inConv ? conversation(false) : main}</View>
    </View>
  );
}
