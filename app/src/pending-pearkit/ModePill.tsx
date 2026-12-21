/**
 * One setting as one glass pill that opens downward into its choices (Guy, 2026-12-21: "one setting in one simple
 * little like clean glassy pill that expands down into a small drop down ... first clean, embossed, glassy button is a
 * tap, and then smooth animates to a drop down of the same style with whatever those options are, and it shows what
 * the current mode is, and a simple embossed clean icon, and you select the different mode and it collapses back
 * down").
 *
 * The pill and its list are one piece of glass: closed it is as tall as its one line; a tap lets the same glass grow
 * down and wide over what is under it (nothing on the page moves), each choice a line with its icon, its name and a
 * few words, the one in use marked. A pick, a press beside it or Escape lets it shrink back. `waiting` makes the pill
 * breathe while the pick is on its way; `locked` shows the choice in use and opens nothing.
 *
 * The glass is the calm conversation's (calmLooks.ts sets `--calm-*` on every page). Staged for PearKit, which has
 * no select of this kind.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Icon } from '../kit';

export interface ModeOption<T extends string = string> {
  value: T;
  label: string;
  /** A few words under the name, in the list. */
  short?: string;
  /** One of PearKit's solid icons. */
  icon: string;
}

export interface ModePillProps<T extends string = string> {
  options: readonly ModeOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** What a screen reader calls it: "Mode of @claude". */
  label: string;
  /** Shown, not changed. */
  locked?: boolean;
  /** The pick is on its way to where it is kept. */
  waiting?: boolean;
  testID?: string;
}

const CSS = `
.rkc-mode{--h:38px;--row:46px;position:relative;z-index:6;width:254px;max-width:100%;height:var(--h);font-family:var(--calm-font,inherit)}
.rkc-mode-glass{position:absolute;top:0;left:50%;transform:translateX(-50%);width:150px;max-width:100%;height:var(--h);box-sizing:border-box;overflow:hidden;border-radius:19px;
  background:var(--calm-surface);border:1px solid var(--calm-surface-line);-webkit-backdrop-filter:blur(24px) saturate(1.6);backdrop-filter:blur(24px) saturate(1.6);
  box-shadow:inset 0 1px 0 rgb(var(--calm-ink)/.22),inset 0 -1px 1px rgba(0,0,0,.22),0 6px 16px -8px var(--calm-shade);
  transition:height .3s var(--calm-ease),width .3s var(--calm-ease),box-shadow .3s var(--calm-ease)}
.rkc-mode[data-open] .rkc-mode-glass{width:100%;height:calc(var(--h) + var(--n) * var(--row) + 7px);
  box-shadow:inset 0 1px 0 rgb(var(--calm-ink)/.22),inset 0 -1px 1px rgba(0,0,0,.22),0 22px 44px -12px var(--calm-shade)}
.rkc-mode-head{position:relative;display:flex;align-items:center;justify-content:center;gap:7px;width:100%;height:calc(var(--h) - 2px);box-sizing:border-box;padding:0 24px;margin:0;border:0;background:transparent;
  color:rgb(var(--pk-foreground));font:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent;transition:background .15s}
.rkc-mode-head:disabled{cursor:default}
.rkc-mode-head:focus-visible{outline:none;background:rgb(var(--calm-ink)/.1)}
.rkc-mode-head:not(:disabled):active{background:rgb(var(--calm-ink)/.14)}
@media (hover:hover){.rkc-mode-head:not(:disabled):hover{background:rgb(var(--calm-ink)/.07)}}
.rkc-mode-now{display:flex;align-items:center;gap:7px;min-width:0}
.rkc-mode[data-waiting] .rkc-mode-now{animation:rkc-mode-breathe 1.5s ease-in-out infinite}
.rkc-mode-word{font-size:13.5px;line-height:1.2;font-weight:700;white-space:nowrap}
.rkc-mode-caret{position:absolute;right:12px;top:50%;display:flex;margin-top:-5px;opacity:.7;transition:transform .3s var(--calm-ease)}
.rkc-mode[data-open] .rkc-mode-caret{transform:rotate(180deg)}
.rkc-mode-list{display:flex;flex-direction:column;padding:0 4px 4px;opacity:0;pointer-events:none;transition:opacity .14s}
.rkc-mode[data-open] .rkc-mode-list{opacity:1;pointer-events:auto;transition:opacity .22s .08s}
.rkc-mode-opt{flex:none;display:flex;align-items:center;gap:10px;height:var(--row);box-sizing:border-box;padding:0 10px;margin:0;border:0;border-radius:15px;background:transparent;
  color:rgb(var(--pk-foreground));font:inherit;text-align:left;cursor:pointer;-webkit-tap-highlight-color:transparent;transition:background .15s}
.rkc-mode-opt.is-on{background:rgb(var(--pk-primary)/.24)}
.rkc-mode-opt:focus-visible{outline:none;background:rgb(var(--calm-ink)/.12)}
.rkc-mode-opt:active{background:rgb(var(--calm-ink)/.16)}
@media (hover:hover){.rkc-mode-opt:not(.is-on):hover{background:rgb(var(--calm-ink)/.09)}}
.rkc-mode-words{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}
.rkc-mode-name{font-size:13.5px;line-height:1.25;font-weight:600}
.rkc-mode-short{font-size:11.5px;line-height:1.25;font-weight:500;color:rgb(var(--pk-muted));white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rkc-mode-mark{flex:none;display:flex;width:14px;justify-content:center}
@keyframes rkc-mode-breathe{0%,100%{opacity:.45}50%{opacity:1}}
@media (prefers-reduced-motion:reduce){.rkc-mode-glass,.rkc-mode-caret,.rkc-mode-list{transition:none!important}.rkc-mode-now{animation:none!important}}
`;

