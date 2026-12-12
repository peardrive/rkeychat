/**
 * The account as a tree, and moving it to a new key (docs/moving-the-account-key.md).
 *
 * Heard 2026-12-11: "when I look at the keys on my phone, there's no indentation and there's no indication of which
 * one the root is ... it is a clear root and then sub keys that are signed ... The authority is only downward."
 * And, for the day the key is lost: "we're in kind of emergency mode ... a whole modal comes up", the other person
 * "would need some sort of security alert that a root key has been changed, and I would go into quarantine on his
 * side", "explicitly putting in friction and adding a little anxiety to the user is not actually a bad thing. We
 * don't want the user to have to read 15 paragraphs ... We want them to be able to see the relationship."
 *
 * What is here:
 * - `AccountTree`: the device that holds the account key at the top, every other device under it, what runs on a
 *   device under that device. It replaces the flat list on the Account page.
 * - `MoveKeyDialog`: "The account key is lost", on a device that is in the account. Four steps: the words, where
 *   the new key lives, what is carried, the yes (both keys shown, the name typed, and made to wait).
 * - `WasThisYouDialog`: on every other device of the account, its own person's answer.
 * - `VerifyKeyDialog`: the other person's side. The new key waits for their approval: the steps, what they checked.
 * - `KeyMoveWatcher`: once in the app; the two questions open by themselves, once.
 * - `MoveStatus`, `KeyChanges`, `LostKeys`, `FoundHere`: the blocks the Account page shows for each of those.
 *   A person's line in `MoveStatus` opens what to do with them (`ProveDialog`), in the words their own screen uses.
 * - `PracticeScenes`: the live dev page only. Which side of the story this page plays.
 *
 * The daemon answers these routes since 2026-12-11 (src/daemon.js, "moving the account to a new key"), and the fake
 * one draws the same. A daemon from before that says nothing of `canMove`, `move`, `changes`,
 * `before` or `found`, and every block here stays away when its part is absent. The tree is drawn on both.
 *
 * Heard 2026-12-11, after the first walk through it: the dialogs sat under the phone's top and under its keyboard,
 * the yes showed no key, a grey example read as autofill, "holds you back" was the wrong word, and a waiting line
 * could not be touched. Each answer is a shared piece (kit.ts: Dialog, StepsDialog, KeyChangeCard, TypeToConfirm,
 * NumberedLines, StatusRow), so the four scenes here, and every later process, get it without being touched.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { getApi } from '../api';
import { AgentMark, AlarmBlock, Avatar, Button, CheckCard, ChoiceCard, DeviceMark, Dialog, Icon, KeyChangeCard, KeyTree, MenuButton, NumberedLines, SettingsBlock, SettingsRow, StatusPill, StatusRow, StepsDialog, StrengthMeter, Text, Toggle, TypeToConfirm, deviceKind, formatBytes, keyShort, sameName, screenWords, useScreenFit, useTheme, useToast, withAlpha } from '../kit';
import type { IconName, KeyTreeNode, ProcessStep } from '../kit';
import { SCENES, currentScene, setScene } from '../mock/scene';
import { useStore } from '../store/context';
import { accountTree, deviceLine, keyStrength, type TreeDevice } from '../store/keyTree';
import { whenWords } from '../store/people';
import type { AccountInfo, Device, KeyChange, KeyMove, KeyProof, MovePlan } from '../types';
import { namesOf } from './LeaveAccount';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;


/* ------------------------------------------------------------------------------------------------ the tree */

const HELD: Record<string, string> = { asked: 'held back until its device says yes', away: 'held back until its device is asked', refused: 'stays with the old key, like its device' };

