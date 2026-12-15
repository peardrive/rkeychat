/**
 * The agents proposal (docs/PROPOSALS.md; registry id 'agents'), round 2 (Guy, 2026-12-14): option 1 (Swipe) taken
 * with his changes, and five ways to think about what an agent is to your work (6 Voices, 7 Contacts, 8 Voice +
 * guests, 9 Crew, 10 Staff). All drawn in project settings where the Agents section is, on the fake daemon; the shared
 * world is ./world.ts. Every option but Crew is built from option 1's swipe row and agent page.
 */
import React, { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Avatar, Button, Chip, Dialog, Icon, MenuButton, StatusDot, SwipeRow, Text, TextField, Toggle, cn, useToast } from '../../kit';
import { AddLine, LineHeader, SettingLine } from '../../components/SettingLines';
import { AGENTS, ORG_OF, PROJECTS, agentOf, awake, bringIn, isAlways, isIn, listed, projectsOf, setAlways, takeOut, useWorld, waits, type WorldAgent } from './world';

type P = { project: string };
const I = (n: string) => n as never;

// ── the shared pieces ───────────────────────────────────────────────────────────────────────────────────────────

/** An agent: a round face with its dot (green awake, grey asleep). */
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
/** A project: a square tile, never mistaken for an agent's round face. */
function ProjectMark({ name, size = 26, dashed }: { name: string | null; size?: number; dashed?: boolean }) {
  const hue = [...(name ?? '?')].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
  return (
    <View
      accessibilityLabel={name ?? 'no project'}
      style={{ width: size, height: size, borderRadius: Math.round(size * 0.28), alignItems: 'center', justifyContent: 'center', ...(dashed || !name ? { borderWidth: 1.5, borderStyle: 'dashed', borderColor: 'rgba(128,128,128,0.5)' } : { backgroundColor: `hsl(${hue} 45% 42%)`, boxShadow: 'inset 0px 1px 1.5px rgba(255,255,255,0.3), inset 0px -1.5px 2px rgba(0,0,0,0.3)' }) } as object}
    >
      <Icon name={I('folder-solid')} size={Math.round(size * 0.5)} color={name && !dashed ? '#ffffffdd' : '#888'} />
    </View>
  );
}
/** A role, as a quiet pill. */
function Role({ agent, icon }: { agent: string; icon?: boolean }) {
  const a = agentOf(agent);
  return (
    <View className="ml-1.5 flex-row items-center gap-1 rounded-full bg-overlay/[0.08] px-1.5 py-px">
      {icon ? <Icon name={I(a.icon)} size={9} tone="subtle" /> : null}
      <Text variant="micro" tone="subtle" weight="semibold">{a.role}</Text>
    </View>
  );
}
function WaitMark({ agent }: { agent: string }) {
  return (
    <View className="ml-1.5 flex-row items-center gap-1 rounded-full bg-warning/15 px-1.5 py-px">
      <Icon name={I('clock-solid')} size={9} tone="warning" />
      <Text variant="micro" weight="semibold" tone="warning">{agentOf(agent).device}</Text>
    </View>
  );
}
const status = (a: string) => `${agentOf(a).device} · ${awake(a) ? 'online' : 'asleep'}`;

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

/** A row of the Agents list: slide left for its projects and Remove; ⋯ does the same. Option 1's row. */
function AgentRow({ project, agent, mark, title, detail, onOpen, removeWord = 'Remove' }: P & { agent: string; mark?: React.ReactNode; title?: React.ReactNode; detail?: string; onOpen: () => void; removeWord?: string }) {
  const w = useWorld();
  const out = useOut(project);
  const wait = waits(w, project, agent);
  return (
    <SwipeRow actions={[{ key: 'p', label: 'Projects', icon: I('list-solid'), onPress: onOpen }, { key: 'o', label: removeWord, icon: I('sign-out-solid'), tone: 'danger', onPress: () => out([agent]) }]}>
      <SettingLine
        testID={`row-${agent}`}
        onPress={onOpen}
        mark={mark ?? <Face name={agent} dim={wait} />}
        title={title ?? (
          <View className="min-w-0 flex-row items-center">
            <Text variant="body" numberOfLines={1} className="shrink">@{agent}</Text>
            {wait ? <WaitMark agent={agent} /> : null}
          </View>
        )}
        detail={detail ?? status(agent)}
        trailing={<MenuButton icon="more" size="xs" variant="ghost" align="right" width={200} accessibilityLabel={`More about @${agent}`} items={[{ key: 'p', label: 'Its projects', icon: I('list-solid'), onSelect: onOpen }, { key: 'o', label: removeWord, icon: I('sign-out-solid'), danger: true, onSelect: () => out([agent]) }]} />}
      />
    </SwipeRow>
  );
}
/** No agents: the faint word and the +, nothing else. */
function NoAgents({ word = 'No agents' }: { word?: string }) {
  return <SettingLine faint mark={<View className="h-7 w-7 rounded-full border border-dashed border-overlay/30" />} title={word} testID="no-agents" />;
}

