/**
 * A process a person walks through, one step to a screen, in one dialog: something went wrong and has to be put
 * right, or something is being done that cannot be done in one press.
 *
 * Heard 2026-12-11, after walking through the first one drawn this way: "where those problems arose ought to be
 * pearkit style modals and processes and thus fixing them once ought to fix them everywhere they are applied."
 * So the shape is here once, on the Dialog that sits inside the screen:
 * - the step's title, its one line and "Step 2 of 4" stay at the top, with the X;
 * - Back (Cancel on the first step) and Next stay at the bottom, above the keyboard;
 * - only the step's own content scrolls, and each step starts at its top;
 * - the last step's button is the step's own (`final`): the act itself, with its own label, colour and wait.
 *
 * StepFlow is the other shape: every step on one page, each folding shut as it is done. That one is for filling
 * something in; this one is for deciding, where each screen asks one thing.
 *
 * Staged here until it moves into PearKit.
 */
import React from 'react';
import { View } from 'react-native';
import { Button } from 'pearkit';
import { Dialog } from './Dialog';
import type { IconSource } from './Icon';

export interface ProcessStep {
  key: string;
  title: string;
  /** One line under the title. */
  description?: string;
  icon?: IconSource;
  content: React.ReactNode;
  /** May the person go on from this step? Default true. */
  canNext?: boolean;
  /** The word on the button that goes on. Default "Next". */
  nextLabel?: string;
  /** In place of Next: the act itself (the last step's button). */
  final?: React.ReactNode;
}

export interface StepsDialogProps {
  open: boolean;
  /** The X and Cancel. Leave it out while the act is running: nothing closes the dialog then. */
  onClose?: () => void;
  steps: ProcessStep[];
  /** The step shown, from 0. */
  index: number;
  onIndex: (index: number) => void;
  /** The act is running: Back waits. */
  busy?: boolean;
  width?: number;
  /** Handles: `<testID>-step-<n>` on the content, `<testID>-back`, `<testID>-next`. */
  testID?: string;
}

export function StepsDialog({ open, onClose, steps, index, onIndex, busy, width = 460, testID = 'steps' }: StepsDialogProps) {
  const at = Math.min(Math.max(0, index), Math.max(0, steps.length - 1));
  const step = steps[at];
  if (!step) return null;
  const last = at === steps.length - 1;
  return (
    <Dialog
      open={open}
      onClose={busy ? undefined : onClose}
      dismissable={false}
      icon={step.icon}
      title={step.title}
      description={step.description}
      step={{ index: at, count: steps.length }}
      width={width}
      testID={testID}
      actions={
        <>
          <Button label={at === 0 ? 'Cancel' : 'Back'} variant="ghost" disabled={busy} onPress={at === 0 ? onClose : () => onIndex(at - 1)} testID={`${testID}-back`} />
          {step.final ?? (last ? null : <Button label={step.nextLabel ?? 'Next'} variant="primary" disabled={step.canNext === false} onPress={() => onIndex(at + 1)} testID={`${testID}-next`} />)}
        </>
      }
    >
      <View className="gap-3" testID={`${testID}-step-${at}`}>
        {step.content}
      </View>
    </Dialog>
  );
}
