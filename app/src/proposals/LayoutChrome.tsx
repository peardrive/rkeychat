/**
 * The proposal `layout`: the bars of a conversation on the phone, five ways (registry.ts).
 *
 * Guy, 2026-12-27 (debug notes 21-36-20 and 21-37-58): "the back button is precious enough that it needs to be always
 * available ... up here in the top bar in the top left, the same size as that title bar"; "wanting to tap the top bar
 * ... That whole area feels like a, basically a selectable item"; "the plus button where the current three dots
 * settings button is, but bigger, so that it looks more like an item in the dock"; "this button down here ... should
 * just be members"; "The dock should float, as well as the title. It should float over top of the stuff."
 *
 * Every bar here floats over the page: the page runs behind it and is told how much room to leave (`layoutRoom`,
 * handed down as ChromeRoom). The bars are made of the staged glass pieces (pending-pearkit/GlassChrome).
 */
import React, { useEffect, useState } from 'react';
import { AgentMark, Avatar, Icon, Menu, Text } from '../kit';
import { AddPeerFlow } from '../components/AddPeerFlow';
import { DebugButton } from '../components/DebugButton';
import { JoinCodeDialog } from '../components/Invitations';
import { SAFE_TOP, measureSafeInsets } from '../hooks';
import { GLASS_LENS, GlassCircle, GlassPill, GlassTabs, GlassTitleButton, type GlassTab } from '../pending-pearkit/GlassChrome';
import { glassDockBottom } from '../pending-pearkit/GlassDock';
import { GLASS_EASE, GLASS_GEL } from '../pending-pearkit/glass';
import type { ConversationTab } from '../store/nav';

const DOCK = 62;
const GAP = 8;
/** What each option's top bars take under the status bar, their own gaps included. */
const TOP: Record<number, number> = { 1: 74, 2: 116, 3: 58, 4: 74, 5: 64 };
/** Options whose bottom has no dock at all. */
const NO_DOCK = new Set([2]);

export type LayoutRoom = {
  /** The room the top bars cover, from the top of the window, in px. */
  top: number;
  /** How far the message field is lifted from the bottom of the page, in px. */
  lift: number;
  /** `top` without the status bar: where the proposal bar goes. */
  bar: number;
};

/** The room option `option`'s bars cover. `writing`: the field is written in, so the dock stepped aside. */
export function layoutRoom(option: number, { keyboard, writing }: { keyboard: boolean; writing: boolean }): LayoutRoom {
  const safe = measureSafeInsets();
  const edge = keyboard ? 8 : Math.max(10, safe.bottom - 12);
  const docked = !NO_DOCK.has(option) && !writing;
  const bar = TOP[option] ?? TOP[1];
  return { top: safe.top + bar, lift: docked ? edge + DOCK + GAP : edge, bar };
}

export type Face = { name: string; agent: boolean };

export interface LayoutChromeProps {
  option: number;
  /** The conversation's name, and its project's. */
  title: string;
  project: string;
  tab: ConversationTab;
  onTab: (tab: ConversationTab) => void;
  onBack: () => void;
  keyboard: boolean;
  /** The field is written in: the dock steps aside. */
  writing: boolean;
  /** The message field's height, for what rides just over it. */
  composerH: number;
  /** Who is in the project, for the small faces. */
  faces: Face[];
  /** The plus: with where it stands, for the list that hangs from it. */
  onAdd: (at: DOMRect) => void;
}

const icon = (name: string, size: number, on = false) => <Icon name={name as never} size={size} tone={on ? 'primary' : 'icon-strong'} emboss />;
const row: React.CSSProperties = { position: 'absolute', left: 12, right: 12, zIndex: 6, display: 'flex', alignItems: 'center', gap: GAP, pointerEvents: 'none' };
const live: React.CSSProperties = { pointerEvents: 'auto' };

