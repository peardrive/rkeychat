/**
 * The agents proposal (docs/PROPOSALS.md; registry id 'agents'), round 3 (Guy, 2026-12-15): all just agents, with a
 * home project or none, some visiting; "Bye" sends a visitor back (nothing is deleted); teams of agents with a prompt,
 * brought in and dismissed together, opened like a project in the list. Option 1 is the base; 11 One list, 12 Huddle,
 * 13 Tree, 14 Call in, 15 Homes. The swipe holds only what removes; the options pad holds the rest; every sheet
 * closes with its X or a tap outside.
 */
import React, { useState } from 'react';
import { Pressable, ScrollView, View, type GestureResponderEvent } from 'react-native';
import { Avatar, Button, Chip, Dialog, Icon, Menu, OptionsPad, SidebarGroupRow, StatusDot, SwipeRow, Text, TextField, cn, useToast, type MenuItem } from '../../kit';
import { AddLine, LineHeader, SettingLine } from '../../components/SettingLines';
import {
  AGENTS, ORG_OF, PROJECTS, TEAMS, agentOf, awake, bringIn, bringTeam, dismissTeam, everyone, homeProject, homeWord, livesIn, makeAgent, makeTeam,
  projectsOf, solo, takeOut, teamHere, teamOf, teamsIn, useWorld, visitorsHere, waits, type Home,
} from './world';

type P = { project: string };
const I = (n: string) => n as never;

// ── the pieces ──────────────────────────────────────────────────────────────────────────────────────────────────

/** An agent: a round face with its dot (green awake, grey asleep). */
function Face({ name, size = 28, dim, ring }: { name: string; size?: number; dim?: boolean; ring?: boolean }) {
  return (
    <View style={{ width: size, height: size, opacity: dim ? 0.55 : 1 }} className={cn('rounded-full', ring && 'border-2 border-pane')}>
      <Avatar seed={`agent:${name}`} size={ring ? size - 4 : size} label={name.replace(/-/g, ' ')} accessibilityLabel={`@${name}`} />
      {ring ? null : (
        <View className="absolute -bottom-0.5 -right-0.5">
          <StatusDot tone={awake(name) ? 'success' : 'neutral'} size={size > 34 ? 10 : 8} accessibilityLabel={awake(name) ? 'online' : 'asleep'} />
        </View>
      )}
    </View>
  );
}
/** A team (new piece: GroupBubble): its agents' faces in one round bubble, as iOS Messages draws a group. */
function GroupBubble({ team, size = 30, members }: { team: string; size?: number; members?: string[] }) {
  const m = (members ?? teamOf(team).members).slice(0, 4);
  const f = Math.round(size * (m.length > 2 ? 0.52 : 0.62));
  const spots: [number, number][] = m.length === 1 ? [[0.5, 0.5]] : m.length === 2 ? [[0.36, 0.36], [0.64, 0.64]] : m.length === 3 ? [[0.5, 0.3], [0.3, 0.68], [0.7, 0.68]] : [[0.3, 0.3], [0.7, 0.3], [0.3, 0.7], [0.7, 0.7]];
  return (
    <View accessibilityLabel={team} style={{ width: size, height: size }} className="rounded-full bg-overlay/[0.10]">
      {m.map((a, i) => (
        <View key={a} style={{ position: 'absolute', left: spots[i][0] * size - f / 2, top: spots[i][1] * size - f / 2 }}>
          <Avatar seed={`agent:${a}`} size={f} label={a.replace(/-/g, ' ')} />
        </View>
      ))}
    </View>
  );
}
/** A project: a square tile. An organization: a round letter. No home: a dashed circle. */
function HomeMark({ home, size = 16 }: { home: Home; size?: number }) {
  if (!home) return <View style={{ width: size, height: size }} className="rounded-full border border-dashed border-overlay/40" />;
  const name = 'project' in home ? home.project : home.org;
  const hue = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
  const square = 'project' in home;
  return (
    <View accessibilityLabel={name} style={{ width: size, height: size, borderRadius: square ? Math.round(size * 0.28) : size, backgroundColor: `hsl(${hue} 45% 42%)`, alignItems: 'center', justifyContent: 'center' }}>
      {square ? <Icon name={I('folder-solid')} size={Math.round(size * 0.55)} color="#ffffffdd" /> : <Text variant="micro" weight="bold" style={{ color: '#fff', fontSize: Math.round(size * 0.55) }}>{name[0]}</Text>}
    </View>
  );
}
/** "visiting · from <its home>", small and gold. */
function Visiting({ agent }: { agent: string }) {
  const h = agentOf(agent).home;
  return (
    <View className="ml-1.5 flex-row items-center gap-1 rounded-full bg-warning/15 py-px pl-1 pr-1.5">
      <HomeMark home={h} size={10} />
      <Text variant="micro" weight="semibold" tone="warning">visiting</Text>
    </View>
  );
}
function Waiting({ agent }: { agent: string }) {
  return (
    <View className="ml-1.5 flex-row items-center gap-1 rounded-full bg-warning/15 px-1.5 py-px">
      <Icon name={I('clock-solid')} size={9} tone="warning" />
      <Text variant="micro" weight="semibold" tone="warning">{agentOf(agent).device}</Text>
    </View>
  );
}
/** The small embossed "Bye": a visitor goes back where it was. */
function Bye({ onPress, label = 'Bye', testID }: { onPress: () => void; label?: string; testID?: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} testID={testID} className="flex-row items-center gap-1 rounded-full bg-overlay/[0.08] px-2.5 py-1" style={{ boxShadow: 'inset 0px 1px 1.5px rgba(255,255,255,0.1), inset 0px -1px 1.5px rgba(0,0,0,0.22), 0px 1px 2px rgba(0,0,0,0.2)' } as object}>
      <Text variant="micro" weight="semibold">{label}</Text>
      <Text variant="micro">👋</Text>
    </Pressable>
  );
}
/** The options pad and its menu: everything that is not removing. */
function Options({ items, label }: { items: MenuItem[]; label: string }) {
  const [at, setAt] = useState<{ x: number; y: number } | undefined>();
  const open = (e: GestureResponderEvent) => {
    const el = (e as unknown as { currentTarget?: Element }).currentTarget;
    const r = el?.getBoundingClientRect?.();
    setAt(r ? { x: r.right, y: r.bottom + 4 } : { x: 0, y: 0 });
  };
  return (
    <>
      <OptionsPad accessibilityLabel={label} onPress={open} testID={`options-${label}`} />
      <Menu open={!!at} onClose={() => setAt(undefined)} items={items} align="right" anchor={at} width={220} />
    </>
  );
}
const status = (a: string) => `${agentOf(a).device} · ${awake(a) ? 'online' : 'asleep'}`;

