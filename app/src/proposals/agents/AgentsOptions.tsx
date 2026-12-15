/**
 * The agents proposal (docs/PROPOSALS.md; registry id 'agents'): five ways to put your agents in and out of projects,
 * drawn in project settings where the Agents section is. Each is complete on the fake daemon; the shared world is
 * ./world.ts. PearKit pieces throughout; the new ones each option needs are drawn here once, named in the registry.
 */
import React, { useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, Platform, Pressable, ScrollView, View, type LayoutRectangle } from 'react-native';
import Svg, { Line } from 'react-native-svg';
import { Avatar, Button, Dialog, Icon, IconButton, MenuButton, StatusDot, SwipeRow, Text, Toggle, cn, useToast } from '../../kit';
import { AddLine, LineHeader, SettingLine } from '../../components/SettingLines';
import { AGENTS, PROJECTS, agentOf, awake, bringIn, isIn, listed, projectsOf, takeOut, useWorld, visitors, waits } from './world';

const web = Platform.OS === 'web';
type P = { project: string };

// ── the shared pieces ───────────────────────────────────────────────────────────────────────────────────────────

/** An agent's face: its colour, and a dot (green awake, grey asleep). */
function Face({ name, size = 28, dim }: { name: string; size?: number; dim?: boolean }) {
  return (
    <View style={{ width: size, height: size, opacity: dim ? 0.55 : 1 }}>
      <Avatar seed={`agent:${name}`} size={size} label={name.replace(/-/g, ' ')} accessibilityLabel={`@${name}`} />
      <View className="absolute -bottom-0.5 -right-0.5">
        <StatusDot tone={awake(name) ? 'success' : 'neutral'} size={size > 34 ? 10 : 8} accessibilityLabel={awake(name) ? 'online' : 'asleep'} />
      </View>
    </View>
  );
}
function ProjectMark({ name, size = 26 }: { name: string; size?: number }) {
  // a project is a square tile, an agent a round face: the two never read as the same thing
  const hue = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
  return (
    <View accessibilityLabel={name} style={{ width: size, height: size, borderRadius: Math.round(size * 0.28), backgroundColor: `hsl(${hue} 45% 42%)`, alignItems: 'center', justifyContent: 'center', boxShadow: 'inset 0px 1px 1.5px rgba(255,255,255,0.3), inset 0px -1.5px 2px rgba(0,0,0,0.3)' } as object}>
      <Icon name={'folder-solid' as never} size={Math.round(size * 0.5)} color="#ffffffdd" />
    </View>
  );
}
/** home (green), visiting (gold), on its way (gold clock). */
function Tag({ project, agent }: { project: string; agent: string }) {
  const w = useWorld();
  const wait = waits(w, project, agent);
  const home = agentOf(agent).home === project;
  const tone = wait || !home ? 'bg-warning/15' : 'bg-success/15';
  return (
    <View className={cn('ml-1.5 flex-row items-center gap-1 rounded-full px-1.5 py-px', tone)}>
      {wait ? <Icon name={'clock-solid' as never} size={10} tone="warning" /> : null}
      <Text variant="micro" weight="semibold" tone={wait || !home ? 'warning' : 'success'}>
        {wait ? agentOf(agent).device : home ? 'home' : 'visiting'}
      </Text>
    </View>
  );
}
function Name({ project, agent }: { project: string; agent: string }) {
  return (
    <View className="min-w-0 flex-row items-center">
      <Text variant="body" numberOfLines={1} className="shrink">
        @{agent}
      </Text>
      <Tag project={project} agent={agent} />
    </View>
  );
}
const detailOf = (project: string, agent: string) => {
  const a = agentOf(agent);
  return [a.device, awake(agent) ? 'online' : 'asleep', a.home !== project ? `from ${a.home}` : null].filter(Boolean).join(' · ');
};