/** The agent's page: who it is, the projects it is in (each with Remove), Add to a project. `top` and `extra` are
 *  what an option adds (a role, a Message button, "always here"). */
function AgentPage({ agent, onClose, top, extra, inWord = 'In' }: { agent: string | null; onClose: () => void; top?: React.ReactNode; extra?: React.ReactNode; inWord?: string }) {
  const w = useWorld();
  const bring = useIn();
  const [adding, setAdding] = useState(false);
  const { toast } = useToast();
  if (!agent) return null;
  const ins = projectsOf(w, agent);
  return (
    <Dialog open onClose={() => { setAdding(false); onClose(); }} width={420}>
      <View className="items-center gap-1 pb-2">
        <Face name={agent} size={56} />
        <Text variant="title" weight="semibold">@{agent}</Text>
        {top ?? <Text variant="caption" tone="subtle">{status(agent)}</Text>}
      </View>
      {extra}
      <LineHeader label={inWord} count={ins.length} />
      {ins.length ? null : <SettingLine faint mark={<ProjectMark name={null} />} title="No project" />}
      {ins.map((p) => (
        <SettingLine
          key={p}
          testID={`page-${p}`}
          mark={<ProjectMark name={p} />}
          title={<View className="flex-row items-center"><Text variant="body">{p}</Text>{waits(w, p, agent) ? <WaitMark agent={agent} /> : null}</View>}
          trailing={<Button label="Remove" size="sm" variant="ghost" onPress={() => { const undo = takeOut(p, [agent]); toast({ title: `@${agent} is out of ${p}`, action: { label: 'Undo', onPress: undo } }); }} testID={`page-out-${p}`} />}
        />
      ))}
      <AddLine label="Add to a project" onPress={() => setAdding((x) => !x)} testID="page-add" />
      {adding ? PROJECTS.filter((p) => !ins.includes(p)).map((p) => <SettingLine key={p} testID={`page-in-${p}`} mark={<ProjectMark name={p} />} title={p} onPress={() => { setAdding(false); void bring(p, agent); }} trailing={<Icon name={I('plus-solid')} size={13} tone="subtle" />} />) : null}
    </Dialog>
  );
}

/** Bring one of your agents in: the ones not here. `group` splits them (voices, roles…); `row` draws one. */
function AgentPicker({ project, open, onClose, title, groups, row, newRow }: P & { open: boolean; onClose: () => void; title?: string; groups?: (a: WorldAgent) => string; row?: (a: WorldAgent) => { mark?: React.ReactNode; title?: string; detail?: string }; newRow?: React.ReactNode }) {
  const w = useWorld();
  const bring = useIn();
  const others = AGENTS.filter((a) => !isIn(w, project, a.name) && !waits(w, project, a.name));
  const keys = groups ? [...new Set(others.map(groups))] : [''];
  return (
    <Dialog open={open} onClose={onClose} title={title ?? `Bring an agent into ${project}`} width={420}>
      <View className="gap-0.5">
        {newRow ?? <SettingLine mark={<View className="h-7 w-7 items-center justify-center rounded-full bg-primary/20"><Icon name={I('plus-solid')} size={13} tone="primary-text" /></View>} title="New agent" onPress={onClose} />}
        {keys.map((k) => (
          <View key={k}>
            {k ? <LineHeader label={k} /> : null}
            {others.filter((a) => !groups || groups(a) === k).map((a) => {
              const r = row?.(a) ?? {};
              return <SettingLine key={a.name} testID={`pick-${a.name}`} mark={r.mark ?? <Face name={a.name} />} title={r.title ?? `@${a.name}`} detail={r.detail ?? status(a.name)} onPress={() => { onClose(); void bring(project, a.name); }} trailing={<Icon name={I('plus-solid')} size={13} tone="subtle" />} />;
            })}
          </View>
        ))}
        {others.length ? null : <Text variant="caption" tone="subtle" className="py-2">All your agents are here.</Text>}
      </View>
    </Dialog>
  );
}