function useModeLooks() {
  useEffect(() => {
    if (typeof document === 'undefined' || document.getElementById('rkc-mode-css')) return;
    const tag = document.createElement('style');
    tag.id = 'rkc-mode-css';
    tag.textContent = CSS;
    document.head.appendChild(tag);
  }, []);
}

export function ModePill<T extends string = string>({ options, value, onChange, label, locked, waiting, testID = 'mode-pill' }: ModePillProps<T>) {
  useModeLooks();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLButtonElement>(null);
  const now = options.find((o) => o.value === value) ?? options[0];
  const shown = open && !locked;

  // a press anywhere else, or Escape, closes it
  useEffect(() => {
    if (!shown) return;
    const press = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      head.current?.focus();
    };
    document.addEventListener('pointerdown', press, true);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', press, true);
      document.removeEventListener('keydown', key);
    };
  }, [shown]);

  if (!now) return null;
  const pick = (v: T) => {
    setOpen(false);
    head.current?.focus();
    if (v !== value) onChange(v);
  };

  return (
    <div
      ref={root}
      className="rkc-mode"
      data-open={shown ? '' : undefined}
      data-waiting={waiting ? '' : undefined}
      data-testid={testID}
      data-value={now.value}
      style={{ ['--n' as never]: options.length }}
    >
      <div className="rkc-mode-glass">
        <button
          ref={head}
          type="button"
          className="rkc-mode-head"
          aria-label={`${label}: ${now.label}`}
          aria-haspopup={locked ? undefined : 'listbox'}
          aria-expanded={locked ? undefined : shown}
          disabled={locked}
          data-testid={`${testID}-head`}
          onClick={() => setOpen((x) => !x)}
        >
          <span className="rkc-mode-now">
            <Icon name={now.icon as never} size={15} emboss tone="foreground" />
            <span className="rkc-mode-word">{now.label}</span>
          </span>
          {locked ? null : (
            <span className="rkc-mode-caret" aria-hidden="true">
              <Icon name={'caret-down-solid' as never} size={10} emboss tone="foreground" />
            </span>
          )}
        </button>
        <div className="rkc-mode-list" role="listbox" aria-label={label} aria-hidden={!shown}>
          {options.map((o) => {
            const on = o.value === now.value;
            return (
              <button
                key={o.value}
                type="button"
                role="option"
                aria-selected={on}
                tabIndex={shown ? 0 : -1}
                className={`rkc-mode-opt${on ? ' is-on' : ''}`}
                data-testid={`${testID}-${o.value}`}
                onClick={() => pick(o.value)}
              >
                <Icon name={o.icon as never} size={17} emboss tone="foreground" />
                <span className="rkc-mode-words">
                  <span className="rkc-mode-name">{o.label}</span>
                  {o.short ? <span className="rkc-mode-short">{o.short}</span> : null}
                </span>
                <span className="rkc-mode-mark">{on ? <Icon name={'check-solid' as never} size={13} emboss tone="foreground" /> : null}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