/** Out, with the toast's Undo; no question asked, except for its home. */
function useOut(project: string) {
  const { toast } = useToast();
  return (names: string[], words?: string) => {
    const undo = takeOut(project, names);
    toast({ title: words ?? (names.length === 1 ? `@${names[0]} is out of ${project}` : `${names.length} agents out of ${project}`), action: { label: 'Undo', onPress: undo } });
  };
}
function useIn() {
  const { toast } = useToast();
  return async (project: string, agent: string) => {
    const st = await bringIn(project, agent);
    if (st === 'waits') toast({ title: `@${agent} joins ${project} when the ${agentOf(agent).device} wakes` });
  };
}

/** Bring one of your agents in: the ones not here, each with where it lives. */
function AgentPicker({ project, open, onClose, onPick }: P & { open: boolean; onClose: () => void; onPick?: (a: string) => void }) {
  const w = useWorld();
  const bring = useIn();
  const others = AGENTS.filter((a) => !isIn(w, project, a.name) && !waits(w, project, a.name));
  return (
    <Dialog open={open} onClose={onClose} title={`Bring an agent into ${project}`} width={420}>
      <View className="gap-0.5">
        <SettingLine mark={<View className="h-7 w-7 items-center justify-center rounded-full bg-primary/20"><Icon name={'plus-solid' as never} size={13} tone="primary-text" /></View>} title="New agent" detail={`made for ${project}`} onPress={onClose} />
        {others.map((a) => (
          <SettingLine key={a.name} testID={`pick-${a.name}`} mark={<Face name={a.name} />} title={`@${a.name}`} detail={`${a.home} · ${a.device}${awake(a.name) ? '' : ' · asleep'}`} onPress={() => { onClose(); onPick ? onPick(a.name) : void bring(project, a.name); }} trailing={<Icon name={'plus-solid' as never} size={13} tone="subtle" />} />
        ))}
      </View>
    </Dialog>
  );
}

// ── 1 · Swipe ───────────────────────────────────────────────────────────────────────────────────────────────────

/** The agent's page: the projects it is in, each with Out, then Add to a project. */
function AgentPage({ agent, open, onClose }: { agent: string | null; open: boolean; onClose: () => void }) {
  const w = useWorld();
  const bring = useIn();
  const [adding, setAdding] = useState(false);
  const { toast } = useToast();
  if (!agent) return null;
  const a = agentOf(agent);
  const ins = projectsOf(w, agent);
  return (
    <Dialog open={open} onClose={() => { setAdding(false); onClose(); }} width={420}>
      <View className="items-center gap-1 pb-2">
        <Face name={agent} size={56} />
        <Text variant="title" weight="semibold">@{agent}</Text>
        <Text variant="caption" tone="subtle">{a.device} · {awake(agent) ? 'online' : 'asleep'}</Text>
      </View>
      <LineHeader label="In" count={ins.length} />
      {ins.map((p) => (
        <SettingLine
          key={p}
          testID={`page-${p}`}
          mark={<ProjectMark name={p} />}
          title={<Name project={p} agent={agent} />}
          trailing={p === a.home ? null : <Button label="Out" size="sm" variant="secondary" icon={'sign-out-solid' as never} onPress={() => { const undo = takeOut(p, [agent]); toast({ title: `@${agent} is out of ${p}`, action: { label: 'Undo', onPress: undo } }); }} />}
        />
      ))}
      <AddLine label="Add to a project" onPress={() => setAdding((x) => !x)} testID="page-add" />
      {adding
        ? PROJECTS.filter((p) => !ins.includes(p)).map((p) => <SettingLine key={p} testID={`page-in-${p}`} mark={<ProjectMark name={p} />} title={p} onPress={() => { setAdding(false); void bring(p, agent); }} trailing={<Icon name={'plus-solid' as never} size={13} tone="subtle" />} />)
        : null}
    </Dialog>
  );
}

