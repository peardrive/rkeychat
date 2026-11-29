/**
 * Settings → Project folders (Guy, 2026-11-29): the folders on this computer that projects may live in, each
 * connected to the organizations it serves. A new project in an organization is offered that organization's folders;
 * one with none goes to the default projects folder (the "This device" block above).
 */
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { getApi } from '../api';
import { rkc } from '../hooks';
import { Button, Chip, IconButton, Text, TextField, useToast } from '../kit';
import { homePath, toggleOrg } from '../store/places';
import type { Place, PlacesInfo } from '../types';

export function ProjectFolders({ orgs, canHost, onChange }: { orgs: string[]; canHost: boolean; onChange?: (info: PlacesInfo) => void }) {
  const { toast } = useToast();
  const [info, setInfo] = useState<PlacesInfo | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const picker = canHost ? rkc()?.pickFolder : undefined;

  useEffect(() => {
    getApi().places().then(setInfo).catch(() => {});
  }, []);

  const run = async (key: string, f: () => Promise<PlacesInfo>) => {
    setBusy(key);
    try {
      const next = await f();
      setInfo(next);
      onChange?.(next);
      return true;
    } catch (e) {
      toast({ title: 'Not changed', description: (e as Error).message, tone: 'danger' });
      return false;
    } finally {
      setBusy(null);
    }
  };
  const add = async (path: string) => {
    const p = path.trim();
    if (!p) return;
    if (await run('add', () => getApi().setPlace({ path: p, orgs: [] }))) setText('');
  };
  const setOrgs = (p: Place, org: string) => run(p.path, () => getApi().setPlace({ path: p.path, orgs: toggleOrg(p, org) }));

  if (!canHost) {
    return (
      <Text variant="caption" tone="subtle" className="px-1 pb-3">
        A phone holds no projects: their folders are chosen on your computers.
      </Text>
    );
  }
  const places = info?.places ?? [];
  return (
    <View className="gap-2 px-1 pb-3">
      {places.length ? null : (
        <Text variant="caption" tone="subtle">
          None yet. Add a folder, then pick the organizations whose new projects may go in it.
        </Text>
      )}
      {places.map((p) => {
        const names = [...orgs, ...p.orgs.filter((o) => !orgs.some((x) => x.toLowerCase() === o.toLowerCase()))];
        return (
          <View key={p.path} className="gap-1.5 rounded-field border border-overlay/[0.08] bg-overlay/5 px-3 py-2.5" accessibilityLabel={`Project folder ${p.path}`}>
            <View className="flex-row items-center gap-2">
              <Text variant="caption" weight="semibold" numberOfLines={1} className="min-w-0 flex-1" style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>
                {homePath(p.path)}
              </Text>
              {p.exists === false ? <Chip size="sm" label="missing" tone="warning" /> : null}
              <IconButton icon="close" size="sm" accessibilityLabel={`Remove ${p.path}`} disabled={busy === p.path} onPress={() => run(p.path, () => getApi().removePlace({ path: p.path }))} />
            </View>
            {names.length ? (
              <View className="flex-row flex-wrap gap-1.5">
                {names.map((o) => (
                  <Chip key={o} size="sm" label={o} selected={p.orgs.some((x) => x.toLowerCase() === o.toLowerCase())} disabled={busy === p.path} onPress={() => setOrgs(p, o)} />
                ))}
              </View>
            ) : (
              <Text variant="caption" tone="subtle">
                No organizations yet: put a project in one (its menu → Organization), then connect it here.
              </Text>
            )}
            <Text variant="caption" tone="subtle">
              {p.orgs.length ? `New projects in ${p.orgs.join(', ')} can go here.` : 'Not connected: no organization offers it yet.'}
            </Text>
          </View>
        );
      })}
      <TextField
        size="sm"
        mono
        value={text}
        onChangeText={setText}
        onSubmitEditing={() => add(text)}
        placeholder="~/Anjou"
        accessibilityLabel="Add a project folder"
        trailing={<Button size="sm" variant="primary" label="Add" disabled={!text.trim()} loading={busy === 'add'} onPress={() => add(text)} />}
      />
      {picker ? (
        <View className="flex-row">
          <Button size="sm" variant="subtle" icon="folder-open" label="Choose a folder…" onPress={async () => { const f = await picker().catch(() => null); if (f) await add(f); }} />
        </View>
      ) : null}
    </View>
  );
}