/** A few of the project's faces, overlapped, and how many more there are. */
function Faces({ faces, size = 28, most = 3 }: { faces: Face[]; size?: number; most?: number }) {
  const shown = faces.slice(0, most);
  const more = faces.length - shown.length;
  return (
    <span style={{ display: 'flex', alignItems: 'center' }}>
      {shown.map((f, i) => (
        <span key={(f.agent ? '@' : '') + f.name} style={{ marginLeft: i ? -size * 0.3 : 0, width: size, height: size, borderRadius: size, display: 'flex', alignItems: 'center', justifyContent: 'center', background: f.agent ? 'rgba(120,124,116,.55)' : undefined, boxShadow: '0 0 0 1.5px rgba(20,22,18,.7)' }}>
          {f.agent ? <AgentMark size={Math.round(size * 0.64)} accessibilityLabel={`@${f.name}`} /> : <Avatar seed={f.name} size={size} label={f.name.slice(0, 1).toUpperCase()} />}
        </span>
      ))}
      {more > 0 ? (
        <Text variant="caption" weight="bold" tone="subtle" style={{ marginLeft: 5 }}>
          +{more}
        </Text>
      ) : null}
    </span>
  );
}

const Title = ({ title, project, centre, small }: { title: string; project: string; centre?: boolean; small?: boolean }) => (
  <>
    <Text variant="body-lg" weight="bold" numberOfLines={1} style={{ fontSize: small ? 16.5 : 19, lineHeight: small ? 20 : 24, textAlign: centre ? 'center' : 'left' }}>
      {title}
    </Text>
    <Text variant="caption" tone="subtle" numberOfLines={1} style={{ textAlign: centre ? 'center' : 'left' }}>
      {project}
    </Text>
  </>
);

