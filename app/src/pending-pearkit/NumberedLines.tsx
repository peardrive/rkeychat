/**
 * A few things to do or to know, in order: a number in a small disc, a sentence, sometimes a quieter line under it.
 * For the instructions a person follows with someone else (what to tell them, what they will see), where the
 * order is the content. Three to five lines; more than that is a page, not a list.
 *
 * Staged here until it moves into PearKit.
 */
import React from 'react';
import { View } from 'react-native';
import { Text, cn } from 'pearkit';

export type NumberedLine = string | { title: string; detail?: string };

export interface NumberedLinesProps {
  lines: NumberedLine[];
  className?: string;
  testID?: string;
}

export function NumberedLines({ lines, className, testID }: NumberedLinesProps) {
  return (
    <View className={cn('gap-2', className)} testID={testID}>
      {lines.map((line, i) => {
        const title = typeof line === 'string' ? line : line.title;
        const detail = typeof line === 'string' ? undefined : line.detail;
        return (
          <View key={i} className="flex-row items-start gap-2.5">
            <View className="mt-px h-5 w-5 items-center justify-center rounded-full bg-overlay/10">
              <Text variant="micro" style={{ fontWeight: '800' }}>
                {i + 1}
              </Text>
            </View>
            <View className="min-w-0 flex-1 gap-0.5">
              <Text variant="body-sm" className="leading-[18px]" style={detail ? { fontWeight: '600' } : undefined}>
                {title}
              </Text>
              {detail ? (
                <Text variant="caption" tone="muted" className="leading-4">
                  {detail}
                </Text>
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}
