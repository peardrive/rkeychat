/**
 * The message looks of the `messages` proposal (Guy, 2026-12-16: "all the messages to span the entire width ... one
 * header row above the message that has both the profile icon and the name ... a little bit higher contrast, a
 * little bit more separation"). Staged until he picks; MessageRow reads the option, nothing else does.
 */
import { useEffect } from 'react';

const CSS = `
/* the words 10% bigger: the line height and wrapping follow, the bubble stays the width it was given */
.rkc-msg-big{zoom:1.1}
/* the small capitals of a screenplay's character cue */
.rkc-msg-cue{text-transform:uppercase;letter-spacing:.12em}
`;

/** The shadow and rim that lift a bubble or a card off the page (a little of the dock's glass, not its blur). */
export const MESSAGE_LIFT = 'inset 0 1px 0 rgba(255,255,255,.07), inset 0 -1px 0 rgba(0,0,0,.18), 0 6px 16px -8px rgba(0,0,0,.6), 0 1px 3px rgba(0,0,0,.25)';

/** An author's own colour, for the ribbon: steady for a name, never the brand's green (that one is the agents'). */
const RIBBON = ['#f2a35e', '#6fb6ff', '#e98bd0', '#f0d35b', '#8fd6c8', '#b9a3ff', '#ff8f8f'];
export function authorColor(name: string, agent: boolean, primary: string): string {
  if (agent) return primary;
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return RIBBON[h % RIBBON.length]!;
}

/** Puts the looks' rules on the page while the proposal is open. */
export function useMessageLooks(on: boolean) {
  useEffect(() => {
    if (!on || typeof document === 'undefined' || document.getElementById('rkc-msg-css')) return;
    const tag = document.createElement('style');
    tag.id = 'rkc-msg-css';
    tag.textContent = CSS;
    document.head.appendChild(tag);
  }, [on]);
}