export function LayoutChrome({ option, title, project, tab, onTab, onBack, keyboard, writing, composerH, faces, onAdd }: LayoutChromeProps) {
  // the bars come in from their edges when the conversation opens
  const [arrived, setArrived] = useState(false);
  useEffect(() => {
    const t = requestAnimationFrame(() => setArrived(true));
    return () => cancelAnimationFrame(t);
  }, []);
  const [plate, setPlate] = useState(false); // option 5: the nameplate is open
  useEffect(() => setPlate(false), [option, tab]);

  const profile = () => onTab(tab === 'settings' ? 'chat' : 'settings');
  const tabs = (keys: (ConversationTab | 'gap')[], size = 28, words = false): GlassTab[] =>
    keys.map((k) =>
      k === 'gap'
        ? { key: 'gap', label: '', icon: null, blank: true }
        : k === 'chat'
          ? { key: k, label: 'Chat', icon: icon('chat-solid', size, tab === k), text: words ? 'Chat' : undefined }
          : k === 'files'
            ? { key: k, label: 'Files', icon: icon('files-solid', size, tab === k), text: words ? 'Files' : undefined }
            : { key: k, label: 'Members', icon: icon('users-solid', size, tab === k), text: words ? 'Members' : undefined },
    );
  const pick = (k: string) => onTab(k as ConversationTab);
  const top = `calc(${SAFE_TOP} + 8px)`;
  const topIn: React.CSSProperties = { transform: arrived ? 'none' : 'translateY(-130%)', opacity: arrived ? 1 : 0, transition: `transform .55s ${GLASS_GEL}, opacity .3s ${GLASS_EASE}` };
  const docked = arrived && !writing;
  const dockIn: React.CSSProperties = { transform: docked ? 'none' : 'translateY(160%)', opacity: docked ? 1 : 0, transition: `transform .5s ${GLASS_GEL}, opacity .28s ${GLASS_EASE}, bottom .42s ${GLASS_EASE}` };
  const dockRow: React.CSSProperties = { ...row, bottom: glassDockBottom(keyboard), justifyContent: 'center', ...dockIn };
  const dockLive: React.CSSProperties = docked ? live : { pointerEvents: 'none' };
  const back = (size: number, testID = 'layout-back') => (
    <GlassCircle size={size} label="Back" onPress={onBack} testID={testID} style={live}>
      {icon('chevron-left', Math.round(size * 0.5))}
    </GlassCircle>
  );
  const debug = (size: number) => (
    <GlassPill height={size} style={{ ...live, width: size, justifyContent: 'center', flexShrink: 0 }}>
      <DebugButton />
    </GlassPill>
  );
  // what runs under the clock and the battery is blurred away, whatever the theme
  const statusBar = measureSafeInsets().top ? (
    <div aria-hidden style={{ position: 'absolute', left: 0, right: 0, top: 0, height: `calc(${SAFE_TOP} + 6px)`, zIndex: 6, pointerEvents: 'none', WebkitBackdropFilter: 'blur(14px)', backdropFilter: 'blur(14px)', WebkitMaskImage: 'linear-gradient(#000 70%, transparent)', maskImage: 'linear-gradient(#000 70%, transparent)' } as React.CSSProperties} />
  ) : null;

  if (option === 2) {
    // one bar as a messenger has it, and the three places as a strip under it; the bottom is the field's alone
    return (
      <>
        {statusBar}
        <div style={{ ...row, top, ...topIn }} data-testid="layout-top">
          <GlassPill height={52} testID="glass-header" style={{ ...live, flex: 1, padding: '0 6px 0 2px' }}>
            <span style={{ width: 84, display: 'flex' }}>
              <GlassCircle inside size={44} label="Back" onPress={onBack} testID="layout-back" style={{ background: 'none', boxShadow: 'none' }}>
                {icon('chevron-left', 26)}
              </GlassCircle>
            </span>
            <GlassTitleButton label={`${title}: project settings`} onPress={profile} testID="layout-title" style={{ flex: 1, alignItems: 'stretch' }}>
              <Title title={title} project={project} centre small />
            </GlassTitleButton>
            <span style={{ width: 84, display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 4 }}>
              <DebugButton />
              <GlassCircle inside size={42} label="Add" onPress={onAdd} testID="layout-add">
                {icon('plus-solid', 24, true)}
              </GlassCircle>
            </span>
          </GlassPill>
        </div>
        <div style={{ ...row, top: `calc(${SAFE_TOP} + 66px)`, ...topIn }}>
          <GlassTabs tabs={tabs(['chat', 'files', 'members'], 18, true)} value={tab} onChange={pick} height={42} style={{ ...live, flex: 1 }} />
        </div>
      </>
    );
  }

  if (option === 3) {
    // everything pressed often is at the thumb: Back, the three places and the plus in one row at the bottom
    return (
      <>
        {statusBar}
        <div style={{ ...row, top, justifyContent: 'space-between', ...topIn }} data-testid="layout-top">
          <span style={{ width: 42, flexShrink: 0 }} />
          <GlassPill height={42} testID="glass-header" style={{ ...live, minWidth: 0, padding: '0 18px' }}>
            <GlassTitleButton label={`${title}: project settings`} onPress={profile} testID="layout-title" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text variant="body-lg" weight="bold" numberOfLines={1} style={{ fontSize: 16, lineHeight: 20 }}>
                {title}
              </Text>
              <Text variant="caption" tone="subtle" numberOfLines={1} style={{ flexShrink: 1 }}>
                {project}
              </Text>
            </GlassTitleButton>
          </GlassPill>
          {debug(42)}
        </div>
        <div style={dockRow} data-testid="layout-dock">
          <GlassCircle size={DOCK} label="Back" onPress={onBack} testID="layout-back" style={dockLive}>
            {icon('chevron-left', 30)}
          </GlassCircle>
          <GlassTabs tabs={tabs(['chat', 'files', 'members'])} value={tab} onChange={pick} style={{ ...dockLive, flex: 1 }} />
          <GlassCircle size={DOCK} label="Add" onPress={onAdd} testID="layout-add" style={dockLive}>
            {icon('plus-solid', 32, true)}
          </GlassCircle>
        </div>
        {/* while the field is written in the dock is away: Back rides just over the field */}
        <div style={{ ...row, right: undefined, bottom: (keyboard ? 8 : 10) + composerH + 6, transform: writing ? 'none' : 'scale(.4)', opacity: writing ? 1 : 0, transition: `transform .35s ${GLASS_GEL}, opacity .2s ${GLASS_EASE}` }}>
          <GlassCircle size={44} label="Back" onPress={onBack} testID="layout-back-typing" keepFocus style={writing ? live : { pointerEvents: 'none' }}>
            {icon('chevron-left', 24)}
          </GlassCircle>
        </div>
      </>
    );
  }

  if (option === 4) {
    // a camera's bar: the one thing you came to do is the big round button in the middle
    return (
      <>
        {statusBar}
        <div style={{ ...row, top, ...topIn }} data-testid="layout-top">
          {back(58)}
          <GlassPill testID="glass-header" style={{ ...live, flex: 1, padding: '0 8px 0 20px', gap: 6 }}>
            <GlassTitleButton label={`${title}: project settings`} onPress={profile} testID="layout-title" style={{ flex: 1 }}>
              <Title title={title} project={project} />
            </GlassTitleButton>
            <DebugButton />
            <GlassTitleButton label="Members" onPress={() => onTab(tab === 'members' ? 'chat' : 'members')} testID="layout-faces" style={{ flexDirection: 'row', alignItems: 'center', alignSelf: 'center', height: 46, padding: '0 10px', borderRadius: 23, ...GLASS_LENS }}>
              <Faces faces={faces} />
            </GlassTitleButton>
          </GlassPill>
        </div>
        <div style={dockRow} data-testid="layout-dock">
          <GlassTabs tabs={tabs(['chat', 'gap', 'files'])} value={tab === 'chat' || tab === 'files' ? tab : ''} onChange={pick} slot={84} style={dockLive} />
          <GlassCircle size={70} label="Add" onPress={onAdd} testID="layout-add" style={{ ...dockLive, position: 'absolute', left: '50%', marginLeft: -35, bottom: 6, boxShadow: '0 8px 22px -6px rgba(0,0,0,.6)' }}>
            {icon('plus-solid', 36, true)}
          </GlassCircle>
        </div>
      </>
    );
  }

  if (option === 5) {
    // the plate on a door: the name, and behind it who is inside and what can be done
    const line = (key: string, label: string, lead: React.ReactNode, onPress: (at: DOMRect) => void) => (
      <button
        type="button"
        data-testid={`layout-plate-${key}`}
        onClick={(e) => onPress(e.currentTarget.getBoundingClientRect())}
        style={{ background: 'none', border: 0, margin: 0, font: 'inherit', color: 'inherit', cursor: 'pointer', WebkitTapHighlightColor: 'transparent', display: 'flex', alignItems: 'center', gap: 14, height: 54, padding: '0 14px', borderRadius: 18, width: '100%', textAlign: 'left' }}
      >
        <span style={{ width: 62, display: 'flex', justifyContent: 'center' }}>{lead}</span>
        <span style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <Text variant="body-lg" weight="bold" numberOfLines={1} style={{ fontSize: 17, lineHeight: 22 }}>
            {label}
          </Text>
        </span>
      </button>
    );
    return (
      <>
        {statusBar}
        {/* the proposal bar stands where the plate opens: it steps aside while the plate is open */}
        {plate ? <style>{'[data-testid="proposal-bar"]{opacity:0;transition:opacity .2s}[data-testid="proposal-bar"] *{pointer-events:none!important}'}</style> : null}
        {plate ? <div data-testid="layout-plate-catch" onClick={() => setPlate(false)} style={{ position: 'absolute', inset: 0, zIndex: 6 }} /> : null}
        <div style={{ ...row, top, ...topIn }} data-testid="layout-top">
          {back(48)}
          <GlassPill height={48} testID="glass-header" style={{ ...live, flex: 1, padding: '0 8px 0 18px', gap: 8 }}>
            <GlassTitleButton label={`${title}: who is here and what can be done`} onPress={() => setPlate((v) => !v)} testID="layout-title" style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <span style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                <Text variant="body-lg" weight="bold" numberOfLines={1} style={{ fontSize: 16.5, lineHeight: 21 }}>
                  {title}
                </Text>
              </span>
              <Faces faces={faces} size={26} />
              <span style={{ transform: plate ? 'rotate(90deg)' : 'rotate(-90deg)', transition: `transform .3s ${GLASS_GEL}`, display: 'flex' }}>{icon('chevron-left', 14)}</span>
            </GlassTitleButton>
          </GlassPill>
          {debug(48)}
        </div>
        <div
          className="rkc-glass-surface"
          data-testid="layout-plate"
          style={{ position: 'absolute', left: 12, right: 12, top: `calc(${SAFE_TOP} + 64px)`, zIndex: 7, borderRadius: 26, padding: 8, background: 'rgba(20,22,18,.6)', transformOrigin: '50% 0', transform: plate ? 'none' : 'scale(.9, .3)', opacity: plate ? 1 : 0, pointerEvents: plate ? 'auto' : 'none', transition: `transform .4s ${GLASS_GEL}, opacity .2s ${GLASS_EASE}` }}
        >
          {line('members', 'Members', <Faces faces={faces} size={30} most={2} />, () => onTab('members'))}
          {line('add', 'Add someone', icon('plus-solid', 28, true), (at) => { setPlate(false); onAdd(at); })}
          {line('settings', project, icon('sliders-solid', 26), () => onTab('settings'))}
        </div>
        <div style={dockRow} data-testid="layout-dock">
          <GlassTabs tabs={tabs(['chat', 'files'])} value={tab === 'chat' || tab === 'files' ? tab : ''} onChange={pick} slot={92} style={dockLive} />
        </div>
      </>
    );
  }

  // 1: as Guy said it. Back and the title on one line at the top, the plus at the title's right end sized as a dock's
  // item is to its dock, and the dock in the middle of the bottom: Chat, Files, Members.
  return (
    <>
      {statusBar}
      <div style={{ ...row, top, ...topIn }} data-testid="layout-top">
        {back(58)}
        <GlassPill testID="glass-header" style={{ ...live, flex: 1, padding: '0 6px 0 20px', gap: 6 }}>
          <GlassTitleButton label={`${title}: project settings`} onPress={profile} testID="layout-title" style={{ flex: 1 }}>
            <Title title={title} project={project} />
          </GlassTitleButton>
          <DebugButton />
          <GlassCircle inside size={46} label="Add" onPress={onAdd} testID="layout-add">
            {icon('plus-solid', 28, true)}
          </GlassCircle>
        </GlassPill>
      </div>
      <div style={dockRow} data-testid="layout-dock">
        <GlassTabs tabs={tabs(['chat', 'files', 'members'])} value={tab} onChange={pick} slot={78} style={dockLive} />
      </div>
    </>
  );
}

