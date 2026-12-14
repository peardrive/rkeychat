/**
 * Small dialogs on a project: rename, move to an organization, remove / delete / propose deleting, new organization.
 */
import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, Chip, Dialog, Text, TextField, Toggle, TypeToConfirm, sameName } from '../kit';
import { removalCopy, type RemovalCopy, type RemoveMode } from '../store/removing';
import type { RoomSummary } from '../types';

function useDialogState<T>(open: boolean, initial: T): [T, React.Dispatch<React.SetStateAction<T>>, string | null, (e: string | null) => void, boolean, (b: boolean) => void] {
  const [v, setV] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setV(initial);
      setError(null);
      setBusy(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  return [v, setV, error, setError, busy, setBusy];
}

export function RenameProjectDialog({ open, name, onClose, onSubmit }: { open: boolean; name: string; onClose: () => void; onSubmit: (name: string) => Promise<void> }) {
  const [value, setValue, error, setError, busy, setBusy] = useDialogState(open, name);
  const submit = async () => {
    const n = value.trim();
    if (!n) return setError('A project needs a name.');
    setBusy(true);
    try {
      await onSubmit(n);
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onClose={onClose} icon="document" title="Rename project" actions={<><Button label="Cancel" variant="ghost" onPress={onClose} /><Button label="Rename" variant="primary" loading={busy} onPress={submit} /></>}>
      <TextField label="Name" value={value} onChangeText={(t) => { setValue(t); setError(null); }} autoFocus selectTextOnFocus onSubmitEditing={submit} error={error ?? undefined} />
    </Dialog>
  );
}

export function MoveToOrgDialog({ open, current, orgs, onClose, onSubmit }: { open: boolean; current: string | null; orgs: string[]; onClose: () => void; onSubmit: (org: string | null) => Promise<void> }) {
  const [value, setValue, error, setError, busy, setBusy] = useDialogState(open, current ?? '');
  const submit = async () => {
    setBusy(true);
    try {
      await onSubmit(value.trim() || null);
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onClose={onClose} icon="group" title="Move to organization" description="A name a set of projects belongs to. Leave it empty for none." actions={<><Button label="Cancel" variant="ghost" onPress={onClose} /><Button label="Move" variant="primary" loading={busy} onPress={submit} /></>}>
      <View className="gap-3">
        <OrgChips orgs={orgs} value={value} onChange={setValue} />
        <TextField label="Organization" value={value} onChangeText={(t) => { setValue(t); setError(null); }} placeholder="None" onSubmitEditing={submit} error={error ?? undefined} />
      </View>
    </Dialog>
  );
}

/** Existing organizations as chips; the selected one is highlighted, "None" clears. */
export function OrgChips({ orgs, value, onChange }: { orgs: string[]; value: string; onChange: (v: string) => void }) {
  if (!orgs.length) return null;
  return (
    <View className="flex-row flex-wrap gap-1.5">
      <Chip size="sm" label="None" selected={!value.trim()} onPress={() => onChange('')} />
      {orgs.map((o) => (
        <Chip key={o} size="sm" label={o} selected={value.trim() === o} onPress={() => onChange(o)} />
      ))}
    </View>
  );
}

/**
 * Taking a project away: from this device, for everyone, or as a proposal to the device that can (removalCopy has
 * the words for each). The folder switch is off until the person turns it on, and is only offered where this
 * device may decide about the folder.
 */
export function RemoveProjectDialog({ open, mode, room, myRef, onClose, onSubmit }: { open: boolean; mode: RemoveMode; room: RoomSummary | null | undefined; myRef?: string | null; onClose: () => void; onSubmit: (files: boolean, copy: RemovalCopy) => Promise<void> }) {
  const [files, setFiles, error, setError, busy, setBusy] = useDialogState(open, false);
  const [typed, setTyped] = useState('');
  useEffect(() => setTyped(''), [open]);
  // the words are kept while the dialog closes (the room is gone from the list by then)
  const last = useRef<RemovalCopy | null>(null);
  if (open && room) last.current = removalCopy(mode, room, myRef);
  const copy = last.current;
  const unsure = !!copy?.typeName && !sameName(typed, copy.typeName);
  const submit = async () => {
    if (!copy || unsure) return;
    setBusy(true);
    try {
      await onSubmit(files, copy);
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <Dialog open={open && !!copy} onClose={onClose} icon="alert-circle" title={copy?.title ?? ''} description={copy?.description || undefined} actions={<><Button label="Cancel" variant="ghost" onPress={onClose} /><Button label={copy?.confirm ?? 'Remove'} variant={mode === 'propose' ? 'primary' : 'danger'} loading={busy} disabled={unsure} onPress={submit} testID="remove-project-confirm" /></>}>
      <View className="gap-2">
        {copy?.points?.map((p) => (
          <View key={p} className="flex-row gap-2">
            <Text variant="body-sm" tone="muted">
              •
            </Text>
            <Text variant="body-sm" tone="muted" className="min-w-0 flex-1">
              {p}
            </Text>
          </View>
        ))}
        {copy?.typeName ? <TypeToConfirm name={copy.typeName} value={typed} onChangeText={setTyped} testID="remove-project-type" /> : null}
        {copy?.files ? <Toggle value={files} onValueChange={setFiles} label={copy.files.label} description={copy.files.description} /> : null}
        {copy?.folderNote ? (
          <Text variant="caption" tone="muted">
            {copy.folderNote}
          </Text>
        ) : null}
        {error ? (
          <Text variant="caption" tone="danger">
            {error}
          </Text>
        ) : null}
      </View>
    </Dialog>
  );
}

export function NewOrgDialog({ open, onClose, onSubmit }: { open: boolean; onClose: () => void; onSubmit: (name: string) => void }) {
  const [value, setValue, error, setError] = useDialogState(open, '');
  const submit = () => {
    const n = value.trim();
    if (!n) return setError('An organization needs a name.');
    onSubmit(n);
    onClose();
  };
  return (
    <Dialog open={open} onClose={onClose} icon="group" title="New organization" description="Then a first project in it. An organization exists through its projects." actions={<><Button label="Cancel" variant="ghost" onPress={onClose} /><Button label="Continue" variant="primary" onPress={submit} /></>}>
      <TextField label="Name" value={value} onChangeText={(t) => { setValue(t); setError(null); }} placeholder="Bitcoin Audible" autoFocus onSubmitEditing={submit} error={error ?? undefined} />
    </Dialog>
  );
}
