/**
 * The shell. Phone: four pages behind the dock (Home, Activity, Projects, Settings); a conversation, the project
 * sheet and a profile open on top with the dock hidden. Desktop: the sidebar carries the same four as tabs and
 * the middle shows the conversation, a profile or Settings; the project panel opens inside the conversation, under
 * its header, and is dragged wider or narrower like the sidebar.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { ConversationPane } from './components/ConversationPane';
import { DebugSyncBubble } from './components/DebugSyncBubble';
import { DesktopSidebar } from './components/DesktopSidebar';
import { DOCK_LIFT, DOCK_SIDE, HomePage, ProjectsPage } from './components/HomePage';
import { AccountPage } from './components/AccountPage';
import { DeviceCodeWatcher } from './components/DeviceSignIn';
import { KeyMoveWatcher } from './components/AccountKey';
import { AgentsBackWatcher } from './components/AccountAgents';
import { PeersPage } from './components/PeersPage';
import { getApi } from './api';
import { NewProjectDialog, type NewProjectSubmit } from './components/NewProjectDialog';
import { ProfilePage } from './components/ProfilePage';
import { MoveToOrgDialog, NewOrgDialog, RemoveProjectDialog, RenameProjectDialog } from './components/ProjectDialogs';
import { type ProjectAction } from './components/ProjectList';
import { removalDone, type RemoveMode } from './store/removing';
import { ProjectPane } from './components/ProjectPane';
import { ProposalBar, setProposalNavigator } from './proposals/ProposalBar';
import { DesktopShell } from './proposals/DesktopShell';
import { useTyping } from './proposals/TypingField';
import { SettingsPage } from './components/SettingsPage';
import { SetupFlow } from './components/SetupFlow';
import { setDebugWhere } from './debugNotes';
import { SAFE_TOP, rkc, useKeyboardOpen, useShortcuts, useViewport, type TextInputRef } from './hooks';
import { GlassDock, glassDockBottom } from './pending-pearkit/GlassDock';
import { useGlassPress } from './pending-pearkit/GlassPress';
import { useGlassPage } from './pending-pearkit/glass';
import { useCalmLooks } from './pending-pearkit/calmLooks';
import { useGlassOn, useProposalOption } from './proposals/registry';
import { layoutRoom } from './proposals/LayoutChrome';
import { AppWindow, Avatar, CalloutBlock, Dock, EmptyState, Icon, IconLook, Pane, PaneHeader, Glyph, darkTheme, ThemeProvider, ToastProvider, useToast, type DockItem } from './kit';
import { StoreProvider, useStore } from './store/context';
import { needsYou } from './store/home';
import { CONVERSATION_TABS, TAB_TRAIL_START, conversationPageName, quietSelect, readDock, readOrgFilter, tabShown, tabTrailBack, tabTrailTo, toggleSettingsTab, writeDock, type ConversationTab, type DockPage, type OrgFilter, type TabTrail } from './store/nav';
import { convTitle, orgNames, orderedRooms, selectedConv, selectedRoom } from './store/selectors';
import { needsAgent, needsSetup } from './store/setup';


/** What sits on top of the dock pages. */
type Overlay = { kind: 'none' } | { kind: 'conversation' } | { kind: 'profile'; topic: string; name: string; /** opened from a conversation: Back returns to it, as it was */ under?: boolean };

/**
 * rKeyChat's theme on top of PearKit's (Guy, 2026-12-08, a dev-page note: the online dot "is not the right color
 * green ... it looks a little bluer ... the People page highlighted in the dock, that icon is now green. That is the
 * green the online indicator should show ... and it should be glowing"): PearKit's `success`, the colour of every
 * online dot (StatusDot, PresenceRow, DeviceMark), is the dock's green, the primary, instead of PearKit's mint.
 */
const THEME_OVERRIDES = { colors: { success: darkTheme.colors.primary } };

