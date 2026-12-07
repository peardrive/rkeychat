/**
 * "Change folder": a path for this device. "New project" is NewProjectFlow (organization, name, home base, peers);
 * its older form below is kept until the steps have been walked through.
 */
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { getApi } from '../api';
import { rkc } from '../hooks';
import { Button, Chip, Dialog, SegmentedControl, StatusDot, Text, TextField } from '../kit';
import { useStore } from '../store/context';
import { folderName, orderDevices, orderedRooms, orgNames, slugOf } from '../store/selectors';
import { OrgChips } from './ProjectDialogs';
import { NewProjectFlow } from './NewProjectFlow';
import { chosenPlace, homePath, insideByDefault, placeOptions } from '../store/places';
import type { Device, PlacesInfo } from '../types';

export type NewProjectSubmit = {
  name: string;
  home?: string;
  folder?: string;
  inside?: boolean;
  prompt?: string;
  org?: string;
  place?: string;
  /** The seat's provider when it is made here: null for the Claude login, a provider's name, undefined to leave it. */
  provider?: string | null;
  /** People from your other projects to add once it is made here. */
  people?: string[];
};

export interface NewProjectDialogProps {
  open: boolean;
  mode: 'create' | 'rebind';
  prefill?: { name?: string; folder?: string; org?: string };
  onClose: () => void;
  onCreate: (p: NewProjectSubmit) => Promise<void>;
  onRebind: (folder: string) => Promise<void>;
}

/** A new project is made in steps (NewProjectFlow); "Change folder" stays the form below. */
export function NewProjectDialog(props: NewProjectDialogProps) {
  if (props.mode === 'create') return <NewProjectFlow open={props.open} prefill={props.prefill} onClose={props.onClose} onCreate={props.onCreate} />;
  return <FolderDialog {...props} />;
}

