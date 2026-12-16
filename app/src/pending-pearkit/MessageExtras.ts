/**
 * What the app adds to every message row without PearKit's MessageList knowing of it (it passes on only the props
 * it has): a Delete on the action strip, and how tall a message is drawn before it folds.
 *
 * Guy, 2026-12-15 (a phone note): "any absolutely huge posts like this should be truncated ... half of a window
 * before it says show more ... and then you should be able to quickly minimize it as well", and "I should be able
 * to delete a post".
 */
import { createContext } from 'react';
import type { ChatMessage } from '../../../../pearkit--projects-shell/src/components/Chat/types';

export interface MessageExtras {
  /** May this person delete this message (their own, or any when they own the project)? */
  canDelete?: (message: ChatMessage, mine: boolean) => boolean;
  /** Delete was pressed on the strip: the app asks first, then deletes. */
  onDelete?: (message: ChatMessage) => void;
  /** Taller than this (px) and a message folds, with "Show more". Default: half the window. */
  foldAt?: number;
}

export const MessageExtrasContext = createContext<MessageExtras>({});

/** A message folds when it is this much taller than the fold: one that only just passes it is drawn whole. */
export const FOLD_SLACK = 1.25;

/** Does a message of this height fold at `foldAt`? */
export function folds(height: number, foldAt: number): boolean {
  return foldAt > 0 && height > foldAt * FOLD_SLACK;
}