// ── 1 · Swipe (taken, with Guy's changes) ───────────────────────────────────────────────────────────────────────

export function SwipeOption({ project }: P) {
  const w = useWorld();
  const out = useOut(project);
  const [page, setPage] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [select, setSelect] = useState<string[] | null>(null);
  const names = listed(w, project);
  const also = (a: string) => projectsOf(w, a).length - 1;
  return (
    <>
      <LineHeader label="Agents" trailing={names.length > 1 ? <Button label={select ? 'Done' : 'Select'} size="sm" variant="ghost" onPress={() => setSelect(select ? null : [])} testID="swipe-select" /> : null} />
      {names.length ? null : <NoAgents />}
      {names.map((n) =>
        select ? (
          <SettingLine
            key={n}
            testID={`row-${n}`}
            onPress={() => setSelect((s) => (s!.includes(n) ? s!.filter((x) => x !== n) : [...s!, n]))}
            mark={<View className={cn('h-5 w-5 items-center justify-center rounded-md border', select.includes(n) ? 'border-primary bg-primary' : 'border-overlay/30')}>{select.includes(n) ? <Icon name={I('check-solid')} size={11} tone="primary-foreground" /> : null}</View>}
            title={`@${n}`}
          />
        ) : (
          <AgentRow key={n} project={project} agent={n} onOpen={() => setPage(n)} detail={[status(n), also(n) > 0 ? `also in ${also(n)}` : null].filter(Boolean).join(' · ')} />
        ),
      )}
      {select ? <Button label={`Remove ${select.length}`} variant="danger" size="sm" disabled={!select.length} onPress={() => { out(select); setSelect(null); }} testID="swipe-take-out" className="mt-1.5" /> : <AddLine label="Add agent" onPress={() => setPicking(true)} testID="add-agent" />}
      <AgentPicker project={project} open={picking} onClose={() => setPicking(false)} />
      <AgentPage agent={page} onClose={() => setPage(null)} />
    </>
  );
}

// ── 6 · Voices: projects first, every agent a project's voice ───────────────────────────────────────────────────

/** A voice: its project's square, its face in the corner. */
function VoiceMark({ agent, size = 30 }: { agent: string; size?: number }) {
  const home = agentOf(agent).home;
  return (
    <View style={{ width: size + 4, height: size + 4 }}>
      <ProjectMark name={home} size={size} dashed={!home} />
      <View className="absolute -bottom-0.5 -right-0.5"><Face name={agent} size={Math.round(size * 0.6)} /></View>
    </View>
  );
}
export function VoicesOption({ project }: P) {
  const w = useWorld();
  const [page, setPage] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const names = listed(w, project);
  const voiceWord = (a: string) => {
    const h = agentOf(a).home;
    return h === project ? "this project's voice" : h ? `${h}'s voice` : 'no project yet';
  };
  return (
    <>
      <LineHeader label="Voices" />
      {names.length ? null : <NoAgents word="Quiet: only people here" />}
      {names.map((n) => <AgentRow key={n} project={project} agent={n} mark={<VoiceMark agent={n} />} detail={voiceWord(n)} removeWord="Quiet here" onOpen={() => setPage(n)} />)}
      <AddLine label="Invite a project's voice" onPress={() => setPicking(true)} testID="add-agent" />
      <AgentPicker
        project={project}
        open={picking}
        onClose={() => setPicking(false)}
        title="Which project speaks here?"
        groups={(a) => (a.home ? 'Projects' : 'Without a project')}
        row={(a) => ({ mark: <VoiceMark agent={a.name} />, title: a.home ?? `@${a.name}`, detail: a.home ? `@${a.name}` : 'give it a project to belong to' })}
        newRow={<SettingLine mark={<ProjectMark name={null} dashed />} title="New project, with its voice" detail="a marketing project, a red team…" onPress={() => setPicking(false)} />}
      />
      <AgentPage agent={page} onClose={() => setPage(null)} inWord="Speaks in" top={<View className="flex-row items-center gap-1.5"><ProjectMark name={page ? agentOf(page).home : null} size={16} dashed={!!page && !agentOf(page).home} /><Text variant="caption" tone="subtle">{page && agentOf(page).home ? `the voice of ${agentOf(page).home}` : 'belongs to no project'}</Text></View>} />
    </>
  );
}