function useActions(project: string) {
  const { toast } = useToast();
  return {
    out: (names: string[], words?: string) => {
      const undo = takeOut(project, names);
      toast({ title: words ?? (names.length === 1 ? `@${names[0]} left ${project}` : `${names.length} agents left ${project}`), action: { label: 'Undo', onPress: undo } });
    },
    bye: (a: string) => {
      const undo = takeOut(project, [a]);
      const h = agentOf(a).home;
      toast({ title: `@${a} went back${h ? ` to ${homeWord(h)}` : ''}`, action: { label: 'Undo', onPress: undo } });
    },
    in: async (a: string, p = project) => {
      const st = await bringIn(p, a);
      if (st === 'waits') toast({ title: `@${a} joins ${p} when the ${agentOf(a).device} wakes` });
    },
    team: async (t: string, p = project) => {
      await bringTeam(p, t);
      toast({ title: `${t} is in ${p}` });
    },
    dismiss: (t: string, words?: string) => {
      const undo = dismissTeam(project, t);
      toast({ title: words ?? `${t} dismissed`, action: { label: 'Undo', onPress: undo } });
    },
  };
}

// ── pages and sheets (each closes with its X or a tap outside) ──────────────────────────────────────────────────

function AgentPage({ agent, onClose }: { agent: string | null; onClose: () => void }) {
  const w = useWorld();
  const [adding, setAdding] = useState(false);
  const { toast } = useToast();
  if (!agent) return null;
  const a = agentOf(agent);
  const ins = projectsOf(w, agent);
  return (
    <Dialog open onClose={() => { setAdding(false); onClose(); }} width={420} testID="agent-page">
      <View className="items-center gap-1 pb-2">
        <Face name={agent} size={56} />
        <Text variant="title" weight="semibold">@{agent}</Text>
        <View className="flex-row items-center gap-1.5"><HomeMark home={a.home} size={14} /><Text variant="caption" tone="subtle">{a.home ? `home: ${homeWord(a.home)}` : 'no home'} · {status(agent)}</Text></View>
      </View>
      <LineHeader label="In" count={ins.length || undefined} />
      {ins.length ? null : <SettingLine faint mark={<HomeMark home={null} size={24} />} title="Nowhere right now" />}
      {ins.map((p) => (
        <SettingLine
          key={p}
          testID={`page-${p}`}
          mark={<HomeMark home={{ project: p }} size={24} />}
          title={<View className="flex-row items-center"><Text variant="body">{p}</Text>{livesIn(agent, p) ? null : <Visiting agent={agent} />}</View>}
          trailing={<Bye label={livesIn(agent, p) ? 'Out' : 'Bye'} testID={`page-out-${p}`} onPress={() => { const undo = takeOut(p, [agent]); toast({ title: `@${agent} left ${p}`, action: { label: 'Undo', onPress: undo } }); }} />}
        />
      ))}
      <AddLine label="Add to a project" onPress={() => setAdding((x) => !x)} testID="page-add" />
      {adding ? PROJECTS.filter((p) => !ins.includes(p)).map((p) => <SettingLine key={p} testID={`page-in-${p}`} mark={<HomeMark home={{ project: p }} size={24} />} title={p} onPress={() => { setAdding(false); void bringIn(p, agent); }} />) : null}
    </Dialog>
  );
}