export function SwipeOption({ project }: P) {
  const w = useWorld();
  const out = useOut(project);
  const [page, setPage] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [select, setSelect] = useState<string[] | null>(null);
  const names = listed(w, project);
  const guests = visitors(w, project);
  return (
    <>
      <LineHeader label="Agents" trailing={guests.length > 1 ? <Button label={select ? 'Done' : 'Select'} size="sm" variant="ghost" onPress={() => setSelect(select ? null : [])} testID="swipe-select" /> : null} />
      {names.map((n) => {
        const home = agentOf(n).home === project;
        const picked = select?.includes(n);
        const row = (
          <SettingLine
            testID={`row-${n}`}
            onPress={select ? (home ? undefined : () => setSelect((s) => (s!.includes(n) ? s!.filter((x) => x !== n) : [...s!, n]))) : () => setPage(n)}
            mark={select ? <View className={cn('h-5 w-5 items-center justify-center rounded-md border', picked ? 'border-primary bg-primary' : 'border-overlay/30', home && 'opacity-30')}>{picked ? <Icon name={'check-solid' as never} size={11} tone="primary-foreground" /> : null}</View> : <Face name={n} dim={waits(w, project, n)} />}
            title={<Name project={project} agent={n} />}
            detail={detailOf(project, n)}
            trailing={select ? null : <MenuButton icon="more" size="xs" variant="ghost" align="right" width={210} accessibilityLabel={`More about @${n}`} items={[{ key: 'p', label: 'Its projects', icon: 'list-solid' as never, onSelect: () => setPage(n) }, ...(home ? [] : [{ key: 'o', label: 'Send back', icon: 'sign-out-solid' as never, danger: true, onSelect: () => out([n]) }])]} />}
          />
        );
        return home || select ? <View key={n}>{row}</View> : (
          <SwipeRow key={n} actions={[{ key: 'p', label: 'Projects', icon: 'list-solid' as never, onPress: () => setPage(n) }, { key: 'o', label: 'Send back', icon: 'sign-out-solid' as never, tone: 'danger', onPress: () => out([n]) }]} actionWidth={76}>
            {row}
          </SwipeRow>
        );
      })}
      {select ? <Button label={`Take out ${select.length}`} variant="danger" size="sm" icon={'sign-out-solid' as never} disabled={!select.length} onPress={() => { out(select); setSelect(null); }} testID="swipe-take-out" className="mt-1.5" /> : <AddLine label="Add agent" onPress={() => setPicking(true)} testID="add-agent" />}
      <AgentPicker project={project} open={picking} onClose={() => setPicking(false)} />
      <AgentPage agent={page} open={!!page} onClose={() => setPage(null)} />
    </>
  );
}

// ── 2 · Switches ────────────────────────────────────────────────────────────────────────────────────────────────

function SwitchSheet({ agent, onClose }: { agent: string | null; onClose: () => void }) {
  const w = useWorld();
  const bring = useIn();
  const { toast } = useToast();
  const [homeAsk, setHomeAsk] = useState(false);
  if (!agent) return null;
  const a = agentOf(agent);
  const flip = (p: string, on: boolean) => {
    if (on) return void bring(p, agent);
    if (p === a.home) return setHomeAsk(true);
    const undo = takeOut(p, [agent]);
    toast({ title: `@${agent} is out of ${p}`, action: { label: 'Undo', onPress: undo } });
  };
  return (
    <Dialog open onClose={() => { setHomeAsk(false); onClose(); }} width={420}>
      <View className="flex-row items-center gap-2.5 pb-2">
        <Face name={agent} size={40} />
        <View>
          <Text variant="title" weight="semibold">@{agent}</Text>
          <Text variant="caption" tone="subtle">{a.device} · {awake(agent) ? 'online' : 'asleep'}</Text>
        </View>
      </View>
      {PROJECTS.map((p) => {
        const wait = waits(w, p, agent);
        return (
          <SettingLine
            key={p}
            testID={`switch-${p}`}
            mark={<ProjectMark name={p} />}
            title={<View className="flex-row items-center"><Text variant="body">{p}</Text>{p === a.home ? <Tag project={p} agent={agent} /> : wait ? <Tag project={p} agent={agent} /> : null}</View>}
            trailing={wait ? <Icon name={'clock-solid' as never} size={18} tone="warning" /> : <Toggle value={isIn(w, p, agent)} onValueChange={(v) => flip(p, v)} accessibilityLabel={`@${agent} in ${p}`} />}
          />
        );
      })}
      {homeAsk ? (
        <View className="mt-2 flex-row items-center gap-2 rounded-card bg-danger/10 p-2.5">
          <Icon name={'house-solid' as never} size={16} tone="danger" />
          <Text variant="caption" className="flex-1">Out of its home: in no project.</Text>
          <Button label="Out" size="sm" variant="danger" onPress={() => { setHomeAsk(false); const undo = takeOut(a.home, [agent]); toast({ title: `@${agent} is in no project`, action: { label: 'Undo', onPress: undo } }); }} />
        </View>
      ) : null}
    </Dialog>
  );
}

