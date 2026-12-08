/**
 * Staged here until it moves into PearKit (beside AskFold, which it grows out of): what an agent did between two
 * messages, as ONE line of the conversation (Guy, 2026-12-08: "it should literally always just take up essentially
 * one line. So I know activity has occurred, but collapse it ... and then I should be able to expand to see the
 * details of each one of those items"). The line counts what is in it ("12 steps · 3 permissions, all allowed");
 * while the agent is still at it, it says what it is doing now. A press opens it to one line per item: a step, an
 * ask with its answer, a setting that changed. A press closes it again. The same piece on a phone and a desktop.
 */
import React, { useState } from 'react';
import { Platform, Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import { Icon, StatusDot, Text, cn, type StatusTone } from 'pearkit';

const MONO = Platform.select({ web: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', ios: 'Menlo', default: 'monospace' });

export type ActivityFoldItem = { id: string; kind: 'step' | 'ask' | 'note'; text: string; status?: 'open' | 'allowed' | 'refused' | 'lapsed'; by?: string | null };

export interface ActivityFoldProps {
  /** Who worked (the agent). */
  agent: string;
  /** The counted line ("12 steps · 3 permissions, all allowed"). */
  line: string;
  items: ActivityFoldItem[];
  /** What the agent is doing right now, when this is the end of the conversation and it is still working. */
  live?: string | null;
  defaultExpanded?: boolean;
  className?: string;
  style?: StyleProp<ViewStyle>;
}

const toneOf: Record<string, StatusTone> = { open: 'warning', allowed: 'success', refused: 'danger', lapsed: 'neutral' };

export function ActivityFold({ agent, line, items, live, defaultExpanded = false, className, style }: ActivityFoldProps) {
  const [open, setOpen] = useState(defaultExpanded);
  const head = live ? `${agent} is working: ${live}` : `${agent} · ${line}`;
  return (
    <View className={cn('w-full max-w-[640px]', className)} style={style} {...({ dataSet: { activityFold: open ? 'open' : 'closed' } } as object)}>
      <Pressable
        onPress={() => setOpen((o) => !o)}
        accessibilityRole="button"
        accessibilityLabel={`${head}${live ? ` · ${line}` : ''}`}
        accessibilityState={{ expanded: open }}
        className="flex-row items-center gap-1.5 rounded-md py-1 active:bg-overlay/[0.05]"
        testID="activity-fold"
      >
        <Icon name={open ? 'chevron-down' : 'chevron-right'} size={12} tone="subtle" />
        {live ? <StatusDot tone="success" size={6} pulse /> : null}
        <Text variant="micro" tone="subtle" numberOfLines={1} className="min-w-0 flex-1">
          {head}
          {live && line ? <Text variant="micro" tone="subtle">{`  ·  ${line}`}</Text> : null}
        </Text>
      </Pressable>
      {open ? (
        <View className="ml-[18px] gap-1 border-l border-overlay/10 pb-1 pl-2.5" testID="activity-fold-items">
          {items.map((it) => (
            <View key={it.id} className="flex-row items-center gap-2">
              {it.kind === 'ask' ? <StatusDot tone={toneOf[it.status ?? 'open']} size={6} /> : <View className="h-1.5 w-1.5 rounded-full bg-overlay/25" />}
              <Text variant="micro" tone={it.kind === 'note' ? 'subtle' : 'muted'} numberOfLines={2} className="min-w-0 flex-1" style={it.kind === 'note' ? undefined : { fontFamily: MONO }}>
                {it.text}
              </Text>
              {it.kind === 'ask' ? (
                <Text variant="micro" tone={it.status === 'refused' ? 'danger' : 'subtle'}>
                  {it.status}
                  {it.by ? ` · ${it.by}` : ''}
                </Text>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}
