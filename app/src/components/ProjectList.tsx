/**
 * The projects, grouped by organization, each with its conversations. A + on a project makes a conversation.
 * Every row has its actions three ways: ⋯ on the row, a right click (or a long press), and on a phone a slide to
 * the left. A project: Rename, Move to organization, and the removals this device may do (removalRole). A
 * conversation: Rename, Archive, Delete. Used by the phone's Projects page and the desktop sidebar.
 */
import React, { useCallback, useMemo, useState } from 'react';
import { View } from 'react-native';
import { isTouch } from '../hooks';
import { Button, CountBadge, Dialog, IconButton, Menu, OptionsPad, SidebarGroupRow, SidebarSection, SidebarThreadItem, SwipeRow, Text, TextField, useToast, type MenuItem, type SwipeAction, previewWords } from '../kit';
import { useStore } from '../store/context';
import { byActivity, convTitle, folderName, groupByOrg, lastActivity, homeOf, removalRole, roomIsThinking, thinkingIn, unreadIn, unreadInRoom, visibleConvs } from '../store/selectors';
import { shortTime } from '../time';
import type { Conversation, RoomSummary } from '../types';
import { JoinCodeDialog } from './Invitations';

const OPEN_KEY = 'rkc.app.groups';

function readOpen(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(OPEN_KEY) ?? '{}');
  } catch {
    return {};
  }
}

/** `remove`: from this device (for a member, leaving). `delete`: the space, for everyone. `propose`: ask the device that can. */
export type ProjectAction = 'rename' | 'org' | 'remove' | 'delete' | 'propose';

export interface ProjectListProps {
  rooms: RoomSummary[];
  query?: string;
  /** Group under organization headings (off when the list is already filtered to one). */
  grouped?: boolean;
  phone?: boolean;
  onNavigate?: () => void;
  onProjectAction: (action: ProjectAction, topic: string) => void;
  emptyText?: string;
}

/**
 * Where a press happened, for the menu to hang from it: under the pressed button when the page can say where that
 * is, else the finger's point. Undefined lets the menu open in the middle (it once opened in the top corner, under
 * the phone's status bar: Guy, 2026-11-28).
 */
function pressPoint(e: unknown): { x: number; y: number } | undefined {
  const ev = e as { currentTarget?: { getBoundingClientRect?: () => DOMRect }; nativeEvent?: { pageX?: number; pageY?: number } } | undefined;
  const r = ev?.currentTarget?.getBoundingClientRect?.();
  if (r && r.width) return { x: r.right, y: r.bottom + 4 };
  const n = ev?.nativeEvent;
  if (typeof n?.pageX === 'number' && typeof n?.pageY === 'number') return { x: n.pageX, y: n.pageY + 8 };
  return undefined;
}

/**
 * The menu of a row hangs from the row's own ⋯, however it was asked for: a right click or a long press anywhere on
 * the row opens it where pressing ⋯ would ("as if I've hit these three dots": Guy, 2026-11-30; a right click used to
 * open it in the middle of the window). `label` is the ⋯ button's accessibility label. A row with no ⋯ (a phone's
 * conversation row) falls back to where the press was.
 */
export function rowAnchor(e: unknown, label: string): { x: number; y: number } | undefined {
  const ev = e as { currentTarget?: unknown; target?: unknown; nativeEvent?: { target?: unknown } } | undefined;
  const from = [ev?.currentTarget, ev?.target, ev?.nativeEvent?.target].find((n) => !!n && typeof (n as Element).closest === 'function') as Element | undefined;
  // the slide's own "More" sits beside the row, not in it: look in the row it slid
  const row = from?.closest('[data-project], [data-conversation]') ?? from?.closest('[data-swipe]')?.querySelector('[data-project], [data-conversation]');
  const more = row ? Array.from(row.querySelectorAll('[aria-label]')).find((n) => n.getAttribute('aria-label') === label) : undefined;
  const r = more?.getBoundingClientRect();
  if (r && r.width) {
    // a row still slid aside is on its way back: hang the menu where its ⋯ will be
    const slid = row?.closest('[data-swipe]')?.lastElementChild;
    const dx = slid && typeof DOMMatrixReadOnly !== 'undefined' ? new DOMMatrixReadOnly(getComputedStyle(slid).transform).m41 || 0 : 0;
    return { x: r.right - dx, y: r.bottom + 4 };
  }
  return pressPoint(e);
}