export function AccountTree({
  devices,
  account,
  holdsRoot,
  onRemove,
  onAdd,
  onLost,
}: {
  devices: Device[];
  account: AccountInfo | null;
  holdsRoot: boolean;
  /** On the device that holds the account key: take a device out. */
  onRemove?: (d: Device) => void;
  /** On the device that holds the account key: sign a device in (again). */
  onAdd?: () => void;
  /** On a device under a key held elsewhere: "this key is lost", in the menu of the key's own row. */
  onLost?: () => void;
}) {
  const theme = useTheme();
  const t = useMemo(() => accountTree(devices, account, holdsRoot), [devices, account, holdsRoot]);
  const move = account?.move ?? null;
  const moved = !!move && (move.here === 'made' || move.here === 'followed');
  const mark = (d: Device, faint = false) => (
    <View style={faint ? { opacity: 0.5 } : undefined}>
      <DeviceMark kind={deviceKind(d.name, { phone: d.here && d.canHost === false })} online={d.here ? null : d.online} here={d.here} size={34} />
    </View>
  );
  const agentsOf = (d: TreeDevice): KeyTreeNode[] =>
    (d.agents ?? (d.here ? (account?.agents?.here ?? []) : [])).map((a) => ({
      id: `agent:${d.ref}:${a}`,
      label: a,
      caption: d.state && HELD[d.state] ? `agent · ${HELD[d.state]}` : d.here ? 'an agent that runs on this device' : `an agent that runs on ${d.name}`,
      mark: <AgentMark size={24} accessibilityLabel={a} />,
      faint: d.state === 'refused',
      testID: `tree-agent-${a}`,
    }));
  // on a device that has not followed: the device that announced the new key is the one in question
  const mover = move && !moved ? move.to : null;
  const node = (d: TreeDevice): KeyTreeNode => d.name === mover ? {
    id: d.ref,
    label: d.name,
    caption: move!.here === 'refused' ? 'It announced a new account key. You said it was not you: this device does not trust it.' : 'It announced a new account key · this device waits for your answer',
    mark: mark(d),
    tag: move!.here === 'refused' ? 'not trusted here' : 'says it has a new key',
    tagTone: move!.here === 'refused' ? 'danger' : 'warning',
    children: agentsOf(d),
    testID: `tree-device-${d.name}`,
  } : ({
    id: d.ref,
    label: d.name,
    caption: deviceLine(d, t.holder?.name ?? null),
    mark: mark(d),
    tag: d.state === 'asked' ? (d.here ? 'waiting for you' : 'waiting') : d.state === 'away' ? 'not asked yet' : d.state === 'refused' ? 'not following' : d.state === 'moved' ? 'follows' : d.here ? 'this device' : undefined,
    tagTone: d.state === 'asked' ? 'warning' : d.state === 'refused' ? 'danger' : d.state === 'moved' ? 'success' : d.here ? 'primary' : 'neutral',
    // what can be done with a row is behind its three dots, not a button of its own on every line
    control: holdsRoot && !d.here && onRemove ? <MenuButton size="sm" accessibilityLabel={`More for ${d.name}`} tooltip="More" items={[{ key: 'remove', label: 'Remove from the account…', danger: true, onSelect: () => onRemove(d) }]} /> : undefined,
    children: agentsOf(d),
    testID: `tree-device-${d.name}`,
  });
  const top = t.holder;
  const root: KeyTreeNode = top
    ? {
        id: top.ref,
        label: top.name,
        caption: `${top.here ? 'This device' : top.online ? 'Online' : 'Offline'}${moved ? ` · new key, made ${whenWords(move!.at)}` : ''} · it adds and removes everything below`,
        mark: mark(top),
        tag: top.here ? 'this device' : !top.online ? 'offline' : undefined,
        tagTone: top.here ? 'primary' : 'neutral',
        control: onLost && !top.here ? <MenuButton size="sm" accessibilityLabel="More for the account key" tooltip="More" items={[{ key: 'lost', label: 'This key is lost…', danger: true, onSelect: onLost }]} /> : undefined,
        children: [...agentsOf(top), ...t.under.map(node)],
        testID: 'tree-root',
      }
    : t.alone && t.under[0]
      ? {
          id: t.under[0].ref,
          label: t.under[0].name,
          caption: account?.before ? 'This device · in no account now. Signed in again, it goes under the device that holds your account key.' : 'This device · in no account. It gets an account key of its own with its first project, or goes under yours when you sign it in.',
          mark: mark(t.under[0]),
          tag: 'this device',
          tagTone: 'primary',
          children: agentsOf(t.under[0]),
          testID: 'tree-root',
        }
      : {
          id: 'unknown',
          label: 'On another device',
          caption: 'The first device you set up. This version cannot say which one it is.',
          mark: (
            <View className="h-[34px] w-[34px] items-center justify-center rounded-full bg-overlay/10">
              <Icon name={'key-solid' as IconName} size={18} tone="icon-strong" />
            </View>
          ),
          children: t.under.map(node),
          testID: 'tree-root',
        };
  return (
    <View className="gap-2 px-1 pt-1" testID="account-devices">
      <KeyTree root={root} rootTone={top ? 'primary' : 'neutral'} badge={moved ? 'Account key · new' : t.alone ? 'No account key' : 'Account key'} testID="account-tree" />
      {t.retired ? (
        // not in the tree any more: drawn apart from it, with no rail
        <View className="flex-row items-center gap-2.5 rounded-card border border-dashed px-3 py-2" style={{ borderColor: withAlpha(theme.colors.danger, 0.5) }} testID="tree-retired">
          <View style={{ opacity: 0.45 }}>
            <DeviceMark kind={deviceKind(t.retired.name)} online={null} size={30} />
          </View>
          <View className="min-w-0 flex-1">
            <View className="flex-row flex-wrap items-center gap-x-2">
              <Text variant="body-sm" tone="subtle" style={{ fontWeight: '600', textDecorationLine: 'line-through' } as never}>
                {t.retired.name}
              </Text>
              <StatusPill label="old key retired" tone="danger" size="sm" dot={false} />
            </View>
            <Text variant="micro" tone="subtle">
              {t.retired.back
                ? `Its old key (${keyShort(t.retired.key)}) held the account until ${whenWords(t.retired.at)}. The same computer is in the tree again, under a new key of its own.`
                : `Its key (${keyShort(t.retired.key)}) held the account until ${whenWords(t.retired.at)}. It is out of the tree; it comes back as a new device.`}
            </Text>
          </View>
          {!t.retired.back && holdsRoot && onAdd ? <Button label="Sign it in" size="sm" variant="secondary" onPress={onAdd} testID="tree-retired-back" /> : null}
        </View>
      ) : null}
      <Text variant="micro" tone="subtle" className="px-1">
        Authority goes down only. The account key adds and removes any device. A device removes only what runs on it. No device can remove the one beside it, and nothing below can touch the account key.
      </Text>
    </View>
  );
}

/* --------------------------------------------------------------------------- the move, on the device that makes it */

type Words = 'unknown' | 'have' | 'none';

/** A number, what it counts, and what happens to it. */
function Carried({ n, what, then, tone }: { n: string; what: string; then: string; tone?: 'warning' }) {
  const theme = useTheme();
  return (
    <View className="flex-row items-start gap-3">
      <Text variant="title" style={{ minWidth: 30, textAlign: 'right', fontWeight: '800', color: tone === 'warning' ? theme.colors.warning : theme.colors['primary-text'] }}>
        {n}
      </Text>
      <View className="min-w-0 flex-1">
        <Text variant="body-sm" style={{ fontWeight: '600' }}>
          {what}
        </Text>
        <Text variant="caption" tone="muted" className="leading-4">
          {then}
        </Text>
      </View>
    </View>
  );
}

const WAIT_SECONDS = 5;

/**
 * "The account key is lost", one question to a screen (StepsDialog): the words, where the new key lives, what is
 * carried, the yes. The yes shows both keys, the old one with its device and the new one with "this device", so
 * the person sees the key they are about to put their name on before they type anything.
 */