function TeamPage({ team, project, onClose }: P & { team: string | null; onClose: () => void }) {
  const w = useWorld();
  const act = useActions(project);
  const { toast } = useToast();
  if (!team) return null;
  const t = teamOf(team);
  const ins = PROJECTS.filter((p) => teamsIn(w, p).includes(team));
  return (
    <Dialog open onClose={onClose} width={420} testID="team-page">
      <View className="items-center gap-1 pb-2">
        <GroupBubble team={team} size={60} />
        <Text variant="title" weight="semibold">{team}</Text>
        <View className="flex-row items-center gap-1.5"><HomeMark home={t.home} size={14} /><Text variant="caption" tone="subtle">{t.home ? `home: ${homeWord(t.home)}` : 'no home'}</Text></View>
      </View>
      <View className="rounded-card bg-overlay/[0.05] p-2.5"><Text variant="caption">{t.prompt}</Text></View>
      <LineHeader label="Agents" count={t.members.length} />
      {t.members.map((a) => <SettingLine key={a} mark={<Face name={a} />} title={`@${a}`} detail={agentOf(a).role || status(a)} />)}
      <LineHeader label="In" count={ins.length || undefined} />
      {ins.map((p) => <SettingLine key={p} mark={<HomeMark home={{ project: p }} size={24} />} title={p} trailing={<Bye label="Dismiss" testID={`team-dismiss-${p}`} onPress={() => { const undo = dismissTeam(p, team); toast({ title: `${team} left ${p}`, action: { label: 'Undo', onPress: undo } }); }} />} />)}
      {teamsIn(w, project).includes(team) ? null : <AddLine label={`Bring into ${project}`} onPress={() => { void act.team(team); onClose(); }} testID="team-bring" />}
    </Dialog>
  );
}