export function SwitchesOption({ project }: P) {
  const w = useWorld();
  const out = useOut(project);
  const [sheet, setSheet] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const guests = visitors(w, project);
  return (
    <>
      <LineHeader label="Agents" />
      {listed(w, project).map((n) => (
        <SettingLine key={n} testID={`row-${n}`} onPress={() => setSheet(n)} mark={<Face name={n} dim={waits(w, project, n)} />} title={<Name project={project} agent={n} />} detail={detailOf(project, n)} />
      ))}
      {guests.length > 1 ? <Button label={`Only its own agent · ${guests.length} out`} icon={'house-solid' as never} size="sm" variant="secondary" onPress={() => out(guests, `${guests.length} visitors out of ${project}`)} testID="only-own" className="my-1.5" /> : null}
      <AddLine label="Add agent" onPress={() => setPicking(true)} testID="add-agent" />
      <AgentPicker project={project} open={picking} onClose={() => setPicking(false)} />
      <SwitchSheet agent={sheet} onClose={() => setSheet(null)} />
    </>
  );
}

// ── 3 · Board ───────────────────────────────────────────────────────────────────────────────────────────────────

/** A face you can drag (new piece: DragFace). A tap selects it; the next tap on a card moves it. */
function DragFace({ agent, from, selected, onTap, onDrop, onMove, onLift, onTapDone }: { agent: string; from: string | null; selected: boolean; onTap: () => void; onDrop: (x: number, y: number) => void; onMove: (x: number, y: number) => void; onLift?: () => void; onTapDone?: () => void }) {
  const pos = useRef(new Animated.ValueXY()).current;
  const [lifted, setLifted] = useState(false);
  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) + Math.abs(g.dy) > 6,
        onPanResponderGrant: () => { setLifted(false); onLift?.(); },
        // a face inside the scrolling list keeps the finger: the list does not take it as a scroll
        onPanResponderTerminate: () => { setLifted(false); pos.setValue({ x: 0, y: 0 }); onDrop(-1, -1); },
        onPanResponderMove: (e, g) => {
          if (Math.abs(g.dx) + Math.abs(g.dy) > 6) setLifted(true);
          pos.setValue({ x: g.dx, y: g.dy });
          onMove(g.moveX, g.moveY);
        },
        onPanResponderRelease: (e, g) => {
          const moved = Math.abs(g.dx) + Math.abs(g.dy) > 6;
          Animated.spring(pos, { toValue: { x: 0, y: 0 }, useNativeDriver: false, speed: 30 }).start();
          setLifted(false);
          if (moved) onDrop(g.moveX, g.moveY);
          else { onTapDone?.(); onTap(); }
        },
      }),
    [onTap, onDrop, onMove, onLift, onTapDone],
  );
  return (
    <Animated.View {...pan.panHandlers} testID={`face-${from ?? 'tray'}-${agent}`} style={{ transform: [...pos.getTranslateTransform(), { scale: lifted ? 1.18 : 1 }], zIndex: lifted ? 50 : 1 }} className={cn('items-center gap-0.5 rounded-full', web && 'cursor-grab')}>
      <View className={cn('rounded-full', selected && 'border-2 border-primary')}>
        <Face name={agent} size={from ? 30 : 36} />
      </View>
      {from ? null : <Text variant="micro" tone="subtle" numberOfLines={1} style={{ maxWidth: 56 }}>@{agent.split('-')[0]}</Text>}
    </Animated.View>
  );
}

