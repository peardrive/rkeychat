/**
 * The desktop sidebar: Home and Projects as small tabs at the top; the body shows Home's blocks (the notifications
 * among them since 2026-12-07) or the Projects (organization tabs + list). Settings and the Account, at the bottom
 * left, open their page in the middle.
 */
import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { rkc, type TextInputRef } from '../hooks';
import { ALL_ORGS, Avatar, DropZone, IconButton, MenuButton, OrgTabs, SearchField, SegmentedControl, Sidebar, SidebarContent, SidebarFooter, SidebarHeader, SidebarItem, SidebarSpacer, SidebarToggle, UpdateNotice, useSidebar, useToast, type DroppedItem, type MenuItem } from '../kit';
import { noticeOf } from '../store/updates';
import { useStore } from '../store/context';
import { needsYou } from '../store/home';
import { filterByOrg, orgTabs, writeOrgFilter, type DockPage, type OrgFilter } from '../store/nav';
import { folderName, orderedRooms } from '../store/selectors';
import { HomeBlocks } from './HomeBlocks';
import { JoinDialog } from './Invitations';
import { ProjectList, type ProjectAction } from './ProjectList';

const WIDTH_KEY = 'rkc.app.sidebar';

export interface DesktopSidebarProps {
  tab: DockPage;
  onTab: (t: DockPage) => void;
  orgFilter: OrgFilter;
  onOrgFilter: (f: OrgFilter) => void;
  onNewProject: (prefill?: { name?: string; org?: string }) => void;
  onNewOrg: () => void;
  onProjectAction: (action: ProjectAction, topic: string) => void;
  onOpenProfile: (name: string) => void;
  searchRef: React.RefObject<TextInputRef | null>;
  onSetup?: () => void;
}

export function DesktopSidebar({ tab, onTab, orgFilter, onOrgFilter, onNewProject, onNewOrg, onProjectAction, onOpenProfile, searchRef, onSetup }: DesktopSidebarProps) {
  const { state, actions } = useStore();
  const { toast } = useToast();
  const [width, setWidth] = useState(() => Number(localStorage.getItem(WIDTH_KEY)) || 300);
  const [query, setQuery] = useState('');
  const rooms = orderedRooms(state);
  const tabs = useMemo(() => orgTabs(rooms), [rooms]);
  const current = tabs.some((t) => t.key === orgFilter) ? orgFilter : 'all';
  const shown = useMemo(() => filterByOrg(rooms, current), [rooms, current]);
  const unread = needsYou(state.feed).length; // Home's count is its Notifications: what needs you

  const [joining, setJoining] = useState(false);
  const plusItems: MenuItem[] = [
    { key: 'project', label: 'New project', icon: 'folder', onSelect: () => onNewProject(current !== 'all' && current !== 'none' ? { org: current } : undefined) },
    { key: 'org', label: 'New organization', icon: 'group', onSelect: onNewOrg },
    // Guy, 2026-12-25: "nor a way to join one in the projects tab ... add a 'join with key' option there as well"
    { key: 'join', label: 'Join with key', icon: 'key-solid' as never, onSelect: () => setJoining(true) },
  ];


  const onDrop = async (items: DroppedItem[]) => {
    const dir = items.find((i) => i.kind === 'directory') ?? items[0];
    if (!dir) return;
    const path = dir.file ? rkc()?.pathForFile?.(dir.file) : null;
    if (!path) return onNewProject({ name: dir.name.replace(/\.[^.]+$/, '') });
    try {
      const res = await actions.createProject({ folder: path, name: folderName(path) });
      if (!('pending' in res)) toast({ title: 'Project ready.', description: res.seat ? `@${res.seat} is listening.` : undefined, tone: 'success' });
    } catch (e) {
      toast({ title: 'Could not create the project', description: (e as Error).message, tone: 'danger' });
    }
  };

  return (
    <Sidebar resizable width={width} maxWidth={460} minWidth={240} onWidthChange={setWidth} onResizeEnd={(w) => localStorage.setItem(WIDTH_KEY, String(w))} contentClassName="px-2.5">
      <DropZone onDrop={onDrop} overlay="Drop a folder to start a project" className="w-full min-h-0 flex-1">
        <SidebarHeader className="px-1.5">
          {/* the desktop app keeps macOS's own traffic lights (titleBarStyle hiddenInset); PearKit's drawn ones are for a
              frameless window with the window bridge, which rKeyChat does not attach, so they sat beside the real ones
              and did nothing (Guy, 2026-11-25). Only room is left for the real ones. */}
          {rkc()?.desktop && rkc()?.platform === 'darwin' ? <View style={{ width: 58 }} /> : null}
          <SidebarSpacer />
          <SidebarToggle />
        </SidebarHeader>
        <Tabs tab={tab} onTab={onTab} unread={unread} />
        <Body
          tab={tab}
          query={query}
          setQuery={setQuery}
          searchRef={searchRef}
          tabs={tabs}
          current={current}
          onOrgFilter={(k) => { onOrgFilter(k); writeOrgFilter(k); }}
          onNewOrg={onNewOrg}
          plusItems={plusItems}
          shown={shown}
          onProjectAction={onProjectAction}
          onOpenProfile={onOpenProfile}
          onTabChange={onTab}
          onSetup={onSetup}
          onNewProject={() => onNewProject(current !== 'all' && current !== 'none' ? { org: current } : undefined)}
        />
        {/* the bottom left: a version waiting, then Settings (Guy, 2026-11-25: "move settings down to the bottom left") */}
        <SidebarFooter className="pt-2">
          <UpdateBanner />
          <SettingsEntry active={tab === 'settings'} onPress={() => onTab('settings')} />
          <AccountEntry active={tab === 'account'} onPress={() => onTab('account')} />
        </SidebarFooter>
      </DropZone>
      <JoinDialog open={joining} onClose={() => setJoining(false)} />
    </Sidebar>
  );
}