/** Add: an agent or a team; or make one. A new agent's home is chosen here, or left blank. */
function AddSheet({ project, open, onClose, start = 'agents', order }: P & { open: boolean; onClose: () => void; start?: 'agents' | 'teams'; order?: (h: Home) => number }) {
  const w = useWorld();
  const act = useActions(project);
  const [tab, setTab] = useState<'agents' | 'teams'>(start);
  const [newAgent, setNewAgent] = useState<{ name: string; home: Home } | null>(null);
  const [newTeam, setNewTeam] = useState<{ name: string; prompt: string; members: string[]; home: Home } | null>(null);
  const close = () => { setNewAgent(null); setNewTeam(null); onClose(); };
  const here = everyone(w, project);
  const rank = order ?? (() => 0);
  const agents = AGENTS.filter((a) => !here.includes(a.name)).sort((x, y) => rank(x.home) - rank(y.home));
  const teams = TEAMS.filter((t) => !teamsIn(w, project).includes(t.name)).sort((x, y) => rank(x.home) - rank(y.home));
  const homes: { key: string; home: Home }[] = [{ key: 'none', home: null }, { key: project, home: { project } }, ...PROJECTS.filter((p) => p !== project).map((p) => ({ key: p, home: { project: p } as Home })), ...['Anjou', 'Home'].map((o) => ({ key: `org:${o}`, home: { org: o } as Home }))];
  const homePick = (value: Home, set: (h: Home) => void, withOrgs: boolean) => (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
      {homes.filter((h) => withOrgs || !h.home || 'project' in h.home).map((h) => <Chip key={h.key} label={h.home ? homeWord(h.home) : 'No home'} selected={JSON.stringify(value) === JSON.stringify(h.home)} onPress={() => set(h.home)} />)}
    </ScrollView>
  );
  return (
    <Dialog open={open} onClose={close} title={`Add to ${project}`} width={440} testID="add-sheet">
      <View className="mb-2 flex-row gap-1.5">
        <Chip label="Agents" selected={tab === 'agents'} onPress={() => setTab('agents')} />
        <Chip label="Teams" selected={tab === 'teams'} onPress={() => setTab('teams')} />
      </View>
      {tab === 'agents' ? (
        <>
          {newAgent ? (
            <View className="mb-1 gap-2 rounded-card bg-overlay/[0.05] p-2.5">
              <TextField size="sm" value={newAgent.name} onChangeText={(name) => setNewAgent({ ...newAgent, name })} placeholder="Name" autoFocus testID="new-agent-name" />
              <Text variant="micro" tone="subtle" weight="semibold">HOME</Text>
              {homePick(newAgent.home, (home) => setNewAgent({ ...newAgent, home }), false)}
              <Button label="Make it" size="sm" variant="primary" disabled={!newAgent.name.trim()} testID="new-agent-make" onPress={() => { const n = makeAgent(newAgent); if (n && !(newAgent.home && 'project' in newAgent.home && newAgent.home.project === project)) void act.in(n); close(); }} />
            </View>
          ) : (
            <SettingLine mark={<View className="h-7 w-7 items-center justify-center rounded-full bg-primary/20"><Icon name={I('plus-solid')} size={13} tone="primary-text" /></View>} title="New agent" testID="new-agent" onPress={() => setNewAgent({ name: '', home: { project } })} />
          )}
          {agents.map((a) => <SettingLine key={a.name} testID={`pick-${a.name}`} mark={<Face name={a.name} />} title={`@${a.name}`} detail={status(a.name)} trailing={<HomeMark home={a.home} />} onPress={() => { close(); void act.in(a.name); }} />)}
        </>
      ) : (
        <>
          {newTeam ? (
            <View className="mb-1 gap-2 rounded-card bg-overlay/[0.05] p-2.5">
              <TextField size="sm" value={newTeam.name} onChangeText={(name) => setNewTeam({ ...newTeam, name })} placeholder="Team name" autoFocus testID="new-team-name" />
              <TextField size="sm" value={newTeam.prompt} onChangeText={(prompt) => setNewTeam({ ...newTeam, prompt })} placeholder="What the team is for: its prompt and context" multiline testID="new-team-prompt" />
              <View className="flex-row flex-wrap gap-1.5">
                {AGENTS.map((a) => <Chip key={a.name} label={`@${a.name}`} selected={newTeam.members.includes(a.name)} onPress={() => setNewTeam({ ...newTeam, members: newTeam.members.includes(a.name) ? newTeam.members.filter((x) => x !== a.name) : [...newTeam.members, a.name] })} />)}
              </View>
              <Text variant="micro" tone="subtle" weight="semibold">HOME</Text>
              {homePick(newTeam.home, (home) => setNewTeam({ ...newTeam, home }), true)}
              <Button label="Make the team and bring it in" size="sm" variant="primary" disabled={!newTeam.name.trim() || newTeam.members.length < 2} testID="new-team-make" onPress={() => { const n = makeTeam(newTeam); if (n) void act.team(n); close(); }} />
            </View>
          ) : (
            <SettingLine mark={<View className="h-7 w-7 items-center justify-center rounded-full bg-primary/20"><Icon name={I('plus-solid')} size={13} tone="primary-text" /></View>} title="New team" testID="new-team" onPress={() => setNewTeam({ name: '', prompt: '', members: [], home: null })} />
          )}
          {teams.map((t) => <SettingLine key={t.name} testID={`pick-team-${t.name}`} mark={<GroupBubble team={t.name} />} title={t.name} detail={`${t.members.length} agents · ${t.prompt}`} trailing={<HomeMark home={t.home} />} onPress={() => { close(); void act.team(t.name); }} />)}
        </>
      )}
    </Dialog>
  );
}