export function App() {
  // the phone app is always dark (userInterfaceStyle); the live dev page is dark too, whatever Safari's setting
  return (
    <ThemeProvider theme={import.meta.env?.VITE_THEME === 'dark' ? 'dark' : 'system'} overrides={THEME_OVERRIDES}>
      {/* every icon bold, filled and embossed, PearKit's own included (Guy, 2026-12-08: "always use the bold, filled,
          embossed icons for all things"): PearKit's IconLook, in place of the staged Icon this app used to carry */}
      <IconLook solid emboss>
        <ToastProvider>
          <StoreProvider>
            <Shell />
            <DeviceCodeWatcher />
            <KeyMoveWatcher />
            <AgentsBackWatcher />
          </StoreProvider>
        </ToastProvider>
      </IconLook>
    </ThemeProvider>
  );
}

function Shell() {
  const { state, actions } = useStore();
  const { toast } = useToast();
  const { phone } = useViewport();
  const [dock, setDockState] = useState<DockPage>(() => readDock(undefined, phone));
  const [orgFilter, setOrgFilter] = useState<OrgFilter>(readOrgFilter);
  const [overlay, setOverlay] = useState<Overlay>({ kind: 'none' });
  // which of a conversation's three tabs is open (chat · files · the project's settings); a new conversation opens on its chat
  // the way through the conversation's tabs: the tab shown is its last, and Back goes to the one before (store/nav.ts)
  const [trail, setTrail] = useState<TabTrail>(TAB_TRAIL_START);
  const tab = tabShown(trail);
  const setTab = useCallback((to: ConversationTab | ((was: ConversationTab) => ConversationTab)) => setTrail((was) => tabTrailTo(was, typeof to === 'function' ? to(tabShown(was)) : to)), []);
  const [dialog, setDialog] = useState<{ mode: 'create' | 'rebind'; prefill?: { name?: string; folder?: string; org?: string } } | null>(null);
  const [orgDialog, setOrgDialog] = useState(false);
  // first run: the flow stands in for the whole shell until finished or skipped; later, Home's notice reopens it
  const [setupOpen, setSetupOpen] = useState(false);
  const openSetup = useCallback(() => setSetupOpen(true), []);
  const [projectDialog, setProjectDialog] = useState<{ action: ProjectAction; topic: string } | null>(null);
  const searchRef = useRef<TextInputRef>(null);
  // the glass dock on the phone (picked 2026-12-16: the slide, the pages at 115%): its buttons like the dock (the
  // proposal `buttons` tries the other looks), every press answered by the shockwave (picked the same day)
  const glass = phone && useGlassOn();
  const skin = useProposalOption('buttons');
  const desktopPick = useProposalOption('desktop');
  const desktopOption = phone ? 0 : desktopPick ?? 0;
  useGlassPage(glass, glass ? (skin ?? 1) : null);
  useGlassPress(glass);
  // the looks of the calm conversation, and the brighter field and dock they give every page (calmLooks.ts)
  useCalmLooks();
  const keyboard = useKeyboardOpen();
  const typingNow = useTyping();
  const layoutOption = useProposalOption('layout');
  const composerRef = useRef<TextInputRef>(null);

  const setDock = useCallback((p: DockPage) => {
    setDockState(p);
    writeDock(p);
    setOverlay({ kind: 'none' });
  }, []);

  // Debug notes are stamped with where the app is.
  const whereRef = useRef({ state, dock, overlay, phone, tab });
  whereRef.current = { state, dock, overlay, phone, tab };
  useEffect(() => {
    setDebugWhere(() => {
      const { state: s, dock: d, overlay: o, phone: ph, tab: t } = whereRef.current;
      const room = selectedRoom(s);
      const conv = selectedConv(s);
      // a desktop shows the conversation whenever one is selected and neither Settings nor a profile covers it
      const inConversation = o.kind === 'conversation' || (!ph && o.kind === 'none' && d !== 'settings' && d !== 'account' && !!conv);
      const page = o.kind === 'profile' ? 'profile' : inConversation ? conversationPageName(t) : d;
      return { page, org: room?.app?.org ?? null, project: room?.name ?? null, conversation: conv ? convTitle(conv) : null };
    });
  }, []);

  // A conversation got selected: show it on top.
  const lastConv = useRef<string | null>(null);
  useEffect(() => {
    const key = state.selected.topic && state.selected.conv ? `${state.selected.topic}/${state.selected.conv}` : null;
    if (quietSelect.next) {
      quietSelect.next = false;
      lastConv.current = key;
      return;
    }
    if (key && key !== lastConv.current && lastConv.current !== null) setOverlay({ kind: 'conversation' });
    if (key && lastConv.current === null && !phone) setOverlay({ kind: 'conversation' });
    if (key !== lastConv.current) setTab('chat');
    lastConv.current = key;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.selected]);

  const goConversation = useCallback(() => setOverlay({ kind: 'conversation' }), []);
  // a contact's Message: their space's conversation, from Peers or a profile
  const messageIn = useCallback(
    async (topic: string, conv: string) => {
      setDockState('projects');
      writeDock('projects');
      await actions.select(topic, conv);
      setOverlay({ kind: 'conversation' });
    },
    [actions],
  );
  const closeOverlay = useCallback(() => setOverlay({ kind: 'none' }), []);
  // Back in a conversation, the one function behind every back button there: to the tab before, and from the messages
  // out to the list
  const trailRef = useRef(trail);
  trailRef.current = trail;
  const conversationBack = useCallback(() => {
    const before = tabTrailBack(trailRef.current);
    if (before) setTrail(before);
    else setOverlay({ kind: 'none' });
  }, []);

  // the proposal bar's examples open the project where each happens, on its settings tab (docs/PROPOSALS.md)
  const roomsRef = useRef(state.rooms);
  roomsRef.current = state.rooms;
  useEffect(() => {
    setProposalNavigator((name) => {
      const r = Object.values(roomsRef.current).find((x) => x.name === name);
      if (!r) return;
      setDockState('projects');
      writeDock('projects');
      void actions.select(r.topic, 'main').then(() => {
        setOverlay({ kind: 'conversation' });
        setTimeout(() => setTab('settings' as ConversationTab), 60);
      });
    });
    return () => {
      setProposalNavigator(null);
    };
  }, [actions]);

  const toggleProject = useCallback(() => setTab(toggleSettingsTab), []);

  const createProject = useCallback(
    async (p: NewProjectSubmit) => {
      const { provider, people, ...made } = p;
      const res = await actions.createProject(made);
      if ('pending' in res) {
        toast({ title: `Asked ${res.asked} to create it.`, description: res.online ? 'It will appear in a moment.' : `It will appear when ${res.asked} is online.`, tone: 'info', duration: 6000 });
        return;
      }
      // what the steps chose beyond the project itself: the agent's provider, the people. A failure here leaves the
      // project made and says what is left to do by hand.
      const left: string[] = [];
      if (provider !== undefined) {
        const seat = res.room.topic ? res.seat : null;
        if (seat) await getApi().seatControl({ room: res.room.topic, agent: seat, seat: { provider } }).catch(() => left.push('the agent'));
      }
      for (const name of people ?? []) await getApi().addMember({ room: res.room.topic, name }).catch(() => left.push(name));
      if (left.length) toast({ title: 'Project ready.', description: `Could not add ${left.join(', ')}: add them from Members.`, tone: 'warning', duration: 8000 });
      else if (res.seat) toast({ title: 'Project ready.', description: `@${res.seat} is listening.`, tone: 'success' });
      // made here at once; its agent comes from the device chosen for it (2026-12-13: nobody waits on a computer)
      else if (res.starts) toast({ title: 'Project ready.', description: res.starts.online ? `The agent on ${res.starts.name} joins in a moment.` : `The agent on ${res.starts.name} joins when ${res.starts.name} is online.`, tone: 'success', duration: 6000 });
      else toast({ title: 'Project ready.', tone: 'success' });
      goConversation();
    },
    [actions, toast, goConversation],
  );
  const newProject = useCallback((prefill?: { name?: string; org?: string }) => setDialog({ mode: 'create', prefill }), []);

  const changeFolder = useCallback(async () => {
    const topic = state.selected.topic;
    if (!topic) return;
    const bridge = rkc();
    const bind = async (folder: string) => {
      await actions.bindFolder(topic, folder);
      toast({ title: 'Folder bound', description: folder, tone: 'success' });
    };
    if (bridge?.pickFolder) {
      try {
        const folder = await bridge.pickFolder();
        if (folder) await bind(folder);
      } catch (e) {
        toast({ title: 'Could not bind the folder', description: (e as Error).message, tone: 'danger' });
      }
      return;
    }
    setDialog({ mode: 'rebind', prefill: { folder: state.rooms[topic]?.folder ?? '' } });
  }, [actions, state.selected.topic, state.rooms, toast]);

  const newConversation = useCallback(async () => {
    const topic = state.selected.topic ?? state.roomOrder[0];
    if (!topic) return;
    try {
      await actions.createConversation(topic);
      goConversation();
      setTimeout(() => composerRef.current?.focus(), 50);
    } catch (e) {
      toast({ title: 'Could not create the conversation', description: (e as Error).message, tone: 'danger' });
    }
  }, [actions, state.selected.topic, state.roomOrder, goConversation, toast]);

  const shortcuts = useMemo(
    () => [
      { key: 'n', mod: true, handler: (e: KeyboardEvent) => { e.preventDefault(); void newConversation(); } },
      { key: 'k', mod: true, handler: (e: KeyboardEvent) => { e.preventDefault(); setDock('projects'); setTimeout(() => searchRef.current?.focus(), 30); } },
      { key: 'i', mod: true, handler: (e: KeyboardEvent) => { e.preventDefault(); toggleProject(); } },
    ],
    [newConversation, toggleProject, setDock],
  );
  useShortcuts(shortcuts);

  const openProfile = useCallback(
    (name: string) => {
      const topic = state.selected.topic ?? state.roomOrder.find((t) => (state.details[t]?.participants ?? []).some((p) => p.name === name)) ?? state.roomOrder[0];
      if (!topic) return;
      // from a conversation: it stays where it is under the profile, and Back returns to it (Guy, 2026-12-23: "hit back
      // it should return to the same chat I was in at the same place")
      setOverlay((o) => ({ kind: 'profile', topic, name, under: o.kind === 'conversation' || (o.kind === 'profile' && o.under) }));
    },
    [state.selected.topic, state.roomOrder, state.details],
  );
  const onProjectAction = useCallback((action: ProjectAction, topic: string) => setProjectDialog({ action, topic }), []);
  const openProjects = useCallback(
    (org?: string) => {
      if (org) setOrgFilter(org);
      setDock('projects');
    },
    [setDock],
  );

  const projectDialogRoom = projectDialog ? state.rooms[projectDialog.topic] : null;
  const removeMode: RemoveMode | null = projectDialog?.action === 'remove' || projectDialog?.action === 'delete' || projectDialog?.action === 'propose' ? projectDialog.action : null;
  const dialogs = (
    <>
      <NewProjectDialog
        open={!!dialog}
        mode={dialog?.mode ?? 'create'}
        prefill={dialog?.prefill}
        onClose={() => setDialog(null)}
        onCreate={createProject}
        onRebind={async (folder) => {
          if (!state.selected.topic) return;
          await actions.bindFolder(state.selected.topic, folder);
          toast({ title: 'Folder bound', description: folder, tone: 'success' });
        }}
      />
      <NewOrgDialog open={orgDialog} onClose={() => setOrgDialog(false)} onSubmit={(org) => setDialog({ mode: 'create', prefill: { org } })} />
      <RenameProjectDialog open={projectDialog?.action === 'rename'} name={projectDialogRoom?.name ?? ''} onClose={() => setProjectDialog(null)} onSubmit={async (name) => { await actions.renameRoom(projectDialog!.topic, name); toast({ title: 'Renamed', description: name, tone: 'success' }); }} />
      <MoveToOrgDialog open={projectDialog?.action === 'org'} current={projectDialogRoom?.app?.org ?? null} orgs={orgNames(orderedRooms(state))} onClose={() => setProjectDialog(null)} onSubmit={async (org) => { await actions.setRoomOrg(projectDialog!.topic, org); toast({ title: org ? `Moved to ${org}` : 'Removed from its organization', tone: 'success' }); }} />
      <RemoveProjectDialog
        open={removeMode !== null}
        mode={removeMode ?? 'remove'}
        room={projectDialogRoom}
        myRef={state.me?.ref}
        onClose={() => setProjectDialog(null)}
        onSubmit={async (files, copy) => {
          const topic = projectDialog!.topic;
          if (removeMode === 'propose') {
            const { asked } = await actions.proposeDelete(topic, files);
            toast({ title: 'Proposed', description: `Waiting for ${asked ?? 'the device that holds the space'} to approve. It is under Activity.`, tone: 'success' });
            return;
          }
          const res = await actions.removeRoom(topic, { everyone: removeMode === 'delete', files });
          toast(removalDone(removeMode ?? 'remove', copy, res));
          setOverlay({ kind: 'none' });
        }}
      />
    </>
  );

  const unread = needsYou(state.feed).length; // Home's count is its Notifications: what needs you
  // the phone's dock (Guy, 2026-12-08): the bell (Home: what needs your attention, with its count), the chats
  // (Projects), Peers, and you (the account, with the settings under it)
  const phoneDock: DockPage = dock === 'settings' ? 'account' : dock;
  const dockSize = (k: DockPage) => (phoneDock === k ? 32 : 30);
  const dockTone = (k: DockPage) => (phoneDock === k ? 'primary' : 'icon-strong');
  const dockItems: DockItem[] = [
    { key: 'home', icon: <Icon name="bell-solid" size={dockSize('home')} tone={dockTone('home')} emboss />, label: 'Home', badge: unread || undefined },
    { key: 'projects', icon: <Glyph name="chats-circle-solid" size={dockSize('projects') - 3} tone={dockTone('projects')} />, label: 'Chats' },
    { key: 'peers', icon: <Icon name="users-three-solid" size={dockSize('peers') - 3} tone={dockTone('peers')} emboss />, label: 'Peers' },
    // the account: your own picture, as PearKit draws a person (Guy, 2026-12-07: "a pear kit item for my peer or my account")
    { key: 'account', icon: <Avatar seed={state.me?.human ?? 'me'} size={dockSize('account')} label={(state.me?.human ?? 'me').slice(0, 1).toUpperCase()} />, label: 'Account' },
  ];

  const pageNode = (dockPage: DockPage) =>
    dockPage === 'home' ? (
      <HomePage phone={phone} onOpenProjects={openProjects} onOpenProfile={openProfile} onNavigate={goConversation} onSetup={openSetup} onNewProject={() => newProject()} onOpenAccount={() => setDock('account')} />
    ) : dockPage === 'projects' ? (
      <ProjectsPage phone={phone} orgFilter={orgFilter} onOrgFilter={setOrgFilter} onNewProject={newProject} onNewOrg={() => setOrgDialog(true)} onProjectAction={onProjectAction} onNavigate={goConversation} />
    ) : dockPage === 'peers' ? (
      <PeersPage phone={phone} onOpenProfile={openProfile} />
    ) : dockPage === 'account' || phone ? (
      <AccountPage phone={phone} />
    ) : (
      <SettingsPage phone={phone} dock />
    );

  const projectSettings = <ProjectPane phone={phone} onChangeFolder={changeFolder} onProjectAction={onProjectAction} onOpenProfile={openProfile} onSetup={openSetup} />;

  const profileBack = () => setOverlay(overlay.kind === 'profile' && overlay.under && state.selected.topic && state.selected.conv ? { kind: 'conversation' } : { kind: 'none' });
  const conversationNode = <ConversationPane phone={phone} glass={glass} tab={tab} onTab={setTab} onBack={phone ? conversationBack : undefined} onOpenProfile={openProfile} composerRef={composerRef} settings={projectSettings} onSetup={openSetup} />;
  const profileNode = overlay.kind === 'profile' ? <ProfilePage topic={overlay.topic} name={overlay.name} phone={phone} onMessage={messageIn} onBack={state.selected.topic && state.selected.conv && !phone ? () => setOverlay({ kind: 'conversation' }) : profileBack} /> : null;
  // On the phone a profile opened from a conversation lies over it: the conversation stays on the page, unseen, so
  // its tab and its place in the messages are the same after Back.
  const overlayNode =
    overlay.kind === 'conversation' || (phone && overlay.kind === 'profile' && overlay.under) ? (
      <View key="conversation" className="relative min-h-0 flex-1">
        <View className="min-h-0 flex-1" style={profileNode ? ({ visibility: 'hidden', pointerEvents: 'none' } as never) : undefined} aria-hidden={!!profileNode}>
          {conversationNode}
        </View>
        {profileNode ? <View style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}>{profileNode}</View> : null}
      </View>
    ) : (
      profileNode
    );

  // a fresh install: nothing is shown until the daemon has said whether the first-run steps are done, so the shell
  // does not flash for the seconds the Claude CLI takes to answer the first time
  if (state.ready && state.setup === null && state.roomOrder.length === 0) return <AppWindow>{null}</AppWindow>;

  if (needsSetup(state.setup) || setupOpen) {
    return (
      <AppWindow>
        <SetupFlow onDone={() => setSetupOpen(false)} onClose={setupOpen && state.setup?.done ? () => setSetupOpen(false) : undefined} />
      </AppWindow>
    );
  }

  if (glass) {
    // Guy, 2026-12-16: one dock that stays; in a conversation it is the way back and the three tabs. The pages a
    // little bigger ("maybe like 15 or 20% ... someone like my dad will have an even harder time").
    const on = (k: DockPage) => phoneDock === k;
    const glassItems = [
      { key: 'home', label: 'Home', icon: <Icon name="bell-solid" size={34} tone={on('home') ? 'primary' : 'icon-strong'} emboss />, badge: unread || undefined },
      { key: 'projects', label: 'Chats', icon: <Glyph name="chats-circle-solid" size={32} tone={on('projects') ? 'primary' : 'icon-strong'} /> },
      { key: 'peers', label: 'Peers', icon: <Icon name="users-three-solid" size={32} tone={on('peers') ? 'primary' : 'icon-strong'} emboss /> },
      { key: 'account', label: 'Account', icon: <Avatar seed={state.me?.human ?? 'me'} size={34} label={(state.me?.human ?? 'me').slice(0, 1).toUpperCase()} /> },
    ];
    const layoutBars = overlay.kind === 'conversation' ? layoutOption ?? 0 : 0;
    const glassTabs = CONVERSATION_TABS.map((t) => ({ key: t.key, label: t.label, icon: <Icon name={t.icon as never} size={28} tone={tab === t.key ? 'primary' : 'icon-strong'} emboss /> }));
    return (
      <AppWindow>
        <View className="relative min-h-0 flex-1">
          {overlayNode ?? (
            <div style={{ zoom: 1.15, flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }} data-testid="glass-page">
              {pageNode(phoneDock)}
            </div>
          )}
          {/* the proposal `layout`: a conversation brings its own bars (LayoutChrome), so the dock is not drawn there */}
          {layoutBars ? null : <GlassDock
            mode={overlay.kind === 'conversation' ? 'conversation' : overlay.kind === 'profile' ? 'back' : 'home'}
            items={glassItems}
            value={phoneDock}
            onChange={(k) => setDock(k as DockPage)}
            travels="projects"
            tabs={glassTabs}
            tab={tab}
            onTab={(k) => setTab(k as ConversationTab)}
            onBack={overlay.kind === 'profile' ? profileBack : conversationBack}
            backIcon={<Icon name="chevron-left" size={30} tone="icon-strong" emboss />}
            // it stays while the keyboard is up, just over it (Guy, 2026-12-16: "the dock needs to be there")
            bottom={glassDockBottom(keyboard)}
            // the proposal `typing`: the dock steps aside while the field is written in
            hidden={typingNow && overlay.kind === 'conversation'}
          />}
          <DebugSyncBubble phone />
          {/* over the dock; in a conversation under its header, so the field and what sits over it stay in sight */}
          {overlay.kind === 'conversation' ? <ProposalBar top={`calc(${SAFE_TOP} + ${layoutBars ? layoutRoom(layoutBars, { keyboard, writing: false }).bar : 74}px)`} /> : <ProposalBar bottom={keyboard ? 70 : 96} />}
        </View>
        {dialogs}
      </AppWindow>
    );
  }

  if (phone) {
    return (
      <AppWindow>
        <View className="relative min-h-0 flex-1">
          {overlayNode ?? pageNode(phoneDock)}
          {overlay.kind === 'none' ? <Dock items={dockItems} value={phoneDock} onChange={(k) => setDock(k as DockPage)} placement="float" size="lg" labels={false} inset={DOCK_LIFT - 12} style={{ paddingHorizontal: DOCK_SIDE }} /> : null}
          <DebugSyncBubble phone />
          <ProposalBar bottom={overlay.kind === 'none' ? 104 : 92} />
        </View>
        {dialogs}
      </AppWindow>
    );
  }

  // The proposal `desktop` (the computer, like the phone): the window drawn by one of its five shells.
  if (desktopOption) {
    const deskItems = [
      { key: 'home', label: 'Home', icon: <Icon name="bell-solid" size={26} tone={phoneDock === 'home' && overlay.kind !== 'conversation' ? 'primary' : 'icon-strong'} emboss />, badge: unread || undefined },
      { key: 'projects', label: 'Chats', icon: <Glyph name="chats-circle-solid" size={25} tone={phoneDock === 'projects' && overlay.kind !== 'conversation' ? 'primary' : 'icon-strong'} /> },
      { key: 'peers', label: 'Peers', icon: <Icon name="users-three-solid" size={25} tone={phoneDock === 'peers' && overlay.kind !== 'conversation' ? 'primary' : 'icon-strong'} emboss /> },
      { key: 'account', label: 'Account', icon: <Avatar seed={state.me?.human ?? 'me'} size={26} label={(state.me?.human ?? 'me').slice(0, 1).toUpperCase()} /> },
    ];
    return (
      <AppWindow>
        <DesktopShell
          option={desktopOption}
          page={(k) => pageNode(k)}
          conversation={(glassHeader) => <ConversationPane phone={false} glass={glassHeader} tab={tab} onTab={setTab} onOpenProfile={openProfile} composerRef={composerRef} settings={projectSettings} onSetup={openSetup} />}
          inConv={overlay.kind === 'conversation' && !!state.selected.conv}
          place={phoneDock}
          onPlace={(k) => setDock(k)}
          items={deskItems}
          tab={tab}
          onTab={setTab}
          onOpenConv={goConversation}
          onLeaveConv={closeOverlay}
        />
        {dialogs}
        <DebugSyncBubble phone={false} />
        <ProposalBar bottom={130} />
      </AppWindow>
    );
  }

  // Desktop: the sidebar's tab is the dock page; Settings and a profile take the middle; otherwise the conversation.
  const middle =
    dock === 'settings' ? (
      <SettingsPage phone={false} onBack={() => setDock(state.selected.conv ? 'projects' : 'home')} />
    ) : dock === 'account' ? (
      <AccountPage phone={false} />
    ) : overlay.kind === 'profile' ? (
      overlayNode
    ) : dock === 'peers' ? (
      <PeersPage phone={false} onOpenProfile={openProfile} />
    ) : state.selected.topic && state.selected.conv ? (
      <ConversationPane phone={false} tab={tab} onTab={setTab} onOpenProfile={openProfile} composerRef={composerRef} settings={projectSettings} onSetup={openSetup} />
    ) : (
      <Pane glow>
        <PaneHeader title="rKeyChat" subtitle={state.ready ? 'Pick a conversation' : 'Connecting…'} dragRegion />
        {needsAgent(state.setup) ? (
          <View className="w-full max-w-[560px] self-center px-4 pt-4">
            <CalloutBlock icon="robot" title="Connect your AI" description="Projects need an agent. Log in with Claude, or add PPQ, OpenRouter or llama.cpp." action={{ label: 'Set up', onPress: openSetup }} />
          </View>
        ) : null}
        <EmptyState icon="message" title={state.roomOrder.length ? 'Pick a conversation' : 'Start with a project'} description={state.roomOrder.length ? 'Choose one under Projects, or press ⌘N.' : 'Press + under Projects, or drop a folder on the sidebar.'} />
      </Pane>
    );

  return (
    <AppWindow>
      <DesktopSidebar tab={dock} onTab={setDock} orgFilter={orgFilter} onOrgFilter={setOrgFilter} onNewProject={newProject} onNewOrg={() => setOrgDialog(true)} onProjectAction={onProjectAction} onOpenProfile={openProfile} searchRef={searchRef} onSetup={openSetup} />
      {middle}
      {dialogs}
      <DebugSyncBubble phone={false} />
      <ProposalBar bottom={24} />
    </AppWindow>
  );
}

export default App;
