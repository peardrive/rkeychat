/**
 * The looks of the proposal `calm` (calm.ts): what each of the five options changes about the same conversation, as
 * values on `html.rkc-calm-<n>`, and the styles of its three pieces (CalmRow, CalmFocus, CalmLine).
 *
 * Guy, 2026-12-19: "keep the background black, but the areas where the text is, where the text field is, and our
 * buttons, it all just kind of blends into the background ... it's all just black ... taking advantage of how Apple
 * and our glassy liquid glass colouring and vibrancy can let things pop a little bit better". So the page stays black
 * and every surface that holds words is lighter than it: the messages, the field, the dock, the menu.
 */
import { useEffect } from 'react';
import { isTouch } from '../hooks';
import { themeToCssVariables, useTheme } from '../kit';

const MONO = "ui-monospace,'JetBrains Mono',SFMono-Regular,Menlo,Consolas,monospace";

const CSS = `
html.rkc-calm{--calm-ease:cubic-bezier(.2,.8,.2,1)}
/* 1 Guy's words: clear liquid glass */
html.rkc-calm-1{--calm-theirs:rgba(255,255,255,.09);--calm-theirs-line:rgba(255,255,255,.11);--calm-mine:rgb(var(--pk-primary)/.21);--calm-mine-line:rgb(var(--pk-primary)/.3);--calm-r:20px;
  --calm-field:rgba(255,255,255,.105);--calm-field-line:rgba(255,255,255,.18);--calm-surface:rgba(64,66,72,.62);--calm-surface-line:rgba(255,255,255,.17);--calm-dock:rgba(104,108,112,.4)}
/* 2 Grok: flat greys, the answer bare on the page */
html.rkc-calm-2{--calm-theirs:transparent;--calm-theirs-line:transparent;--calm-mine:#2b2b31;--calm-mine-line:rgba(255,255,255,.09);--calm-r:22px;
  --calm-field:rgba(38,38,44,.92);--calm-field-line:rgba(255,255,255,.14);--calm-surface:rgba(40,40,46,.96);--calm-surface-line:rgba(255,255,255,.12);--calm-dock:rgba(84,84,92,.5)}
/* 3 The card: glass with the app's green in it */
html.rkc-calm-3{--calm-theirs:linear-gradient(160deg,rgb(var(--pk-primary)/.13),rgba(255,255,255,.07) 55%);--calm-theirs-line:rgb(var(--pk-primary)/.2);--calm-mine:rgb(var(--pk-primary)/.27);--calm-mine-line:rgb(var(--pk-primary)/.4);--calm-r:18px;
  --calm-field:rgba(70,84,40,.42);--calm-field-line:rgb(var(--pk-primary)/.3);--calm-surface:rgba(52,60,38,.72);--calm-surface-line:rgb(var(--pk-primary)/.24);--calm-dock:rgba(96,110,62,.4)}
/* 4 The drawer: frosted, the brightest of the five */
html.rkc-calm-4{--calm-theirs:rgba(255,255,255,.135);--calm-theirs-line:rgba(255,255,255,.2);--calm-mine:rgb(var(--pk-primary)/.3);--calm-mine-line:rgb(var(--pk-primary)/.45);--calm-r:16px;
  --calm-field:rgba(255,255,255,.16);--calm-field-line:rgba(255,255,255,.26);--calm-surface:rgba(104,106,114,.5);--calm-surface-line:rgba(255,255,255,.24);--calm-dock:rgba(140,142,150,.4)}
/* 5 In line: no fills, light lines */
html.rkc-calm-5{--calm-theirs:transparent;--calm-theirs-line:transparent;--calm-mine:transparent;--calm-mine-line:transparent;--calm-r:0px;
  --calm-field:rgba(255,255,255,.04);--calm-field-line:rgba(255,255,255,.34);--calm-surface:rgba(30,30,34,.9);--calm-surface-line:rgba(255,255,255,.24);--calm-dock:rgba(84,84,92,.42)}

/* the proposal's own words (a button's word, the line): PearKit's font and colours */
.rkc-calm-t{font-family:var(--calm-font,inherit);color:rgb(var(--pk-foreground));font-size:14px;line-height:1.3;font-weight:500;margin:0;min-width:0}
.rkc-calm-t.is-muted{color:rgb(var(--pk-muted))}
.rkc-calm-t.is-subtle{color:rgb(var(--pk-subtle))}
.rkc-calm-t.is-semi{font-weight:600}
.rkc-calm-t.is-bold{font-weight:700}
.rkc-calm-t.is-danger{color:rgb(var(--pk-danger))}
.rkc-calm-t.is-dark{color:rgb(var(--pk-primary-foreground))}
.rkc-calm-t.is-small{font-size:12.5px}
.rkc-calm-t.is-name{font-size:13px;font-weight:700}
.rkc-calm-t.is-menu{font-size:17.5px;font-weight:600}
.rkc-calm-t.is-line{font-size:15.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rkc-calm-t.is-one{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}

/* the field, the dock and the bar at the top: lighter than the page under every option */
html.rkc-calm .rkc-field-glass.rkc-field-glass{background-color:var(--calm-field)!important;
  box-shadow:inset 0 0 0 1px var(--calm-field-line),inset .5px 1px .5px rgba(255,255,255,.2),0 10px 26px -8px rgba(0,0,0,.7)!important}
html.rkc-calm .rkc-glass-surface::before{background:var(--calm-dock)}

/* a message at rest: its words, and nothing under them */
.rkc-calm-row{display:flex;flex-direction:column;gap:4px;padding:3px 12px;transition:opacity .25s}
.rkc-calm-row.is-first{padding-top:12px}
.rkc-calm-row.is-mine{align-items:flex-end}
.rkc-calm-row.is-theirs{align-items:flex-start}
.rkc-calm-who{display:flex;align-items:center;gap:8px;padding:0 4px 1px}
.rkc-calm-bubble{position:relative;box-sizing:border-box;min-width:0;max-width:88%;padding:10px 14px;border-radius:var(--calm-r);background:var(--calm-theirs);border:1px solid var(--calm-theirs-line);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.1),0 8px 20px -10px rgba(0,0,0,.7);cursor:pointer;outline:none;-webkit-tap-highlight-color:transparent;transition:transform .2s var(--calm-ease),filter .2s}
.is-mine>.rkc-calm-bubble,.rkc-calm-bubble.is-mine{background:var(--calm-mine);border-color:var(--calm-mine-line)}
.rkc-calm-bubble:focus-visible{outline:2px solid rgb(var(--pk-primary));outline-offset:2px}
@media (hover:hover){.rkc-calm-bubble:not(.is-clone):hover{filter:brightness(1.22)}}
html.rkc-calm-touch .rkc-calm-bubble:not(.is-clone){-webkit-touch-callout:none;-webkit-user-select:none;user-select:none}
.rkc-calm-bubble.is-pressing{transform:scale(.97);filter:brightness(1.3)}
.rkc-calm-bubble.is-clone{cursor:default;max-width:100%;overflow-y:auto;scrollbar-width:none}
.rkc-calm-bubble.is-away{visibility:hidden}
.rkc-calm-words{zoom:1.1}
.rkc-calm-quote{display:flex;gap:6px;margin-bottom:6px;padding-left:8px;border-left:2px solid rgba(255,255,255,.3);opacity:.75}
.rkc-calm-chips{display:flex;flex-wrap:wrap;gap:6px;padding:0 4px}
.rkc-calm-chip{display:flex;align-items:center;gap:5px;height:26px;padding:0 9px;border-radius:13px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.08);font-size:14px;line-height:1;cursor:pointer;color:#fff;-webkit-tap-highlight-color:transparent}
.rkc-calm-chip.is-mine{background:rgb(var(--pk-primary)/.22);border-color:rgb(var(--pk-primary)/.5)}
.rkc-calm-chip.is-big{height:34px;border-radius:17px;font-size:17px;padding:0 12px}
.rkc-calm-note{display:flex;justify-content:center;padding:10px 24px}

/* 2 Grok: my words a light pill, the answer bare */
html.rkc-calm-2 .is-theirs>.rkc-calm-bubble:not(.is-clone){max-width:100%;padding:4px;border-radius:10px;box-shadow:none}
html.rkc-calm-2 .rkc-calm-bubble.is-mine,html.rkc-calm-2 .is-mine>.rkc-calm-bubble{border-radius:22px 22px 6px 22px;box-shadow:none}
html.rkc-calm-2 .rkc-calm-bubble.is-clone:not(.is-mine){background:rgba(34,34,40,.96);border-color:rgba(255,255,255,.1);border-radius:16px;padding:10px 14px}
/* 3 the card: a little more room, a deeper shadow */
html.rkc-calm-3 .rkc-calm-bubble{padding:12px 15px;box-shadow:inset 0 1px 0 rgba(255,255,255,.14),0 12px 24px -12px rgba(0,0,0,.8)}
/* 5 in line: every message from the left edge, a rule in its author's colour */
html.rkc-calm-5 .rkc-calm-row{align-items:stretch}
html.rkc-calm-5 .rkc-calm-bubble{max-width:100%;border:0;border-left:2px solid var(--calm-rule,rgba(255,255,255,.3));box-shadow:none;padding:2px 0 2px 12px}
html.rkc-calm-5 .rkc-calm-row.is-open>.rkc-calm-bubble{border-left-width:3px}
html.rkc-calm-inline .rkc-calm-row:not(.is-open),html.rkc-calm-inline .rkc-calm-note{opacity:.22}
/* the conversation runs on under the writing field: room for it when the open message is brought into view */
.rkc-calm-inline-panel{scroll-margin-bottom:230px;display:flex;flex-direction:column;gap:10px;padding:8px 0 10px 14px;animation:rkc-calm-drop .28s var(--calm-ease) both}
.rkc-calm-words-row{display:flex;flex-wrap:wrap;gap:6px 4px;align-items:center}
.rkc-calm-word{border:0;background:transparent;padding:8px 12px;border-radius:10px;cursor:pointer;-webkit-tap-highlight-color:transparent;border-bottom:1px solid rgba(255,255,255,.24)}
.rkc-calm-word:hover,.rkc-calm-word:focus-visible{background:rgba(255,255,255,.1);outline:none}

/* the held message: it, and what can be done with it */
.rkc-calm-focus{position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;animation:rkc-calm-fade .22s both}
.rkc-calm-focus.is-blur{background:rgba(5,5,8,.58);-webkit-backdrop-filter:blur(18px) saturate(1.4);backdrop-filter:blur(18px) saturate(1.4)}
.rkc-calm-focus.is-soft{background:rgba(5,5,8,.5);-webkit-backdrop-filter:blur(9px);backdrop-filter:blur(9px)}
.rkc-calm-focus.is-dim{background:rgba(5,5,8,.66)}
.rkc-calm-col{box-sizing:border-box;width:min(470px,calc(100% - 28px));max-height:calc(100% - 170px);overflow-y:auto;display:flex;flex-direction:column;gap:12px;padding:4px 2px;scrollbar-width:none}
.rkc-calm-col::-webkit-scrollbar,.rkc-calm-bubble::-webkit-scrollbar,.rkc-calm-strip::-webkit-scrollbar,.rkc-calm-sheet::-webkit-scrollbar{display:none}
.rkc-calm-info{display:flex;align-items:center;gap:8px;min-height:28px;padding:0 4px}
.rkc-calm-surface{box-sizing:border-box;background:var(--calm-surface);border:1px solid var(--calm-surface-line);border-radius:20px;
  -webkit-backdrop-filter:blur(28px) saturate(1.8);backdrop-filter:blur(28px) saturate(1.8);box-shadow:inset 0 1px 0 rgba(255,255,255,.18),0 18px 40px -12px rgba(0,0,0,.75)}
.rkc-calm-menu{display:flex;flex-direction:column;overflow:hidden}
.rkc-calm-item{display:flex;align-items:center;gap:14px;height:54px;padding:0 18px;border:0;background:transparent;cursor:pointer;text-align:left;-webkit-tap-highlight-color:transparent}
.rkc-calm-item+.rkc-calm-item{border-top:1px solid rgba(255,255,255,.1)}
.rkc-calm-item:hover,.rkc-calm-item:focus-visible{background:rgba(255,255,255,.1);outline:none}
.rkc-calm-item:active{background:rgba(255,255,255,.16)}
.rkc-calm-menu.is-small .rkc-calm-item{height:46px;padding:0 14px;gap:12px}
.rkc-calm-emoji{display:grid;grid-template-columns:repeat(8,1fr);gap:2px;padding:8px}
.rkc-calm-emoji.is-open{max-height:204px;overflow-y:auto;scrollbar-width:none}
.rkc-calm-strip{display:flex;gap:2px;padding:6px;overflow-x:auto;scrollbar-width:none}
.rkc-calm-e{flex:none;display:flex;align-items:center;justify-content:center;width:100%;min-width:38px;aspect-ratio:1;border:0;border-radius:12px;background:transparent;font-size:24px;line-height:1;cursor:pointer;padding:0;-webkit-tap-highlight-color:transparent;transition:transform .15s var(--calm-ease),background .15s}
.rkc-calm-strip .rkc-calm-e{width:40px}
.rkc-calm-e:hover,.rkc-calm-e:focus-visible{background:rgba(255,255,255,.12);outline:none;transform:scale(1.14)}
.rkc-calm-e:active{transform:scale(.9)}
.rkc-calm-e.is-mine{background:rgb(var(--pk-primary)/.26)}
.rkc-calm-back{position:fixed;left:26px;bottom:calc(18px + env(safe-area-inset-bottom,0px));width:56px;height:56px;border-radius:28px;display:flex;align-items:center;justify-content:center;cursor:pointer;padding:0;z-index:5;
  background:var(--calm-surface);border:1px solid var(--calm-surface-line);-webkit-backdrop-filter:blur(24px) saturate(1.8);backdrop-filter:blur(24px) saturate(1.8);box-shadow:inset 0 1px 0 rgba(255,255,255,.2),0 12px 28px -8px rgba(0,0,0,.7);-webkit-tap-highlight-color:transparent}
.rkc-calm-back:active{transform:scale(.92)}

/* 2: the message where it was, the menu at its side */
.rkc-calm-anchor{position:fixed;display:flex;flex-direction:column;gap:8px}
.rkc-calm-anchor.is-mine{align-items:flex-end}
.rkc-calm-anchor.is-theirs{align-items:flex-start}
.rkc-calm-pop{width:264px;max-width:100%;animation:rkc-calm-pop .24s var(--calm-ease) both}
/* the whole emoji list in the small menu: six across, so none is cut at its edge */
.rkc-calm-pop .rkc-calm-emoji{grid-template-columns:repeat(6,1fr)}
.rkc-calm-pop-head{display:flex;align-items:center;gap:8px;padding:10px 14px 2px}
/* 3: the card and its back */
.rkc-calm-flip{perspective:1400px}
.rkc-calm-card{display:grid;transform-style:preserve-3d;transition:transform .6s cubic-bezier(.3,.9,.3,1)}
.rkc-calm-card.is-turned{transform:rotateY(180deg)}
.rkc-calm-face{grid-area:1/1;min-width:0;-webkit-backface-visibility:hidden;backface-visibility:hidden;max-height:46vh;overflow-y:auto;scrollbar-width:none}
.rkc-calm-face.is-back{transform:rotateY(180deg)}
.rkc-calm-rounds{display:flex;justify-content:center;gap:18px;padding-top:4px}
.rkc-calm-round{display:flex;flex-direction:column;align-items:center;gap:7px;border:0;background:transparent;padding:0;cursor:pointer;-webkit-tap-highlight-color:transparent}
.rkc-calm-round>span{display:flex;align-items:center;justify-content:center;width:60px;height:60px;border-radius:30px;background:var(--calm-surface);border:1px solid var(--calm-surface-line);
  -webkit-backdrop-filter:blur(24px) saturate(1.8);backdrop-filter:blur(24px) saturate(1.8);box-shadow:inset 0 1px 0 rgba(255,255,255,.2),0 12px 24px -10px rgba(0,0,0,.7);transition:transform .15s var(--calm-ease)}
.rkc-calm-round:hover>span,.rkc-calm-round:focus-visible>span{transform:scale(1.08);outline:none}
.rkc-calm-round:active>span{transform:scale(.92)}
/* 4: the drawer */
.rkc-calm-sheet{position:fixed;left:0;right:0;bottom:0;box-sizing:border-box;max-height:76%;overflow-y:auto;scrollbar-width:none;display:flex;flex-direction:column;gap:12px;padding:10px 14px calc(92px + env(safe-area-inset-bottom,0px));
  border-radius:26px 26px 0 0;border-bottom:0;animation:rkc-calm-rise .32s var(--calm-ease) both}
/* the drawer and the message over it stand on the conversation itself, only dimmed: a solid layer under their glass,
   or its words show through theirs */
html.rkc-calm-4 .rkc-calm-sheet{background:linear-gradient(var(--calm-surface),var(--calm-surface)),rgb(20,20,24)}
html.rkc-calm-4 .rkc-calm-bubble.is-clone{background:linear-gradient(var(--calm-theirs),var(--calm-theirs)),rgb(12,12,15)}
html.rkc-calm-4 .rkc-calm-bubble.is-clone.is-mine{background:linear-gradient(var(--calm-mine),var(--calm-mine)),rgb(12,12,15)}
.rkc-calm-handle{align-self:center;width:38px;height:5px;border-radius:3px;background:rgba(255,255,255,.34);flex:none}
.rkc-calm-tiles{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.rkc-calm-tile{display:flex;align-items:center;gap:10px;height:62px;padding:0 12px;white-space:nowrap;border-radius:16px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.1);cursor:pointer;-webkit-tap-highlight-color:transparent;transition:transform .15s var(--calm-ease),background .15s}
.rkc-calm-tile:hover,.rkc-calm-tile:focus-visible{background:rgba(255,255,255,.18);outline:none}
.rkc-calm-tile:active{transform:scale(.96)}
.rkc-calm-ring{outline:2px solid rgb(var(--pk-primary));outline-offset:3px}
@media (min-width:900px){
  .rkc-calm-sheet{left:auto;top:0;width:380px;max-height:none;border-radius:26px 0 0 26px;border-bottom:1px solid var(--calm-surface-line);border-right:0;padding:22px 18px 22px;animation-name:rkc-calm-slide}
  .rkc-calm-handle{display:none}
}

/* what the agent did on the way: set apart from its answer, as code is from prose */
.rkc-calm-process{box-sizing:border-box;border-radius:14px;padding:10px 12px 12px;background:rgba(0,0,0,.5);border:1px solid rgba(255,255,255,.12);border-left:3px solid rgb(var(--pk-primary)/.7);
  font-family:${MONO};font-size:13px;line-height:1.5;color:rgba(214,226,208,.92);display:flex;flex-direction:column;gap:5px;animation:rkc-calm-drop .28s var(--calm-ease) both}
.rkc-calm-process-head{font-size:11.5px;letter-spacing:.08em;text-transform:uppercase;color:rgb(var(--pk-primary));padding-bottom:3px}
.rkc-calm-step{display:flex;gap:9px;align-items:baseline;min-width:0}
.rkc-calm-step>.t{flex:none;width:44px;text-align:right;color:rgba(255,255,255,.4);font-variant-numeric:tabular-nums}
.rkc-calm-step>.k{flex:none;color:rgb(var(--pk-primary))}
.rkc-calm-step>.w{min-width:0;overflow-wrap:anywhere;color:rgba(255,255,255,.8)}
.rkc-calm-step.is-ask>.k{color:#f2c96b}
.rkc-calm-process.is-timeline{border-left-width:1px;background:rgba(0,0,0,.34)}
.rkc-calm-process.is-timeline .rkc-calm-step{padding:3px 0;border-top:1px solid rgba(255,255,255,.07)}

/* the one line on the field: who is at work, and on what */
.rkc-calm-line{box-sizing:border-box;display:flex;align-items:center;gap:8px;min-height:34px;max-width:100%;align-self:flex-start;cursor:pointer;border:0;text-align:left;-webkit-tap-highlight-color:transparent;
  margin:0 0 -4px 24px;padding:5px 14px 5px 7px;border-radius:14px 14px 0 0;background:var(--calm-field);box-shadow:inset 0 0 0 1px var(--calm-field-line),inset 0 1px 0 rgba(255,255,255,.18);
  -webkit-backdrop-filter:blur(20px) saturate(1.6);backdrop-filter:blur(20px) saturate(1.6);clip-path:inset(-20px -20px 1px -20px);animation:rkc-calm-up .3s var(--calm-ease) both}
.rkc-calm-line.is-wide{align-self:stretch;margin:0 10px -4px}
.rkc-calm-line.is-still{cursor:pointer}
.rkc-calm-breathe{animation:rkc-calm-breathe 2.8s ease-in-out infinite}
.rkc-calm-phrase{display:inline-block;animation:rkc-calm-word .34s var(--calm-ease) both}
html.rkc-calm-2 .rkc-calm-line{background:transparent;box-shadow:none;-webkit-backdrop-filter:none;backdrop-filter:none;clip-path:none;margin:0 0 0 6px;padding-left:4px}
html.rkc-calm-2 .rkc-calm-line.is-wide{margin:0 0 2px;padding:6px 8px 6px 10px;border-radius:16px;background:var(--calm-field);box-shadow:inset 0 0 0 1px var(--calm-field-line)}
html.rkc-calm-2 .rkc-calm-shine{background:linear-gradient(100deg,rgba(255,255,255,.5) 30%,#fff 50%,rgba(255,255,255,.5) 70%);background-size:220% 100%;-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;color:transparent;animation:rkc-calm-shine 2.2s linear infinite}
html.rkc-calm-3 .rkc-calm-line{align-self:center;margin:0 0 -4px}
html.rkc-calm-3 .rkc-calm-line.is-wide{align-self:stretch;margin:0 10px -4px}
html.rkc-calm-4 .rkc-calm-line{border-radius:10px 16px 0 0;min-height:32px}
html.rkc-calm-5 .rkc-calm-line{background:transparent;-webkit-backdrop-filter:none;backdrop-filter:none;box-shadow:inset 0 -1px 0 var(--calm-field-line);border-radius:0;clip-path:none;margin:0 0 2px 10px;padding-left:2px}
html.rkc-calm-5 .rkc-calm-line.is-wide{margin:0 4px 2px}
.rkc-calm-caret{display:inline-block;width:8px;height:17px;margin-left:5px;vertical-align:-2px;background:rgb(var(--pk-primary));animation:rkc-calm-blink 1.1s steps(1) infinite}
.rkc-calm-say{flex:none;height:30px;padding:0 13px;border-radius:15px;border:1px solid rgba(255,255,255,.24);background:rgba(255,255,255,.1);cursor:pointer;-webkit-tap-highlight-color:transparent}
.rkc-calm-say.is-yes{background:rgb(var(--pk-primary));border-color:rgb(var(--pk-primary))}
.rkc-calm-say:active{transform:scale(.94)}
.rkc-calm-say:disabled{opacity:.5}

.rkc-calm-in{animation:rkc-calm-up .32s var(--calm-ease) both}
@keyframes rkc-calm-fade{from{opacity:0}}
@keyframes rkc-calm-pop{from{opacity:0;transform:scale(.9) translateY(-6px)}}
@keyframes rkc-calm-drop{from{opacity:0;transform:translateY(-6px)}}
@keyframes rkc-calm-up{from{opacity:0;transform:translateY(8px)}}
@keyframes rkc-calm-rise{from{transform:translateY(100%)}}
@keyframes rkc-calm-slide{from{transform:translateX(100%)}}
@keyframes rkc-calm-word{from{opacity:0;transform:translateY(5px)}}
@keyframes rkc-calm-breathe{0%,100%{opacity:.5}50%{opacity:1}}
@keyframes rkc-calm-shine{from{background-position:120% 0}to{background-position:-100% 0}}
@keyframes rkc-calm-blink{50%{opacity:0}}
@media (prefers-reduced-motion:reduce){
  .rkc-calm-breathe,.rkc-calm-shine,.rkc-calm-caret{animation:none!important}
  .rkc-calm-card{transition:none}
  .rkc-calm-focus,.rkc-calm-sheet,.rkc-calm-pop,.rkc-calm-process,.rkc-calm-line,.rkc-calm-phrase,.rkc-calm-inline-panel,.rkc-calm-in{animation:none!important}
}
`;

/**
 * The looks of option `option` on this page, for as long as the proposal shows it (0: not open). The theme's colours
 * and its font are put on the page itself too: a held message is drawn in a pop-up, outside the element PearKit
 * themes.
 */
export function useCalm(option: number) {
  const theme = useTheme();
  useEffect(() => {
    if (!option || typeof document === 'undefined') return;
    let tag = document.getElementById('rkc-calm-css') as HTMLStyleElement | null;
    if (!tag) {
      tag = document.createElement('style');
      tag.id = 'rkc-calm-css';
      document.head.appendChild(tag);
    }
    const vars = Object.entries(themeToCssVariables(theme)).map(([k, v]) => `${k}:${v}`).join(';');
    tag.textContent = `html.rkc-calm{${vars};--calm-font:${theme.fonts.web}}${CSS}`;
    const root = document.documentElement;
    const names = ['rkc-calm', `rkc-calm-${option}`, ...(isTouch() ? ['rkc-calm-touch'] : [])];
    root.classList.add(...names);
    return () => root.classList.remove(...names);
  }, [option, theme]);
}