// ── rows ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** An agent here on its own. One that lives here: swipe for Out. A visitor: its tag and Bye. Options: its page. */
function AgentLine({ project, agent, onOpen, nested }: P & { agent: string; onOpen: () => void; nested?: boolean }) {
  const w = useWorld();
  const act = useActions(project);
  const home = livesIn(agent, project);
  const wait = waits(w, project, agent);
  const line = (
    <SettingLine
      testID={`row-${agent}`}
      onPress={onOpen}
      mark={<Face name={agent} dim={wait} />}
      title={<View className="min-w-0 flex-row items-center"><Text variant="body" numberOfLines={1} className="shrink">@{agent}</Text>{wait ? <Waiting agent={agent} /> : home ? null : <Visiting agent={agent} />}</View>}
      detail={status(agent)}
      trailing={
        <View className="flex-row items-center gap-2">
          {home || nested ? null : <Bye onPress={() => act.bye(agent)} testID={`bye-${agent}`} />}
          <Options label={`@${agent}`} items={[{ key: 'page', label: 'Its projects', icon: I('list-solid'), onSelect: onOpen }]} />
        </View>
      }
    />
  );
  return (
    <View className={nested ? 'ml-4 border-l border-overlay/15 pl-2' : undefined}>
      {home || nested ? <SwipeRow actions={[{ key: 'o', label: nested ? 'Bye' : 'Out', icon: I('sign-out-solid'), tone: 'danger', onPress: () => (nested ? act.out([agent], `@${agent} left the team's visit`) : act.out([agent])) }]}>{line}</SwipeRow> : line}
    </View>
  );
}
/** A team here: a group bubble that opens like a project in the list; swipe to dismiss; options for its page. */
function TeamLine({ project, team, onOpen, onAgent }: P & { team: string; onOpen: () => void; onAgent: (a: string) => void }) {
  const w = useWorld();
  const act = useActions(project);
  const [open, setOpen] = useState(false);
  const members = teamHere(w, project, team);
  return (
    <View testID={`team-${team}`}>
      <SwipeRow actions={[{ key: 'd', label: 'Dismiss', icon: I('sign-out-solid'), tone: 'danger', onPress: () => act.dismiss(team) }]}>
        <SidebarGroupRow
          seed={team}
          title={team}
          subtitle={`${members.length} of ${teamOf(team).members.length} · ${teamOf(team).prompt}`}
          mark={<GroupBubble team={team} size={26} members={members} />}
          open={open}
          onToggle={() => setOpen((x) => !x)}
          onPress={() => setOpen((x) => !x)}
          trailing={<Options label={team} items={[{ key: 'page', label: 'Team page', icon: I('users-three-solid'), onSelect: onOpen }, { key: 'd', label: 'Dismiss', icon: I('sign-out-solid'), danger: true, onSelect: () => act.dismiss(team) }]} />}
        />
      </SwipeRow>
      {open ? members.map((a) => <AgentLine key={a} project={project} agent={a} nested onOpen={() => onAgent(a)} />) : null}
    </View>
  );
}

// ── 1 · Swipe: the base ─────────────────────────────────────────────────────────────────────────────────────────

export function SwipeOption({ project }: P) {
  const w = useWorld();
  const [page, setPage] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const names = solo(w, project);
  return (
    <>
      <LineHeader label="Agents" />
      {names.length ? null : <SettingLine faint mark={<View className="h-7 w-7 rounded-full border border-dashed border-overlay/30" />} title="No agents" testID="no-agents" />}
      {names.map((n) => <AgentLine key={n} project={project} agent={n} onOpen={() => setPage(n)} />)}
      <AddLine label="Add agent" onPress={() => setAdding(true)} testID="add-agent" />
      <AddSheet project={project} open={adding} onClose={() => setAdding(false)} />
      <AgentPage agent={page} onClose={() => setPage(null)} />
    </>
  );
}

// ── 11 · One list: agents and teams together ────────────────────────────────────────────────────────────────────

export function OneListOption({ project }: P) {
  const w = useWorld();
  const [page, setPage] = useState<string | null>(null);
  const [teamPage, setTeamPage] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const names = solo(w, project);
  const teams = teamsIn(w, project);
  return (
    <>
      <LineHeader label="Agents" />
      {names.length || teams.length ? null : <SettingLine faint mark={<View className="h-7 w-7 rounded-full border border-dashed border-overlay/30" />} title="No agents" testID="no-agents" />}
      {names.map((n) => <AgentLine key={n} project={project} agent={n} onOpen={() => setPage(n)} />)}
      {teams.map((t) => <TeamLine key={t} project={project} team={t} onOpen={() => setTeamPage(t)} onAgent={setPage} />)}
      <AddLine label="Add agent or team" onPress={() => setAdding(true)} testID="add-agent" />
      <AddSheet project={project} open={adding} onClose={() => setAdding(false)} />
      <AgentPage agent={page} onClose={() => setPage(null)} />
      <TeamPage team={teamPage} project={project} onClose={() => setTeamPage(null)} />
    </>
  );
}