// ── 7 · Contacts: agents stand alone, like people with a job ────────────────────────────────────────────────────

const ROLES = [...new Set(AGENTS.map((a) => a.role))];
export function ContactsOption({ project }: P) {
  const w = useWorld();
  const bring = useIn();
  const { toast } = useToast();
  const [page, setPage] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [role, setRole] = useState<string | null>(null);
  const [making, setMaking] = useState<{ name: string; role: string } | null>(null);
  const names = listed(w, project);
  const others = AGENTS.filter((a) => !isIn(w, project, a.name) && !waits(w, project, a.name) && (!role || a.role === role));
  const make = () => {
    if (!making?.name.trim()) return;
    const name = making.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-');
    if (!AGENTS.some((a) => a.name === name)) AGENTS.push({ name, home: null, device: 'Mac mini', role: making.role, icon: 'star-solid' });
    setMaking(null);
    setPicking(false);
    void bring(project, name);
  };
  return (
    <>
      <LineHeader label="Agents" />
      {names.length ? null : <NoAgents />}
      {names.map((n) => <AgentRow key={n} project={project} agent={n} title={<View className="min-w-0 flex-row items-center"><Text variant="body" numberOfLines={1} className="shrink">@{n}</Text>{waits(w, project, n) ? <WaitMark agent={n} /> : <Role agent={n} />}</View>} onOpen={() => setPage(n)} />)}
      <AddLine label="Add agent" onPress={() => setPicking(true)} testID="add-agent" />
      <Dialog open={picking} onClose={() => { setPicking(false); setMaking(null); }} title={`Add to ${project}`} width={420}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingBottom: 8 }}>
          <Chip label="All" selected={!role} onPress={() => setRole(null)} />
          {ROLES.map((r) => <Chip key={r} label={r} selected={role === r} onPress={() => setRole(role === r ? null : r)} />)}
        </ScrollView>
        {making ? (
          <View className="gap-2 rounded-card bg-overlay/[0.05] p-2.5">
            <TextField size="sm" value={making.name} onChangeText={(name) => setMaking({ ...making, name })} placeholder="Name" autoFocus testID="new-agent-name" onSubmitEditing={make} />
            <View className="flex-row flex-wrap gap-1.5">{['Red team', 'Marketing', 'Editor', 'Researcher', 'Designer'].map((r) => <Chip key={r} label={r} selected={making.role === r} onPress={() => setMaking({ ...making, role: r })} />)}</View>
            <Button label="Make it, and add it" size="sm" variant="primary" disabled={!making.name.trim()} onPress={make} testID="new-agent-make" />
          </View>
        ) : (
          <SettingLine mark={<View className="h-7 w-7 items-center justify-center rounded-full bg-primary/20"><Icon name={I('plus-solid')} size={13} tone="primary-text" /></View>} title="New agent" detail="a name and a role" onPress={() => setMaking({ name: '', role: role ?? 'Red team' })} testID="new-agent" />
        )}
        {others.map((a) => <SettingLine key={a.name} testID={`pick-${a.name}`} mark={<Face name={a.name} />} title={<View className="flex-row items-center"><Text variant="body">@{a.name}</Text><Role agent={a.name} /></View>} detail={status(a.name)} onPress={() => { setPicking(false); void bring(project, a.name); }} trailing={<Icon name={I('plus-solid')} size={13} tone="subtle" />} />)}
      </Dialog>
      <AgentPage
        agent={page}
        onClose={() => setPage(null)}
        top={page ? <View className="items-center gap-1.5"><Role agent={page} icon /><Text variant="caption" tone="subtle">{status(page)}</Text></View> : null}
        extra={page ? <Button label="Message" icon={I('chat-solid')} size="sm" variant="secondary" onPress={() => toast({ title: `A conversation with @${page} alone` })} className="mb-1 self-center" /> : null}
      />
    </>
  );
}

// ── 8 · Voice + guests: one voice (or none) and guests with roles ───────────────────────────────────────────────