type RowMenu = { topic: string; conv?: string; at?: { x: number; y: number } };

export function ProjectList({ rooms, query = '', grouped = true, phone, onNavigate, onProjectAction, emptyText }: ProjectListProps) {
  const { state, actions } = useStore();
  const { toast } = useToast();
  const [open, setOpen] = useState<Record<string, boolean>>(readOpen);
  const [rowMenu, setRowMenu] = useState<RowMenu | null>(null);
  // "Invite someone" in a project's menu (Guy, 2026-12-28): the code to join that project, shown at once
  const [inviteTo, setInviteTo] = useState<string | null>(null);
  // a conversation being renamed, or one with messages about to be deleted
  const [convDialog, setConvDialog] = useState<{ kind: 'rename' | 'delete'; topic: string; conv: Conversation; value: string; busy?: boolean; error?: string } | null>(null);
  const touch = isTouch();
  const q = query.trim().toLowerCase();

  const toggle = (topic: string) =>
    setOpen((o) => {
      const next = { ...o, [topic]: o[topic] === false };
      try {
        localStorage.setItem(OPEN_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  const isOpen = (topic: string) => open[topic] !== false;

  const select = useCallback(
    (topic: string, conv: string) => {
      void actions.select(topic, conv);
      onNavigate?.();
    },
    [actions, onNavigate],
  );

  const newConversation = async (topic: string) => {
    try {
      await actions.createConversation(topic);
      onNavigate?.();
    } catch (e) {
      toast({ title: 'Could not create the conversation', description: (e as Error).message, tone: 'danger' });
    }
  };

  const archiveConversation = async (topic: string, c: Conversation) => {
    try {
      await actions.archiveConversation(topic, c.conv, true);
      toast({ title: 'Conversation archived', description: 'Find it under Archived in the project.', action: { label: 'Undo', onPress: () => void actions.archiveConversation(topic, c.conv, false) } });
    } catch (e) {
      toast({ title: 'Could not archive', description: (e as Error).message, tone: 'danger' });
    }
  };

  // Deleting says what it did and offers the way back; a conversation with messages is asked about first.
  const deleteNow = async (topic: string, c: Conversation) => {
    try {
      await actions.deleteConversation(topic, c.conv);
      toast({ title: 'Conversation deleted', description: convTitle(c), action: { label: 'Undo', onPress: () => void actions.deleteConversation(topic, c.conv, false).catch((e) => toast({ title: 'Could not bring it back', description: (e as Error).message, tone: 'danger' })) } });
    } catch (e) {
      toast({ title: 'Could not delete', description: (e as Error).message, tone: 'danger' });
    }
  };
  const deleteConversation = (topic: string, c: Conversation) => {
    if (c.count > 0 || c.last) setConvDialog({ kind: 'delete', topic, conv: c, value: '' });
    else void deleteNow(topic, c);
  };

  const submitConvDialog = async () => {
    const d = convDialog;
    if (!d || d.busy) return;
    if (d.kind === 'delete') {
      setConvDialog(null);
      return void deleteNow(d.topic, d.conv);
    }
    const t = d.value.trim();
    if (!t) return setConvDialog({ ...d, error: 'A conversation needs a name.' });
    if (t === convTitle(d.conv)) return setConvDialog(null);
    setConvDialog({ ...d, busy: true });
    try {
      await actions.renameConversation(d.topic, d.conv.conv, t);
      setConvDialog(null);
    } catch (e) {
      setConvDialog({ ...d, busy: false, error: (e as Error).message });
    }
  };

  const matches = (r: RoomSummary) => {
    if (!q) return true;
    if (r.name.toLowerCase().includes(q) || folderName(r.folder).toLowerCase().includes(q) || (r.app?.org ?? '').toLowerCase().includes(q)) return true;
    return (state.convs[r.topic] ?? []).some((c) => convTitle(c).toLowerCase().includes(q));
  };

  const renderGroup = (r: RoomSummary) => {
    const convs = visibleConvs(state, r.topic).filter((c) => !q || convTitle(c).toLowerCase().includes(q) || r.name.toLowerCase().includes(q));
    const selectedHere = state.selected.topic === r.topic;
    // one conversation (its own): the project is one row, and a tap opens it. A second conversation makes it a group
    // again (Guy, 2026-12-13: "until you have multiple conversations, it looks like one")
    const single = !q && !r.closed && convs.length <= 1 && (convs[0]?.conv ?? 'main') === 'main';
    const only = single ? convs[0] ?? null : null;
    const expanded = !single && (isOpen(r.topic) || !!q);
    const home = homeOf(r, state.me?.ref);
    const place = r.folder ? (home.here || !home.name ? folderName(r.folder) : `${folderName(r.folder)} · on ${home.name}`) : home.name && !home.here ? `on ${home.name}` : undefined;
    // a space its owner deleted: what is here can be read, nothing more
    const subtitle = r.closed ? `Deleted by ${r.closed.by === state.me?.human ? 'you' : `@${r.closed.by}`}` : only?.last ? `${only.last.name}: ${previewWords(only.last.text ?? '')}` : place;
    const openMenu = (e?: unknown) => setRowMenu({ topic: r.topic, at: rowAnchor(e, `${r.name} actions`) });
    const role = removalRole(r);
    // the swipe holds only what removes; the rest is behind the options pad (Guy's note 2026-12-15: the swipe's More
    // was the same menu as the ⋯ beside it)
    const projectSwipe: SwipeAction[] = [{ key: 'remove', label: role === 'member' ? 'Leave' : 'Remove', icon: 'close', tone: 'danger', onPress: () => onProjectAction('remove', r.topic) }];
    return (
      <View key={r.topic} className="w-full">
        <SwipeRow disabled={!touch} actions={projectSwipe}>
        <SidebarGroupRow
          seed={r.topic}
          title={r.name}
          subtitle={subtitle}
          muted={!!r.closed}
          unread={expanded ? 0 : unreadInRoom(state, r.topic)}
          selected={selectedHere && !expanded}
          open={expanded}
          live={roomIsThinking(state, r.topic)}
          onToggle={single ? undefined : () => toggle(r.topic)}
          onPress={() => {
            if (single) select(r.topic, 'main');
            else if (phone || !expanded || selectedHere) toggle(r.topic);
            else select(r.topic, 'main');
          }}
          onLongPress={openMenu}
          trailing={
            // no + here: a new conversation is in the options (Guy, 2026-12-15: "it's too much")
            <OptionsPad size="sm" accessibilityLabel={`${r.name} actions`} onPress={openMenu} />
          }
        />
        </SwipeRow>
        {expanded ? (
          <View className="w-full gap-px">
            {convs.map((c) => {
              const title = convTitle(c);
              const label = `${title} actions`;
              const openConvMenu = (e?: unknown) => setRowMenu({ topic: r.topic, conv: c.conv, at: rowAnchor(e, label) });
              const menuHere = rowMenu?.topic === r.topic && rowMenu.conv === c.conv;
              // the main conversation is the project's own: it is renamed, never archived or deleted
              const swipe: SwipeAction[] = r.closed
                ? []
                : c.conv === 'main'
                  ? []
                  : [
                      { key: 'archive', label: 'Archive', icon: 'folder', onPress: () => void archiveConversation(r.topic, c) },
                      { key: 'delete', label: 'Delete', icon: 'close', tone: 'danger', onPress: () => deleteConversation(r.topic, c) },
                    ];
              return (
                <SwipeRow key={c.conv} disabled={!touch} actions={swipe}>
                  <SidebarThreadItem
                    title={title}
                    snippet={c.last ? `${c.last.name}: ${previewWords(c.last.text ?? '')}` : undefined}
                    time={c.last ? shortTime(c.last.ts) : undefined}
                    unread={unreadIn(state, r.topic, c.conv)}
                    selected={selectedHere && state.selected.conv === c.conv}
                    live={thinkingIn(state, r.topic, c.conv).length > 0}
                    muted={!!r.closed}
                    onPress={() => select(r.topic, c.conv)}
                    onLongPress={r.closed ? undefined : openConvMenu}
                    trailingShown={menuHere}
                    trailing={touch || r.closed ? undefined : <IconButton icon="more" size="xs" hitSlop={4} tooltip="Conversation" accessibilityLabel={label} onPress={openConvMenu} />}
                  />
                </SwipeRow>
              );
            })}
          </View>
        ) : null}
      </View>
    );
  };

  // the most recently active first, inside each organization (groupByOrg keeps the order it is given)
  const shown = byActivity(rooms.filter(matches), (t) => lastActivity(state, t));
  const { ungrouped, orgs } = useMemo(() => groupByOrg(shown), [shown]);
  // projects asked of another device that have not arrived: a row each, until the room answers or you stop waiting
  const waiting = state.pendingProjects.filter((p) => !p.topic && (!q || p.name.toLowerCase().includes(q)));
  const rowRoom = rowMenu ? state.rooms[rowMenu.topic] : null;
  const rowConv = rowMenu?.conv && rowRoom ? (state.convs[rowRoom.topic] ?? []).find((c) => c.conv === rowMenu.conv) : null;
  const rowItems: MenuItem[] = !rowRoom ? [] : rowMenu?.conv ? (rowConv ? conversationItems(rowRoom.topic, rowConv) : []) : projectItems(rowRoom);

  function conversationItems(topic: string, c: Conversation): MenuItem[] {
    const rename: MenuItem = { key: 'rename', label: 'Rename', icon: 'document', onSelect: () => setConvDialog({ kind: 'rename', topic, conv: c, value: convTitle(c) }) };
    if (c.conv === 'main') return [rename];
    return [
      rename,
      { key: 'archive', label: 'Archive', icon: 'folder', onSelect: () => void archiveConversation(topic, c) },
      { key: 'sep', separator: true },
      { key: 'delete', label: 'Delete', icon: 'close', danger: true, onSelect: () => deleteConversation(topic, c) },
    ];
  }

  // What may be taken away depends on whose device this is (removalRole): the key holder can delete the space for
  // everyone, another of the owner's devices can propose it, a member leaves.
  function projectItems(r: RoomSummary): MenuItem[] {
    const role = removalRole(r);
    const remove: MenuItem = { key: 'remove', label: role === 'member' ? 'Leave this space' : 'Remove from this device', icon: 'close', danger: role === 'member' || role === 'closed', onSelect: () => onProjectAction('remove', r.topic) };
    if (role === 'closed') return [remove];
    return [
      { key: 'conv', label: 'New conversation', icon: 'add', shortcut: touch ? undefined : '⌘N', onSelect: () => void newConversation(r.topic) },
      ...(r.owner ? [{ key: 'invite', label: 'Invite someone', icon: 'user-plus-solid', onSelect: () => setInviteTo(r.topic) } as MenuItem] : []),
      { key: 'rename', label: 'Rename', icon: 'document', onSelect: () => onProjectAction('rename', r.topic) },
      { key: 'org', label: 'Move to organization…', icon: 'group', onSelect: () => onProjectAction('org', r.topic) },
      { key: 'sep', separator: true },
      remove,
      ...(role === 'holder' ? [{ key: 'delete', label: 'Delete space for everyone…', icon: 'alert-circle', danger: true, onSelect: () => onProjectAction('delete', r.topic) } as MenuItem] : []),
      ...(role === 'owner-device' ? [{ key: 'propose', label: 'Delete space for everyone…', icon: 'alert-circle', danger: true, onSelect: () => onProjectAction('propose', r.topic) } as MenuItem] : []),
    ];
  }

  return (
    <View className="w-full">
      {waiting.length ? (
        <SidebarSection title="Waiting">
          {waiting.map((p) => (
            <SidebarGroupRow
              key={p.id}
              seed={p.id}
              title={p.name}
              subtitle={`Waiting on ${p.asked}${p.online === false ? ', offline' : ''}${p.ts ? ` · asked ${shortTime(p.ts)}` : ''}`}
              live={p.online !== false}
              trailing={<IconButton icon="close" size="xs" hitSlop={6} tooltip={touch ? undefined : 'Stop waiting'} accessibilityLabel={`Stop waiting for ${p.name}`} onPress={() => actions.dismissPending(p.id)} />}
            />
          ))}
        </SidebarSection>
      ) : null}
      {!shown.length ? (
        waiting.length ? null : (
          <Text variant="caption" tone="subtle" className="px-2.5 py-2">
            {q ? 'No project matches.' : emptyText ?? (touch ? 'Press + to start a project.' : 'Drop a folder here, or press +.')}
          </Text>
        )
      ) : !grouped ? (
        <View className="w-full gap-0.5">{shown.map(renderGroup)}</View>
      ) : (
        <>
          {ungrouped.length ? <SidebarSection title={orgs.length ? 'No organization' : 'Projects'}>{ungrouped.map(renderGroup)}</SidebarSection> : null}
          {orgs.map((o) => (
            <SidebarSection key={o.name} title={o.name} trailing={<CountBadge value={o.rooms.length} />}>
              {o.rooms.map(renderGroup)}
            </SidebarSection>
          ))}
        </>
      )}
      {inviteTo ? <JoinCodeDialog topic={inviteTo} open title={`Join ${state.rooms[inviteTo]?.name ?? 'this project'}`} onClose={() => setInviteTo(null)} /> : null}
      <Menu open={!!rowMenu && rowItems.length > 0} onClose={() => setRowMenu(null)} items={rowItems} align="right" anchor={rowMenu?.at} width={rowMenu?.conv ? 220 : 248} />
      <Dialog
        open={convDialog?.kind === 'rename'}
        onClose={() => setConvDialog(null)}
        icon="document"
        title="Rename conversation"
        actions={<><Button label="Cancel" variant="ghost" onPress={() => setConvDialog(null)} /><Button label="Rename" variant="primary" loading={convDialog?.busy} onPress={() => void submitConvDialog()} /></>}
      >
        {convDialog?.kind === 'rename' ? <TextField label="Name" value={convDialog.value} onChangeText={(t) => setConvDialog({ ...convDialog, value: t, error: undefined })} autoFocus selectTextOnFocus onSubmitEditing={() => void submitConvDialog()} error={convDialog.error} /> : null}
      </Dialog>
      <Dialog
        open={convDialog?.kind === 'delete'}
        onClose={() => setConvDialog(null)}
        icon="alert-circle"
        title={`Delete ${convDialog ? convTitle(convDialog.conv) : 'the conversation'}?`}
        description={convDialog?.kind === 'delete' ? `${convDialog.conv.count > 1 ? `Its ${convDialog.conv.count} messages leave` : 'It leaves'} every list, on all your devices and for the other members. To put it aside and keep it, archive it.` : undefined}
        actions={<><Button label="Cancel" variant="ghost" onPress={() => setConvDialog(null)} /><Button label="Delete" variant="danger" onPress={() => void submitConvDialog()} /></>}
      />
    </View>
  );
}