// ── 12 · Huddle: everyone here as faces ─────────────────────────────────────────────────────────────────────────

export function HuddleOption({ project }: P) {
  const w = useWorld();
  const act = useActions(project);
  const [sel, setSel] = useState<string | null>(null);
  const [openTeam, setOpenTeam] = useState<string | null>(null);
  const [page, setPage] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const names = solo(w, project);
  const teams = teamsIn(w, project);
  return (
    <>
      <LineHeader label="Here" count={everyone(w, project).length || undefined} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingVertical: 8, alignItems: 'flex-start' }}>
        {names.map((n) => (
          <Pressable key={n} onPress={() => setSel(sel === n ? null : n)} testID={`huddle-${n}`} className="w-[56px] items-center gap-1">
            <View className={cn('rounded-full', sel === n && 'border-2 border-primary')}><Face name={n} size={44} dim={waits(w, project, n)} /></View>
            <Text variant="micro" weight="semibold" numberOfLines={1}>@{n.split('-')[0]}</Text>
            {livesIn(n, project) ? null : <View className="h-1 w-4 rounded-full bg-warning" />}
          </Pressable>
        ))}
        {teams.map((t) =>
          openTeam === t ? (
            <View key={t} className="flex-row items-center gap-1.5 rounded-full bg-overlay/[0.08] py-1.5 pl-1.5 pr-1">
              {teamHere(w, project, t).map((a) => <Pressable key={a} onPress={() => setSel(a)} testID={`huddle-${a}`}><Face name={a} size={36} /></Pressable>)}
              <Bye label="Dismiss" onPress={() => { act.dismiss(t); setOpenTeam(null); }} testID={`dismiss-${t}`} />
              <Pressable onPress={() => setOpenTeam(null)} accessibilityLabel="Close the team" className="h-7 w-7 items-center justify-center"><Icon name={I('x-solid')} size={11} tone="subtle" /></Pressable>
            </View>
          ) : (
            <Pressable key={t} onPress={() => setOpenTeam(t)} testID={`huddle-team-${t}`} className="w-[64px] items-center gap-1">
              <GroupBubble team={t} size={44} members={teamHere(w, project, t)} />
              <Text variant="micro" weight="semibold" numberOfLines={1}>{t}</Text>
            </Pressable>
          ),
        )}
        <Pressable onPress={() => setAdding(true)} testID="add-agent" className="w-[56px] items-center gap-1">
          <View className="h-11 w-11 items-center justify-center rounded-full border border-dashed border-overlay/30"><Icon name={I('plus-solid')} size={15} tone="subtle" /></View>
          <Text variant="micro" tone="subtle">Add</Text>
        </Pressable>
      </ScrollView>
      {sel && everyone(w, project).includes(sel) ? (
        <View className="flex-row items-center gap-2.5 rounded-card bg-overlay/[0.06] p-2.5">
          <Face name={sel} size={32} />
          <View className="min-w-0 flex-1"><View className="flex-row items-center"><Text variant="body">@{sel}</Text>{livesIn(sel, project) ? null : <Visiting agent={sel} />}</View><Text variant="micro" tone="subtle">{status(sel)}</Text></View>
          <Bye label={livesIn(sel, project) ? 'Out' : 'Bye'} onPress={() => { act.bye(sel); setSel(null); }} testID="huddle-bye" />
          <Options label={`@${sel}`} items={[{ key: 'page', label: 'Its projects', icon: I('list-solid'), onSelect: () => setPage(sel) }]} />
        </View>
      ) : null}
      <AddSheet project={project} open={adding} onClose={() => setAdding(false)} />
      <AgentPage agent={page} onClose={() => setPage(null)} />
    </>
  );
}

// ── 13 · Tree: branches that fold ───────────────────────────────────────────────────────────────────────────────