function Board({ onClose }: { onClose: () => void }) {
  const w = useWorld();
  const bring = useIn();
  const { toast } = useToast();
  const boxes = useRef<Record<string, any>>({}); // eslint-disable-line @typescript-eslint/no-explicit-any
  const rects = useRef<Record<string, LayoutRectangle>>({});
  const [hot, setHot] = useState<string | null>(null);
  const [sel, setSel] = useState<{ a: string; from: string | null } | null>(null);
  const [dragging, setDragging] = useState(false);
  // a finger on a face: the list stands still, so the drag is never taken for a scroll
  const [touching, setTouching] = useState(false);
  const measure = () => {
    for (const [k, v] of Object.entries(boxes.current)) v?.measureInWindow((x: number, y: number, width: number, height: number) => (rects.current[k] = { x, y, width, height }));
  };
  const at = (x: number, y: number) => Object.entries(rects.current).find(([, r]) => x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height)?.[0] ?? null;
  const move = (a: string, from: string | null, to: string | null) => {
    if (!to || to === from) return;
    if (to === 'OUT') {
      if (!from) return;
      const undo = takeOut(from, [a]);
      toast({ title: `@${a} is out of ${from}`, action: { label: 'Undo', onPress: undo } });
    } else void bring(to, a);
  };
  const face = (a: string, from: string | null) => (
    <DragFace
      key={`${from}-${a}`}
      agent={a}
      from={from}
      selected={sel?.a === a && sel.from === from}
      onTap={() => setSel(sel?.a === a && sel.from === from ? null : { a, from })}
      onLift={() => { setTouching(true); measure(); }}
      onMove={(x, y) => { if (!dragging) { setDragging(true); measure(); } const h = at(x, y); if (h !== hot) setHot(h); }}
      onDrop={(x, y) => { setDragging(false); setTouching(false); setHot(null); move(a, from, at(x, y)); }}
      onTapDone={() => setTouching(false)}
    />
  );
  return (
    <Dialog open onClose={onClose} title="All your agents" width={520}>
      <View onLayout={measure}>
        <View testID="board-out" ref={(r: unknown) => { boxes.current.OUT = r; }} style={{ opacity: dragging ? 1 : 0 }} pointerEvents="none" className={cn('mb-2 flex-row items-center justify-center gap-2 rounded-card border border-dashed border-danger/60 p-3', hot === 'OUT' && 'bg-danger/15')}>
          <Icon name={'sign-out-solid' as never} size={14} tone="danger" />
          <Text variant="caption" weight="semibold" tone="danger">Out</Text>
        </View>
        <ScrollView style={{ maxHeight: 380 }} scrollEnabled={!touching} onScroll={measure} scrollEventThrottle={50}>
          <View className="gap-2">
            {PROJECTS.map((p) => {
              const L = listed(w, p);
              return (
                <Pressable
                  key={p}
                  testID={`card-${p}`}
                  ref={(r: unknown) => { boxes.current[p] = r; }}
                  onPress={() => { if (sel) { move(sel.a, sel.from, sel.from === p ? 'OUT' : p); setSel(null); } }}
                  className={cn('rounded-card border border-overlay/10 bg-overlay/[0.04] p-2.5', hot === p && 'border-primary bg-primary/10')}
                >
                  <View className="flex-row items-center gap-2">
                    <ProjectMark name={p} size={20} />
                    <Text variant="caption" weight="semibold" className="flex-1">{p}</Text>
                    <Text variant="micro" tone="subtle">{L.length}</Text>
                  </View>
                  <View className="mt-1.5 min-h-[32px] flex-row flex-wrap gap-1.5">
                    {L.map((a) => (
                      <View key={a} className="items-center">
                        {face(a, p)}
                        {waits(w, p, a) ? <Icon name={'clock-solid' as never} size={10} tone="warning" /> : agentOf(a).home !== p ? <View className="mt-0.5 h-1 w-4 rounded-full bg-warning" /> : null}
                      </View>
                    ))}
                  </View>
                </Pressable>
              );
            })}
          </View>
        </ScrollView>
        <View className="mt-2 rounded-card bg-overlay/[0.06] p-2">
          <View className="flex-row gap-2.5">{AGENTS.map((a) => face(a.name, null))}</View>
        </View>
      </View>
    </Dialog>
  );
}

