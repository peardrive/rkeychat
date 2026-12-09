/**
 * Settings › Downloads: what comes down to this device by itself. The owner, 2026-12-09: "touch above a size.
 * downloads should be selective or auto when desired. it should be a setting by default". A phone starts on "Up to
 * a size" (50 MB), a computer on "Everything"; a change is taken at once, and what it lets through starts coming.
 */
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { SegmentedControl, SettingsBlock, Text, useToast } from '../kit';
import { getApi } from '../api';
import type { Downloads } from '../types';
import { DOWNLOAD_MODES, DOWNLOAD_SIZES, downloadsBlurb, downloadsHint } from '../store/downloads';

export function DownloadsSetting() {
  const { toast } = useToast();
  const [rule, setRule] = useState<Downloads | null>(null);

  useEffect(() => {
    let live = true;
    getApi()
      .downloads()
      .then((r) => live && setRule(r))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  const change = async (patch: Partial<Downloads>) => {
    if (!rule) return;
    const before = rule;
    setRule({ ...rule, ...patch });
    try {
      setRule(await getApi().setDownloads({ ...rule, ...patch }));
    } catch (e) {
      setRule(before);
      toast({ title: 'Could not save', description: (e as Error).message, tone: 'danger' });
    }
  };

  return (
    <SettingsBlock icon="import" title="Downloads" description={downloadsBlurb(rule)}>
      {rule ? (
        <View className="gap-2.5 px-1 pb-3 pt-1">
          <SegmentedControl options={DOWNLOAD_MODES} value={rule.mode} onChange={(mode) => void change({ mode: mode as Downloads['mode'] })} fullWidth accessibilityLabel="What comes to this device by itself" />
          {rule.mode === 'size' ? (
            <SegmentedControl options={DOWNLOAD_SIZES} value={String(rule.most)} onChange={(most) => void change({ most: Number(most) })} fullWidth size="sm" accessibilityLabel="The biggest file that comes by itself" />
          ) : null}
          <Text variant="body-sm" tone="muted">
            {downloadsHint(rule)}
          </Text>
        </View>
      ) : null}
    </SettingsBlock>
  );
}
