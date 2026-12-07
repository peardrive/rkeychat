/**
 * Home's blocks: the ways to start, what needs you, the notifications (Activity folded into Home, Guy 2026-12-07:
 * "combine the notifications and the home page into one"), recent conversations, organizations, who is online.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { getApi } from '../api';
import { ActivityFeed, Avatar, Button, CalloutBlock, EmptyState, HomeBlock, HomeGrid, PresenceRow, StartTiles, Text, cn, useToast, type ActivityItem } from '../kit';
import { needsAgent } from '../store/setup';
import { useStore } from '../store/context';
import { feedUnread, type FeedItem } from '../store/feed';
import { needsYou, notificationsOf, onlineNow, orgSummaries, recentConversations } from '../store/home';
import { orderedRooms } from '../store/selectors';
import type { Person } from '../types';
import { RecentList } from './ActivityPage';
import { ApprovalDialog, opensDialog, toActivityItems } from './feed';
import { JoinDialog, WaitingKnocks } from './Invitations';

export interface HomeBlocksProps {
  /** Open Projects, filtered to an organization (or all). */
  onOpenProjects: (org?: string) => void;
  onOpenProfile?: (name: string) => void;
  onNavigate?: () => void;
  compact?: boolean;
  /** Open the first-run flow again (the standing "Connect your AI" notice). */
  onSetup?: () => void;
  /** "Create new": the new project dialog. */
  onNewProject?: () => void;
}

/** HomeGrid lays a child out by its `size`: the start tiles and the knocks take a whole row. */
function Row({ size: _size, children }: { size?: 'wide'; children: React.ReactNode }) {
  return <View className="w-full gap-2">{children}</View>;
}

/** HomeGrid lays a child out by its `size`; the notice takes a whole row. */
function SetupCallout({ size: _size, ...props }: React.ComponentProps<typeof CalloutBlock> & { size?: 'wide' }) {
  return <CalloutBlock {...props} />;
}

