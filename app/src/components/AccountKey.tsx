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
 *   the new key lives, what is carried, the yes (typed, and made to wait).
 * - `WasThisYouDialog`: on every other device of the account, its own person's answer.
 * - `VerifyKeyDialog`: the other person's side. The new key is held back until they say how they checked it.
 * - `KeyMoveWatcher`: once in the app; the two questions open by themselves, once.
 * - `MoveStatus`, `KeyChanges`, `LostKeys`, `FoundHere`: the blocks the Account page shows for each of those.
 * - `PracticeScenes`: the live dev page only. Which side of the story this page plays.
 *
 * Only the fake daemon answers these routes today. The real one says nothing of `canMove`, `move`, `changes`,
 * `before` or `found`, and every block here stays away when its part is absent. The tree is drawn on both.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { getApi } from '../api';
import { AgentMark, AlarmBlock, Avatar, Button, CheckCard, ChoiceCard, DeviceMark, Dialog, Icon, KeyTree, SettingsBlock, SettingsRow, StatusPill, StrengthMeter, Text, TextField, Toggle, deviceKind, formatBytes, useTheme, useToast, withAlpha } from '../kit';
import type { IconName, KeyTreeNode } from '../kit';
import { SCENES, currentScene, setScene } from '../mock/scene';
import { useStore } from '../store/context';
import { keyStart } from '../store/deviceCode';
import { accountTree, codeWords, deviceLine, keyStrength, sameName, type TreeDevice } from '../store/keyTree';
import { whenWords } from '../store/people';
import type { AccountInfo, Device, KeyChange, KeyMove, KeyProof, MovePlan } from '../types';
import { namesOf } from './LeaveAccount';