export function MoveKeyDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { state, actions } = useStore();
  const { toast } = useToast();
  const account = state.account;
  const me = account?.name ?? 'your account';
  const here = state.me?.device ?? 'this device';
  const [step, setStep] = useState(0);
  const [words, setWords] = useState<Words>('unknown');
  const [plan, setPlan] = useState<MovePlan | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  // '' is this device
  const [to, setTo] = useState('');
  const [carry, setCarry] = useState(true);
  const [typed, setTyped] = useState('');
  const [left, setLeft] = useState(WAIT_SECONDS);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setStep(0);
    setWords('unknown');
    setTo('');
    setCarry(true);
    setTyped('');
    setPlan(null);
    setFailed(null);
    getApi()
      .movePlan()
      .then(setPlan)
      .catch((e) => setFailed((e as Error).message));
  }, [open]);
  // the yes waits: the button counts down from the moment its step is shown
  useEffect(() => {
    if (!open || step !== 3) return;
    setLeft(WAIT_SECONDS);
    const t = setInterval(() => setLeft((n) => Math.max(0, n - 1)), 1000);
    return () => clearInterval(t);
  }, [open, step]);

  const old = plan?.holder.name ?? account?.holder?.name ?? 'the other device';
  const target = to || here;
  const named = sameName(typed, old);
  const move = async () => {
    setBusy(true);
    try {
      await getApi().moveAccount({ to: to || undefined, retire: old, carry });
      await actions.reload().catch(() => {});
      await Promise.all([actions.loadAccount().catch(() => {}), actions.loadDevices().catch(() => {})]);
      toast({ title: `@${me} is on a new key`, description: `Made on ${target}. Now each of your other devices, and each person you share with, has to hear it from you.`, tone: 'success' });
      onClose();
    } catch (e) {
      toast({ title: 'The account was not moved', description: `${(e as Error).message}. Nothing was changed.`, tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };

  const others = (plan?.devices ?? []).filter((d) => !d.here);
  const people = plan?.people ?? [];
  const agents = plan ? plan.agents.here.length + plan.agents.wait.length + plan.agents.fresh.length : 0;

  const steps: ProcessStep[] = [
    {
      key: 'words',
      icon: 'key-solid' as never,
      title: 'The account key is lost',
      description: `The key of @${me} is on ${old}. Without it nobody can be added to your projects, or removed from them.`,
      canNext: words === 'none' && !!plan,
      content: (
        <>
          {failed ? <AlarmBlock title="This device cannot read what a move would carry" description={failed} tone="warning" /> : null}
          <Text variant="body-sm" style={{ fontWeight: '600' }}>
            Do you have the 12 or 24 words of that key?
          </Text>
          <ChoiceCard icon="document" title="I have the words" description="The same key comes back. Nobody has to verify anything." selected={words === 'have'} onPress={() => setWords('have')}>
            <Text variant="caption" tone="muted" className="leading-4">
              Typing them in is not built yet. When it is: on one screen only, on the device that will hold the key.
            </Text>
            <AlarmBlock title="rKeyChat never asks for your words at any other moment" description="Not at the start, not in a message, not at an update, not from support." tone="warning" />
          </ChoiceCard>
          <ChoiceCard icon="alert-circle" title="I don't have them" description="The account moves to a new key. Your devices and the people you share with each have to hear from you that it is yours." selected={words === 'none'} onPress={() => setWords('none')} />
        </>
      ),
    },
    {
      key: 'where',
      icon: 'key-solid' as never,
      title: 'Where the new key lives',
      description: 'One device holds the account key. It is made there and never leaves it.',
      canNext: !!plan,
      content: (
        <>
          <ChoiceCard icon={'key-solid' as never} title={here} tag="this device" description="Made here. This device becomes the top of the tree." selected={to === ''} onPress={() => setTo('')} />
          {others.map((d) => (
            <ChoiceCard
              key={d.name}
              icon={'devices-solid' as never}
              title={d.name}
              tag={d.online ? 'online' : 'offline'}
              disabled={!d.online}
              description={d.online ? 'It shows a code, this device answers it, and it makes the key. (On this practice page the scan is skipped.)' : 'A key can only be made on a device that is here to make it.'}
              selected={to === d.name}
              onPress={() => setTo(d.name)}
            />
          ))}
          <Text variant="micro" tone="subtle">
            {old} is not a choice: its key is the lost one. It comes back afterwards as a new device.
          </Text>
        </>
      ),
    },
    {
      key: 'carried',
      icon: 'key-solid' as never,
      title: 'What is carried',
      description: 'Everything. Nothing is deleted on any device, at any step.',
      canNext: !!plan,
      content: plan ? (
        <>
          <KeyTree
            badge="Account key · lost"
            rootTone="danger"
            root={{
              id: 'old',
              label: old,
              struck: true,
              caption: `Key ${keyShort(plan.holder.key)} · last seen ${plan.holder.seen ? whenWords(plan.holder.seen) : 'long ago'}`,
              mark: <DeviceMark kind={deviceKind(old)} online={false} size={30} />,
            }}
          />
          <View className="items-center">
            <Icon name={'arrow-down-solid' as IconName} size={18} tone="subtle" />
          </View>
          <KeyTree
            badge="Account key · new"
            testID="move-after"
            root={{
              id: 'new',
              label: target,
              caption: to ? 'The new key is made there' : 'This device · the new key is made here',
              mark: <DeviceMark kind={deviceKind(target, { phone: !to && state.me?.canHost === false })} online here={!to} size={30} />,
              children: [
                ...(to ? plan.devices.filter((d) => d.here) : []).map((d) => ({ id: d.name, label: d.name, caption: 'This device · follows at once', mark: <DeviceMark kind={deviceKind(d.name, { phone: state.me?.canHost === false })} online={null} here size={28} /> })),
                ...others
                  .filter((d) => d.name !== to)
                  .map((d) => ({
                    id: d.name,
                    label: d.name,
                    caption: d.online ? 'Asked on its own screen: "was this you?"' : 'Off now · asked when it comes back',
                    tag: d.online ? 'its own yes' : 'later',
                    tagTone: 'warning' as const,
                    mark: <DeviceMark kind={deviceKind(d.name)} online={d.online} size={28} />,
                  })),
                { id: 'old-back', label: old, caption: 'Back as a new device, signed in by the new key', tag: 'new device', faint: true, mark: <DeviceMark kind={deviceKind(old)} online={null} size={28} /> },
              ],
            }}
          />
          <View className="gap-2.5 rounded-card border border-overlay/10 bg-overlay/5 p-3" testID="move-carried">
            <Carried
              n={String(plan.owned)}
              what={`${plan.owned === 1 ? 'project' : 'projects'} you own`}
              then={carry ? `With ${plural(plan.conversations, 'conversation')} and ${plural(plan.files, 'file')}: all stay where they are, under the new key.` : 'Left as they are, under the old key: nobody can change who is in them.'}
            />
            <Carried n={String(plan.guest)} what={`${plan.guest === 1 ? 'project' : 'projects'} of other people`} then="Each owner is asked to let your new key in." />
            <Carried n={String(people.length)} what={people.length === 1 ? 'person verifies you' : 'people verify you'} tone="warning" then={`${people.map((p) => `@${p}`).join(', ')}: once each, their own way. Until then they hear the devices they knew, and nothing the new key adds.`} />
            <Carried
              n={String(agents)}
              what={agents === 1 ? 'agent' : 'agents'}
              then={[
                plan.agents.here.length ? `${namesOf(plan.agents.here)}: now, with this device.` : '',
                plan.agents.wait.length ? `${namesOf(plan.agents.wait)}: with their device's yes.` : '',
                plan.agents.fresh.length ? `${namesOf(plan.agents.fresh)}: a fresh key, the same name (its key was in the lost file).` : '',
              ]
                .filter(Boolean)
                .join(' ')}
            />
          </View>
          <Toggle
            value={carry}
            onValueChange={setCarry}
            label="Keep my projects"
            description={carry ? `All ${plural(plan.owned, 'project')} and their conversations come under the new key.` : 'Off: the new key starts with no projects. The old ones are not deleted; they are left as they are.'}
          />
        </>
      ) : null,
    },
    {
      key: 'yes',
      icon: 'alert-circle',
      title: `Retire ${old}'s key?`,
      description: 'Check the two keys. Read the three lines. Then type the name.',
      final: <Button label={left > 0 ? `Move the account (${left})` : 'Move the account'} variant="danger" disabled={!named || left > 0} loading={busy} onPress={() => void move()} testID="move-yes" />,
      content: (
        <>
          <KeyChangeCard
            oldKey={plan?.holder.key ?? ''}
            oldOn={old}
            newKey={to ? '' : (plan?.newKey ?? '')}
            newOn={target}
            newHere={!to}
            newNote={to ? `made on ${target}, and shown on both screens before anything is announced` : undefined}
          />
          <NumberedLines
            lines={[
              `${old}'s key stops being @${me}. The new key takes its place on every device that says yes.`,
              `${plural(people.length, 'person', 'people')} you share with ${people.length === 1 ? 'sees' : 'see'} a security notice with your name on it, and ${people.length === 1 ? 'waits' : 'wait'} until they have checked it is you.`,
              'If the old key ever signs anything again, every device shows an alarm.',
            ]}
          />
          <AlarmBlock title="Nobody ever needs you to do this" description="Not support, not an update, not a message from a friend. If someone asked you to press this, stop here." testID="move-alarm" />
          <TypeToConfirm name={old} value={typed} onChangeText={setTyped} ask="Type the name of the device whose key is retired" disabled={busy} testID="move-typed" />
        </>
      ),
    },
  ];

  return <StepsDialog open={open} onClose={onClose} steps={steps} index={step} onIndex={setStep} busy={busy} testID="move" />;
}

/* ----------------------------------------------------------------------- the move, on the account's other devices */

export function WasThisYouDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { state, actions } = useStore();
  const { toast } = useToast();
  const move = state.account?.move ?? null;
  const [same, setSame] = useState(false);
  const [busy, setBusy] = useState<'yes' | 'no' | null>(null);
  useEffect(() => { if (open) setSame(false); }, [open]);
  if (!move) return null;
  const mine = state.account?.agents?.here ?? [];
  const answer = async (follow: boolean) => {
    setBusy(follow ? 'yes' : 'no');
    try {
      await getApi().moveAnswer({ follow });
      await Promise.all([actions.loadAccount().catch(() => {}), actions.loadDevices().catch(() => {})]);
      toast(
        follow
          ? { title: `This device follows the new key on ${move.to}`, description: mine.length ? `${namesOf(mine)} ${mine.length === 1 ? 'comes' : 'come'} along.` : undefined, tone: 'success' }
          : { title: 'This device stays with the old key', description: `${move.to} is marked as not trusted here. Nothing was deleted. You can change this answer on the Account page.`, tone: 'danger' },
      );
      onClose();
    } catch (e) {
      toast({ title: 'Could not answer', description: (e as Error).message, tone: 'danger' });
    } finally {
      setBusy(null);
    }
  };
  return (
    <Dialog
      open={open}
      onClose={busy ? undefined : onClose}
      dismissable={false}
      icon="alert-circle"
      title="Your account key changed. Was this you?"
      description={`${move.to} made a new account key ${whenWords(move.at)}. This device does nothing until you answer here.`}
      width={440}
      actionsLayout="stack"
      actions={
        <>
          <Button label="Yes, it was me: follow the new key" variant="primary" disabled={!same || busy === 'no'} loading={busy === 'yes'} onPress={() => void answer(true)} testID="was-this-you-yes" />
          <View className="flex-row gap-2">
            <Button label="Decide later" variant="ghost" className="flex-1" disabled={!!busy} onPress={onClose} testID="was-this-you-later" />
            <Button label="It was not me" variant="danger" className="flex-1" disabled={busy === 'yes'} loading={busy === 'no'} onPress={() => void answer(false)} testID="was-this-you-no" />
          </View>
        </>
      }
    >
      <View className="gap-3" testID="was-this-you">
        <KeyChangeCard oldKey={move.oldKey} oldOn={move.from} newKey={move.newKey} newOn={move.to} code={move.code} codeLine={`${move.to} shows the same six digits: Account, at the top. Look at its screen, not at a message.`} />
        <CheckCard title={`The six digits are the same on ${move.to}'s screen`} description="I am looking at that device myself." checked={same} onChange={setSame} testID="was-this-you-same" />
        <AlarmBlock tone="warning" title="If you did not do this, or the digits differ" description={`Say "It was not me". This device stays with the old key and stops trusting ${move.to}.`} />
        <Text variant="micro" tone="subtle">
          Either way nothing is deleted on this device{mine.length ? `, and ${namesOf(mine)} ${mine.length === 1 ? 'goes' : 'go'} the way this device goes` : ''}. Until you answer, it stays with the old key.
        </Text>
      </View>
    </Dialog>
  );
}

/* ----------------------------------------------------------------------------------------- the other person's side */

/** What the other person's screen says, in one place: the one who moved is shown these same words before calling. */
const changeTitle = (who: string) => `@${who} is changing their account key`;
const changeAsk = (who: string) => `You need to approve this. Are you certain this is still ${who}?`;

const PROOFS: { id: KeyProof; title: string; description: string; tag?: string }[] = [
  { id: 'code', title: 'We compared the six digits, and they match', description: 'They read them from their own screen, or I saw it.', tag: 'the only one that proves the key' },
  { id: 'call', title: 'We spoke on a call, on a number I already had', description: 'Not a number sent to me today.' },
  { id: 'person', title: 'I saw them in person', description: 'And they told me they changed their key.' },
  { id: 'channel', title: 'They confirmed on another channel I already used with them', description: 'An e-mail address or an account I knew before today.' },
];
const PROOF_WORD: Record<KeyProof, string> = { code: 'code', call: 'call', person: 'in person', channel: 'other channel' };

export function VerifyKeyDialog({ change, onClose }: { change: KeyChange | null; onClose: () => void }) {
  const { actions } = useStore();
  const { toast } = useToast();
  const [proofs, setProofs] = useState<KeyProof[]>([]);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState<'allow' | 'refuse' | null>(null);
  const who = change?.who ?? '';
  useEffect(() => { setProofs([]); setSure(false); }, [who, change?.newKey]);
  if (!change) return null;
  const strength = keyStrength(proofs);
  const tick = (id: KeyProof, on: boolean) => { setSure(false); setProofs((p) => (on ? [...p.filter((x) => x !== id), id] : p.filter((x) => x !== id))); };
  const say = async (body: { allow?: boolean; refuse?: boolean }) => {
    setBusy(body.allow ? 'allow' : 'refuse');
    try {
      await getApi().keyChange({ who, ...body, proofs });
      await actions.loadAccount().catch(() => {});
      toast(body.allow ? { title: `@${who}'s new key is approved`, description: `Verification: ${strength.word}. You can take it back at any time (Account, Security).`, tone: strength.level >= 2 ? 'success' : 'danger' } : { title: `@${who}'s new key is refused`, description: 'Nothing from it counts here. You can change this at any time (Account, Security).', tone: 'success' });
      onClose();
    } catch (e) {
      toast({ title: 'Could not answer', description: (e as Error).message, tone: 'danger' });
    } finally {
      setBusy(null);
    }
  };
  // nothing ticked: the red button, and it asks twice
  const allow = () => (strength.level === 0 && !sure ? setSure(true) : void say({ allow: true }));
  return (
    <Dialog
      open
      onClose={busy ? undefined : onClose}
      dismissable={false}
      icon="alert-circle"
      title={changeTitle(who)}
      description={changeAsk(who)}
      width={460}
      actionsLayout="stack"
      actions={
        <>
          <Button
            label={strength.level === 0 ? (sure ? 'Yes, approve with nothing checked' : 'Approve with nothing checked') : strength.level === 3 ? `Approve @${who}'s new key` : `Approve (${strength.word} verification)`}
            variant={strength.level === 0 ? 'danger' : strength.level === 3 ? 'primary' : 'secondary'}
            disabled={busy === 'refuse'}
            loading={busy === 'allow'}
            onPress={allow}
            testID="verify-allow"
          />
          <View className="flex-row gap-2">
            <Button label="Decide later" variant="ghost" className="flex-1" disabled={!!busy} onPress={onClose} testID="verify-later" />
            <Button label="Refuse this key" variant="ghost" className="flex-1" disabled={busy === 'allow'} loading={busy === 'refuse'} onPress={() => void say({ refuse: true })} testID="verify-refuse" />
          </View>
        </>
      }
    >
      <View className="gap-3" testID="verify-key">
        <KeyChangeCard oldKey={change.oldKey} newKey={change.newKey} newOn={change.device} code={change.code} codeLine={`@${who} reads you these six digits from their own screen. Not from a message sent by the new key.`} />
        <View className="flex-row items-start gap-2">
          <StatusPill label="waiting for you" tone="warning" size="sm" />
          <Text variant="caption" tone="muted" className="min-w-0 flex-1 leading-4">
            Announced {whenWords(change.at)}. In {plural(change.rooms, 'project')}, nothing from the new key counts as @{who}'s until you approve it.
          </Text>
        </View>
        <Text variant="body-sm" style={{ fontWeight: '600' }}>
          Before you approve
        </Text>
        <NumberedLines
          testID="verify-steps"
          lines={[
            { title: `Reach @${who} a way you used before today`, detail: 'A call on a number you already had, or in person. To this device the new key is still a stranger using their name.' },
            { title: 'Ask them to read the six digits from their screen', detail: 'They must be the digits above.' },
            { title: 'Tick what you did, then approve' },
          ]}
        />
        <View className="gap-2">
          {PROOFS.map((p) => (
            <CheckCard key={p.id} title={p.title} description={p.description} tag={p.tag} checked={proofs.includes(p.id)} onChange={(on) => tick(p.id, on)} testID={`verify-${p.id}`} />
          ))}
        </View>
        <StrengthMeter label="Verification" level={strength.level} word={strength.word} why={strength.why} testID="verify-strength" />
        {sure ? <AlarmBlock title="You checked nothing" description={`Anyone who can reach these projects could have announced this key under @${who}'s name. Press once more to approve it anyway.`} testID="verify-sure" /> : null}
        <Text variant="micro" tone="subtle">
          Once for @{who}, not once per project. Approving also retires their old key here. Each answer can be taken back.
        </Text>
      </View>
    </Dialog>
  );
}

/* ------------------------------------------------------------------------------------------------- once in the app */

/**
 * The two questions that are a person's own to answer open by themselves, once each, on whatever page they are:
 * "was this you?" on a device of the account, and "their key changed" on the other person's device. "Decide later"
 * closes them; the Account page keeps the question.
 */
export function KeyMoveWatcher() {
  const { state, actions } = useStore();
  const account = state.account;
  const shown = useRef(new Set<string>());
  const [asking, setAsking] = useState(false);
  const [verifying, setVerifying] = useState<string | null>(null);
  useEffect(() => {
    actions.loadAccount().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const move = account?.move?.here === 'asked' ? account.move : null;
  const held = (account?.changes ?? []).find((c) => c.state === 'held') ?? null;
  useEffect(() => {
    if (move && !shown.current.has(`move:${move.newKey}`)) {
      shown.current.add(`move:${move.newKey}`);
      setAsking(true);
    } else if (held && !shown.current.has(`key:${held.who}:${held.newKey}`)) {
      shown.current.add(`key:${held.who}:${held.newKey}`);
      setVerifying(held.who);
    }
  }, [move, held]);
  const change = verifying ? ((account?.changes ?? []).find((c) => c.who === verifying && c.state === 'held') ?? null) : null;
  return (
    <>
      <WasThisYouDialog open={asking && !!move} onClose={() => setAsking(false)} />
      <VerifyKeyDialog change={change} onClose={() => setVerifying(null)} />
    </>
  );
}

/* ------------------------------------------------------------------------------------ the Account page's blocks */

/** A block that was not there a moment ago is brought into view: the page is long, and the yes was pressed far below. */
function useShownWhen(there: boolean) {
  const ref = useRef<React.ElementRef<typeof View>>(null);
  const was = useRef(there);
  useEffect(() => {
    if (there && !was.current) (ref.current as unknown as { scrollIntoView?: (o: object) => void } | null)?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
    was.current = there;
  }, [there]);
  return ref;
}

const PERSON: Record<KeyMove['people'][number]['state'], { label: string; tone: 'warning' | 'success' | 'danger' }> = {
  waiting: { label: 'waiting for verification', tone: 'warning' },
  allowed: { label: 'verified', tone: 'success' },
  refused: { label: 'refused', tone: 'danger' },
};

/**
 * Behind a person's line after a move: what that standing means and what to do about it. While they have not
 * verified, the steps to take with them, and the words their own screen shows, so both read the same thing during
 * the call. Once they have, what they checked.
 */
function ProveDialog({ move, person, me, onClose }: { move: KeyMove; person: KeyMove['people'][number] | null; me: string; onClose: () => void }) {
  if (!person) return null;
  const who = person.name;
  const strength = keyStrength(person.proofs ?? []);
  const done = <Button label="Done" variant="primary" onPress={onClose} testID="prove-done" />;
  if (person.state === 'allowed') {
    return (
      <Dialog open onClose={onClose} icon={'check-circle-solid' as never} title={`@${who} approved your new key`} description={`To @${who}, the new key is @${me} now, in every project you share.`} width={440} actions={done} testID="prove">
        <StrengthMeter label={`How @${who} verified`} level={strength.level} word={strength.word} why={strength.why} />
        <Text variant="caption" tone="muted" className="leading-4">
          {person.proofs?.length ? `What they checked: ${person.proofs.map((p) => PROOF_WORD[p]).join(', ')}.` : 'They approved with nothing checked.'} They can take it back at any time.
        </Text>
      </Dialog>
    );
  }
  return (
    <Dialog
      open
      onClose={onClose}
      icon={'key-solid' as never}
      title={person.state === 'refused' ? `@${who} refused your new key` : `Prove to @${who} that this is you`}
      description={
        person.state === 'refused'
          ? `Nothing from the new key counts for @${who}. Only they can change that, on their device. The way is the same:`
          : `Your account key changed. @${who} has to be able to trust the new one, and only they can say so.`
      }
      width={440}
      actions={done}
      testID="prove"
    >
      <KeyChangeCard oldKey={move.oldKey} oldOn={move.from} newKey={move.newKey} newOn={move.to} newHere={move.here === 'made'} code={move.code} codeLine={`@${who} has the same six digits on their screen.`} />
      <NumberedLines
        testID="prove-steps"
        lines={[
          { title: `Reach @${who} a way you both already use`, detail: 'A call on a number they have, or in person. Not here: until they approve, nothing from this key reaches them as yours.' },
          { title: 'Tell them your account key changed', detail: `The key on ${move.from} is lost; the new one is on ${move.to}.` },
          { title: 'They open Account, then Security', detail: `The line "${changeTitle(me)}".` },
          { title: 'Read them the six digits above', detail: 'They compare them with their own screen. This is the check that proves the key, and not only your voice.' },
          { title: 'They tick what they checked, and approve', detail: 'This line turns to verified.' },
        ]}
      />
      <View className="gap-1 rounded-card border border-overlay/10 bg-overlay/5 p-3" testID="prove-their-side">
        <Text variant="micro" tone="subtle" style={{ fontWeight: '800', letterSpacing: 0.5, textTransform: 'uppercase' }}>
          On @{who}'s screen
        </Text>
        <Text variant="body-sm" style={{ fontWeight: '700' }}>
          {changeTitle(me)}
        </Text>
        <Text variant="caption" tone="muted" className="leading-4">
          {changeAsk(me)} Then four boxes for what they checked, and how strong that makes it.
        </Text>
      </View>
    </Dialog>
  );
}

/** After a move, on a device that made or followed it; and the question itself, on one that has not answered. */
export function MoveStatus({ account }: { account: AccountInfo | null }) {
  const move = account?.move ?? null;
  const { actions } = useStore();
  const { toast } = useToast();
  const [asking, setAsking] = useState(false);
  const [person, setPerson] = useState<string | null>(null);
  const [again, setAgain] = useState(false);
  // the move stopped before it reached every project (the app was closed, a project could not be written): the
  // same move, made again, takes the ones that are left. Nothing that moved is touched.
  const moveRest = async () => {
    if (!move) return;
    setAgain(true);
    try {
      await getApi().moveAccount({ retire: move.from });
      await actions.reload().catch(() => {});
      await Promise.all([actions.loadAccount().catch(() => {}), actions.loadDevices().catch(() => {})]);
    } catch (e) {
      toast({ title: 'Those projects were not moved', description: `${(e as Error).message}. Nothing was changed.`, tone: 'danger' });
    } finally {
      setAgain(false);
    }
  };
  // (a computer that has just signed in again shows what it found on its disk first: that block is the one brought up)
  const top = useShownWhen(!!move && (move.here === 'made' || move.here === 'followed') && !account?.found);
  if (!move) return <View ref={top} />;
  if (move.here === 'asked' || move.here === 'refused') {
    return (
      <>
        <View ref={top} />
        <SettingsBlock icon="alert-circle" title={move.here === 'asked' ? 'Was this you?' : 'Not following the new key'} description={`a new account key, ${whenWords(move.at)}`}>
          <View testID="move-question">
            <SettingsRow
              label={move.here === 'asked' ? `A new key, from ${move.to}` : `You said "it was not me"`}
              hint={move.here === 'asked' ? `${move.to} says your account moved to a new key. This device waits for your answer: it stays with the old key on ${move.from} until you say yes here, after comparing six digits with ${move.to}'s screen.` : `It stays with the old key on ${move.from}, and ${move.to} is not trusted here. Nothing was deleted.`}
              control={<Button label={move.here === 'asked' ? 'Answer' : 'Change'} size="sm" variant={move.here === 'asked' ? 'primary' : 'secondary'} onPress={() => setAsking(true)} testID="move-answer" />}
              divider={false}
            />
          </View>
        </SettingsBlock>
        <WasThisYouDialog open={asking} onClose={() => setAsking(false)} />
      </>
    );
  }
  const followed = move.devices.filter((d) => d.state === 'moved').length;
  const waiting = move.people.filter((p) => p.state === 'waiting').length;
  return (
    <View ref={top}>
    <SettingsBlock icon={'key-solid' as never} title="New account key" description={`made on ${move.to} ${whenWords(move.at)}`}>
      <View className="gap-3 px-1 pb-3 pt-1" testID="move-status">
        <KeyChangeCard
          oldKey={move.oldKey}
          oldOn={move.from}
          newKey={move.newKey}
          newOn={move.to}
          newHere={move.here === 'made'}
          code={move.code}
          codeLine={move.here === 'followed' ? `This device follows it. The same six digits are on ${move.to}'s screen.` : 'Your other devices and the people you share with compare these six digits with this screen.'}
        />
        {move.here === 'made' && move.projects.left ? (
          <View testID="move-left" className="gap-2">
            <AlarmBlock
              title={`${plural(move.projects.left, 'project')} still on the old key`}
              description={`The move stopped before it reached ${move.projects.left === 1 ? 'it' : 'them'}. Nothing is lost: ${move.projects.left === 1 ? 'it is' : 'they are'} as ${move.projects.left === 1 ? 'it was' : 'they were'}, under the key on ${move.from}.`}
              tone="warning"
            />
            <Button label={again ? 'Moving…' : move.projects.left === 1 ? 'Move it too' : 'Move them too'} variant="primary" disabled={again} onPress={moveRest} testID="move-left-go" />
          </View>
        ) : null}
        {move.devices.length ? (
          <Text variant="caption" tone="muted">
            {followed} of {plural(move.devices.length, 'other device')} {followed === 1 ? 'follows' : 'follow'} the new key. Each is asked on its own screen; see the tree below.
          </Text>
        ) : null}
        {move.people.length ? (
          <View className="gap-0.5" testID="move-people">
            <Text variant="body-sm" className="pb-1" style={{ fontWeight: '600' }}>
              People who verify you, once each
            </Text>
            {move.people.map((p) => {
              const s = keyStrength(p.proofs ?? []);
              const unchecked = p.state === 'allowed' && s.level === 0;
              return (
                <StatusRow
                  key={p.name}
                  mark={<Avatar seed={p.name} size={26} label={p.name.slice(0, 1).toUpperCase()} />}
                  label={`@${p.name}`}
                  status={unchecked ? 'approved, nothing checked' : p.state === 'allowed' ? `verified · ${s.word}` : PERSON[p.state].label}
                  tone={unchecked ? 'warning' : PERSON[p.state].tone}
                  done={p.state === 'allowed' && !unchecked}
                  onPress={() => setPerson(p.name)}
                  testID={`move-person-${p.name}`}
                />
              );
            })}
            <Text variant="micro" tone="subtle" className="pt-1">
              {waiting ? 'Touch a name for what to do. Until a person verifies, they hear the devices they already knew, and nothing the new key adds.' : 'Touch a name for what they checked.'}
            </Text>
          </View>
        ) : null}
        <Text variant="micro" tone="subtle">
          {plural(move.projects.owned, 'project')} you own{move.projects.conversations ? `, with ${plural(move.projects.conversations, 'conversation')},` : ''} {move.projects.owned === 1 ? 'is' : 'are'} under the new key.{move.projects.guest ? ` ${plural(move.projects.guest, 'owner')} of other projects ${move.projects.guest === 1 ? 'was' : 'were'} asked to let it in.` : ''}
        </Text>
      </View>
    </SettingsBlock>
    <ProveDialog move={move} person={move.people.find((p) => p.name === person) ?? null} me={account?.name ?? 'you'} onClose={() => setPerson(null)} />
    </View>
  );
}

/** Other people's account keys that changed: waiting for this person, approved or refused, each with its way back. */
export function KeyChanges({ account }: { account: AccountInfo | null }) {
  const { actions } = useStore();
  const { toast } = useToast();
  const changes = account?.changes ?? [];
  const [who, setWho] = useState<string | null>(null);
  if (!changes.length) return null;
  const undo = (c: KeyChange) =>
    void getApi()
      .keyChange({ who: c.who, undo: true })
      .then(() => actions.loadAccount())
      .then(() => toast({ title: `@${c.who}'s new key waits for your approval again`, tone: 'success' }))
      .catch((e) => toast({ title: 'Could not take it back', description: (e as Error).message, tone: 'danger' }));
  const open = who ? (changes.find((c) => c.who === who && c.state === 'held') ?? null) : null;
  return (
    <>
      <SettingsBlock icon="alert-circle" title="Security" description="account keys that changed">
        <View testID="key-changes">
          {changes.map((c, i) => (
            <SettingsRow
              key={`${c.who}:${c.newKey}`}
              label={c.state === 'held' ? changeTitle(c.who) : `@${c.who}'s account key changed`}
              hint={
                c.state === 'held'
                  ? `Waiting for you in ${plural(c.rooms, 'project')} since ${whenWords(c.at)}. Nothing from the new key counts here until you approve it.`
                  : c.state === 'allowed'
                    ? `You approved the new key. Verification: ${keyStrength(c.proofs ?? []).word}${c.proofs?.length ? ` (${c.proofs.map((p) => PROOF_WORD[p]).join(', ')})` : ''}.`
                    : 'You refused this key. Nothing from it counts here.'
              }
              icon={<Avatar seed={c.who} size={34} label={c.who.slice(0, 1).toUpperCase()} />}
              control={c.state === 'held' ? <Button label="Verify" size="sm" variant="primary" onPress={() => setWho(c.who)} testID={`key-change-verify-${c.who}`} /> : <Button label="Undo" size="sm" variant="ghost" onPress={() => undo(c)} testID={`key-change-undo-${c.who}`} />}
              divider={i < changes.length - 1}
            />
          ))}
        </View>
      </SettingsBlock>
      <VerifyKeyDialog change={open} onClose={() => setWho(null)} />
    </>
  );
}

/** The computer whose key file is gone: what it lost, what it still has, and the way back in. */
export function LostKeys({ account, onShowCode }: { account: AccountInfo | null; onShowCode: () => void }) {
  const before = account?.before ?? null;
  if (!before) return null;
  const at = new Date(before.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return (
    <SettingsBlock icon="alert-circle" title="This computer was in an account before" description="its keys are gone; what it kept is not">
      <View testID="lost-keys">
        <SettingsRow label="The keys are gone" hint={`The file that says who this device is was replaced ${whenWords(before.at)} at ${at}. This computer can no longer prove it is ${before.device}.`} icon={<Icon name={'key-solid' as IconName} size={22} tone="danger" />} />
        <SettingsRow label={before.folders == null ? 'The project folders are still here' : `${plural(before.folders, 'project folder')} still here`} hint="Untouched. Nothing in them was changed or removed." icon={<Icon name={'folder-solid' as IconName} size={22} tone="success" />} />
        <SettingsRow label={`The records of ${plural(before.records, 'project')} still here`} hint="Every conversation, as this computer last had it. Kept, and never deleted." icon={<Icon name={'files-solid' as IconName} size={22} tone="success" />} />
        <SettingsRow
          label="Sign it in again, as a new device"
          hint="It shows a code. The device that holds your account key scans it, and both say yes. Then this computer finds its own records and files again."
          control={<Button label="Show code" size="sm" variant="primary" onPress={onShowCode} testID="lost-keys-show-code" />}
          divider={false}
        />
      </View>
    </SettingsBlock>
  );
}

/** Signed in again: what this computer found on its own disk, project by project. */
export function FoundHere({ account }: { account: AccountInfo | null }) {
  const found = account?.found ?? null;
  const top = useShownWhen(!!found);
  if (!found) return <View ref={top} />;
  const whole = found.projects.filter((p) => p.checked && p.here === p.files).length;
  return (
    <View ref={top}>
    <SettingsBlock
      icon="folder"
      title="Found on this computer"
      description={found.state === 'checking' ? 'checking each file by its hash…' : `${whole} of ${plural(found.projects.length, 'project')} complete · nothing downloaded twice`}
    >
      <View testID="found-here">
        {found.projects.map((p, i) => (
          <SettingsRow
            key={p.name}
            label={p.name}
            hint={`${p.folder ?? 'no folder on this computer'} · ${p.here} of ${plural(p.files, 'file')} already here`}
            control={<StatusPill label={!p.checked ? 'checking' : p.here === p.files ? 'all here' : `${p.files - p.here} to download`} tone={!p.checked ? 'neutral' : p.here === p.files ? 'success' : 'warning'} size="sm" />}
            divider={i < found.projects.length - 1}
          />
        ))}
      </View>
      <Text variant="micro" tone="subtle" className="px-1 pb-3 pt-2">
        {found.state === 'done' ? `${formatBytes(found.missingBytes)} still to download. ` : ''}The old records were moved aside and kept, not deleted: {found.aside}
      </Text>
    </SettingsBlock>
    </View>
  );
}

/** The live dev page only: which side of the story this page plays, and what this screen is, as the page reads it. */
export function PracticeScenes() {
  const now = currentScene();
  // followed, so the line below is the screen as it is now (the keyboard up, the phone turned)
  useScreenFit(true);
  return (
    <SettingsBlock icon="play" title="Practice scenes" description="this page only: a fake daemon, nothing real is read or written">
      <View className="gap-2 px-1 pb-3 pt-1" testID="practice-scenes">
        {SCENES.map((s) => (
          <ChoiceCard key={s.id || 'default'} title={s.title} description={s.what} selected={now === s.id} onPress={() => setScene(s.id)} />
        ))}
        <Text variant="micro" tone="subtle">
          Each scene is this page as one device of the same story. Choosing one loads the page again from its start.
        </Text>
        <View className="gap-0.5 rounded-card border border-overlay/10 bg-overlay/5 p-2.5" testID="this-screen">
          <Text variant="micro" tone="subtle" style={{ fontWeight: '800', letterSpacing: 0.5, textTransform: 'uppercase' }}>
            This screen, as the page reads it
          </Text>
          <Text variant="caption" tone="muted" className="leading-4">
            {screenWords()}
          </Text>
          <Text variant="micro" tone="subtle">
            Every window stands inside these numbers. A debug note records them by itself.
          </Text>
        </View>
      </View>
    </SettingsBlock>
  );
}