export function BoardOption({ project }: P) {
  const w = useWorld();
  const [board, setBoard] = useState(false);
  return (
    <>
      <LineHeader label="Agents" trailing={<IconButton icon={'grid-solid' as never} size="xs" tooltip="All your agents" accessibilityLabel="All your agents" onPress={() => setBoard(true)} testID="open-board" />} />
      <Pressable onPress={() => setBoard(true)} className="flex-row flex-wrap gap-2 py-1.5" testID="board-strip">
        {listed(w, project).map((a) => (
          <View key={a} className="items-center gap-0.5">
            <Face name={a} size={34} dim={waits(w, project, a)} />
            <View className={cn('h-1 w-5 rounded-full', waits(w, project, a) || agentOf(a).home !== project ? 'bg-warning' : 'bg-success')} />
          </View>
        ))}
        <View className="h-[34px] w-[34px] items-center justify-center rounded-full border border-dashed border-overlay/30"><Icon name={'plus-solid' as never} size={13} tone="subtle" /></View>
      </Pressable>
      {board ? <Board onClose={() => setBoard(false)} /> : null}
    </>
  );
}

// ── 4 · Party ───────────────────────────────────────────────────────────────────────────────────────────────────

/** One party member (new piece: PartySlot): a ribbon, a face, where it is from. */
function PartySlot({ project, agent, onPress, leaving }: P & { agent: string; onPress: () => void; leaving: boolean }) {
  const w = useWorld();
  const fly = useRef(new Animated.Value(0)).current;
  React.useEffect(() => { if (leaving) Animated.timing(fly, { toValue: 1, duration: 520, useNativeDriver: false }).start(); }, [leaving]);
  const home = agentOf(agent).home === project;
  const wait = waits(w, project, agent);
  return (
    <Animated.View style={{ flexBasis: '31%', flexGrow: 1, opacity: fly.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }), transform: [{ translateY: fly.interpolate({ inputRange: [0, 1], outputRange: [0, -120] }) }, { scale: fly.interpolate({ inputRange: [0, 1], outputRange: [1, 0.4] }) }] }}>
      <Pressable onPress={onPress} testID={`slot-${agent}`} className="items-center gap-1 rounded-card border border-overlay/10 bg-overlay/[0.05] px-1 pb-2 pt-3">
        <View className={cn('absolute -top-2 rounded-full px-1.5', home ? 'bg-success' : 'bg-warning')}>
          <Text variant="micro" weight="semibold" style={{ color: home ? '#06281a' : '#3a2604', fontSize: 9 }}>{home ? 'HOME' : wait ? 'ON ITS WAY' : 'VISITING'}</Text>
        </View>
        <Face name={agent} size={38} dim={wait} />
        <Text variant="micro" weight="semibold" numberOfLines={1}>@{agent.split('-')[0]}</Text>
        <Text variant="micro" tone="subtle" numberOfLines={1}>{wait ? `${agentOf(agent).device} asleep` : home ? 'lives here' : agentOf(agent).home}</Text>
      </Pressable>
    </Animated.View>
  );
}

