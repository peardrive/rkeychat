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
 * Only the device that holds the account's root adds a device (login.js `add`); the others say so.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { getApi } from '../api';
import { SAFE_TOP } from '../hooks';
import { Avatar, Button, DeviceMark, Pane, PaneBody, PaneHeader, SettingsBlock, SettingsRow, Text, deviceKind, useToast } from '../kit';
import { useStore } from '../store/context';
import { DebugButton } from './DebugButton';
import { DockSpace } from './HomePage';
import { AddDeviceDialog, ShowCodeDialog } from './DeviceSignIn';
import { SettingsPage } from './SettingsPage';

export function AccountPage({ phone }: { phone: boolean }) {
  const { state, actions } = useStore();
  const { toast } = useToast();
  const me = state.me;
  const name = me?.human ?? 'you';
  const holdsRoot = !!me?.root;
  const [adding, setAdding] = useState(false);
  const [showing, setShowing] = useState(false);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    actions.loadDevices().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const devices = state.devices.length ? state.devices : me ? [{ ref: me.ref ?? 'here', name: me.device, online: true, here: true, canHost: me.canHost }] : [];
  const online = devices.filter((d) => d.online).length;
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
                  <Button label="Add a device" icon="add" variant="primary" size="md" onPress={() => setAdding(true)} className="self-start" testID="account-add-device" />
                  <Text variant="micro" tone="subtle">
                    The new device shows a code (Account, Sign this device in). Scan or paste it here, check its name and key, say yes: it joins every project.
                  </Text>
                </>
              ) : (
                <Text variant="caption" tone="subtle">
                  Devices are added from the device that holds your account key: the first one you set up. Scan or paste the new device's code there.
                </Text>
              )}
            </View>
          </SettingsBlock>

          {holdsRoot && owned.length ? (
            <SettingsBlock icon="refresh" title="In sync" description="a new project takes every device by itself">
              <SettingsRow label="Bring every device into every project" hint={`For the ${owned.length} projects you own, made before a device came.`} control={<Button label="Sync" size="sm" variant="secondary" loading={syncing} onPress={() => void syncAll()} testID="account-sync" />} divider={false} />
            </SettingsBlock>
          ) : null}

          <SettingsBlock icon="scan-barcode" title="Sign this device in" description="to an account you already have on another device">
            <SettingsRow
              label={state.deviceCode?.status === 'confirm' ? `${state.deviceCode.by ?? 'A device'} answered: it waits for your yes or no` : state.deviceCode && !['joined', 'failed'].includes(state.deviceCode.status) ? 'This device is showing its code' : 'Show this device\'s code'}
              hint="A QR code and a link for a device of that account to scan. Nothing is pasted here. When one answers, you are shown who and say yes before anything is signed. A device with projects of its own keeps them."
              control={<Button label={state.deviceCode?.status === 'confirm' ? 'Answer' : state.deviceCode && !['joined', 'failed'].includes(state.deviceCode.status) ? 'Open' : 'Show code'} size="sm" variant={state.deviceCode?.status === 'confirm' ? 'primary' : 'secondary'} onPress={() => setShowing(true)} testID="account-sign-in" />}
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

      <AddDeviceDialog open={adding} onClose={() => setAdding(false)} />
      <ShowCodeDialog open={showing} onClose={() => setShowing(false)} />
    </Pane>
  );
}
