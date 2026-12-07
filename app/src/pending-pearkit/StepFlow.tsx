/**
 * A form as a column of steps, one open at a time (Guy, 2026-12-07: "step 1 collapses just a little bit in size,
 * it goes just a slight bit darker, and then the second item expands"). Staged here until it moves into PearKit.
 *
 * - The open step is large: its title, then its content, then a ✓ in its bottom-right corner (`done`, or a step
 *   that finishes by itself, like a tap on an organization, calls `onNext` from its content).
 * - A finished step shrinks to one line, its title and its answer (`summary`), and dims. A tap opens it again.
 * - A step not reached yet shows only its title, dimmer still.
 * - Once every step is finished: the review. Every line is bright again, still one line each, in the same
 *   order, and `final` (the Create button) sits in the bottom-right corner.
 */
import React from 'react';
import { Platform, Pressable, View } from 'react-native';
import { Icon, Text, cn, embossPad, useTheme } from 'pearkit';

export interface FlowStep {
  key: string;
  title: string;
  /** The answer, on one line, once the step is finished. */
  summary?: React.ReactNode;
  content: React.ReactNode;
  /** The ✓ can be pressed. Default true. */
  canFinish?: boolean;
  /** Leave the ✓ out: the content moves on by itself. */
  noCheck?: boolean;
}

export interface StepFlowProps {
  steps: FlowStep[];
  /** The open step's index; `steps.length` is the review. */
  active: number;
  /** Open a step again (a tap on a finished one). */
  onOpen: (index: number) => void;
  /** The ✓ of the open step. */
  onNext: () => void;
  /** The review's action, bottom-right. */
  final: React.ReactNode;
  /** Called with each step's top, so the caller can scroll the open one into view. */
  onStepLayout?: (index: number, y: number) => void;
}

export function StepFlow({ steps, active, onOpen, onNext, final, onStepLayout }: StepFlowProps) {
  const theme = useTheme();
  const web = Platform.OS === 'web';
  const review = active >= steps.length;
  return (
    <View style={{ gap: 8 }}>
      {steps.map((s, i) => {
        const open = i === active;
        const done = i < active;
        if (open)
          return (
            <View key={s.key} onLayout={(e) => onStepLayout?.(i, e.nativeEvent.layout.y)} className="rounded-xl border border-overlay/10 bg-overlay/[0.04] p-3" style={{ gap: 10 }} testID={`step-${s.key}`}>
              <Text variant="title" weight="bold">
                {s.title}
              </Text>
              {s.content}
              {!s.noCheck ? (
                <View className="flex-row justify-end">
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${s.title}: done`}
                    onPress={s.canFinish === false ? undefined : onNext}
                    disabled={s.canFinish === false}
                    testID={`step-${s.key}-done`}
                    className={cn('items-center justify-center rounded-full bg-primary', web && 'cursor-pointer', s.canFinish === false && 'opacity-40')}
                    style={[{ width: 36, height: 36 }, embossPad(theme, { primary: true }, web)]}
                  >
                    <Icon name="tick" size={18} tone="primary-foreground" />
                  </Pressable>
                </View>
              ) : null}
            </View>
          );
        return (
          <Pressable
            key={s.key}
            accessibilityRole="button"
            accessibilityLabel={done ? `${s.title}: change` : s.title}
            onPress={done ? () => onOpen(i) : undefined}
            disabled={!done}
            testID={`step-${s.key}-line`}
            className={cn('flex-row items-center rounded-lg px-3 py-2', web && done && 'cursor-pointer hover:bg-overlay/5')}
            style={{ gap: 10, opacity: review ? 1 : done ? 0.6 : 0.35 }}
          >
            <Text variant="caption" weight="semibold" tone="subtle" style={{ width: 92 }} numberOfLines={1}>
              {s.title}
            </Text>
            <View className="min-w-0 flex-1 flex-row items-center" style={{ gap: 6 }}>
              {done ? s.summary : null}
            </View>
            {done && !review ? <Icon name="tick" size={14} tone="success" /> : null}
          </Pressable>
        );
      })}
      {review ? <View className="flex-row justify-end pt-2">{final}</View> : null}
    </View>
  );
}
