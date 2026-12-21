/**
 * The one line on the writing field of the calm conversation (calm.ts). Guy, 2026-12-19: "the single line just for the
 * input text field shows the agent is thinking, attached to the input zone ... just have the icon for the profile
 * picture and then the simplest possible mechanism of explaining what it's doing: browsing the web, Thinking, Working,
 * Running tests ... that text can be a little bit bigger and of course it can breathe in and out".
 *
 * It says one thing at a time, and is not there when there is nothing to say:
 *  - an agent at work: its mark and two words (calm.ts, `phraseOf`), breathing;
 *  - a permission that waits: "Waiting for you". The request itself is a card in the conversation (Guy, 2026-12-21:
 *    "Permission request as a card"; the other one tried, the question on this line with Refuse and Allow, left);
 *  - nobody will answer: why, in a few words; a press shows the rest.
 *
 * Staged for PearKit, beside CalmRow and CalmHeld.
 */
import React from 'react';
import { AgentMark, Icon } from '../kit';
import type { Rec } from '../types';
import { phraseOf } from './calm';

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
  /** The agent is on its way (a new project, Add agent a moment ago): the line breathes, as when one works. */
  coming?: boolean;
  onAway?: () => void;
  onOpenProfile?: (name: string) => void;
}

export function CalmLine({ thinking, live, open, canAnswer, away, coming, onAway, onOpenProfile }: CalmLineProps) {
  const ask = open[0];
  const who = ask?.name ?? thinking[0];
  if (who) {
    const phrase = ask ? (canAnswer ? 'Waiting for you' : 'Waiting for the owner') : thinking.length > 1 ? `${thinking.length} agents working` : phraseOf(live.get(who));
    return (
      <button type="button" className="rkc-calm-line" data-testid="calm-line" data-state={ask ? 'waiting' : 'working'} aria-live="polite" onClick={() => onOpenProfile?.(who)}>
        <span className="rkc-calm-breathe" style={{ display: 'flex' }}>
          <AgentMark size={22} accessibilityLabel={`@${who}`} />
        </span>
        <span key={phrase} className="rkc-calm-phrase">
          <span className="rkc-calm-t is-line rkc-calm-breathe" style={{ display: 'block' }} data-testid="calm-line-phrase">
            {phrase}
          </span>
        </span>
      </button>
    );
  }
  if (away && coming) {
    return (
      <button type="button" className="rkc-calm-line" data-testid="calm-line" data-state="starting" aria-live="polite" onClick={onAway}>
        <span className="rkc-calm-breathe" style={{ display: 'flex' }}>
          <AgentMark size={22} accessibilityLabel="The agent" />
        </span>
        <span className="rkc-calm-t is-line rkc-calm-breathe" data-testid="calm-line-phrase">
          {away}
        </span>
      </button>
    );
  }
  if (away) {
    return (
      <button type="button" className="rkc-calm-line is-still" data-testid="calm-line" data-state="away" onClick={onAway}>
        <span style={{ display: 'flex', width: 22, justifyContent: 'center' }}>
          <Icon name="moon" solid size={18} tone="muted" />
        </span>
        <span className="rkc-calm-t is-line is-muted" data-testid="calm-line-phrase">
          {away}
        </span>
      </button>
    );
  }
  return null;
}
