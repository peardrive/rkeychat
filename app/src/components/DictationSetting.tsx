/**
 * Settings › Dictation: the words the transcriber gets wrong, and what they should be (Guy, 2026-12-16 evening: "an
 * old item in settings that let me change a word often heard incorrectly, names being a good example, and then setting
 * a replacement for it"). The old page's list, brought back: heard → meant, Add, remove, and the switch that puts them in.
 * A fix is also taught from the message field itself (the proposal `fixword`).
 */
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Button, IconButton, SettingsBlock, SettingsRow, Text, TextField, Toggle, useToast } from '../kit';
import { MOCK } from '../api';
import { listFixes, saveFix } from '../pending-pearkit/Dictate';

let mockAutofix = true;

export function DictationSetting() {
  const { toast } = useToast();
  const [list, setList] = useState<[string, string][] | null>(null);
  const [autofix, setAutofix] = useState<boolean | null>(null);
  const [heard, setHeard] = useState('');
  const [meant, setMeant] = useState('');

  const reload = () => void listFixes().then(setList);
  useEffect(() => {
    reload();
    if (MOCK) setAutofix(mockAutofix);
    else
      void fetch('/api/settings')
        .then((r) => r.json())
        .then((s: { autofix?: boolean }) => setAutofix(!!s.autofix))
        .catch(() => {});
  }, []);

  const flip = async (v: boolean) => {
    setAutofix(v);
    if (MOCK) return void (mockAutofix = v);
    try {
      await fetch('/api/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ autofix: v }) });
    } catch (e) {
      setAutofix(!v);
      toast({ title: 'Could not save', description: (e as Error).message, tone: 'danger' });
    }
  };
  const change = async (h: string, m: string | null) => {
    try {
      await saveFix(h, m);
      reload();
    } catch (e) {
      toast({ title: 'Could not save', description: (e as Error).message, tone: 'danger' });
    }
  };
  const add = async () => {
    if (!heard.trim() || !meant.trim()) return;
    await change(heard, meant);
    setHeard('');
    setMeant('');
  };

  return (
    <SettingsBlock icon="microphone" title="Dictation" description="words the transcriber gets wrong, put right">
      <SettingsRow label="Fix misheard words" hint="Like autocorrect for your voice." control={<Toggle value={!!autofix} onValueChange={(v) => void flip(v)} accessibilityLabel="Fix misheard words" />} />
      {(list ?? []).map(([h, m]) => (
        <SettingsRow
          key={h}
          label={`${h}  →  ${m}`}
          control={<IconButton icon="close" size="sm" variant="ghost" accessibilityLabel={`Remove the fix for ${h}`} onPress={() => void change(h, null)} testID={`fix-remove-${h}`} />}
        />
      ))}
      <View className="flex-row items-center gap-2 px-1 pb-3 pt-1">
        <TextField size="sm" value={heard} onChangeText={setHeard} placeholder="heard" autoCapitalize="none" accessibilityLabel="Heard" className="min-w-0 flex-1" testID="fix-heard" />
        <Text tone="subtle">→</Text>
        <TextField size="sm" value={meant} onChangeText={setMeant} placeholder="meant" autoCapitalize="none" accessibilityLabel="Meant" className="min-w-0 flex-1" testID="fix-meant" />
        <Button size="sm" variant="secondary" label="Add" disabled={!heard.trim() || !meant.trim()} onPress={() => void add()} testID="fix-add" />
      </View>
    </SettingsBlock>
  );
}