/** The one-form version: "Change folder", and the older "New project" form until the steps have been walked through. */
function FolderDialog({ open, mode, prefill, onClose, onCreate, onRebind }: NewProjectDialogProps) {
  const { state, actions } = useStore();
  const [name, setName] = useState('');
  const [home, setHome] = useState<string>('');
  const [folder, setFolder] = useState('');
  // the chosen folder is where the project's own folder goes (true), or the project's folder itself (false)
  const [inside, setInside] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [org, setOrg] = useState('');
  const [places, setPlaces] = useState<PlacesInfo | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [defaultText, setDefaultText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const devices = orderDevices(state.devices);
  const here = devices.find((d) => d.here) ?? null;
  // A phone cannot hold a folder: the default is the first online computer, else the first other device.
  const canHostHere = here ? here.canHost !== false && state.me?.canHost !== false : state.me?.canHost !== false;
  const fallback = devices.find((d) => !d.here && d.online && d.canHost !== false) ?? devices.find((d) => !d.here) ?? null;
  const chosen = devices.find((d) => d.ref === home) ?? (canHostHere ? here : fallback);
  const livesHere = !!chosen?.here || (!chosen && canHostHere);
  const picker = canHostHere ? rkc()?.pickFolder : undefined;

  useEffect(() => {
    if (!open) return;
    setName(prefill?.name ?? '');
    setFolder(prefill?.folder ?? '');
    setInside(false);
    setPrompt('');
    setOrg(prefill?.org ?? '');
    setError(null);
    setHome('');
    if (mode === 'create') {
      actions.loadDevices().catch(() => {});
      setPicked(null);
      getApi()
        .places()
        .then(setPlaces)
        .catch(() => {});
    }
  }, [open, prefill, mode, actions]);

  // where it goes on this computer: the organization's folders, then the default projects folder
  const options = placeOptions(org, places);
  const place = chosenPlace(options, picked);
  const chooseDefault = async (f?: string) => {
    const w = (f ?? defaultText).trim();
    if (!w) return;
    try {
      setPlaces(await getApi().setWorkspace({ workspace: w }).then(() => getApi().places()));
      setDefaultText('');
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const fail = (m: string) => {
    setError(m);
    setBusy(false);
  };

  const submit = async () => {
    setError(null);
    if (mode === 'rebind') {
      const f = folder.trim();
      if (!f) return fail('A folder path is needed.');
      if (!/^(\/|~|[A-Za-z]:[\\/])/.test(f)) return fail('Use an absolute path (it is read on this device).');
      setBusy(true);
      try {
        await onRebind(f);
        onClose();
      } catch (e) {
        fail((e as Error).message);
      } finally {
        setBusy(false);
      }
      return;
    }
    const n = name.trim();
    if (!n) return fail('A project needs a name.');
    if (!canHostHere && (!chosen || chosen.here)) return fail('This device cannot hold a project; pick one of your computers.');
    if (chosen && !chosen.online && !chosen.here) return fail(`${chosen.name} is offline; the request would wait.`);
    setBusy(true);
    try {
      await onCreate({ name: n, home: chosen && !chosen.here ? chosen.ref : undefined, folder: livesHere && folder ? folder : undefined, inside: livesHere && folder && inside ? true : undefined, place: livesHere && !folder && place ? place.path : undefined, prompt: prompt.trim() || undefined, org: org.trim() || undefined });
      onClose();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const pick = async () => {
    try {
      const f = await picker?.();
      if (f) {
        const into = insideByDefault(f, Object.values(state.rooms).map((r) => r.folder), places);
        setFolder(f);
        setInside(into);
        if (!into && !name.trim()) setName(folderName(f));
      }
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const title = mode === 'create' ? 'New project' : 'Change folder';
  const slug = slugOf(name.trim() || 'project');


  return (
    <Dialog
      open={open}
      onClose={onClose}
      icon="folder"
      title={title}
      description={mode === 'create' ? 'A folder on one of your devices, a room, and a seat for its agent.' : 'Bind this room to another folder on this device.'}
      actions={
        <>
          <Button label="Cancel" variant="ghost" onPress={onClose} disabled={busy} />
          <Button label={mode === 'create' ? 'Create' : 'Bind'} variant="primary" onPress={submit} loading={busy} />
        </>
      }
    >
      {mode === 'rebind' ? (
        <TextField
          label="Folder"
          icon="folder"
          mono
          value={folder}
          onChangeText={(t) => {
            setFolder(t);
            if (error) setError(null);
          }}
          placeholder="/Users/you/Projects/my-app"
          autoFocus
          onSubmitEditing={submit}
          error={error ?? undefined}
          hint={error ? undefined : 'Absolute path on this device.'}
        />
      ) : (
        <View className="gap-4">
          <TextField label="Name" value={name} onChangeText={(t) => { setName(t); if (error) setError(null); }} placeholder="What the project is called" autoFocus onSubmitEditing={submit} error={error ?? undefined} />
          <View className="gap-1.5">
            <Text variant="label" weight="semibold" tone="muted">
              Where it lives
            </Text>
            {devices.length ? (
              <SegmentedControl
                fullWidth
                options={devices.map((d: Device) => ({
                  value: d.ref,
                  label: d.here ? (canHostHere ? `${d.name} · here` : d.name) : d.online ? d.name : `${d.name} · offline`,
                  disabled: d.here ? !canHostHere : !d.online,
                }))}
                value={chosen?.ref ?? ''}
                onChange={setHome}
              />
            ) : (
              <Text variant="caption" tone="subtle">
                Only this device.
              </Text>
            )}
            {chosen && !chosen.here ? (
              <View className="gap-1">
                <View className="flex-row items-center gap-1.5">
                  <StatusDot tone={chosen.online ? 'success' : 'neutral'} size={6} />
                  <Text variant="caption" tone="subtle">
                    Will be created on {chosen.name}, in its folder for {org.trim() || 'projects with no organization'}.
                  </Text>
                </View>
                {!canHostHere ? (
                  <Text variant="caption" tone="subtle">
                    This device cannot hold projects; pick one of your computers.
                  </Text>
                ) : null}
              </View>
            ) : folder ? (
              <View className="gap-2">
                <View className="flex-row flex-wrap gap-1.5">
                  <Chip size="sm" icon="folder" label={`Inside ${homePath(folder)}`} selected={inside} onPress={() => setInside(true)} />
                  <Chip size="sm" icon="folder-open" label="This folder is the project" selected={!inside} onPress={() => setInside(false)} />
                </View>
                <View className="flex-row items-center gap-2">
                  <Text variant="caption" tone="subtle" numberOfLines={1} className="min-w-0 flex-1" testID="new-project-where">
                    {inside ? `Will be created in ${homePath(folder)}/${slug}` : `The project will be ${homePath(folder)}, as it is`}
                  </Text>
                  <Button size="sm" variant="ghost" label="Clear" onPress={() => setFolder('')} />
                </View>
              </View>
            ) : (
              <View className="gap-2">
                {options.length > 1 ? (
                  <View className="flex-row flex-wrap gap-1.5">
                    {options.map((o) => (
                      <Chip key={o.path} size="sm" icon="folder" label={o.default ? `${homePath(o.path)} · default` : homePath(o.path)} selected={place?.path === o.path} onPress={() => setPicked(o.path)} />
                    ))}
                  </View>
                ) : null}
                <View className="flex-row items-center gap-2">
                  <Text variant="caption" tone="subtle" numberOfLines={1} className="min-w-0 flex-1">
                    Will be created in {place ? homePath(place.path) : '…'}/{slug}
                  </Text>
                  {picker ? <Button size="sm" variant="subtle" icon="folder-open" label="Another folder…" onPress={pick} /> : null}
                </View>
                {places && !places.chosen ? (
                  <View className="gap-1.5 rounded-field border border-overlay/[0.08] bg-overlay/5 px-3 py-2.5">
                    <Text variant="caption" weight="semibold">
                      Where should projects go on this computer?
                    </Text>
                    <Text variant="caption" tone="subtle">
                      Projects with no organization, or one with no folder of its own, go into one folder. Nobody has chosen it yet: until then it is {homePath(places.workspace)}. Organizations get their own folders in Settings → Project folders.
                    </Text>
                    <TextField size="sm" mono value={defaultText} onChangeText={setDefaultText} onSubmitEditing={() => chooseDefault()} placeholder={homePath(places.workspace)} trailing={<Button size="sm" variant="primary" label="Use" disabled={!defaultText.trim()} onPress={() => chooseDefault()} />} />
                    <View className="flex-row flex-wrap gap-1.5">
                      {picker ? <Button size="sm" variant="subtle" icon="folder-open" label="Choose a folder…" onPress={async () => { const f = await picker?.().catch(() => null); if (f) await chooseDefault(f); }} /> : null}
                      <Button size="sm" variant="ghost" label={`Keep ${homePath(places.workspace)}`} onPress={() => chooseDefault(places.workspace)} />
                    </View>
                  </View>
                ) : null}
              </View>
            )}
          </View>
          <View className="gap-1.5">
            <Text variant="label" weight="semibold" tone="muted">
              In an organization
            </Text>
            <OrgChips orgs={orgNames(orderedRooms(state))} value={org} onChange={setOrg} />
            <TextField value={org} onChangeText={setOrg} placeholder="Optional · a name a set of projects belongs to" />
          </View>
          <TextField label="Prompt" multiline value={prompt} onChangeText={setPrompt} placeholder="Optional. What the project is, what the agent should keep in mind." inputStyle={{ minHeight: 64 }} />
        </View>
      )}
    </Dialog>
  );
}