export function PartyOption({ project }: P) {
  const w = useWorld();
  const out = useOut(project);
  const bring = useIn();
  const [roster, setRoster] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<string | null>(null);
  const L = listed(w, project);
  const guests = visitors(w, project);
  const send = (a: string) => {
    setOpen(null);
    setLeaving(a);
    setTimeout(() => { setLeaving(null); out([a], `@${a} went home to ${agentOf(a).home}`); }, 540);
  };
  return (
    <>
      <LineHeader label="Party" />
      <View className="flex-row flex-wrap gap-2 pt-2">
        {L.map((a) => <PartySlot key={a} project={project} agent={a} leaving={leaving === a} onPress={() => setOpen(open === a ? null : a)} />)}
        <Pressable onPress={() => setRoster(true)} testID="summon" style={{ flexBasis: '31%', flexGrow: L.length % 3 === 2 ? 1 : 0 }} className="min-h-[92px] items-center justify-center gap-1 rounded-card border border-dashed border-overlay/25">
          <Icon name={'plus-solid' as never} size={16} tone="subtle" />
          <Text variant="micro" tone="subtle" weight="semibold">Summon</Text>
        </Pressable>
      </View>
      {open ? (
        <View className="mt-2 flex-row items-center gap-2.5 rounded-card bg-overlay/[0.06] p-2.5">
          <Face name={open} size={32} />
          <View className="flex-1"><Name project={project} agent={open} /></View>
          {agentOf(open).home === project ? null : <Button label="Thanks, send back" icon={'heart-solid' as never} size="sm" variant="primary" onPress={() => send(open)} testID="thanks" />}
        </View>
      ) : null}
      {guests.length > 1 ? <Button label={`Send all ${guests.length} visitors home`} icon={'house-solid' as never} size="sm" variant="secondary" onPress={() => out(guests, `${guests.length} visitors went home`)} testID="all-home" className="mt-2" /> : null}
      <Dialog open={roster} onClose={() => setRoster(false)} title="Summon" width={440}>
        <View className="flex-row flex-wrap gap-2">
          {AGENTS.filter((a) => !L.includes(a.name)).map((a) => (
            <Pressable key={a.name} testID={`summon-${a.name}`} onPress={() => { setRoster(false); void bring(project, a.name); }} style={{ flexBasis: '47%', flexGrow: 1 }} className="flex-row items-center gap-2 rounded-card border border-overlay/10 bg-overlay/[0.05] p-2.5">
              <Face name={a.name} size={34} />
              <View className="min-w-0 flex-1">
                <Text variant="caption" weight="semibold" numberOfLines={1}>@{a.name}</Text>
                <Text variant="micro" tone="subtle" numberOfLines={1}>{a.home}</Text>
                <Text variant="micro" tone={awake(a.name) ? 'success' : 'warning'}>{awake(a.name) ? 'ready' : `${a.device} asleep`}</Text>
              </View>
            </Pressable>
          ))}
          <View style={{ flexBasis: '47%', flexGrow: 1 }} className="flex-row items-center gap-2 rounded-card border border-dashed border-overlay/25 p-2.5">
            <View className="h-[34px] w-[34px] items-center justify-center rounded-full bg-primary/20"><Icon name={'plus-solid' as never} size={14} tone="primary-text" /></View>
            <Text variant="caption" weight="semibold">New</Text>
          </View>
        </View>
      </Dialog>
    </>
  );
}