function Branch({ title, count, icon, children, actions, testID }: { title: string; count: number; icon: string; children: React.ReactNode; actions?: { label: string; onPress: () => void }; testID: string }) {
  const [open, setOpen] = useState(true);
  const row = (
    <SidebarGroupRow
      seed={title}
      title={title}
      subtitle={count ? `${count}` : 'none'}
      mark={<View className="h-6 w-6 items-center justify-center rounded-md bg-overlay/[0.08]"><Icon name={I(icon)} size={13} tone="icon-strong" /></View>}
      open={open}
      onToggle={() => setOpen((x) => !x)}
      onPress={() => setOpen((x) => !x)}
    />
  );
  return (
    <View testID={testID}>
      {actions && count ? <SwipeRow actions={[{ key: 'b', label: actions.label, icon: I('sign-out-solid'), tone: 'danger', onPress: actions.onPress }]}>{row}</SwipeRow> : row}
      {open ? <View className="ml-3 border-l border-overlay/15 pl-1.5">{children}</View> : null}
    </View>
  );
}
export function TreeOption({ project }: P) {
  const w = useWorld();
  const act = useActions(project);
  const { toast } = useToast();
  const [page, setPage] = useState<string | null>(null);
  const [teamPage, setTeamPage] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const lives = solo(w, project).filter((a) => livesIn(a, project));
  const visitors = solo(w, project).filter((a) => !livesIn(a, project));
  const from = [...new Set(visitors.map((a) => homeWord(agentOf(a).home)))];
  const teams = teamsIn(w, project);
  return (
    <>
      <LineHeader label="Agents" />
      <Branch title="Lives here" count={lives.length} icon="house-solid" testID="branch-lives">
        {lives.map((a) => <AgentLine key={a} project={project} agent={a} onOpen={() => setPage(a)} />)}
      </Branch>
      <Branch title="Visiting" count={visitors.length} icon="users-solid" testID="branch-visiting" actions={{ label: 'Bye all', onPress: () => act.out(visitors, `${visitors.length} visitors went back`) }}>
        {from.map((h) => (
          <View key={h}>
            <Text variant="micro" tone="subtle" weight="semibold" className="pl-1 pt-1.5">FROM {h.toUpperCase()}</Text>
            {visitors.filter((a) => homeWord(agentOf(a).home) === h).map((a) => <AgentLine key={a} project={project} agent={a} onOpen={() => setPage(a)} />)}
          </View>
        ))}
      </Branch>
      <Branch title="Teams" count={teams.length} icon="users-three-solid" testID="branch-teams" actions={{ label: 'Dismiss all', onPress: () => { const undos = teams.map((t) => dismissTeam(project, t)); toast({ title: `${teams.length} teams dismissed`, action: { label: 'Undo', onPress: () => undos.reverse().forEach((u) => u()) } }); } }}>
        {teams.map((t) => <TeamLine key={t} project={project} team={t} onOpen={() => setTeamPage(t)} onAgent={setPage} />)}
      </Branch>
      <AddLine label="Add agent or team" onPress={() => setAdding(true)} testID="add-agent" />
      <AddSheet project={project} open={adding} onClose={() => setAdding(false)} />
      <AgentPage agent={page} onClose={() => setPage(null)} />
      <TeamPage team={teamPage} project={project} onClose={() => setTeamPage(null)} />
    </>
  );
}

// ── 14 · Call in: teams first ───────────────────────────────────────────────────────────────────────────────────