export function VoiceGuestsOption({ project }: P) {
  const w = useWorld();
  const bring = useIn();
  const { toast } = useToast();
  const [page, setPage] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const names = listed(w, project);
  const voice = names.find((n) => agentOf(n).home === project) ?? null;
  const own = AGENTS.find((a) => a.home === project);
  const guests = names.filter((n) => n !== voice);
  const everyShow = (a: string) => isAlways(w, a, 'Anjou') && isAlways(w, a, 'Home');
  return (
    <>
      <LineHeader label="Voice" />
      {voice ? (
        <AgentRow project={project} agent={voice} onOpen={() => setPage(voice)} detail={`this project's voice · ${status(voice)}`} />
      ) : (
        <>
          <NoAgents word="No voice" />
          {own ? <AddLine label={`Give it back @${own.name}`} onPress={() => void bring(project, own.name)} testID="voice-back" /> : null}
        </>
      )}
      <LineHeader label="Guests" count={guests.length || undefined} />
      {guests.map((n) => <AgentRow key={n} project={project} agent={n} title={<View className="min-w-0 flex-row items-center"><Text variant="body" numberOfLines={1} className="shrink">@{n}</Text>{waits(w, project, n) ? <WaitMark agent={n} /> : <Role agent={n} />}</View>} detail={agentOf(n).home ? `${agentOf(n).home}'s voice` : everyShow(n) ? 'on every show' : status(n)} onOpen={() => setPage(n)} />)}
      <AddLine label="Invite a guest" onPress={() => setPicking(true)} testID="add-agent" />
      <AgentPicker project={project} open={picking} onClose={() => setPicking(false)} title="Invite a guest" groups={(a) => (a.home ? 'Voices of other projects' : 'Guests')} row={(a) => ({ detail: a.home ? `${a.home}'s voice` : a.role })} />
      <AgentPage
        agent={page}
        onClose={() => setPage(null)}
        top={page ? <View className="items-center gap-1"><Role agent={page} /><Text variant="caption" tone="subtle">{agentOf(page).home ? `the voice of ${agentOf(page).home}` : 'a guest'}</Text></View> : null}
        extra={page && !agentOf(page).home ? (
          <View className="mb-1 flex-row items-center gap-2 rounded-card bg-overlay/[0.05] p-2.5">
            <Icon name={I('star-solid')} size={14} tone="subtle" />
            <Text variant="caption" className="flex-1">On every show</Text>
            <Toggle value={everyShow(page)} onValueChange={(v) => { const u1 = setAlways(page, 'Anjou', v); const u2 = setAlways(page, 'Home', v); toast({ title: v ? `@${page} is in every project` : `@${page} is only where you put it`, action: { label: 'Undo', onPress: () => { u2(); u1(); } } }); }} accessibilityLabel="On every show" />
          </View>
        ) : null}
      />
    </>
  );
}

// ── 9 · Crew: your crew and its missions ────────────────────────────────────────────────────────────────────────

