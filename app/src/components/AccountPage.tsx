/**
 * The account (Guy, 2026-12-07: "a simple and clean new interface and page for the account ... the profile picture
 * and the details, and then I want to bring back the devices on my account so that I can sign devices in, or I can
 * sign a device into another account"). The fourth place in the dock, and the row beside Settings on a desktop.
 *
 * - Who you are: the picture, the name, which device this is.
 * - Your devices: every device signed in to the account (rKey: each is a key enrolled under the account's root), online
 *   or not. "Add a device" scans or takes the code the NEW device shows (DeviceSignIn.tsx; since 2026-12-09 the new
 *   device gives the code and this one answers it), shows that device's name and key, and on a yes enrolls it into
 *   every project this account owns.
 * - In sync: each new project takes every device of the account by itself (daemon enrollOwnDevices); "Bring every
 *   device into every project" does it again for the projects made before a device came.
 * - Sign this device in: shows this device's own code, for a device of the account to scan.
 *
 * - Leaving (2026-12-10, LeaveAccount.tsx): the device that holds the account key has "Remove" on each other device
 *   and lists the devices that left, each with its way back; a device signed in to the account has "Sign out"; a
 *   device that left says so, with "Show code" to come back.
 *
 * - The tree (2026-12-11, AccountKey.tsx): the devices are drawn under the device that holds the account key, what
 *   runs on a device under that device. On a device of an account whose key is lost, "The account key is lost"
 *   moves the account to a new key; the page then says where every device and every person stands with it
 *   (docs/moving-the-account-key.md; only the fake daemon of the live dev page answers that part today).
 *
 * Only the device that holds the account's root adds or removes a device (login.js `add`, daemon `removeDevice`);
 * the others say so.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { MOCK, getApi } from '../api';
import { SAFE_TOP } from '../hooks';
import { AgentMark, Avatar, Button, DeviceMark, Pane, PaneBody, PaneHeader, SettingsBlock, SettingsRow, Text, deviceKind, useToast } from '../kit';
import { useStore } from '../store/context';
import type { FeedItem } from '../store/feed';
import { holdsAccountKey } from '../store/keyTree';
import { whenWords } from '../store/people';
import { AgentsFoundHere, AgentsSignedIn } from './AccountAgents';
import { ProposalsBlock } from '../proposals/ProposalsBlock';
import { AccountTree, FoundHere, KeyChanges, LostKeys, MoveKeyDialog, MoveStatus, PracticeScenes } from './AccountKey';
import { DebugButton } from './DebugButton';
import { DockSpace } from './HomePage';
import { AddDeviceDialog, ShowCodeDialog } from './DeviceSignIn';
import { ApprovalDialog } from './feed';
import { LeftAgentsRow, RemoveDeviceDialog, SignOutDialog, namesOf } from './LeaveAccount';
import type { Device } from '../types';
import { SettingsPage } from './SettingsPage';

export function AccountPage({ phone }: { phone: boolean }) {
  const { state, actions } = useStore();
  const { toast } = useToast();
  const me = state.me;
  const name = me?.human ?? 'you';
  const [adding, setAdding] = useState(false);
  const [showing, setShowing] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const [removing, setRemoving] = useState<Device | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [moving, setMoving] = useState(false);
  const account = state.account;
  // (a key of its own is not the account key: a phone that made one project is still under the key on the computer)
  const holdsRoot = holdsAccountKey(me?.root, account);
  // a device under a key held elsewhere, with no move under way: it can say "the account key is lost" (the row's
  // own menu in the tree, and the Emergency block)
  const canMove = !!account?.canMove && account.signedIn && !holdsRoot && !account.move;
  const out = account?.out ?? null;
  // the agents that run on this device, in the projects of an account another device holds
  const mine = account?.agents ?? null;
  const left = holdsRoot ? (account?.left ?? []) : [];

  useEffect(() => {
    actions.loadDevices().catch(() => {});
    actions.loadAccount().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const devices = state.devices.length ? state.devices : me ? [{ ref: me.ref ?? 'here', name: me.device, online: true, here: true, canHost: me.canHost }] : [];
  const online = devices.filter((d) => d.online).length;
  // A sign-in that waits is said HERE, where a person looks to see whether a device is in the account (Guy,
  // 2026-12-10: a computer "saying its part of the account" that had asked a day and a half before and never got
  // its yes). On the device that asked: it is not signed in, and where the yes is given. On the device that holds
  // the account: who waits, with the answer one press away.
  const asked = state.knocks.filter((k) => k.action === 'login' && k.status === 'waiting');
  const waitingHere = holdsRoot ? state.asking.filter((a) => a.action === 'login') : [];
  const [approval, setApproval] = useState<FeedItem | null>(null);
  const openAsk = (topic: string) => {
    const a = state.asking.find((x) => x.topic === topic);
    if (!a) return;
    setApproval(state.feed.find((f) => f.id === `ask:${topic}`) ?? { id: `ask:${topic}`, kind: 'approval', ts: a.at || Date.now(), title: 'asks to be signed in', text: '', who: a.deviceName, unread: true, ask: a });
  };
  const grant = (topic: string, wake?: boolean, agents?: boolean, back?: boolean) =>
    void actions
      .loginGrant(topic, wake, agents, back)
      .then(() => { toast({ title: 'Let in', tone: 'success' }); actions.loadDevices().catch(() => {}); actions.loadAccount().catch(() => {}); })
      .catch((e) => toast({ title: 'Could not let them in', description: (e as Error).message, tone: 'danger' }));
  const deny = (topic: string) => void actions.loginDeny(topic).catch((e) => toast({ title: 'Could not answer', description: (e as Error).message, tone: 'danger' }));
  const stopAsking = (topic: string) => void actions.stopKnock(topic).catch((e) => toast({ title: 'Could not stop', description: (e as Error).message, tone: 'danger' }));
  const owned = useMemo(() => Object.values(state.rooms).filter((r) => r.owner && !r.closed), [state.rooms]);

  const syncAll = async () => {
    setSyncing(true);
    let failed = 0;
    for (const r of owned) await getApi().bringDevices(r.topic).catch(() => (failed += 1));
    setSyncing(false);
    actions.loadDevices().catch(() => {});
    toast(failed ? { title: `${owned.length - failed} of ${owned.length} projects brought in sync`, description: 'The rest could not be reached; try again.', tone: 'danger' } : { title: `Every device is in all ${owned.length} projects`, tone: 'success' });
  };

  return (
    <Pane glow>
      <PaneHeader title="Account" size={phone ? 'display' : 'title'} style={phone ? ({ paddingTop: `calc(16px + ${SAFE_TOP})` } as never) : undefined} dragRegion={!phone} actions={<DebugButton />} />
      <PaneBody contentClassName="gap-3 px-4 pb-8 pt-1">
        <View className="w-full max-w-[720px] gap-3 self-center" testID="account-page">
          <View className="items-center gap-2 py-3">
            <Avatar seed={name} size={84} label={name.slice(0, 1).toUpperCase()} />
            <Text variant="title" weight="bold" testID="account-name">
              {name}
            </Text>
            <Text variant="caption" tone="subtle" className="text-center">
              {out
                ? `${out.why === 'signed out' ? 'Signed out of' : 'Removed from'} @${out.account} · this is ${me?.device ?? 'this device'}`
                : asked.length && devices.length <= 1
                ? `Not signed in to your account yet · this is ${me?.device ?? 'this device'}`
                : devices.length <= 1
                  ? `On this device only · this is ${me?.device ?? 'this device'}`
                  : `Signed in on ${devices.length} devices · this is ${me?.device ?? 'this device'}`}
            </Text>
          </View>

          {out ? (
            <SettingsBlock
              icon="alert-circle"
              title={out.why === 'signed out' ? `This device signed out of @${out.account}` : `This device was removed from @${out.account}`}
            >
              <View testID="account-out">
                <SettingsRow
                  label="Sign this device in again"
                  hint={
                    out.why === 'signed out'
                      ? `Signed out ${whenWords(out.at)}. It shows a code; the device that holds the account key scans it and says yes. Every project comes back, with no wait.`
                      : `Taken out ${whenWords(out.at)} by the device that holds the account key. It shows a code; that device scans it and says yes. Every project comes back, with no wait.`
                  }
                  control={<Button label={state.deviceCode?.status === 'confirm' ? 'Answer' : state.deviceCode && !['joined', 'failed'].includes(state.deviceCode.status) ? 'Open' : 'Show code'} size="sm" variant="primary" onPress={() => setShowing(true)} testID="account-sign-in-again" />}
                  divider={!!(mine?.locked.length || mine?.kept.length || mine?.here.length)}
                />
                {/* what runs on this device: out with it, unless the account says to keep it */}
                {mine?.locked.length ? (
                  <View testID="account-out-agents-locked">
                    <SettingsRow
                      label={`${namesOf(mine.locked)}: locked out with this device`}
                      hint={`${mine.locked.length === 1 ? 'It runs' : 'They run'} here. Nothing ${mine.locked.length === 1 ? 'it says' : 'they say'} is accepted in @${out.account}'s projects until the device that holds the account key says "Keep the agents" (Account, Your devices), or this device signs in again.`}
                      icon={<View style={{ opacity: 0.45 }}><AgentMark size={34} accessibilityLabel={namesOf(mine.locked)} /></View>}
                      divider={!!(mine.kept.length || mine.here.length)}
                    />
                  </View>
                ) : null}
                {mine?.kept.length ? (
                  <View testID="account-out-agents-kept">
                    <SettingsRow
                      label={`${namesOf(mine.kept)}: kept by the account`}
                      hint={`Still in ${mine.rooms === 1 ? 'one project' : `${mine.rooms} projects`} of @${out.account}, which this device goes on receiving for ${mine.kept.length === 1 ? 'it' : 'them'}. You are not in ${mine.rooms === 1 ? 'it' : 'them'} from here.`}
                      icon={<AgentMark size={34} accessibilityLabel={namesOf(mine.kept)} />}
                      divider={!!mine.here.length}
                    />
                  </View>
                ) : null}
                {mine?.here.length ? (
                  <View testID="account-out-agents-unheard">
                    <SettingsRow
                      label={`${namesOf(mine.here)}: not locked out yet`}
                      hint="No device of the account has heard this sign-out. Until one does, nothing has changed there: remove this device on the device that holds the account key."
                      icon={<AgentMark size={34} accessibilityLabel={namesOf(mine.here)} />}
                      divider={false}
                    />
                  </View>
                ) : null}
              </View>
            </SettingsBlock>
          ) : null}

          <LostKeys account={account} onShowCode={() => setShowing(true)} />
          <FoundHere account={account} />
          <AgentsFoundHere account={account} />
          <AgentsSignedIn account={account} />
          <MoveStatus account={account} />
          <KeyChanges account={account} />

          {asked.length ? (
            <SettingsBlock icon="alert-circle" title="This device is not signed in yet" description="it asked; nobody has said yes">
              <View testID="account-waiting-sign-in">
                {asked.map((k, i) => (
                  <SettingsRow
                    key={k.topic}
                    label={`Asked ${whenWords(k.at)}`}
                    hint={k.from ? `Waiting for the yes on ${k.from}.` : 'Still looking for the device that holds your account.'}
                    control={<Button label="Stop asking" size="sm" variant="ghost" onPress={() => stopAsking(k.topic)} testID="account-stop-asking" />}
                    divider={i < asked.length - 1}
                  />
                ))}
              </View>
              <Text variant="micro" tone="subtle" className="px-1 pb-3 pt-2">
                On the device that holds your account: Account, Your devices, Answer. Until that yes, none of your projects comes to this device, and a new one does not either.
              </Text>
            </SettingsBlock>
          ) : null}

          <SettingsBlock icon="people" title="Your account" description={devices.length <= 1 ? 'only this device so far' : `${devices.length} devices · ${online} online`}>
            {waitingHere.length ? (
              <View testID="account-asks">
                {waitingHere.map((a) => (
                  <SettingsRow
                    key={a.topic}
                    label={`${a.deviceName} asks to be signed in`}
                    hint={`Waiting for your yes since ${whenWords(a.at)} · as ${a.names?.map((n) => (n.role === 'agent' ? `${n.name} (agent)` : n.name)).join(', ') || 'nobody named'}`}
                    icon={<DeviceMark kind={deviceKind(a.deviceName)} online={null} size={34} />}
                    control={<Button label="Answer" size="sm" variant="primary" onPress={() => openAsk(a.topic)} testID="account-answer-ask" />}
                  />
                ))}
              </View>
            ) : null}
            {/* the device that holds the account key at the top, the others under it (AccountKey.tsx) */}
            <AccountTree devices={devices} account={account} holdsRoot={holdsRoot} onRemove={setRemoving} onAdd={() => setAdding(true)} onLost={canMove ? () => setMoving(true) : undefined} />
            {left.length ? (
              // the devices that left: listed, each with its way back beside it (nothing is final)
              <View testID="account-devices-left">
                {left.map((d, i) => (
                  <React.Fragment key={`${d.name}:${d.at}`}>
                    <SettingsRow
                      label={d.name}
                      hint={`${d.why === 'signed out' ? 'Signed out' : 'You removed it'} ${whenWords(d.at)} · not in your account`}
                      icon={<View style={{ opacity: 0.45 }}><DeviceMark kind={deviceKind(d.name)} online={null} size={34} /></View>}
                      control={<Button label="Sign in again" size="sm" variant="secondary" onPress={() => setAdding(true)} testID={`account-back-${d.name}`} />}
                      divider={i < left.length - 1 || !!d.locked?.length || !!d.kept?.length}
                    />
                    {/* what ran on it: locked out with it, or kept by your word; the other way is one press */}
                    <LeftAgentsRow device={d} divider={i < left.length - 1} />
                  </React.Fragment>
                ))}
              </View>
            ) : null}
            <View className="gap-1.5 px-1 pb-3 pt-2">
              {holdsRoot ? (
                <>
                  <Button label="Add a device" icon="add" variant="primary" size="md" onPress={() => setAdding(true)} className="self-start" testID="account-add-device" />
                  <Text variant="micro" tone="subtle">
                    The new device shows a code (Account, Sign this device in). Scan or paste it here, check its name and key, say yes: it joins every project.
                  </Text>
                </>
              ) : (
                <Text variant="caption" tone="subtle">
                  Devices are added from the device that holds your account key{account?.holder ? ` (${account.holder.name})` : ': the first one you set up'}. Scan or paste the new device's code there.
                </Text>
              )}
            </View>
          </SettingsBlock>

          {holdsRoot && owned.length ? (
            <SettingsBlock icon="refresh" title="In sync" description="a new project takes every device by itself">
              <SettingsRow label="Bring every device into every project" hint={`For the ${owned.length} projects you own, made before a device came.`} control={<Button label="Sync" size="sm" variant="secondary" loading={syncing} onPress={() => void syncAll()} testID="account-sync" />} divider={false} />
            </SettingsBlock>
          ) : null}

          {account?.signedIn ? (
            <SettingsBlock icon="alert-circle" title="Leave this account" description="this device only">
              <SettingsRow
                label={`Sign out of @${account.name ?? name}`}
                hint={`The account's ${account.rooms === 1 ? 'one project goes' : `${account.rooms} projects go`} from this device; the folders stay.${mine?.here.length ? ` ${namesOf(mine.here)} ${mine.here.length === 1 ? 'runs' : 'run'} here and ${mine.here.length === 1 ? 'is' : 'are'} locked out with it.` : ''} You can sign in again at any time.`}
                control={<Button label="Sign out" size="sm" variant="danger" onPress={() => setLeaving(true)} testID="account-sign-out" />}
                divider={false}
              />
            </SettingsBlock>
          ) : null}

          {/* the emergency: the device that holds the account key lost it. Only where the daemon can do it. */}
          {canMove ? (
            <SettingsBlock icon="alert-circle" title="Emergency" description="only if the account key is gone for good">
              <SettingsRow
                label="The account key is lost"
                hint={`It is on ${account.holder?.name ?? 'another device'}. If that device lost it, or is gone, the account can move to a new key made on a device you still have. Every device and every person you share with will have to hear it from you.`}
                control={<Button label="Open" size="sm" variant="danger" onPress={() => setMoving(true)} testID="account-key-lost" />}
                divider={false}
              />
            </SettingsBlock>
          ) : null}

          {MOCK ? <ProposalsBlock /> : null}
          {MOCK ? <PracticeScenes /> : null}

          {/* a device that is out has the same button at the top of the page ("Sign this device in again"): not drawn twice */}
          {out ? null : (
          <SettingsBlock icon="scan-barcode" title="Sign this device in" description="to an account you already have on another device">
            <SettingsRow
              label={state.deviceCode?.status === 'confirm' ? `${state.deviceCode.by ?? 'A device'} answered: it waits for your yes or no` : state.deviceCode && !['joined', 'failed'].includes(state.deviceCode.status) ? 'This device is showing its code' : 'Show this device\'s code'}
              hint="A QR code and a link for a device of that account to scan. Nothing is pasted here. When one answers, you are shown who and say yes before anything is signed. A device with projects of its own keeps them."
              control={<Button label={state.deviceCode?.status === 'confirm' ? 'Answer' : state.deviceCode && !['joined', 'failed'].includes(state.deviceCode.status) ? 'Open' : 'Show code'} size="sm" variant={state.deviceCode?.status === 'confirm' ? 'primary' : 'secondary'} onPress={() => setShowing(true)} testID="account-sign-in" />}
              divider={false}
            />
          </SettingsBlock>
          )}
        </View>
        {phone ? (
          // the settings live here on the phone: the dock's places are Home, chats, peers and you (Guy, 2026-12-08)
          <View className="w-full max-w-[720px] gap-3 self-center pt-4" testID="account-settings">
            <Text variant="title" weight="bold">
              Settings
            </Text>
            <SettingsPage phone bare />
          </View>
        ) : null}
        <DockSpace phone={phone} />
      </PaneBody>

      <AddDeviceDialog open={adding} onClose={() => setAdding(false)} />
      <MoveKeyDialog open={moving} onClose={() => setMoving(false)} />
      <ApprovalDialog item={approval} onClose={() => setApproval(null)} onGrant={grant} onDeny={deny} />
      <ShowCodeDialog open={showing} onClose={() => setShowing(false)} />
      <RemoveDeviceDialog device={removing} projects={owned.length} onClose={() => setRemoving(null)} />
      <SignOutDialog open={leaving} account={account?.name ?? name} projects={account?.rooms ?? 0} device={me?.device ?? 'this device'} agents={mine?.here ?? []} onClose={() => setLeaving(false)} />
    </Pane>
  );
}
