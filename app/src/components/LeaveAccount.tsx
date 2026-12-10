/**
 * Leaving an account, from both sides (Guy, 2026-12-10: "the device itself can "sign out" or the main/warm key can
 * also kick it out. leaving should work from both sides"). docs/how-a-device-signs-in.md, "Leaving an account".
 *
 * - `RemoveDeviceDialog`: on the device that holds the account key. Says what goes, where it applies (every project
 *   the account owns), what stays (an agent of that device that is in a project, unless the switch is on), and the
 *   way back: a sign-in, with no wait.
 * - `SignOutDialog`: on a device signed in to an account another device holds. Its projects of that account go
 *   from it; the folders stay.
 *
 * Nothing here is final (Guy, 2026-12-02: "i want nothing to feel trapped or irrevocable in this system"): both
 * dialogs say how the device comes back, and the page lists the devices that left with that way beside them.
 */
import React, { useEffect, useState } from 'react';
import { Button, Dialog, Toggle, useToast } from '../kit';
import { useStore } from '../store/context';
import type { Device } from '../types';

export function RemoveDeviceDialog({ device, projects, onClose }: { device: Device | null; projects: number; onClose: () => void }) {
  const { actions } = useStore();
  const { toast } = useToast();
  const [agents, setAgents] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => setAgents(false), [device?.ref]);
  if (!device) return null;
  const remove = async () => {
    setBusy(true);
    try {
      const r = await actions.removeDevice(device.ref, agents);
      const stays = r.stays.map((s) => s.name);
      toast({
        title: `${r.removed} is out of your account`,
        description: stays.length
          ? `${stays.join(', ')} ${stays.length === 1 ? 'runs' : 'run'} on it and ${stays.length === 1 ? 'stays' : 'stay'} in ${[...new Set(r.stays.flatMap((s) => s.rooms))].join(', ')}. To sign it in again: Add a device.`
          : r.agents.length
            ? `Its agents went too: ${r.agents.join(', ')}. To sign it in again: Add a device.`
            : 'To sign it in again: Add a device. Nothing waits.',
        tone: 'success',
      });
      onClose();
    } catch (e) {
      toast({ title: `Could not remove ${device.name}`, description: (e as Error).message, tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      icon="alert-circle"
      title={`Remove ${device.name} from your account?`}
      description={`In ${projects === 1 ? 'the one project' : `all ${projects} projects`} you own: it stops receiving them, and nothing it says is accepted. They go from that device when it next hears from one of yours${device.online ? '' : ' (it is offline now)'}; folders on it stay. You can sign it in again at any time, with no wait.`}
      actions={
        <>
          <Button label="Cancel" variant="ghost" disabled={busy} onPress={onClose} />
          <Button label="Remove" variant="danger" loading={busy} onPress={() => void remove()} testID="remove-device-confirm" />
        </>
      }
    >
      <Toggle
        value={agents}
        onValueChange={setAgents}
        label="Also remove the agents that run on it"
        description="Off: an agent of that device that is in a project stays in that project, and the device with it, there only."
      />
    </Dialog>
  );
}

export function SignOutDialog({ open, account, projects, device, onClose }: { open: boolean; account: string; projects: number; device: string; onClose: () => void }) {
  const { actions } = useStore();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const signOut = async () => {
    setBusy(true);
    try {
      const r = await actions.signOut();
      toast({
        title: `Signed out of @${r.account}`,
        description: [
          `${r.left.length} ${r.left.length === 1 ? 'project' : 'projects'} taken off this device; the folders stay.`,
          r.kept.length ? `Kept for the agents that run here: ${r.kept.join(', ')}.` : '',
          r.told ? '' : 'No device of the account was connected to hear it: the account lists this device until it is removed there.',
        ]
          .filter(Boolean)
          .join(' '),
        tone: 'success',
      });
      onClose();
    } catch (e) {
      toast({ title: 'Could not sign out', description: (e as Error).message, tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      icon="alert-circle"
      title={`Sign ${device} out of @${account}?`}
      description={`This device only. The ${projects === 1 ? 'one project' : `${projects} projects`} of that account ${projects === 1 ? 'goes' : 'go'} from it; the folders on it stay, and your other devices keep everything. To come back: Sign this device in, and a yes on the device that holds the account key. Nothing waits.`}
      actions={
        <>
          <Button label="Cancel" variant="ghost" disabled={busy} onPress={onClose} />
          <Button label="Sign out" variant="danger" loading={busy} onPress={() => void signOut()} testID="sign-out-confirm" />
        </>
      }
    />
  );
}