/** A newer version waits: one press downloads it, installs it and restarts the app (pearkit UpdateNotice, docs/updates.md). */
function UpdateBanner() {
  const { state, actions } = useStore();
  const { collapsed } = useSidebar();
  const n = noticeOf(state.updates);
  if (!n) return null;
  return (
    <View className={collapsed ? 'items-center pb-1' : 'w-full pb-1'}>
      <UpdateNotice version={n.version} behind={n.behind} state={n.state} progress={n.progress} error={n.error} onPress={() => void actions.installUpdate().catch(() => {})} />
    </View>
  );
}

/** Settings at the bottom left: a row when the sidebar is open, the gear alone when it is collapsed. */
function SettingsEntry({ active, onPress }: { active: boolean; onPress: () => void }) {
  const { collapsed } = useSidebar();
  if (collapsed) return <IconButton icon="gear-solid" size="sm" active={active} tooltip={{ label: 'Settings', placement: 'right' }} onPress={onPress} />;
  return <SidebarItem label="Settings" icon="gear-solid" selected={active} onPress={onPress} />;
}

/** The account, under Settings: your picture and name; the picture alone when the sidebar is collapsed. */
function AccountEntry({ active, onPress }: { active: boolean; onPress: () => void }) {
  const { collapsed } = useSidebar();
  const { state } = useStore();
  const name = state.me?.human ?? 'Account';
  const avatar = <Avatar seed={name} size={collapsed ? 22 : 20} label={name.slice(0, 1).toUpperCase()} />;
  if (collapsed) return <IconButton icon={avatar} size="sm" active={active} tooltip={{ label: 'Account', placement: 'right' }} onPress={onPress} />;
  return <SidebarItem label={name} icon={avatar} selected={active} onPress={onPress} />;
}