const MONO = { fontFamily: 'ui-monospace, Menlo, monospace' } as const;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The old key crossed out, the new key, and the six digits both screens show. */
function KeyChangeView({ oldKey, newKey, code, codeLine, pending }: { oldKey: string; newKey: string; code?: string; codeLine?: string; pending?: string }) {
  return (
    <View className="gap-2 rounded-card border border-overlay/10 bg-overlay/5 p-3" testID="key-change">
      <View className="flex-row items-center justify-between gap-2">
        <Text variant="caption" tone="subtle">
          Old account key
        </Text>
        <Text variant="body-sm" tone="subtle" style={[MONO, { textDecorationLine: 'line-through' }] as never} testID="key-old">
          {keyStart(oldKey)}
        </Text>
      </View>
      <View className="flex-row items-center justify-between gap-2">
        <Text variant="caption" tone="subtle">
          New account key
        </Text>
        {newKey ? (
          <Text variant="body-sm" style={[MONO, { fontWeight: '700' }] as never} testID="key-new">
            {keyStart(newKey)}
          </Text>
        ) : (
          <Text variant="caption" tone="primary-text" style={{ fontWeight: '700' }} testID="key-new">
            {pending ?? 'made when you say yes'}
          </Text>
        )}
      </View>
      {code ? (
        <View className="items-center gap-0.5 border-t border-overlay/10 pt-2">
          <Text variant="display" style={[MONO, { letterSpacing: 3 }] as never} testID="key-code">
            {codeWords(code)}
          </Text>
          <Text variant="micro" tone="subtle" className="text-center">
            {codeLine ?? 'The new key\'s short code: the same six digits on every screen that shows this key.'}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/* ------------------------------------------------------------------------------------------------ the tree */

const HELD: Record<string, string> = { asked: 'held back until its device says yes', away: 'held back until its device is asked', refused: 'stays with the old key, like its device' };

export function AccountTree({
  devices,
  account,
  holdsRoot,
  onRemove,
  onAdd,
}: {
  devices: Device[];
  account: AccountInfo | null;
  holdsRoot: boolean;
  /** On the device that holds the account key: take a device out. */
  onRemove?: (d: Device) => void;
  /** On the device that holds the account key: sign a device in (again). */
  onAdd?: () => void;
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
    control: holdsRoot && !d.here && onRemove ? <Button label="Remove" size="sm" variant="ghost" onPress={() => onRemove(d)} testID={`account-remove-${d.name}`} /> : undefined,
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
                ? `Its old key (${keyStart(t.retired.key)}) held the account until ${whenWords(t.retired.at)}. The same computer is in the tree again, under a new key of its own.`
                : `Its key (${keyStart(t.retired.key)}) held the account until ${whenWords(t.retired.at)}. It is out of the tree; it comes back as a new device.`}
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

export function MoveKeyDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { state, actions } = useStore();
  const { toast } = useToast();
  const account = state.account;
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
      toast({ title: `@${account?.name ?? 'your account'} is on a new key`, description: `Made on ${target}. Now each of your other devices, and each person you share with, has to hear it from you.`, tone: 'success' });
      onClose();
    } catch (e) {
      toast({ title: 'The account was not moved', description: `${(e as Error).message}. Nothing was changed.`, tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };

  const others = (plan?.devices ?? []).filter((d) => !d.here);
  const titles = ['The account key is lost', 'Where the new key lives', 'What is carried', `Retire ${old}'s key?`];
  const lines = [
    `The key of @${account?.name ?? 'your account'} is on ${old}. Without it, nobody can be added to or removed from your projects, from any device.`,
    'One device holds the account key. It is made there and never leaves it.',
    'The tree now, and the tree after. Nothing is deleted on any device, at any step.',
    'Read the three lines. Then type the name.',
  ];

  return (
    <Dialog
      open={open}
      onClose={busy ? undefined : onClose}
      dismissable={false}
      icon={step === 3 ? 'alert-circle' : ('key-solid' as never)}
      title={titles[step]}
      description={lines[step]}
      width={460}
      actions={
        <>
          <Button label={step === 0 ? 'Cancel' : 'Back'} variant="ghost" disabled={busy} onPress={step === 0 ? onClose : () => setStep(step - 1)} testID="move-back" />
          {step < 3 ? (
            <Button label="Next" variant="primary" disabled={(step === 0 && words !== 'none') || !plan} onPress={() => setStep(step + 1)} testID="move-next" />
          ) : (
            <Button label={left > 0 ? `Move the account (${left})` : 'Move the account'} variant="danger" disabled={!named || left > 0} loading={busy} onPress={() => void move()} testID="move-yes" />
          )}
        </>
      }
    >
      <View className="gap-3" testID={`move-step-${step}`}>
        <Text variant="micro" tone="subtle" style={{ letterSpacing: 0.6, textTransform: 'uppercase', fontWeight: '700' }}>
          Step {step + 1} of 4
        </Text>
        {failed ? <AlarmBlock title="This device cannot read what a move would carry" description={failed} tone="warning" /> : null}

        {step === 0 ? (
          <>
            <Text variant="body-sm" style={{ fontWeight: '600' }}>
              Do you have the 12 or 24 words of that key?
            </Text>
            <ChoiceCard icon="document" title="I have the words" description="The same key comes back. Nothing else changes, and nobody has to verify anything." selected={words === 'have'} onPress={() => setWords('have')}>
              <Text variant="caption" tone="muted" className="leading-4">
                Typing them in is not built yet. When it is: they are typed on one screen only, on the device that will hold the key.
              </Text>
              <AlarmBlock title="rKeyChat never asks for your words at any other moment" description="Not at the start, not in a message, not at an update, not from support. Anything else that asks for them is not rKeyChat." tone="warning" />
            </ChoiceCard>
            <ChoiceCard icon="alert-circle" title="I don't have them" description="The account moves to a new key. Every device and every person you share with has to hear from you that it is yours." selected={words === 'none'} onPress={() => setWords('none')} />
          </>
        ) : null}

        {step === 1 ? (
          <>
            <ChoiceCard icon={'key-solid' as never} title={here} tag="this device" description="The new key is made here, now. This device becomes the top of the tree." selected={to === ''} onPress={() => setTo('')} />
            {others.map((d) => (
              <ChoiceCard
                key={d.name}
                icon={'devices-solid' as never}
                title={d.name}
                tag={d.online ? 'online' : 'offline'}
                disabled={!d.online}
                description={d.online ? 'It shows a code and this device answers it, like a sign-in; then it makes the key. (On this practice page the scan is skipped.)' : 'A key can only be made on a device that is here to make it.'}
                selected={to === d.name}
                onPress={() => setTo(d.name)}
              />
            ))}
            <Text variant="micro" tone="subtle">
              {old} is not a choice: its key is the one that is lost. It comes back afterwards as a new device, under the new key.
            </Text>
          </>
        ) : null}

        {step === 2 && plan ? (
          <>
            <KeyTree
              badge="Account key · lost"
              rootTone="danger"
              root={{
                id: 'old',
                label: old,
                struck: true,
                caption: `Key ${keyStart(plan.holder.key)} · last seen ${plan.holder.seen ? whenWords(plan.holder.seen) : 'long ago'}`,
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
                  { id: 'old-back', label: old, caption: 'Back as a new device: it shows a code, the new key says yes', tag: 'new device', faint: true, mark: <DeviceMark kind={deviceKind(old)} online={null} size={28} /> },
                ],
              }}
            />
            <View className="gap-2.5 rounded-card border border-overlay/10 bg-overlay/5 p-3">
              <Carried n={String(plan.owned)} what={`${plan.owned === 1 ? 'project' : 'projects'} you own`} then={carry ? 'A new member list under the new key, in the same project: same conversations, same files. The old list stays readable.' : 'Left as they are, under the old key: nobody can change who is in them.'} />
              <Carried n={String(plan.guest)} what={`${plan.guest === 1 ? 'project' : 'projects'} of other people`} then="Each owner is asked to let your new key in." />
              <Carried n={String(plan.people.length)} what={plan.people.length === 1 ? 'person holds you back' : 'people hold you back'} tone="warning" then={`${plan.people.map((p) => `@${p}`).join(', ')}: each sees a security alert and verifies you once, their way. Nobody can do it for them.`} />
              <Carried
                n={String(plan.agents.here.length + plan.agents.wait.length + plan.agents.fresh.length)}
                what="agents"
                then={[
                  plan.agents.here.length ? `${namesOf(plan.agents.here)}: along with this device, now.` : '',
                  plan.agents.wait.length ? `${namesOf(plan.agents.wait)}: with their device's yes.` : '',
                  plan.agents.fresh.length ? `${namesOf(plan.agents.fresh)}: the key was in the lost file. A fresh key, the same name; it reads the history like anyone who joins late.` : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              />
            </View>
            <Toggle
              value={carry}
              onValueChange={setCarry}
              label="Keep my projects"
              description={carry ? `All ${plan.owned} come under the new key.` : 'Off: the new key starts with no projects. The old ones are not deleted; they are left as they are.'}
            />
          </>
        ) : null}

        {step === 3 ? (
          <>
            <KeyChangeView oldKey={plan?.holder.key ?? ''} newKey="" pending={`made on ${target} at your yes`} />
            <View className="gap-1.5">
              {[
                `${old}'s key stops being @${account?.name ?? 'you'}. The key made on ${target} takes its place, on every device that says yes.`,
                `${plural(plan?.people.length ?? 0, 'person', 'people')} you share with will see a security alert with your name on it, and hold you back until they have checked it is you.`,
                `If the old key ever signs anything again, every device shows an alarm. It is never taken back in quietly.`,
              ].map((line, i) => (
                <View key={i} className="flex-row gap-2">
                  <Text variant="body-sm" style={{ fontWeight: '800', width: 16 }}>
                    {i + 1}
                  </Text>
                  <Text variant="body-sm" className="min-w-0 flex-1 leading-[18px]">
                    {line}
                  </Text>
                </View>
              ))}
            </View>
            <AlarmBlock title="Nobody ever needs you to do this" description="Not support, not an update, not a message from a friend. If someone asked you to press this, stop here." testID="move-alarm" />
            <TextField label={`Type the name of the device whose key is retired: ${old}`} value={typed} onChangeText={setTyped} placeholder={old} autoCapitalize="none" autoCorrect={false} hint={named ? 'That is the one.' : undefined} testID="move-typed" />
          </>
        ) : null}
      </View>
    </Dialog>
  );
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
    <Dialog open={open} onClose={busy ? undefined : onClose} dismissable={false} icon="alert-circle" title="Your account moved to a new key. Was this you?" description={`${move.to} says the key on ${move.from} is lost, and made a new one ${whenWords(move.at)}. This device does nothing until you answer here.`} width={440}>
      <View className="gap-3" testID="was-this-you">
        <KeyChangeView oldKey={move.oldKey} newKey={move.newKey} code={move.code} codeLine={`${move.to} shows the same six digits: Account, at the top. Look at its screen, not at a message.`} />
        <CheckCard title={`The six digits are the same on ${move.to}'s screen`} description="I am looking at that device myself." checked={same} onChange={setSame} testID="was-this-you-same" />
        <AlarmBlock tone="warning" title="If you did not do this, or the digits differ" description={`Say "It was not me". This device stays with the old key and stops trusting ${move.to}.`} />
        <View className="gap-2">
          <Button label="Yes, it was me: follow the new key" variant="primary" disabled={!same || busy === 'no'} loading={busy === 'yes'} onPress={() => void answer(true)} testID="was-this-you-yes" />
          <Button label="It was not me" variant="danger" disabled={busy === 'yes'} loading={busy === 'no'} onPress={() => void answer(false)} testID="was-this-you-no" />
          <Button label="Decide later" variant="ghost" disabled={!!busy} onPress={onClose} testID="was-this-you-later" />
        </View>
        <Text variant="micro" tone="subtle">
          Either way nothing is deleted on this device{mine.length ? `, and ${namesOf(mine)} ${mine.length === 1 ? 'goes' : 'go'} the way this device goes` : ''}. Until you answer, it stays with the old key.
        </Text>
      </View>
    </Dialog>
  );
}

/* ----------------------------------------------------------------------------------------- the other person's side */

const PROOFS: { id: KeyProof; title: string; description: string; tag?: string }[] = [
  { id: 'code', title: 'We compared the six digits, and they match', description: 'They read them from their own screen, or I saw it.', tag: 'the only one that proves the key' },
  { id: 'call', title: 'We spoke on a call, on a number I already had', description: 'Not a number sent to me today.' },
  { id: 'person', title: 'I saw them in person', description: 'And they told me they moved their key.' },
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
      toast(body.allow ? { title: `@${who}'s new key is let in`, description: `Verification: ${strength.word}. You can take it back at any time (Account, Security).`, tone: strength.level >= 2 ? 'success' : 'danger' } : { title: `@${who}'s new key is refused`, description: 'Nothing from it counts here. You can change this at any time (Account, Security).', tone: 'success' });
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
    <Dialog open onClose={busy ? undefined : onClose} dismissable={false} icon="alert-circle" title={`@${who}'s account key changed`} description={`${change.device} says @${who}'s old key is lost, and announced a new one ${whenWords(change.at)}. To this device, the new key is a stranger using their name.`} width={460}>
      <View className="gap-3" testID="verify-key">
        <KeyChangeView oldKey={change.oldKey} newKey={change.newKey} code={change.code} codeLine={`Ask @${who} to read the six digits from their own screen. Do not accept them in a message from the new key.`} />
        <View className="flex-row items-start gap-2">
          <StatusPill label="held back" tone="warning" size="sm" />
          <Text variant="caption" tone="muted" className="min-w-0 flex-1 leading-4">
            In {plural(change.rooms, 'project')}: nothing from the new key is shown as @{who}'s, wakes an agent, or gets a file, until you decide.
          </Text>
        </View>
        <Text variant="body-sm" style={{ fontWeight: '600' }}>
          How do you know it is them? Tick what you did.
        </Text>
        <View className="gap-2">
          {PROOFS.map((p) => (
            <CheckCard key={p.id} title={p.title} description={p.description} tag={p.tag} checked={proofs.includes(p.id)} onChange={(on) => tick(p.id, on)} testID={`verify-${p.id}`} />
          ))}
        </View>
        <StrengthMeter label="Verification" level={strength.level} word={strength.word} why={strength.why} testID="verify-strength" />
        {sure ? <AlarmBlock title="You checked nothing" description={`Anyone who can reach these projects could have announced this key under @${who}'s name. Press once more to let it in anyway.`} testID="verify-sure" /> : null}
        <View className="gap-2">
          <Button
            label={strength.level === 0 ? (sure ? 'Yes, let it in with nothing checked' : 'Allow with no verification') : strength.level === 3 ? `Allow @${who}'s new key` : `Allow (${strength.word} verification)`}
            variant={strength.level === 0 ? 'danger' : strength.level === 3 ? 'primary' : 'secondary'}
            disabled={busy === 'refuse'}
            loading={busy === 'allow'}
            onPress={allow}
            testID="verify-allow"
          />
          <Button label="Keep held back" variant="ghost" disabled={!!busy} onPress={onClose} testID="verify-later" />
          <Button label="Refuse this key" variant="ghost" disabled={busy === 'allow'} loading={busy === 'refuse'} onPress={() => void say({ refuse: true })} testID="verify-refuse" />
        </View>
        <Text variant="micro" tone="subtle">
          Once for @{who}, not once per project. Allowing also retires their old key here. Each answer can be taken back.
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
  waiting: { label: 'holds you back', tone: 'warning' },
  allowed: { label: 'let you in', tone: 'success' },
  refused: { label: 'refused', tone: 'danger' },
};

/** After a move, on a device that made or followed it; and the question itself, on one that has not answered. */
export function MoveStatus({ account }: { account: AccountInfo | null }) {
  const move = account?.move ?? null;
  const [asking, setAsking] = useState(false);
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
  return (
    <View ref={top}>
    <SettingsBlock icon={'key-solid' as never} title="New account key" description={`made on ${move.to} ${whenWords(move.at)}`}>
      <View className="gap-3 px-1 pb-3 pt-1" testID="move-status">
        <KeyChangeView oldKey={move.oldKey} newKey={move.newKey} code={move.code} codeLine={move.here === 'followed' ? `This device follows it. The same six digits are on ${move.to}'s screen.` : 'Your other devices and the people you share with compare these six digits with this screen.'} />
        {move.devices.length ? (
          <Text variant="caption" tone="muted">
            {followed} of {plural(move.devices.length, 'other device')} {followed === 1 ? 'follows' : 'follow'} the new key. Each is asked on its own screen; see the tree below.
          </Text>
        ) : null}
        {move.people.length ? (
          <View className="gap-1.5" testID="move-people">
            <Text variant="body-sm" style={{ fontWeight: '600' }}>
              People who must verify you, once each
            </Text>
            {move.people.map((p) => (
              <View key={p.name} className="flex-row items-center gap-2.5">
                <Avatar seed={p.name} size={26} label={p.name.slice(0, 1).toUpperCase()} />
                <Text variant="body-sm" className="min-w-0 flex-1" numberOfLines={1}>
                  @{p.name}
                </Text>
                <StatusPill label={p.state === 'allowed' && p.proofs ? `let you in · ${keyStrength(p.proofs).word}` : PERSON[p.state].label} tone={PERSON[p.state].tone} size="sm" />
              </View>
            ))}
            <Text variant="micro" tone="subtle">
              Until a person verifies, they see nothing new from you. Call them; do not ask them here.
            </Text>
          </View>
        ) : null}
        <Text variant="micro" tone="subtle">
          {plural(move.projects.owned, 'project')} you own {move.projects.owned === 1 ? 'is' : 'are'} under the new key. {plural(move.projects.guest, 'owner')} of other projects {move.projects.guest === 1 ? 'was' : 'were'} asked to let it in.
        </Text>
      </View>
    </SettingsBlock>
    </View>
  );
}

/** Other people's account keys that changed: held back, let in or refused, each with its way back. */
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
      .then(() => toast({ title: `@${c.who}'s new key is held back again`, tone: 'success' }))
      .catch((e) => toast({ title: 'Could not take it back', description: (e as Error).message, tone: 'danger' }));
  const open = who ? (changes.find((c) => c.who === who && c.state === 'held') ?? null) : null;
  return (
    <>
      <SettingsBlock icon="alert-circle" title="Security" description="account keys that changed">
        <View testID="key-changes">
          {changes.map((c, i) => (
            <SettingsRow
              key={`${c.who}:${c.newKey}`}
              label={`@${c.who}'s account key changed`}
              hint={
                c.state === 'held'
                  ? `Held back in ${plural(c.rooms, 'project')} since ${whenWords(c.at)}. Nothing from the new key counts here until you verify.`
                  : c.state === 'allowed'
                    ? `You let the new key in. Verification: ${keyStrength(c.proofs ?? []).word}${c.proofs?.length ? ` (${c.proofs.map((p) => PROOF_WORD[p]).join(', ')})` : ''}.`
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
        <SettingsRow label={`${plural(before.folders, 'project folder')} still here`} hint="Untouched. Nothing in them was changed or removed." icon={<Icon name={'folder-solid' as IconName} size={22} tone="success" />} />
        <SettingsRow label={`The records of ${plural(before.records, 'project')} still here`} hint="Every conversation, as this computer last had it. Kept, and never deleted." icon={<Icon name={'files-solid' as IconName} size={22} tone="success" />} />
        <SettingsRow
          label="Sign it in again, as a new device"
          hint="It shows a code. The device that holds your account key scans it, and both say yes. Then this computer finds its own folders and files again."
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

/** The live dev page only: which side of the story this page plays. */
export function PracticeScenes() {
  const now = currentScene();
  return (
    <SettingsBlock icon="play" title="Practice scenes" description="this page only: a fake daemon, nothing real is read or written">
      <View className="gap-2 px-1 pb-3 pt-1" testID="practice-scenes">
        {SCENES.map((s) => (
          <ChoiceCard key={s.id || 'default'} title={s.title} description={s.what} selected={now === s.id} onPress={() => setScene(s.id)} />
        ))}
        <Text variant="micro" tone="subtle">
          Each scene is this page as one device of the same story. Choosing one loads the page again from its start.
        </Text>
      </View>
    </SettingsBlock>
  );
}
