/**
 * The one line on the writing field of the calm conversation (calm.ts). Guy, 2026-12-19: "the single line just for the
 * input text field shows the agent is thinking, attached to the input zone ... just have the icon for the profile
 * picture and then the simplest possible mechanism of explaining what it's doing: browsing the web, Thinking, Working,
 * Running tests ... that text can be a little bit bigger and of course it can breathe in and out".
 *
 * It says one thing at a time, and is not there when there is nothing to say:
 *  - an agent at work: its mark and two words (calm.ts, `phraseOf`), breathing;
 *  - a permission that waits: "Waiting for you" where the request is a card in the conversation, or (`askOnLine`) the
 *    question itself with Refuse and Allow, where a press on the words shows the whole request. Guy asked to try both
 *    (2026-12-19); the proposal `calm` still shows the two side by side until he picks;
 *  - nobody will answer: why, in a few words; a press shows the rest.
 *
 * Staged for PearKit, beside CalmRow and CalmHeld.
 */
import React from 'react';
import { AgentMark, Icon, type AskChoice } from '../kit';
import type { Rec } from '../types';
import { askWords, phraseOf } from './calm';

export interface CalmLineProps {
  /** A waiting permission is asked on the line itself, not as a card in the conversation. */
  askOnLine?: boolean;
  /** The agents at work in this conversation. */
  thinking: string[];
  /** Each one's latest step (calmThread's `live`). */
  live: Map<string, string>;
  /** The permissions that wait for an answer, oldest first. */
  open: Rec[];
  canAnswer: boolean;
  /** The request being answered right now. */
  answering: string | null;
  onAnswer: (id: string, choice: AskChoice) => void;
  /** Show the whole request. */
  onOpenAsk: (id: string) => void;
  /** Nobody will answer here: the few words for it. */
  away?: string | null;
  onAway?: () => void;
  onOpenProfile?: (name: string) => void;
}

export function CalmLine({ askOnLine, thinking, live, open, canAnswer, answering, onAnswer, onOpenAsk, away, onAway, onOpenProfile }: CalmLineProps) {
  const ask = open[0];
  if (ask && askOnLine) {
    const busy = answering === ask.id;
    return (
      <div className="rkc-calm-line is-wide" data-testid="calm-line" data-state="ask">
        <AgentMark size={22} accessibilityLabel={`@${ask.name}`} />
        <button type="button" onClick={() => onOpenAsk(ask.id)} data-testid="calm-line-ask" style={{ flex: 1, minWidth: 0, border: 0, background: 'transparent', padding: 0, textAlign: 'left', cursor: 'pointer' }}>
          <span className={`rkc-calm-t is-line${canAnswer ? '' : ' rkc-calm-breathe'}`} style={{ display: 'block' }}>
            {canAnswer ? askWords(ask.tool) : 'Waiting for the owner'}
          </span>
        </button>
        {canAnswer ? (
          <>
            <button type="button" className="rkc-calm-say" disabled={busy} data-testid="calm-line-refuse" onClick={() => onAnswer(ask.id, 'reject_once')}>
              <span className="rkc-calm-t is-semi">Refuse</span>
            </button>
            <button type="button" className="rkc-calm-say is-yes" disabled={busy} data-testid="calm-line-allow" onClick={() => onAnswer(ask.id, 'allow_once')}>
              <span className="rkc-calm-t is-bold is-dark">Allow</span>
            </button>
          </>
        ) : null}
      </div>
    );
  }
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
