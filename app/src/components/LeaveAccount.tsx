/**
 * Leaving an account, from both sides (Guy, 2026-12-10: "the device itself can "sign out" or the main/warm key can
 * also kick it out. leaving should work from both sides"). docs/how-a-device-signs-in.md, "Leaving an account".
 *
 * - `RemoveDeviceDialog`: on the device that holds the account key. Says what goes, where it applies (every project
 *   the account owns) and the way back: a sign-in, with no wait.
 * - `SignOutDialog`: on a device signed in to an account another device holds. Its projects of that account go
 *   from it; the folders stay.
 * - `LeftAgentsRow`: under a device that left, its agents: locked out with it, or kept, and the other way one press
 *   away.
 * - `ComesBackSwitch`: at the yes to a device that signs in again: the agents that were locked out with it come back
 *   with it, said before the yes, with the switch to leave them out.
 *
 * The agents (Guy, 2026-12-10: "we should consider a sign out as equal to a "key is compromised" ... The act of
 * signing out should trigger an instance and total lockdown on that device's messages and agents. The user should be
 * able to say "let's keep the agents" and then it instantly unlocks activity from them"): everything that runs on a
 * device leaves with it, at once. Keeping its agents is the owner's own choice, said on the device that holds the
 * account key: at the removal, or afterwards beside the device. A device that signs out can ask for it; it does not
 * decide it.
 *
 * Nothing here is final (Guy, 2026-12-02: "i want nothing to feel trapped or irrevocable in this system"): both
 * dialogs say how the device comes back, and the page lists the devices that left with that way beside them.
 */
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { AgentMark, Button, Dialog, SettingsRow, Toggle, useToast } from '../kit';
import { useStore } from '../store/context';
import type { Device, DeviceLeft } from '../types';

