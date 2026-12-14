/**
 * "Access" (Guy, 2026-12-13, note 2026-12-13T20-30-48: "it just should be access ... anybody in this conversation can
 * access these spaces. And there's just one line of add space"). What the project's agents read without asking, one
 * line each with a menu: the project's folder and the folders beside it come with it; the rest are the owner's
 * signed grants (src/grants.js), added here or by answering an ask "Allow for this project". Keys and the `_`
 * business folders are never opened, whatever is added.
 *
 * Add: a folder on the computer that holds the project, today. A space (a wiki, a PearDrive database) linked here
 * for everyone in the project is the next piece (docs/ROADMAP.md, "Project settings, one line each", 3).
 */
import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { getApi } from '../api';
import { rkc } from '../hooks';
import { Button, Dialog, Icon, IconButton, MenuButton, Text, TextField, useToast } from '../kit';
import { accessItems } from '../store/access';
import type { Grant, GrantsInfo } from '../types';
import { AddLine, LineHeader, SettingLine } from './SettingLines';

export function ProjectAccess({ topic, canAdd }: { topic: string; canAdd: boolean }) {
  const { toast } = useToast();
  const [info, setInfo] = useState<GrantsInfo | null>(null);
  const [adding, setAdding] = useState(false);
  const [path, setPath] = useState('');
  const [busy, setBusy] = useState(false);
  const picker = rkc()?.pickFolder;
  const load = useCallback(() => {
    getApi()
      .grants(topic)
      .then(setInfo)
      .catch(() => setInfo(null));
  }, [topic]);
  useEffect(() => {
    setInfo(null);
    load();
  }, [load]);
  const set = (grants: Grant[]) => setInfo((i) => (i ? { ...i, grants } : i));
  const add = async (folder: string) => {
    if (!folder.trim()) return;
    setBusy(true);
    try {
      set((await getApi().grant({ room: topic, folder: folder.trim() })).grants);
      setAdding(false);
      setPath('');
    } catch (e) {
      toast({ title: 'Could not add that folder', description: (e as Error).message, tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };
  const remove = async (rule: string) => {
    try {
      set((await getApi().grant({ room: topic, rule, revoke: true })).grants);
    } catch (e) {
      toast({ title: 'Could not remove it', description: (e as Error).message, tone: 'danger' });
    }
  };
  const items = info ? accessItems(info) : [];
  const may = !!info?.owner && canAdd;

  return (
    <>
      <LineHeader label="Access" />
      {items.length ? null : (
        <SettingLine faint mark={<Icon name="folder" size={16} tone="subtle" />} title="Nothing yet" />
      )}
      {items.map((it) => (
        <SettingLine
          key={it.id}
          mark={<Icon name={it.icon === 'tick' ? 'tick' : 'folder-solid' as never} size={16} tone={it.fixed ? 'accent' : 'icon'} />}
          title={it.title}
          detail={it.detail}
          testID={`access-${it.id}`}
          trailing={
            it.fixed || !info?.owner ? null : (
              <MenuButton icon="more" size="xs" variant="ghost" align="right" width={200} accessibilityLabel={`More about ${it.title}`} items={[{ key: 'remove', label: 'Remove', icon: 'close', danger: true, onSelect: () => void remove(it.id) }]} />
            )
          }
        />
      ))}
      {may ? <AddLine label="Add" onPress={() => setAdding(true)} testID="access-add" /> : null}
      <Dialog
        open={adding}
        onClose={() => setAdding(false)}
        icon="folder"
        title="Add to Access"
        actions={
          <>
            <Button label="Cancel" variant="ghost" onPress={() => setAdding(false)} />
            <Button label="Add" variant="primary" disabled={!path.trim()} loading={busy} onPress={() => void add(path)} testID="access-add-save" />
          </>
        }
      >
        <View className="gap-2">
          <TextField mono size="sm" value={path} onChangeText={setPath} placeholder="~/Anjou/wiki" autoFocus onSubmitEditing={() => void add(path)} accessibilityLabel="Folder" testID="access-add-path" trailing={picker ? <IconButton icon="folder-open" size="xs" tooltip="Choose a folder" onPress={async () => { const f = await picker().catch(() => null); if (f) setPath(f); }} /> : undefined} />
          <Text variant="micro" tone="subtle">
            A space link (a wiki, a PearDrive database) comes next.
          </Text>
        </View>
      </Dialog>
    </>
  );
}
