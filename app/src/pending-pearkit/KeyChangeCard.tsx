/**
 * One key taking the place of another, on one card: the old key crossed out with the device it was on, the new key
 * with the device it is on, and under them the new key's short code, the digits two screens compare.
 *
 * Heard 2026-12-11, of this card after a change: "the old account key and the new account key right there. That's,
 * I think, exactly how that should show up", and of the step before the change, which showed no key: "this is at
 * least one of the scenarios where I should actually see part of the key ... it should say this device, and then
 * just have the little bit to verify."
 *
 * The same card on every screen that speaks of the change: the one that makes it, the person's other devices, the
 * other people. What a person compares is always in the same place.
 *
 * Staged here until it moves into PearKit.
 */
import React from 'react';
import { View } from 'react-native';
import { StatusPill, Text, cn } from 'pearkit';
import { KeyText } from './KeyText';
import { codePairs } from './keyEnds';

export interface KeyChangeCardProps {
  oldKey: string;
  /** The device the old key was on. */
  oldOn?: string;
  newKey: string;
  /** The device the new key is on. */
  newOn?: string;
  /** The new key is on the device showing this card: it says "this device". */
  newHere?: boolean;
  /** In place of a new key that does not exist yet on this screen: where and when it is made. */
  newNote?: string;
  /** What the keys are keys of. Default "account key". */
  what?: string;
  /** The new key's short code. */
  code?: string;
  /** One line under the code: who compares it with what. */
  codeLine?: string;
  className?: string;
  testID?: string;
}

function Row({ label, on, tag, children }: { label: string; on?: string; tag?: string; children: React.ReactNode }) {
  return (
    <View className="flex-row items-center justify-between gap-3">
      <View className="min-w-0 flex-1">
        <Text variant="micro" tone="subtle" style={{ fontWeight: '800', letterSpacing: 0.5, textTransform: 'uppercase' }}>
          {label}
        </Text>
        {on || tag ? (
          <View className="flex-row flex-wrap items-center gap-x-1.5">
            {on ? (
              <Text variant="body-sm" numberOfLines={1} style={{ fontWeight: '600' }}>
                {on}
              </Text>
            ) : null}
            {tag ? <StatusPill label={tag} tone="primary" size="sm" dot={false} /> : null}
          </View>
        ) : null}
      </View>
      {children}
    </View>
  );
}

export function KeyChangeCard({ oldKey, oldOn, newKey, newOn, newHere, newNote, what = 'account key', code, codeLine, className, testID = 'key-change' }: KeyChangeCardProps) {
  return (
    <View className={cn('gap-2.5 rounded-card border border-overlay/10 bg-overlay/5 p-3', className)} testID={testID}>
      <Row label={`Old ${what}`} on={oldOn}>
        <KeyText value={oldKey} struck testID="key-old" />
      </Row>
      <View className="border-t border-overlay/10" />
      <Row label={`New ${what}`} on={newOn} tag={newHere ? 'this device' : undefined}>
        {newKey ? <KeyText value={newKey} testID="key-new" /> : null}
      </Row>
      {!newKey && newNote ? (
        <Text variant="caption" tone="muted" className="leading-4" testID="key-new">
          {newNote}
        </Text>
      ) : null}
      {code ? (
        <View className="items-center gap-0.5 border-t border-overlay/10 pt-2">
          <Text variant="display" style={{ fontFamily: 'ui-monospace, Menlo, monospace', letterSpacing: 3 } as never} testID="key-code">
            {codePairs(code)}
          </Text>
          {codeLine ? (
            <Text variant="micro" tone="subtle" className="text-center">
              {codeLine}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