export function CallInOption({ project }: P) {
  const w = useWorld();
  const act = useActions(project);
  const { toast } = useToast();
  const [page, setPage] = useState<string | null>(null);
  const [adding, setAdding] = useState<null | 'agents' | 'teams'>(null);
  const [since] = useState(() => new Map<string, number>());
  const onJob = teamsIn(w, project);
  const shelf = TEAMS.filter((t) => !onJob.includes(t.name));
  const names = solo(w, project);
  return (
    <>
      <LineHeader label="Teams" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingVertical: 6 }}>
        {shelf.map((t) => (
          <Pressable key={t.name} onPress={() => { since.set(t.name, Date.now()); void act.team(t.name); }} testID={`call-${t.name}`} className="w-[72px] items-center gap-1">
            <GroupBubble team={t.name} size={56} />
            <Text variant="micro" weight="semibold" numberOfLines={1}>{t.name}</Text>
            <Text variant="micro" tone="primary-text" weight="semibold">Call in</Text>
          </Pressable>
        ))}
        <Pressable onPress={() => setAdding('teams')} testID="new-team-bubble" className="w-[72px] items-center gap-1">
          <View className="h-14 w-14 items-center justify-center rounded-full border border-dashed border-overlay/30"><Icon name={I('plus-solid')} size={16} tone="subtle" /></View>
          <Text variant="micro" tone="subtle">New team</Text>
        </Pressable>
      </ScrollView>
      {onJob.map((t) => (
        <View key={t} testID={`job-${t}`} className="my-1 flex-row items-center gap-2.5 rounded-card border border-warning/30 bg-warning/[0.07] p-2.5">
          <GroupBubble team={t} size={36} members={teamHere(w, project, t)} />
          <View className="min-w-0 flex-1">
            <Text variant="body" weight="semibold">{t}</Text>
            <View className="flex-row items-center gap-1"><StatusDot tone="warning" size={7} pulse /><Text variant="micro" tone="subtle">on the job · {Math.max(1, Math.round((Date.now() - (since.get(t) ?? Date.now())) / 60000))} min</Text></View>
          </View>
          <Button label="Done" size="sm" variant="primary" icon={I('heart-solid')} onPress={() => { act.dismiss(t, `Thanks, ${t}`); toast({ title: `${t} dismissed` }); }} testID={`done-${t}`} />
        </View>
      ))}
      <LineHeader label="Agents" />
      {names.length ? null : <SettingLine faint mark={<View className="h-7 w-7 rounded-full border border-dashed border-overlay/30" />} title="No agents" testID="no-agents" />}
      {names.map((n) => <AgentLine key={n} project={project} agent={n} onOpen={() => setPage(n)} />)}
      <AddLine label="Add agent" onPress={() => setAdding('agents')} testID="add-agent" />
      <AddSheet key={adding ?? 'x'} project={project} open={!!adding} start={adding ?? 'agents'} onClose={() => setAdding(null)} />
      <AgentPage agent={page} onClose={() => setPage(null)} />
    </>
  );
}

// ── 15 · Homes: where each lives, nearby first ──────────────────────────────────────────────────────────────────

export function HomesOption({ project }: P) {
  const w = useWorld();
  const [page, setPage] = useState<string | null>(null);
  const [teamPage, setTeamPage] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const org = ORG_OF[project];
  const near = (h: Home) => (!h ? 2 : 'project' in h ? (h.project === project ? 0 : ORG_OF[h.project] === org ? 1 : 3) : h.org === org ? 1 : 3);
  const names = solo(w, project);
  const groups: [string, string[]][] = [
    ['Lives here', names.filter((a) => near(agentOf(a).home) === 0)],
    [`From ${org}`, names.filter((a) => near(agentOf(a).home) === 1)],
    ['No home', names.filter((a) => near(agentOf(a).home) === 2)],
    ['From elsewhere', names.filter((a) => near(agentOf(a).home) === 3)],
  ];
  const teams = teamsIn(w, project);
  return (
    <>
      <LineHeader label="Agents" trailing={<View className="flex-row items-center gap-1"><HomeMark home={{ org }} size={14} /><Text variant="micro" tone="subtle">{org}</Text></View>} />
      {names.length || teams.length ? null : <SettingLine faint mark={<View className="h-7 w-7 rounded-full border border-dashed border-overlay/30" />} title="No agents" testID="no-agents" />}
      {groups.filter(([, l]) => l.length).map(([label, l]) => (
        <View key={label}>
          <Text variant="micro" tone="subtle" weight="semibold" className="pl-1 pt-2">{label.toUpperCase()}</Text>
          {l.map((a) => <AgentLine key={a} project={project} agent={a} onOpen={() => setPage(a)} />)}
        </View>
      ))}
      {teams.length ? <Text variant="micro" tone="subtle" weight="semibold" className="pl-1 pt-2">TEAMS</Text> : null}
      {teams.map((t) => <TeamLine key={t} project={project} team={t} onOpen={() => setTeamPage(t)} onAgent={setPage} />)}
      <AddLine label="Add agent or team" onPress={() => setAdding(true)} testID="add-agent" />
      <AddSheet project={project} open={adding} onClose={() => setAdding(false)} order={near} />
      <AgentPage agent={page} onClose={() => setPage(null)} />
      <TeamPage team={teamPage} project={project} onClose={() => setTeamPage(null)} />
    </>
  );
}

export const AGENT_OPTIONS: Record<number, (p: P) => React.ReactElement> = { 1: SwipeOption, 11: OneListOption, 12: HuddleOption, 13: TreeOption, 14: CallInOption, 15: HomesOption };