/**
 * The plus: a short list hung from the button, and what each line opens. One for the whole conversation page, so the
 * bars and the Members page open the same list.
 */
export function useLayoutAdd({ topic, mayInvite }: { topic: string | null; mayInvite: boolean }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const [flow, setFlow] = useState<'agent' | 'person' | 'code' | null>(null);
  const openAt = (r: DOMRect) => setAt({ x: r.right, y: r.top > window.innerHeight / 2 ? r.top : r.bottom + 8 });
  const node = (
    <>
      <Menu
        open={!!at}
        onClose={() => setAt(null)}
        anchor={at ?? undefined}
        align="right"
        testID="layout-add-menu"
        items={[
          { key: 'agent', label: 'Add an agent', icon: 'robot-solid', onSelect: () => setFlow('agent') },
          ...(mayInvite ? [{ key: 'code', label: 'Code to join this project', icon: 'qr-solid' as const, onSelect: () => setFlow('code') }] : []),
          { key: 'person', label: 'Invite a peer', icon: 'user-plus-solid', onSelect: () => setFlow('person') },
        ]}
      />
      <AddPeerFlow kind="agent" open={flow === 'agent'} project={topic} onClose={() => setFlow(null)} />
      <AddPeerFlow kind="person" open={flow === 'person'} onClose={() => setFlow(null)} />
      {topic ? <JoinCodeDialog topic={topic} open={flow === 'code'} onClose={() => setFlow(null)} /> : null}
    </>
  );
  return { openAt, node };
}