function Tabs({ tab, onTab, unread }: { tab: DockPage; onTab: (t: DockPage) => void; unread: number }) {
  const { collapsed } = useSidebar();
  if (collapsed) {
    return (
      <View className="items-center gap-1">
        <IconButton icon="bell-solid" size="sm" active={tab === 'home'} tooltip={{ label: `Home${unread ? ` · ${unread}` : ''}`, placement: 'right' }} onPress={() => onTab('home')} />
        <IconButton icon={'chats-circle-solid' as never} size="sm" active={tab === 'projects'} tooltip={{ label: 'Projects', placement: 'right' }} onPress={() => onTab('projects')} />
        <IconButton icon={'users-three-solid' as never} size="sm" active={tab === 'peers'} tooltip={{ label: 'Peers', placement: 'right' }} onPress={() => onTab('peers')} />
      </View>
    );
  }
  // the four tabs span the sidebar's width at the larger size; the debug-notes button is the one in the page
  // header's top right, not a second one here (Guy, 2026-11-25)
  return (
    <View className="w-full px-0.5 pb-2.5">
      <SegmentedControl
        fullWidth
        size="md"
        value={tab === 'projects' || tab === 'peers' ? tab : 'home'}
        onChange={(v) => onTab(v as DockPage)}
        options={[
          // the dock's glyphs (Guy, 2026-12-08: "home and project header/tab icons should update to match those in the mobile")
          { value: 'home', icon: 'bell-solid', label: unread ? String(unread) : undefined, accessibilityLabel: 'Home' },
          { value: 'projects', icon: 'chats-circle-solid' as never, accessibilityLabel: 'Projects' },
          // Peers on the desktop too (Guy, 2026-12-08: "I can't actually get the functionality of the options if those
          // elements aren't updated on desktop as well"): the page opens in the middle, the sidebar keeps Home
          { value: 'peers', icon: 'users-three-solid' as never, accessibilityLabel: 'Peers' },
        ]}
      />
    </View>
  );
}

function Body({ tab, query, setQuery, searchRef, tabs, current, onOrgFilter, onNewOrg, plusItems, shown, onProjectAction, onOpenProfile, onTabChange, onSetup, onNewProject }: { onSetup?: () => void; onNewProject?: () => void; tab: DockPage; query: string; setQuery: (q: string) => void; searchRef: React.RefObject<TextInputRef | null>; tabs: ReturnType<typeof orgTabs>; current: OrgFilter; onOrgFilter: (f: OrgFilter) => void; onNewOrg: () => void; plusItems: MenuItem[]; shown: ReturnType<typeof filterByOrg>; onProjectAction: (a: ProjectAction, t: string) => void; onOpenProfile: (n: string) => void; onTabChange: (t: DockPage) => void }) {
  const { collapsed } = useSidebar();
  if (collapsed) return null;
  if (tab === 'home' || tab === 'peers') {
    return (
      <SidebarContent className="pb-3">
        <HomeBlocks compact onOpenProjects={(org) => { if (org) onOrgFilter(org); onTabChange('projects'); }} onOpenProfile={onOpenProfile} onSetup={onSetup} onNewProject={onNewProject} onOpenAccount={() => onTabChange('account')} />
      </SidebarContent>
    );
  }
  return (
    <>
      <View className="w-full flex-row items-center gap-1.5 px-0.5 pb-1.5">
        <View className="min-w-0 flex-1">
          <SearchField ref={searchRef} value={query} onChangeText={setQuery} placeholder="Search" shortcut="⌘K" />
        </View>
        <MenuButton icon="add" items={plusItems} size="sm" tooltip="New project, organization, or join with key" accessibilityLabel="New" testID="projects-plus" />
      </View>
      <OrgTabs size="sm" className="-mx-2.5" items={tabs.filter((t) => t.key !== 'all').map((t) => ({ key: t.key, name: t.name, count: t.count, avatar: { seed: `org:${t.key}` } }))} value={current === 'all' ? ALL_ORGS : current} onChange={(k) => onOrgFilter(k === ALL_ORGS ? 'all' : k)} onAdd={onNewOrg} />
      <SidebarContent className="pb-3 pt-1">
        <ProjectList rooms={shown} query={query} grouped={current === 'all'} onProjectAction={onProjectAction} />
      </SidebarContent>
    </>
  );
}
