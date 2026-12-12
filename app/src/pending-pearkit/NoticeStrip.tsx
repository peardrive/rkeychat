/**
 * A standing notice inside a page, one or two lines and at most one button: what is wrong here, and the one thing
 * to do about it. It sits where the trouble is (above a conversation's field, at the head of a list) and stays
 * until the trouble is gone.
 *
 * Heard 2026-12-12: "i tried typing in the house manager project and there was no response from the agent ... if
 * the default one dies or craps out, there's no fix in the app." A page that says nothing when nothing can answer
 * leaves a person typing into silence.
 *
 * `CalloutBlock` is the large offer on a home page; this is the small line beside the work. `tone` colours the
 * edge only: the words say what it is.
 *
 * Staged here until it moves into PearKit.
 */
import React from 'react';
import { View } from 'react-native';
import { Button, Icon, Text, cn } from 'pearkit';
import type { IconName } from 'pearkit';

export interface NoticeStripProps {
  /** Who or what it is about: an agent's mark, a device's. Without one, `icon` is drawn. */
  mark?: React.ReactNode;
  icon?: IconName;
  title: string;
  /** What it means and what happens next, in a sentence. */
  detail?: string;
  /** The one thing to do about it. */
  action?: { label: string; onPress: () => void; loading?: boolean; testID?: string };
  tone?: 'neutral' | 'warning' | 'danger';
  className?: string;
  testID?: string;
}

export function NoticeStrip({ mark, icon = 'bell-solid', title, detail, action, tone = 'neutral', className, testID }: NoticeStripProps) {
  return (
    <View
      accessibilityRole="alert"
      testID={testID}
      className={cn(
        'flex-row items-center gap-2.5 rounded-xl border px-3 py-2.5',
        tone === 'danger' ? 'border-danger/40 bg-danger/[0.06]' : tone === 'warning' ? 'border-warning/40 bg-warning/[0.06]' : 'border-overlay/[0.08] bg-overlay/[0.04]',
        className,
      )}
    >
      {mark ?? <Icon name={icon} size={16} tone={tone === 'danger' ? 'danger' : tone === 'warning' ? 'warning' : 'muted'} emboss={icon.endsWith('-solid')} />}
      <View className="min-w-0 flex-1 gap-0.5">
        {/* a notice that is one sentence (no detail) is said in the plain weight, as a line of the page */}
        <Text variant="caption" tone={detail ? undefined : 'muted'} style={detail ? { fontWeight: '700' } : undefined}>
          {title}
        </Text>
        {detail ? (
          <Text variant="micro" tone="muted" className="leading-4">
            {detail}
          </Text>
        ) : null}
      </View>
      {action ? <Button label={action.label} size="sm" variant="primary" loading={action.loading} onPress={action.onPress} testID={action.testID} className="shrink-0" /> : null}
    </View>
  );
}