/** "kimi", "kimi and claude", "kimi, claude and hermes". */
export const namesOf = (names: string[]) => (names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

export function RemoveDeviceDialog({ device, projects, onClose }: { device: Device | null; projects: number; onClose: () => void }) {
  const { actions } = useStore();
  const { toast } = useToast();
  const [keep, setKeep] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => setKeep(false), [device?.ref]);
  if (!device) return null;
  const agents = device.agents ?? [];
  const remove = async () => {
    setBusy(true);
    try {
      const r = await actions.removeDevice(device.ref, keep);
      const stays = r.stays.map((s) => s.name);
      toast({
        title: `${r.removed} is out of your account`,
        description: stays.length
          ? `${namesOf(stays)} ${stays.length === 1 ? 'stays' : 'stay'} in ${[...new Set(r.stays.flatMap((s) => s.rooms))].join(', ')}, as you said. To sign the device in again: Add a device.`
          : r.agents.length
            ? `${namesOf(r.agents)} ${r.agents.length === 1 ? 'is' : 'are'} locked out with it. To let ${r.agents.length === 1 ? 'it' : 'them'} back in: Keep the agents, beside the device. To sign it in again: Add a device.`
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
      description={`Everything from that device stops at once, in ${projects === 1 ? 'the one project' : `all ${projects} projects`} you own: it stops receiving them, and nothing that runs on it is accepted${agents.length ? `, its agents (${namesOf(agents)}) included` : ''}. The projects go from that device when it next hears from one of yours${device.online ? '' : ' (it is offline now)'}; folders on it stay. You can sign it in again at any time, with no wait.`}
      actions={
        <>
          <Button label="Cancel" variant="ghost" disabled={busy} onPress={onClose} />
          <Button label="Remove" variant="danger" loading={busy} onPress={() => void remove()} testID="remove-device-confirm" />
        </>
      }
    >
      {agents.length ? (
        <View testID="remove-device-agents">
          <Toggle
            value={keep}
            onValueChange={setKeep}
            label={`Keep ${agents.length === 1 ? 'its agent' : 'its agents'}`}
            description={
              keep
                ? `${namesOf(agents)} ${agents.length === 1 ? 'stays' : 'stay'} in ${agents.length === 1 ? 'its' : 'their'} projects, and ${device.name} keeps receiving those projects. You can lock ${agents.length === 1 ? 'it' : 'them'} out afterwards, at once.`
                : `Off: ${namesOf(agents)} ${agents.length === 1 ? 'is' : 'are'} locked out with the device. You can let ${agents.length === 1 ? 'it' : 'them'} back in afterwards, at once.`
            }
          />
        </View>
      ) : null}
    </Dialog>
  );
}

export function SignOutDialog({ open, account, projects, device, agents = [], onClose }: { open: boolean; account: string; projects: number; device: string; agents?: string[]; onClose: () => void }) {
  const { actions } = useStore();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(false);
  useEffect(() => { if (open) setAsk(false); }, [open]);
  const one = agents.length === 1;
  const signOut = async () => {
    setBusy(true);
    try {
      const r = await actions.signOut(ask);
      const mine = r.agents ?? [];
      toast({
        title: `Signed out of @${r.account}`,
        description: [
          `${r.left.length} ${r.left.length === 1 ? 'project' : 'projects'} taken off this device; the folders stay.`,
          mine.length
            ? r.asked
              ? `The account is asked to keep ${namesOf(mine)}: locked out until the device that holds the account key says yes.`
              : `${namesOf(mine)} ${mine.length === 1 ? 'is' : 'are'} locked out with it. The device that holds the account key can keep ${mine.length === 1 ? 'it' : 'them'}.`
            : '',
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
      description={`This device only, and everything that runs on it. The ${projects === 1 ? 'one project' : `${projects} projects`} of that account ${projects === 1 ? 'goes' : 'go'} from it; the folders on it stay, and your other devices keep everything. To come back: Sign this device in, and a yes on the device that holds the account key. Nothing waits.`}
      actions={
        <>
          <Button label="Cancel" variant="ghost" disabled={busy} onPress={onClose} />
          <Button label="Sign out" variant="danger" loading={busy} onPress={() => void signOut()} testID="sign-out-confirm" />
        </>
      }
    >
      {agents.length ? (
        <View testID="sign-out-agents">
          <Toggle
            value={ask}
            onValueChange={setAsk}
            label={`Ask to keep ${one ? 'the agent' : 'the agents'} that ${one ? 'runs' : 'run'} here`}
            description={`${namesOf(agents)} ${one ? 'is' : 'are'} locked out with this device. ${ask ? `On: the device that holds the account key is asked to keep ${one ? 'it' : 'them'}, and ${one ? 'it stays' : 'they stay'} locked out until the yes there.` : `Off: ${one ? 'it stays' : 'they stay'} out. The device that holds the account key can still keep ${one ? 'it' : 'them'} later.`}`}
          />
        </View>
      ) : null}
    </Dialog>
  );
}

/**
 * At the yes to a device that signs in again. The lock followed the device, so the unlock does too: what was locked
 * out with it comes back with it, in the projects where it was. The one who says yes reads who that is first and can
 * leave them out (they are then added back by hand, in the project, like anybody who was removed).
 */
export function ComesBackSwitch({ names, value, onValueChange }: { names: string[]; value: boolean; onValueChange: (v: boolean) => void }) {
  if (!names.length) return null;
  const one = names.length === 1;
  return (
    <View className="pt-2" testID="approval-comes-back">
      <Toggle
        value={value}
        onValueChange={onValueChange}
        label={`Let ${namesOf(names)} back in with it`}
        description={`${one ? 'It was' : 'They were'} locked out with this device when it left your account. ${value ? `On: back in the projects ${one ? 'it was' : 'they were'} in, at the yes.` : `Off: the device and its person are signed in, and ${one ? 'it stays' : 'they stay'} out. To add ${one ? 'it' : 'them'} back later: the project's people.`}`}
      />
    </View>
  );
}

/**
 * Under a device that left, on the device that holds the account key: its agents. Locked out with it (the default)
 * or kept by the owner's word; the other way is one press, at once, as often as wanted.
 */
export function LeftAgentsRow({ device, divider }: { device: DeviceLeft; divider: boolean }) {
  const { actions } = useStore();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const locked = device.locked ?? [];
  const kept = device.kept ?? [];
  if (!locked.length && !kept.length) return null;
  const say = async (keep: boolean) => {
    setBusy(true);
    try {
      const r = await actions.deviceAgents(device.name, keep);
      const names = keep ? (r.kept ?? []).map((k) => k.name) : (r.locked ?? []);
      toast({
        title: keep ? `${namesOf(names)} ${names.length === 1 ? 'is' : 'are'} back in` : `${namesOf(names)} ${names.length === 1 ? 'is' : 'are'} locked out`,
        description: keep
          ? `In ${[...new Set((r.kept ?? []).flatMap((k) => k.rooms))].join(', ')}. ${device.name} itself stays out of your account; it receives those projects again.`
          : `With ${device.name}: nothing from that device is accepted. You can keep them again at any time.`,
        tone: 'success',
      });
    } catch (e) {
      toast({ title: keep ? 'Could not keep the agents' : 'Could not lock the agents out', description: (e as Error).message, tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <View testID={`account-agents-${device.name}`}>
      {locked.length ? (
        <SettingsRow
          label={namesOf(locked)}
          hint={`${locked.length === 1 ? 'Runs' : 'Run'} on ${device.name} · locked out with it${device.asked ? ` · ${device.name} asked to keep ${locked.length === 1 ? 'it' : 'them'}` : ''}`}
          icon={<View style={{ opacity: 0.45 }}><AgentMark size={34} accessibilityLabel={namesOf(locked)} /></View>}
          control={<Button label={locked.length === 1 ? 'Keep the agent' : 'Keep the agents'} size="sm" variant={device.asked ? 'primary' : 'secondary'} loading={busy} onPress={() => void say(true)} testID={`account-keep-agents-${device.name}`} />}
          divider={divider || kept.length > 0}
        />
      ) : null}
      {kept.length ? (
        <SettingsRow
          label={namesOf(kept)}
          hint={`${kept.length === 1 ? 'Runs' : 'Run'} on ${device.name} · kept: still in ${kept.length === 1 ? 'its' : 'their'} projects, and ${device.name} receives those`}
          icon={<AgentMark size={34} accessibilityLabel={namesOf(kept)} />}
          control={<Button label="Lock out" size="sm" variant="ghost" loading={busy} onPress={() => void say(false)} testID={`account-lock-agents-${device.name}`} />}
          divider={divider}
        />
      ) : null}
    </View>
  );
}
