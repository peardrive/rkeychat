/**
 * The account (Guy, 2026-12-07: "a simple and clean new interface and page for the account ... the profile picture
 * and the details, and then I want to bring back the devices on my account so that I can sign devices in, or I can
 * sign a device into another account"). The fourth place in the dock, and the row beside Settings on a desktop.
 *
 * - Who you are: the picture, the name, which device this is.
 * - Your devices: every device signed in to the account (rKey: each is a key enrolled under the account's root), online
 *   or not. "Add a device" makes a login invitation (login.js, an invitation with no room): its QR code, scanned with
 *   Join with key on the new device, enrolls that device into every project this account is in; it knocks here first.
 * - In sync: each new project takes every device of the account by itself (daemon enrollOwnDevices); "Bring every
 *   device into every project" does it again for the projects made before a device came.
 * - Sign this device in to another account: Join with key, with that account's device invitation.
 *
 * Only the device that holds the account's root makes invitations (login.js `offer`); the others say so.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { getApi } from '../api';
import { SAFE_TOP } from '../hooks';
import { Avatar, Button, Dialog, DeviceMark, Pane, PaneBody, PaneHeader, SettingsBlock, SettingsRow, ShareLinkCard, Text, deviceKind, useToast } from '../kit';
import { useStore } from '../store/context';
import { readInvitation } from '../store/invitation';
import type { Invitation } from '../types';
import { DebugButton } from './DebugButton';
import { DockSpace } from './HomePage';
import { JoinDialog } from './Invitations';
import { SettingsPage } from './SettingsPage';

export function AccountPage({ phone }: { phone: boolean }) {
  const { state, actions } = useStore();
  const { toast } = useToast();
  const { width } = useWindowDimensions();
  const me = state.me;
  const name = me?.human ?? 'you';
  const holdsRoot = !!me?.root;
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [making, setMaking] = useState(false);
  const [joining, setJoining] = useState(false);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    actions.loadDevices().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // a device used the invitation: its knock is on Home (Needs you); the invitation is spent, so the code goes
  const knocking = !!invitation && state.asking.some((a) => a.topic === invitation.topic);
  useEffect(() => {
    if (knocking) setInvitation(null);
  }, [knocking]);

  const devices = state.devices.length ? state.devices : me ? [{ ref: me.ref ?? 'here', name: me.device, online: true, here: true, canHost: me.canHost }] : [];
  const online = devices.filter((d) => d.online).length;
  const owned = useMemo(() => Object.values(state.rooms).filter((r) => r.owner && !r.closed), [state.rooms]);

  const addDevice = async () => {
    setMaking(true);
    try {
      const made = readInvitation(await getApi().offerLogin());
      if (!made) throw new Error('rKeyChat did not answer with an invitation link');
      setInvitation(made);
    } catch (e) {
      toast({ title: 'Could not make a device invitation', description: (e as Error).message, tone: 'danger' });
    } finally {
      setMaking(false);
    }
  };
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
            <Avatar seed={`person:${name}`} size={84} label={name.slice(0, 1).toUpperCase()} />
            <Text variant="title" weight="bold" testID="account-name">
              {name}
            </Text>
            <Text variant="caption" tone="subtle" className="text-center">
              {`Signed in on ${devices.length} ${devices.length === 1 ? 'device' : 'devices'} · this is ${me?.device ?? 'this device'}`}
            </Text>
          </View>

          <SettingsBlock icon="people" title="Your devices" description={`${online} of ${devices.length} online · every one is you, in every project`}>
            <View testID="account-devices">
              {devices.map((d, i) => (
                <SettingsRow
                  key={d.ref}
                  label={d.name}
                  hint={d.here ? 'This device' : d.online ? 'Online' : 'Offline'}
                  icon={<DeviceMark kind={deviceKind(d.name, { phone: d.here && d.canHost === false })} online={d.here ? null : d.online} here={d.here} size={34} />}
                  divider={i < devices.length - 1}
                />
              ))}
            </View>
            <View className="gap-1.5 px-1 pb-3 pt-2">
              {holdsRoot ? (
                <>
                  <Button label="Add a device" icon="add" variant="primary" size="md" loading={making} onPress={() => void addDevice()} className="self-start" testID="account-add-device" />
                  <Text variant="micro" tone="subtle">
                    A QR code to scan with Join with key on the new device. It knocks here; let it in and it joins every project.
                  </Text>
                </>
              ) : (
                <Text variant="caption" tone="subtle">
                  Devices are added from the device that holds your account key.
                </Text>
              )}
            </View>
          </SettingsBlock>

          {holdsRoot && owned.length ? (
            <SettingsBlock icon="refresh" title="In sync" description="a new project takes every device by itself">
              <SettingsRow label="Bring every device into every project" hint={`For the ${owned.length} projects you own, made before a device came.`} control={<Button label="Sync" size="sm" variant="secondary" loading={syncing} onPress={() => void syncAll()} testID="account-sync" />} divider={false} />
            </SettingsBlock>
          ) : null}

          <SettingsBlock icon="link" title="Another account" description="sign this device in to it">
            <SettingsRow
              label="Sign this device in to another account"
              hint="Scan or paste that account's device invitation. A device with projects of its own keeps its account."
              control={<Button label="Sign in" size="sm" variant="secondary" onPress={() => setJoining(true)} testID="account-sign-in" />}
              divider={false}
            />
          </SettingsBlock>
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

      <Dialog open={!!invitation} onClose={() => setInvitation(null)} width={width < 640 ? undefined : 520}>
        {invitation ? (
          <View testID="account-device-qr">
            <ShareLinkCard
              link={invitation.code}
              title="Add a device"
              description="On the new device: Join with key, then scan. Good once, for an hour; you let it in when it knocks."
              layout={width < 640 ? 'vertical' : 'horizontal'}
              qrSize={width < 640 ? 200 : 148}
              onCopy={(_v, ok) => toast({ title: ok ? 'Invitation copied' : 'Could not copy; long-press the link', duration: 1500 })}
              secondaryAction={window.rkcMobile?.share ? { label: 'Share', icon: 'share', onPress: () => window.rkcMobile?.share?.(invitation.code) } : null}
            />
          </View>
        ) : null}
      </Dialog>
      <JoinDialog open={joining} onClose={() => setJoining(false)} />
    </Pane>
  );
}
