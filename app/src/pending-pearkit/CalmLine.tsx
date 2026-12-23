/**
 * The one line at the end of the calm conversation (calm.ts): the last line of the chat, no background, in the style
 * of the small grey lines between messages. Guy, 2026-12-23: "virtually identical to how it looks in grokbot ... just
 * the last line in the chat, with no background ... breathing bright and dark as it waves down the length of the text
 * as the agent is doing things" (before, 2026-12-19: a line on the writing field with the agent's mark).
 *
 * It says one thing at a time, and is not there when there is nothing to say:
 *  - an agent at work: "@claude is searching" (calm.ts, `doingWords`), a light running along the words;
 *  - a permission that waits: "Waiting for you". The request itself is a card in the conversation (Guy, 2026-12-21:
 *    "Permission request as a card"; the other one tried, the question on this line with Refuse and Allow, left);
 *  - nobody will answer: why, in a few words; a press shows the rest.
 *
 * Staged for PearKit, beside CalmRow and CalmHeld.
 */
import React from 'react';
import type { Rec } from '../types';
import { doingWords } from './calm';

export interface CalmLineProps {
  /** The agents at work in this conversation. */
  thinking: string[];
  /** Each one's latest step (calmThread's `live`). */
  live: Map<string, string>;
  /** The permissions that wait for an answer, oldest first. */
  open: Rec[];
  canAnswer: boolean;
  /** Nobody will answer here: the few words for it. */
  away?: string | null;
  /** The agent is on its way (a new project, Add agent a moment ago): the light runs along the line, as when one works. */
  coming?: boolean;
  onAway?: () => void;
  onOpenProfile?: (name: string) => void;
}

export function CalmLine({ thinking, live, open, canAnswer, away, coming, onAway, onOpenProfile }: CalmLineProps) {
  const ask = open[0];
  const who = ask?.name ?? thinking[0];
  const line = (state: string, words: string, wave: boolean, onClick?: () => void) => (
    <button type="button" className="rkc-calm-line" data-testid="calm-line" data-state={state} aria-live="polite" onClick={onClick}>
      <span key={words} className={wave ? 'rkc-calm-t is-small rkc-calm-wave' : 'rkc-calm-t is-small is-subtle'} data-testid="calm-line-phrase">
        {words}
      </span>
    </button>
  );
  if (who) {
    const words = ask ? (canAnswer ? 'Waiting for you' : 'Waiting for the owner') : thinking.length > 1 ? `${thinking.length} agents are working` : doingWords(who, live.get(who));
    return line(ask ? 'waiting' : 'working', words, !ask, () => onOpenProfile?.(who));
  }
  if (away) return line(coming ? 'starting' : 'away', away, !!coming, onAway);
  return null;
}