export function HomeBlocks({ onOpenProjects, onOpenProfile, onNavigate, compact, onSetup, onNewProject }: HomeBlocksProps) {
  const { state, actions, dispatch } = useStore();
  const { toast } = useToast();
  const [joining, setJoining] = useState(false);
  const openJoined = (name: string) => {
    const r = Object.values(state.rooms).find((x) => x.name === name);
    if (r) void actions.select(r.topic, 'main').then(() => onNavigate?.());
  };
  const [approval, setApproval] = useState<FeedItem | null>(null);
  const [people, setPeople] = useState<{ local: Person[]; known: Person[] } | null>(null);

  useEffect(() => {
    getApi().people().then(setPeople).catch(() => {});
  }, []);

  const grant = useCallback((topic: string, wake?: boolean) => actions.loginGrant(topic, wake).then(() => toast({ title: 'Let in', tone: 'success' })).catch((e) => toast({ title: 'Could not let them in', description: (e as Error).message, tone: 'danger' })), [actions, toast]);
  const deny = useCallback((topic: string) => actions.loginDeny(topic).catch((e) => toast({ title: 'Could not answer', description: (e as Error).message, tone: 'danger' })), [actions, toast]);
  const answer = useCallback((topic: string, ask: string, choice: string) => actions.answerAsk(topic, ask, choice).then(() => toast({ title: choice.startsWith('allow') ? 'Allowed' : 'Denied', tone: 'success' })).catch((e) => toast({ title: 'Could not answer', description: (e as Error).message, tone: 'danger' })), [actions, toast]);
  const needs = useMemo(() => needsYou(state.feed), [state.feed]);
  const needsItems = useMemo(() => toActivityItems(needs, grant, answer, setApproval), [needs, grant, answer]);
  const openItem = (item: ActivityItem) => {
    const f = state.feed.find((x) => x.id === item.id);
    if (f && opensDialog(f)) return setApproval(f);
    void actions.openFeedItem(item.id);
    onNavigate?.();
  };
  const recent = useMemo(() => recentConversations(state, compact ? 3 : 5), [state]);
  const rooms = orderedRooms(state);
  const orgs = useMemo(() => orgSummaries(rooms), [rooms]);
  const online = useMemo(() => onlineNow(state, people), [state, people]);
  const unread = feedUnread(state.feed);
  const [allNotes, setAllNotes] = useState(false);
  const notes = useMemo(() => notificationsOf(state.feed, allNotes ? null : compact ? 6 : 10), [state.feed, allNotes, compact]);
  // what this block counts is what it shows: the approvals and mentions are counted in Needs you above it
  const noteUnread = useMemo(() => notificationsOf(state.feed).items.filter((f) => f.unread).length, [state.feed]);
  const noteItems = useMemo(() => toActivityItems(notes.items, grant, answer, setApproval), [notes.items, grant, answer]);

  return (
    <HomeGrid columns={compact ? 1 : undefined}>
      {/* the two ways to start, as on PearDrive's home: new on the left, join with a key on the right (Guy, 2026-12-04) */}
      <Row size="wide">
        <StartTiles
          compact={compact}
          tiles={[
            { key: 'new', icon: 'add', title: 'Create new', subtitle: 'A project, in a folder of yours', onPress: () => onNewProject?.(), testID: 'start-new' },
            { key: 'join', icon: 'link', title: 'Join with key', subtitle: window.rkcMobile ? 'Scan or paste an invitation' : 'Paste an invitation someone sent you', onPress: () => setJoining(true), testID: 'start-join' },
          ]}
        />
        <WaitingKnocks onOpen={openJoined} />
      </Row>
      {needsAgent(state.setup) && onSetup ? <SetupCallout size="wide" icon="robot" title="Connect your AI" description="Projects need an agent. Log in with Claude, or add PPQ, OpenRouter or llama.cpp." action={compact ? undefined : { label: 'Set up', onPress: onSetup }} onPress={onSetup} /> : null}
      <HomeBlock title="Needs you" icon="alert-circle" size="wide" count={needs.length || undefined}>
        {needs.length ? (
          <ActivityFeed items={needsItems} onOpen={openItem} compact groupByDay={false} showWhere={!compact} />
        ) : (
          <Text variant="caption" tone="subtle">
            Nothing waiting on you.
          </Text>
        )}
      </HomeBlock>

      <HomeBlock title="Notifications" icon="bell-fill" size="wide" count={noteUnread || undefined} action={noteUnread ? { label: `Mark ${noteUnread} read`, onPress: () => dispatch({ type: 'feedOpenAll' }) } : undefined}>
        <View testID="home-notifications">
          <ActivityFeed items={noteItems} onOpen={openItem} compact={compact} groupByDay={!compact} showWhere emptyState={<EmptyState icon="bell-fill" title="Nothing new" description="Mentions, finished turns, new projects and conversations, and files land here." className="py-4" />} />
          {notes.more ? <Button label={`Show ${notes.more} more`} variant="ghost" size="sm" onPress={() => setAllNotes(true)} className="self-start" testID="home-notifications-more" /> : null}
        </View>
      </HomeBlock>

      <HomeBlock title="Recent" icon="message-fill" size="wide">
        <RecentList items={recent} onNavigate={onNavigate} />
      </HomeBlock>

      <HomeBlock title="Organizations" icon="group" action={{ label: 'All', onPress: () => onOpenProjects() }}>
        {orgs.length ? (
          <View className="flex-row flex-wrap gap-x-3 gap-y-2">
            {orgs.map((o) => (
              <Pressable key={o.name} accessibilityRole="button" accessibilityLabel={`${o.name} projects`} onPress={() => onOpenProjects(o.name)} className={cn('w-[56px] items-center gap-1', Platform.OS === 'web' && 'cursor-pointer')}>
                <Avatar seed={o.seed} size={40} label={o.name} />
                <Text variant="micro" numberOfLines={1} className="max-w-full">
                  {o.name}
                </Text>
                <Text variant="micro" tone="subtle">
                  {o.count}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : (
          <Text variant="caption" tone="subtle">
            None yet. Projects can be grouped under one.
          </Text>
        )}
      </HomeBlock>

      <HomeBlock title="Online" icon="people">
        <PresenceRow people={online.map((p) => ({ ...p, avatar: { seed: p.id } }))} max={compact ? 6 : 10} size={36} onPress={onOpenProfile ? (id) => onOpenProfile(id) : undefined} />
      </HomeBlock>

      <ApprovalDialog item={approval} onClose={() => setApproval(null)} onGrant={grant} onDeny={deny} onAnswer={answer} />
      <JoinDialog open={joining} onClose={() => setJoining(false)} />
    </HomeGrid>
  );
}