// ── 5 · Web ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** Agents and projects, a line for each "is in" (new piece: LinkWeb). */
function LinkWeb({ focus }: { focus: string }) {
  const w = useWorld();
  const bring = useIn();
  const { toast } = useToast();
  const [sel, setSel] = useState<string | null>(focus ? `p:${focus}` : null);
  const W = 300;
  const H = 360;
  const y = (i: number) => 30 + i * ((H - 60) / 4);
  const ax = 46;
  const px = W - 46;
  const [sk, sv] = (sel ?? ':').split(':');
  const lit = (a: string, p: string) => !sel || (sk === 'a' ? sv === a : sv === p);
  const tap = (key: string) => {
    if (!sel || sel === key) return setSel(sel === key ? null : key);
    const [k1, v1] = sel.split(':');
    const [k2, v2] = key.split(':');
    if (k1 === k2) return setSel(key);
    const a = k1 === 'a' ? v1 : v2;
    const p = k1 === 'p' ? v1 : v2;
    if (waits(w, p, a)) return;
    if (isIn(w, p, a)) {
      if (agentOf(a).home === p) return toast({ title: `@${a} lives in ${p}: take it out from its page`, tone: 'warning' });
      const undo = takeOut(p, [a]);
      toast({ title: `@${a} is out of ${p}`, action: { label: 'Undo', onPress: undo } });
    } else void bring(p, a);
  };
  return (
    <View style={{ width: W, height: H, alignSelf: 'center' }}>
      <Svg width={W} height={H} style={{ position: 'absolute' }}>
        {PROJECTS.flatMap((p, pi) =>
          AGENTS.map((ag, ai) => {
            const on = isIn(w, p, ag.name);
            const wait = waits(w, p, ag.name);
            if (!on && !wait) return null;
            const home = ag.home === p;
            return <Line key={`${p}-${ag.name}`} x1={ax} y1={y(ai)} x2={px} y2={y(pi)} stroke={home ? '#3ecf8e' : '#e5a23a'} strokeWidth={lit(ag.name, p) ? (home ? 3 : 2.2) : 1} strokeOpacity={lit(ag.name, p) ? 1 : 0.15} strokeDasharray={wait ? '5 5' : undefined} />;
          }),
        )}
      </Svg>
      {AGENTS.map((a, i) => (
        <Pressable key={a.name} testID={`web-a-${a.name}`} onPress={() => tap(`a:${a.name}`)} style={{ position: 'absolute', left: ax - 30, top: y(i) - 18, width: 60 }} className="items-center">
          <View className={cn('rounded-full', sel === `a:${a.name}` && 'border-2 border-primary')}><Face name={a.name} size={32} /></View>
          <Text variant="micro" weight="semibold" numberOfLines={1}>@{a.name.split('-')[0]}</Text>
        </Pressable>
      ))}
      {PROJECTS.map((p, i) => (
        <Pressable key={p} testID={`web-p-${p}`} onPress={() => tap(`p:${p}`)} style={{ position: 'absolute', left: px - 36, top: y(i) - 16, width: 72 }} className="items-center">
          <View className={cn('rounded-lg', sel === `p:${p}` && 'border-2 border-primary')}><ProjectMark name={p} size={30} /></View>
          <Text variant="micro" weight="semibold" numberOfLines={1}>{p}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function WebOption({ project }: P) {
  const w = useWorld();
  const [web_, setWeb] = useState(false);
  return (
    <>
      <LineHeader label="Agents" trailing={<IconButton icon="share" size="xs" tooltip="All your agents" accessibilityLabel="All your agents" onPress={() => setWeb(true)} testID="open-web" />} />
      {listed(w, project).map((n) => (
        <SettingLine key={n} testID={`row-${n}`} onPress={() => setWeb(true)} mark={<Face name={n} dim={waits(w, project, n)} />} title={<Name project={project} agent={n} />} detail={detailOf(project, n)} />
      ))}
      <AddLine label="Add agent" onPress={() => setWeb(true)} testID="add-agent" />
      <Dialog open={web_} onClose={() => setWeb(false)} title="Agents and projects" width={400}>
        <LinkWeb focus={project} />
        <View className="flex-row justify-center gap-3 pt-1">
          <Text variant="micro" weight="semibold" tone="success">━ home</Text>
          <Text variant="micro" weight="semibold" tone="warning">━ visiting</Text>
          <Text variant="micro" weight="semibold" tone="warning">┅ on its way</Text>
        </View>
      </Dialog>
    </>
  );
}

export const AGENT_OPTIONS: Record<number, (p: P) => React.ReactElement> = { 1: SwipeOption, 2: SwitchesOption, 3: BoardOption, 4: PartyOption, 5: WebOption };
