/**
 * The looks of the calm conversation (calm.ts) and of its three pieces (CalmRow, CalmHeld, CalmLine).
 *
 * Guy, 2026-12-19: "keep the background black, but the areas where the text is, where the text field is, and our
 * buttons, it all just kind of blends into the background ... it's all just black ... taking advantage of how Apple
 * and our glassy liquid glass colouring and vibrancy can let things pop a little bit better". So the page stays black
 * and every surface that holds words is lighter than it: the messages, the field, the dock, the menu. The values are
 * the brightest of the five that were proposed (option 4; his pick, 2026-12-20: "the message layout and the color and
 * brightness and everything, I want to be with number four ... a little bit brighter, where the messages rest").
 *
 * A light theme (a computer set to light) gets the same pieces in dark ink on light; the glass field and dock of the
 * phone are dark by design (glass.tsx) and are only brightened on a dark page.
 */
import { useEffect } from 'react';
import { isTouch } from '../hooks';
import { themeToCssVariables, useTheme } from '../kit';

const MONO = "ui-monospace,'JetBrains Mono',SFMono-Regular,Menlo,Consolas,monospace";

const CSS = `
html.rkc-calm{--calm-ease:cubic-bezier(.2,.8,.2,1);--calm-ink:255 255 255;
  --calm-theirs:rgba(255,255,255,.135);--calm-theirs-line:rgba(255,255,255,.2);--calm-mine:rgb(var(--pk-primary)/.3);--calm-mine-line:rgb(var(--pk-primary)/.45);--calm-r:16px;
  --calm-field:rgba(255,255,255,.16);--calm-field-line:rgba(255,255,255,.26);--calm-surface:rgba(104,106,114,.5);--calm-surface-line:rgba(255,255,255,.24);--calm-dock:rgba(140,142,150,.4);
  --calm-under:rgb(12,12,15);--calm-under-surface:rgb(20,20,24);--calm-scrim:rgba(5,5,8,.5);--calm-shade:rgba(0,0,0,.7);--calm-code:rgba(0,0,0,.5);--calm-code-ink:rgba(214,226,208,.92)}
html.rkc-calm.rkc-calm-light{--calm-ink:0 0 0;
  --calm-theirs:rgba(0,0,0,.055);--calm-theirs-line:rgba(0,0,0,.1);--calm-mine:rgb(var(--pk-primary)/.24);--calm-mine-line:rgb(var(--pk-primary)/.45);
  --calm-field:rgba(0,0,0,.05);--calm-field-line:rgba(0,0,0,.12);--calm-surface:rgba(255,255,255,.9);--calm-surface-line:rgba(0,0,0,.12);
  --calm-under:rgb(250,250,251);--calm-under-surface:rgb(246,246,248);--calm-scrim:rgba(232,232,238,.55);--calm-shade:rgba(0,0,0,.2);--calm-code:rgba(0,0,0,.05);--calm-code-ink:rgba(30,44,24,.92)}

/* the pieces' own words (a button's word, the line): PearKit's font and colours */
.rkc-calm-t{font-family:var(--calm-font,inherit);color:rgb(var(--pk-foreground));font-size:14px;line-height:1.3;font-weight:500;margin:0;min-width:0}
.rkc-calm-t.is-muted{color:rgb(var(--pk-muted))}
.rkc-calm-t.is-subtle{color:rgb(var(--pk-subtle))}
.rkc-calm-t.is-semi{font-weight:600}
.rkc-calm-t.is-bold{font-weight:700}
.rkc-calm-t.is-danger{color:rgb(var(--pk-danger))}
/* an entry that takes something away but can be undone (a file removed from this device): the warning colour, in its words as in its icon */
.rkc-calm-t.is-caution{color:rgb(var(--pk-warning,242 201 107))}
.rkc-calm-t.is-dark{color:rgb(var(--pk-primary-foreground))}
.rkc-calm-t.is-small{font-size:12.5px}
.rkc-calm-t.is-name{font-size:13px;font-weight:700}
.rkc-calm-t.is-menu{font-size:15.5px;font-weight:600}
.rkc-calm-t.is-line{font-size:15.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rkc-calm-t.is-one{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}

/* the field and the dock of the glass page: lighter than the page */
html.rkc-calm:not(.rkc-calm-light) .rkc-field-glass.rkc-field-glass{background-color:var(--calm-field)!important;
  box-shadow:inset 0 0 0 1px var(--calm-field-line),inset .5px 1px .5px rgba(255,255,255,.2),0 10px 26px -8px rgba(0,0,0,.7)!important}
html.rkc-calm:not(.rkc-calm-light) .rkc-glass-surface::before{background:var(--calm-dock)}

/* a message at rest: its words, and on its bottom right edge the reactions it was given */
.rkc-calm-row{display:flex;flex-direction:column;gap:4px;padding:3px 12px;transition:opacity .25s}
.rkc-calm-row.is-first{padding-top:12px}
.rkc-calm-row.is-mine{align-items:flex-end}
.rkc-calm-row.is-theirs{align-items:flex-start}
.rkc-calm-who{display:flex;align-items:center;gap:8px;padding:0 4px 1px;border:0;background:transparent;cursor:pointer;-webkit-tap-highlight-color:transparent}
.rkc-calm-who.is-still{cursor:default}
.rkc-calm-msg{display:flex;flex-direction:column;min-width:0;max-width:88%}
.rkc-calm-msg.is-held{max-width:100%;min-height:0}
.rkc-calm-bubble{position:relative;box-sizing:border-box;min-width:0;max-width:100%;align-self:flex-start;padding:10px 14px;border-radius:var(--calm-r);background:var(--calm-theirs);border:1px solid var(--calm-theirs-line);
  box-shadow:inset 0 1px 0 rgb(var(--calm-ink)/.1),0 8px 20px -10px var(--calm-shade);cursor:pointer;outline:none;-webkit-tap-highlight-color:transparent;transition:transform .2s var(--calm-ease),filter .2s}
.rkc-calm-bubble.is-mine{align-self:flex-end;background:var(--calm-mine);border-color:var(--calm-mine-line)}
.rkc-calm-bubble:focus-visible{outline:2px solid rgb(var(--pk-primary));outline-offset:2px}
@media (hover:hover){.rkc-calm-bubble:not(.is-clone):hover{filter:brightness(1.22)}}
html.rkc-calm-touch .rkc-calm-bubble:not(.is-clone){-webkit-touch-callout:none;-webkit-user-select:none;user-select:none}
.rkc-calm-bubble.is-pressing{transform:scale(.97);filter:brightness(1.3)}
/* the held message stands on the conversation itself, only dimmed: a solid layer under its glass, or the words under
   it show through */
.rkc-calm-bubble.is-clone{cursor:default;min-height:0;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:none;background:linear-gradient(var(--calm-theirs),var(--calm-theirs)),var(--calm-under)}
.rkc-calm-bubble.is-clone{touch-action:pan-y;-webkit-overflow-scrolling:touch}
.rkc-calm-bubble.is-clone.is-cut{-webkit-mask-image:linear-gradient(#000 calc(100% - 44px),transparent);mask-image:linear-gradient(#000 calc(100% - 44px),transparent)}
.rkc-calm-bubble.is-clone.is-mine{background:linear-gradient(var(--calm-mine),var(--calm-mine)),var(--calm-under)}
.rkc-calm-bubble.is-away,.rkc-calm-chips.is-away{visibility:hidden}
.rkc-calm-words{zoom:1.1}
.rkc-calm-quote{display:flex;gap:6px;margin-bottom:6px;padding-left:8px;border-left:2px solid rgb(var(--calm-ink)/.3);opacity:.75}
.rkc-calm-below{display:flex;flex-direction:column;gap:6px;padding-top:6px}
/* the reactions rest on the message's bottom right edge, a little over it (Guy, 2026-12-20: "resting over top of
   it ... overlaps just a teeny tiny bit ... so it's just clear that the emoji is a reaction to it") */
.rkc-calm-chips{position:relative;z-index:1;flex:none;display:flex;flex-wrap:wrap;justify-content:flex-end;gap:4px;align-self:flex-end;margin:-9px 10px 0 10px}
.rkc-calm-chip{display:flex;align-items:center;gap:4px;height:24px;padding:0 8px;border-radius:12px;border:1px solid rgb(var(--calm-ink)/.24);
  background:linear-gradient(rgb(var(--calm-ink)/.15),rgb(var(--calm-ink)/.15)),var(--calm-under);box-shadow:0 3px 8px -3px var(--calm-shade);font-size:13.5px;line-height:1;cursor:pointer;color:rgb(var(--pk-foreground));-webkit-tap-highlight-color:transparent}
.rkc-calm-chip.is-mine{background:linear-gradient(rgb(var(--pk-primary)/.34),rgb(var(--pk-primary)/.34)),var(--calm-under);border-color:rgb(var(--pk-primary)/.6)}
.rkc-calm-chip:disabled{cursor:default}
.rkc-calm-note{display:flex;justify-content:center;padding:10px 24px}

/* the held message: it, and what can be done with it */
.rkc-calm-focus{position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;touch-action:none;animation:rkc-calm-fade .22s both}
.rkc-calm-focus.is-soft{background:var(--calm-scrim);-webkit-backdrop-filter:blur(9px);backdrop-filter:blur(9px)}
.rkc-calm-focus.is-blur{background:var(--calm-scrim);-webkit-backdrop-filter:blur(18px) saturate(1.4);backdrop-filter:blur(18px) saturate(1.4)}
.rkc-calm-col{box-sizing:border-box;width:min(470px,calc(100% - 28px));max-height:calc(100% - 170px);overflow-y:auto;display:flex;flex-direction:column;gap:12px;padding:4px 2px;scrollbar-width:none}
.rkc-calm-col::-webkit-scrollbar,.rkc-calm-bubble::-webkit-scrollbar,.rkc-calm-all::-webkit-scrollbar,.rkc-calm-page-body::-webkit-scrollbar{display:none}
.rkc-calm-surface{box-sizing:border-box;background:linear-gradient(var(--calm-surface),var(--calm-surface)),var(--calm-under-surface);border:1px solid var(--calm-surface-line);border-radius:18px;
  box-shadow:inset 0 1px 0 rgb(var(--calm-ink)/.18),0 18px 40px -12px var(--calm-shade)}
.rkc-calm-anchor{position:fixed;box-sizing:border-box;display:flex;flex-direction:column;gap:8px;touch-action:manipulation}
.rkc-calm-anchor>*{flex:none}
.rkc-calm-anchor>.rkc-calm-msg,.rkc-calm-msg.is-held>.rkc-calm-bubble{flex:0 1 auto}
.rkc-calm-anchor.is-mine{align-items:flex-end}
.rkc-calm-anchor.is-theirs{align-items:flex-start}
/* the emoji: one line in a pill, round at both ends like the dock's back button */
.rkc-calm-pill{flex:none;display:flex;align-items:center;gap:2px;max-width:100%;padding:5px 6px;border-radius:999px;animation:rkc-calm-pop .24s var(--calm-ease) both}
.rkc-calm-e{flex:none;display:flex;align-items:center;justify-content:center;width:36px;height:36px;border:0;border-radius:18px;background:transparent;font-size:23px;line-height:1;cursor:pointer;padding:0;-webkit-tap-highlight-color:transparent;transition:background .15s}
.rkc-calm-e.is-mine{background:rgb(var(--pk-primary)/.3)}
.rkc-calm-e:focus-visible{background:rgb(var(--calm-ink)/.12);outline:none}
.rkc-calm-e:active{background:rgb(var(--calm-ink)/.2)}
/* growing under a pointer only: on a touch screen a hover stays where the finger was, and looks like another button */
@media (hover:hover){.rkc-calm-e{transition:transform .15s var(--calm-ease),background .15s}.rkc-calm-e:hover{background:rgb(var(--calm-ink)/.12);transform:scale(1.12)}}
/* every emoji: a grid that scrolls by itself (never the page under it), the search under it */
.rkc-calm-panel{flex:none;display:flex;flex-direction:column;width:100%;max-width:332px;border-radius:22px;overflow:hidden;animation:rkc-calm-pop .24s var(--calm-ease) both}
.rkc-calm-all{display:grid;grid-template-columns:repeat(8,1fr);gap:2px;padding:8px 8px 4px;height:196px;box-sizing:border-box;align-content:start;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;touch-action:pan-y;scrollbar-width:none}
.rkc-calm-all .rkc-calm-e{width:100%;height:auto;aspect-ratio:1;font-size:22px;border-radius:10px}
.rkc-calm-all-none{grid-column:1/-1;padding:18px 8px;text-align:center}
.rkc-calm-find{padding:6px 8px 8px;border-top:1px solid rgb(var(--calm-ink)/.1)}
/* the small list: when it was posted on top, then the words to press */
.rkc-calm-pop{flex:none;width:224px;max-width:100%;display:flex;flex-direction:column;overflow:hidden;border-radius:16px;animation:rkc-calm-pop .24s var(--calm-ease) .04s both}
.rkc-calm-when{padding:8px 14px 7px;border-bottom:1px solid rgb(var(--calm-ink)/.1);white-space:normal;overflow-wrap:anywhere}
.rkc-calm-item{display:flex;align-items:center;gap:12px;height:42px;padding:0 14px;border:0;background:transparent;cursor:pointer;text-align:left;-webkit-tap-highlight-color:transparent}
.rkc-calm-item+.rkc-calm-item{border-top:1px solid rgb(var(--calm-ink)/.1)}
.rkc-calm-item:focus-visible{background:rgb(var(--calm-ink)/.1);outline:none}
.rkc-calm-item:active{background:rgb(var(--calm-ink)/.16)}
@media (hover:hover){.rkc-calm-item:hover{background:rgb(var(--calm-ink)/.1)}}
.rkc-calm-back{position:fixed;left:26px;bottom:calc(18px + env(safe-area-inset-bottom,0px));width:56px;height:56px;border-radius:28px;display:flex;align-items:center;justify-content:center;cursor:pointer;padding:0;z-index:5;
  background:linear-gradient(var(--calm-surface),var(--calm-surface)),var(--calm-under-surface);border:1px solid var(--calm-surface-line);box-shadow:inset 0 1px 0 rgb(var(--calm-ink)/.2),0 12px 28px -8px var(--calm-shade);-webkit-tap-highlight-color:transparent}
.rkc-calm-back:active{transform:scale(.92)}

/* Details: the whole post as a page of its own, like a note; its words can be selected */
.rkc-calm-page{position:fixed;inset:0;display:flex;flex-direction:column;background:rgb(var(--pk-background));animation:rkc-calm-up .26s var(--calm-ease) both}
.rkc-calm-page-body{flex:1;min-height:0;box-sizing:border-box;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;touch-action:pan-y;scrollbar-width:none;
  padding:calc(20px + env(safe-area-inset-top,0px)) 20px calc(104px + env(safe-area-inset-bottom,0px))}
.rkc-calm-page-in{box-sizing:border-box;max-width:720px;margin:0 auto;display:flex;flex-direction:column;gap:14px;-webkit-user-select:text;user-select:text;-webkit-touch-callout:default}
.rkc-calm-page-head{display:flex;align-items:center;gap:10px;min-width:0}
.rkc-calm-page .rkc-calm-words{zoom:1.14}
.rkc-calm-more{align-self:flex-start;border:0;background:transparent;padding:4px 0 0;cursor:pointer;-webkit-tap-highlight-color:transparent}
/* what the agent did on the way: set apart from its answer, as code is from prose */
.rkc-calm-process{box-sizing:border-box;border-radius:14px;padding:10px 12px 12px;background:var(--calm-code);border:1px solid rgb(var(--calm-ink)/.12);border-left:3px solid rgb(var(--pk-primary)/.7);
  font-family:${MONO};font-size:13px;line-height:1.5;color:var(--calm-code-ink);display:flex;flex-direction:column;gap:5px}
.rkc-calm-process-head{font-size:11.5px;letter-spacing:.08em;text-transform:uppercase;color:rgb(var(--pk-primary-text,var(--pk-primary)));padding-bottom:3px}
.rkc-calm-step{display:flex;gap:9px;align-items:baseline;min-width:0}
.rkc-calm-step>.t{flex:none;width:44px;text-align:right;color:rgb(var(--calm-ink)/.4);font-variant-numeric:tabular-nums}
.rkc-calm-step>.k{flex:none;color:rgb(var(--pk-primary-text,var(--pk-primary)))}
.rkc-calm-step>.w{min-width:0;overflow-wrap:anywhere;color:rgb(var(--calm-ink)/.8)}
.rkc-calm-step.is-ask>.k{color:rgb(var(--pk-warning,242 201 107))}

/* the last line of the conversation: who is at work, and on what; a light runs along its words */
.rkc-calm-line{box-sizing:border-box;display:flex;justify-content:center;width:100%;padding:10px 24px;margin:0;border:0;background:none;cursor:pointer;-webkit-tap-highlight-color:transparent;animation:rkc-calm-fade .3s ease both}
.rkc-calm-wave{font-weight:600;color:transparent;-webkit-text-fill-color:transparent;-webkit-background-clip:text;background-clip:text;background-repeat:no-repeat;background-color:rgb(var(--pk-subtle));
  background-image:linear-gradient(90deg,rgb(var(--pk-foreground)/0) 0%,rgb(var(--pk-foreground)) 50%,rgb(var(--pk-foreground)/0) 100%);background-size:45% 100%;animation:rkc-calm-wave 1.9s linear infinite}
.rkc-calm-breathe{animation:rkc-calm-breathe 2.8s ease-in-out infinite}
.rkc-calm-phrase{display:inline-block;animation:rkc-calm-word .34s var(--calm-ease) both}

@keyframes rkc-calm-fade{from{opacity:0}}
/* every menu of the app is the held message's list (GlassMenu.tsx) */
.rkc-menu-catch{position:fixed;inset:0;touch-action:none}
.rkc-menu{width:auto;max-width:calc(100vw - 20px);max-height:calc(100vh - 20px);overflow-y:auto;box-shadow:0 18px 40px -14px var(--calm-shade),inset 0 1px 0 rgb(var(--calm-ink)/.1);-webkit-backdrop-filter:blur(18px) saturate(1.4);backdrop-filter:blur(18px) saturate(1.4)}
.rkc-menu-item{width:100%;flex:none;white-space:nowrap}
.rkc-menu-item.is-off{opacity:.4;cursor:default}
.rkc-menu-words{flex:1}
.rkc-menu-gap{height:6px;flex:none;background:rgb(var(--calm-ink)/.07);border-top:1px solid rgb(var(--calm-ink)/.1)}
html.rkc-calm-touch .rkc-menu-item{height:46px}
@keyframes rkc-calm-pop{from{opacity:0;transform:scale(.92) translateY(-6px)}}
@keyframes rkc-calm-up{from{opacity:0;transform:translateY(8px)}}
@keyframes rkc-calm-word{from{opacity:0;transform:translateY(5px)}}
@keyframes rkc-calm-wave{from{background-position:-90% 0}to{background-position:190% 0}}
@keyframes rkc-calm-breathe{0%,100%{opacity:.5}50%{opacity:1}}
@media (prefers-reduced-motion:reduce){
  .rkc-calm-breathe{animation:none!important}
  .rkc-calm-wave{animation:none!important;background-image:none}
  .rkc-calm-focus,.rkc-calm-pop,.rkc-calm-pill,.rkc-calm-panel,.rkc-calm-page,.rkc-calm-line,.rkc-calm-phrase{animation:none!important}
}
`;

/**
 * The calm looks on this page. The theme's colours and its font are put on the page itself too: a held message is
 * drawn in a pop-up, outside the element PearKit themes.
 */
export function useCalmLooks() {
  const theme = useTheme();
  useEffect(() => {
    if (typeof document === 'undefined') return;
    let tag = document.getElementById('rkc-calm-css') as HTMLStyleElement | null;
    if (!tag) {
      tag = document.createElement('style');
      tag.id = 'rkc-calm-css';
      document.head.appendChild(tag);
    }
    const vars = Object.entries(themeToCssVariables(theme)).map(([k, v]) => `${k}:${v}`).join(';');
    tag.textContent = `html.rkc-calm{${vars};--calm-font:${theme.fonts.web}}${CSS}`;
    const root = document.documentElement;
    const names = ['rkc-calm', ...(theme.scheme === 'light' ? ['rkc-calm-light'] : []), ...(isTouch() ? ['rkc-calm-touch'] : [])];
    root.classList.add(...names);
    return () => root.classList.remove(...names);
  }, [theme]);
}