/** One crew member (new piece: CrewCard): its class, its name, the missions it is on. */
function CrewCard({ agent, on, onPress, here }: { agent: string; on?: boolean; onPress: () => void; here?: string }) {
  const w = useWorld();
  const a = agentOf(agent);
  const missions = projectsOf(w, agent);
  return (
    <Pressable onPress={onPress} testID={`crew-${agent}`} className={cn('w-[104px] items-center gap-1 rounded-card border p-2', on ? 'border-primary bg-primary/10' : 'border-overlay/10 bg-overlay/[0.05]')}>
      <View>
        <Face name={agent} size={40} dim={!!here && waits(w, here, agent)} />
        <View className="absolute -left-1 -top-1 h-5 w-5 items-center justify-center rounded-full bg-pane" style={{ boxShadow: '0px 1px 3px rgba(0,0,0,0.4)' } as object}>
          <Icon name={I(a.icon)} size={11} tone="icon-strong" />
        </View>
        {on ? <View className="absolute -right-1 -top-1 h-5 w-5 items-center justify-center rounded-full bg-primary"><Icon name={I('check-solid')} size={10} tone="primary-foreground" /></View> : null}
      </View>
      <Text variant="micro" weight="semibold" numberOfLines={1}>@{agent}</Text>
      <Text variant="micro" tone="subtle" numberOfLines={1}>{a.role}</Text>
      <View className="mt-0.5 h-3 flex-row gap-0.5">{missions.slice(0, 5).map((m) => <ProjectMark key={m} name={m} size={11} />)}</View>
    </Pressable>
  );
}
export function CrewOption({ project }: P) {
  const w = useWorld();
  const bring = useIn();
  const out = useOut(project);
  const [room, setRoom] = useState(false);
  const names = listed(w, project);
  const toggle = (a: string) => (isIn(w, project, a) || waits(w, project, a) ? out([a]) : void bring(project, a));
  return (
    <>
      <LineHeader label="On this mission" count={names.length || undefined} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 6 }}>
        {names.map((n) => <CrewCard key={n} agent={n} here={project} onPress={() => setRoom(true)} />)}
        <Pressable onPress={() => setRoom(true)} testID="crew-room" className="w-[104px] items-center justify-center gap-1 rounded-card border border-dashed border-overlay/25">
          <Icon name={I('users-three-solid')} size={18} tone="subtle" />
          <Text variant="micro" tone="subtle" weight="semibold">Crew room</Text>
        </Pressable>
      </ScrollView>
      <Dialog open={room} onClose={() => setRoom(false)} title="Crew room" width={480}>
        <View className="mb-2 flex-row items-center gap-1.5">
          <ProjectMark name={project} size={16} />
          <Text variant="caption" tone="subtle">Tap to put on {project}, again to take off</Text>
        </View>
        <View className="flex-row flex-wrap justify-center gap-2">
          {AGENTS.map((a) => <CrewCard key={a.name} agent={a.name} on={isIn(w, project, a.name) || waits(w, project, a.name)} onPress={() => toggle(a.name)} />)}
        </View>
      </Dialog>
    </>
  );
}

// ── 10 · Staff: agents belong to an organization ────────────────────────────────────────────────────────────────

export function StaffOption({ project }: P) {
  const w = useWorld();
  const { toast } = useToast();
  const [page, setPage] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const org = ORG_OF[project];
  const names = listed(w, project);
  const staff = names.filter((n) => isAlways(w, n, org));
  const just = names.filter((n) => !isAlways(w, n, org));
  return (
    <>
      <LineHeader label={`${org} staff · always here`} trailing={<Icon name={I('users-three-solid')} size={14} tone="subtle" />} />
      {staff.length ? staff.map((n) => <AgentRow key={n} project={project} agent={n} title={<View className="min-w-0 flex-row items-center"><Text variant="body" numberOfLines={1} className="shrink">@{n}</Text><Role agent={n} /></View>} detail={`in every ${org} project`} onOpen={() => setPage(n)} />) : <SettingLine faint mark={<View className="h-7 w-7 rounded-full border border-dashed border-overlay/30" />} title="None yet" />}
      <LineHeader label="Just this project" />
      {just.length ? null : <NoAgents />}
      {just.map((n) => <AgentRow key={n} project={project} agent={n} onOpen={() => setPage(n)} />)}
      <AddLine label="Add agent" onPress={() => setPicking(true)} testID="add-agent" />
      <AgentPicker project={project} open={picking} onClose={() => setPicking(false)} row={(a) => ({ detail: a.role })} />
      <AgentPage
        agent={page}
        onClose={() => setPage(null)}
        extra={page ? (
          <View className="mb-1 gap-1">
            {['Anjou', 'Home'].map((o) => (
              <View key={o} className="flex-row items-center gap-2 rounded-card bg-overlay/[0.05] p-2.5">
                <Icon name={I('users-three-solid')} size={14} tone="subtle" />
                <Text variant="caption" className="flex-1">Every {o} project</Text>
                <Toggle value={isAlways(w, page, o)} onValueChange={(v) => { const undo = setAlways(page, o, v); toast({ title: v ? `@${page} is in every ${o} project` : `@${page} is no longer ${o} staff`, action: { label: 'Undo', onPress: undo } }); }} accessibilityLabel={`Every ${o} project`} />
              </View>
            ))}
          </View>
        ) : null}
      />
    </>
  );
}

export const AGENT_OPTIONS: Record<number, (p: P) => React.ReactElement> = { 1: SwipeOption, 6: VoicesOption, 7: ContactsOption, 8: VoiceGuestsOption, 9: CrewOption, 10: StaffOption };
