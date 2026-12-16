/**
 * Liquid glass, as tried on the live dev page (Guy, 2026-12-16: "It feels like the extension of what we wanted to get
 * with our emboss gradients, with the shadows and the depth and the subtle highlights ... We don't want to have it
 * overdone, but it's worth it to just give it a go"). The standing reference is liquidglass.onemorethink.dev
 * (github.com/bilalgursen/liquid-glass, MIT; ~/rKeyChat/library/sources/2026-12-15-liquid-glass-design-reference.md).
 *
 * That library draws its glass with a WebGL2 shader on a canvas behind each element. Here it is CSS only, the way it
 * would also run in the phone app's web view: the page behind blurred and saturated, a thin tint, a rim lit from the
 * upper left, a soft shadow under it. Its motion is taken as it is: the swap in (opacity, a 3px blur, 4px up) on
 * cubic-bezier(.2,.8,.2,1), the "quick" tempo (open 250 ms, close 200 ms), a press that swells the glass (×1.08).
 * The press itself is answered by GlassPress.tsx; the buttons' looks (the proposal `buttons`) are BUTTON_SKINS here.
 *
 * Staged until built: the glass proposals (proposals/registry.ts, useGlassOn) switch it on; nothing else reads it.
 */
import { useEffect } from 'react';

/** The swap in, and the library's ease. */
export const GLASS_EASE = 'cubic-bezier(.2,.8,.2,1)';
/** A spring that goes a little past and comes back: the gel of a droplet leaving or the lens arriving. */
export const GLASS_GEL = 'cubic-bezier(.34,1.32,.5,1)';

/** PearKit's small icon buttons (IconButton, ghost and subtle) and its plain Buttons, by the classes they carry. */
const ICON_BTN = '[role="button"][class~="justify-center"]:is([class~="rounded-md"],[class~="rounded-control"]):is([class~="bg-overlay/5"],[class~="bg-transparent"])';
const BTN = '[role="button"][class~="overflow-hidden"][class~="flex-row"]:is([class~="bg-overlay/[0.06]"],[class~="bg-overlay/5"])';
const RIM = 'inset 1px 1.2px .5px rgba(255,255,255,.24), inset -.5px -1px 1px rgba(0,0,0,.4)';
const BLUR = '-webkit-backdrop-filter:blur(18px) saturate(1.8);backdrop-filter:blur(18px) saturate(1.8)';
const PRIMARY = (a: number) => `rgb(var(--pk-primary) / ${a})`;
/**
 * The five looks of the proposal `buttons`, each under `html.rkc-btn-<n>`: PearKit's buttons by their classes, and the
 * glass composer's own (`.rkc-gbtn`, `.rkc-send`, `.rkc-send[data-ready]` once there is something to send).
 */
const BUTTON_SKINS = `
html.rkc-btn-1 ${ICON_BTN}{background:rgba(40,43,37,.62)!important;${BLUR};border-radius:999px!important;box-shadow:${RIM},0 6px 14px -4px rgba(0,0,0,.5)}
html.rkc-btn-1 ${BTN}{background:rgba(40,43,37,.62)!important;${BLUR};border-radius:999px!important;border-color:transparent!important;box-shadow:${RIM},0 6px 14px -4px rgba(0,0,0,.5)}
html.rkc-btn-1 .rkc-send{background:${PRIMARY(0.42)};${BLUR};box-shadow:${RIM},0 6px 16px -4px rgba(0,0,0,.5)}
html.rkc-btn-1 .rkc-send[data-ready]{background:${PRIMARY(0.78)}}

html.rkc-btn-2 :is(${ICON_BTN}, .rkc-gbtn){background:transparent!important;border-radius:999px!important;transition:background .2s ${GLASS_EASE},box-shadow .2s ${GLASS_EASE}}
html.rkc-btn-2 :is(${ICON_BTN}, .rkc-gbtn):active{background:rgba(255,255,255,.1)!important;box-shadow:${RIM}}
html.rkc-btn-2 ${BTN}{border-radius:999px!important}
html.rkc-btn-2 .rkc-send{background:${PRIMARY(0.35)}}
html.rkc-btn-2 .rkc-send[data-ready]{background:${PRIMARY(1)}}

html.rkc-btn-3 :is(${ICON_BTN}, .rkc-gbtn), html.rkc-btn-3 ${BTN}{background:radial-gradient(circle at 35% 28%,rgba(255,255,255,.16),rgba(255,255,255,.04) 58%,rgba(0,0,0,.12))!important;border-radius:999px!important;border-color:transparent!important;
  box-shadow:inset 0 1.5px 1px rgba(255,255,255,.2),inset 0 -2px 3px rgba(0,0,0,.35),0 7px 14px -3px rgba(0,0,0,.6),0 2px 3px rgba(0,0,0,.35)}
html.rkc-btn-3 .rkc-send{background:radial-gradient(circle at 35% 28%,${PRIMARY(0.75)},${PRIMARY(0.35)} 70%);box-shadow:inset 0 1.5px 1px rgba(255,255,255,.3),inset 0 -2px 3px rgba(0,0,0,.3),0 7px 14px -3px rgba(0,0,0,.6)}
html.rkc-btn-3 .rkc-send[data-ready]{background:radial-gradient(circle at 35% 28%,${PRIMARY(1)},${PRIMARY(0.7)} 70%)}

html.rkc-btn-4 :is(${ICON_BTN}, .rkc-gbtn), html.rkc-btn-4 ${BTN}{background:linear-gradient(180deg,#3b3e36,#2b2e27)!important;border-radius:12px!important;border-color:transparent!important;
  box-shadow:inset 0 1px 0 rgba(255,255,255,.13),0 3px 0 #161814,0 5px 10px rgba(0,0,0,.45);transition:transform .08s,box-shadow .08s}
html.rkc-btn-4 :is(${ICON_BTN}, .rkc-gbtn, ${BTN}):active{transform:translateY(2px);box-shadow:inset 0 1px 0 rgba(255,255,255,.1),0 1px 0 #161814,0 2px 4px rgba(0,0,0,.4)}
html.rkc-btn-4 .rkc-send{border-radius:12px;background:linear-gradient(180deg,${PRIMARY(0.55)},${PRIMARY(0.35)});box-shadow:inset 0 1px 0 rgba(255,255,255,.25),0 3px 0 rgba(0,0,0,.55),0 5px 10px rgba(0,0,0,.45);transition:transform .08s,box-shadow .08s}
html.rkc-btn-4 .rkc-send[data-ready]{background:linear-gradient(180deg,${PRIMARY(1)},${PRIMARY(0.8)})}
html.rkc-btn-4 .rkc-send:active{transform:translateY(2px);box-shadow:inset 0 1px 0 rgba(255,255,255,.2),0 1px 0 rgba(0,0,0,.55)}

html.rkc-btn-5 :is(${ICON_BTN}, .rkc-gbtn), html.rkc-btn-5 ${BTN}{background:rgba(40,43,37,.45)!important;${BLUR};border-radius:999px!important;border-color:transparent!important;box-shadow:inset .5px .8px .5px rgba(255,255,255,.16)}
html.rkc-btn-5 .rkc-send{background:rgba(40,43,37,.45);${BLUR};box-shadow:inset .5px .8px .5px rgba(255,255,255,.16);transition:background .35s ${GLASS_EASE},box-shadow .35s ${GLASS_EASE}}
html.rkc-btn-5 .rkc-send[data-ready]{background:radial-gradient(circle at 50% 55%,${PRIMARY(0.95)},${PRIMARY(0.45)} 75%);box-shadow:inset .5px .8px .5px rgba(255,255,255,.3),0 0 18px ${PRIMARY(0.45)},0 0 4px ${PRIMARY(0.6)}}
`;

const CSS = `
/* the composer's dark glass (Guy, 2026-12-16: "the text input field should be darker and the mic button should also be
   darker ... it should look like it's glassy while being black"): the field and the mic */
.rkc-glass-dark{position:relative;isolation:isolate;background-color:rgba(9,10,9,.8)!important;
  -webkit-backdrop-filter:blur(20px) saturate(1.5);backdrop-filter:blur(20px) saturate(1.5);
  box-shadow:inset .5px 1px .5px rgba(255,255,255,.15),inset -.5px -1px 1px rgba(0,0,0,.55),0 8px 22px -6px rgba(0,0,0,.65),0 1px 3px rgba(0,0,0,.4)}
/* PearKit's Composer as Guy asked (2026-12-16): the field, the mic and Send one height (44), the field dark glass, the
   add button bare inside it, Send round. Until PearKit's Composer takes a size and a field class. */
.rkc-composer [class~="bg-inset"]{min-height:44px!important;padding-top:10px!important;padding-bottom:10px!important;border-radius:22px!important;
  background-color:rgba(9,10,9,.8)!important;-webkit-backdrop-filter:blur(20px) saturate(1.5);backdrop-filter:blur(20px) saturate(1.5);
  box-shadow:inset .5px 1px .5px rgba(255,255,255,.15),inset -.5px -1px 1px rgba(0,0,0,.55),0 8px 22px -6px rgba(0,0,0,.65),0 1px 3px rgba(0,0,0,.4)}
.rkc-composer :is([aria-label="Send"],[aria-label="Sending"],[aria-label="Stop"]){width:44px!important;height:44px!important;border-radius:999px!important}
/* the add button inside the field is bare: no backdrop, no round of its own (AddMenu/USING.md) */
html .rkc-composer [class~="bg-inset"] ${ICON_BTN}, html .rkc-glass-dark ${ICON_BTN}{background:transparent!important;box-shadow:none!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important}
@keyframes rkc-glass-in{from{opacity:0;filter:blur(3px);transform:translateY(4px) scale(.98)}}
.rkc-glass-surface{position:relative;isolation:isolate}
.rkc-glass-surface::before{content:'';position:absolute;inset:0;border-radius:inherit;z-index:-1;
  background:rgba(34,37,31,.5);-webkit-backdrop-filter:blur(22px) saturate(1.8);backdrop-filter:blur(22px) saturate(1.8)}
.rkc-glass-surface::after{content:'';position:absolute;inset:0;border-radius:inherit;pointer-events:none;
  background:linear-gradient(165deg,rgba(255,255,255,.13),rgba(255,255,255,.02) 38%,rgba(255,255,255,0) 60%,rgba(255,255,255,.04));
  box-shadow:inset 1px 1.2px .5px rgba(255,255,255,.24),inset -.5px -1px 1px rgba(0,0,0,.4),0 14px 32px -6px rgba(0,0,0,.55),0 2px 6px rgba(0,0,0,.3)}
/* PearKit's menus and dialogs, while the proposal is open: the same glass, and the quick swap in */
html.rkc-glass .absolute.rounded-lg.border.bg-pane{background-color:rgba(34,37,31,.55)!important;
  -webkit-backdrop-filter:blur(26px) saturate(1.8);backdrop-filter:blur(26px) saturate(1.8);border-color:rgba(255,255,255,.08)!important;
  border-radius:20px!important;box-shadow:inset 1px 1.2px .5px rgba(255,255,255,.22),inset -.5px -1px 1px rgba(0,0,0,.4),0 22px 48px -10px rgba(0,0,0,.7)!important;
  animation:rkc-glass-in .25s ${GLASS_EASE} both}
html.rkc-glass .max-h-full.w-full.overflow-hidden.rounded-xl.border.bg-pane{background-color:rgba(34,37,31,.62)!important;
  -webkit-backdrop-filter:blur(30px) saturate(1.8);backdrop-filter:blur(30px) saturate(1.8);border-color:rgba(255,255,255,.08)!important;
  border-radius:28px!important;box-shadow:inset 1px 1.2px .5px rgba(255,255,255,.22),inset -.5px -1px 1px rgba(0,0,0,.4),0 28px 60px -12px rgba(0,0,0,.75)!important;
  animation:rkc-glass-in .25s ${GLASS_EASE} both}
${BUTTON_SKINS}
@media (prefers-reduced-motion:reduce){html.rkc-glass *{animation-duration:.01s!important;transition-duration:.01s!important}}
`;

/** Puts the glass rules on the page while `on`, and the class that lets them reach PearKit's menus and dialogs. */
export function useGlassPage(on: boolean, skin: number | null = null) {
  // the styles are always there (the composer's dark glass is on every page, the computer's too); what is particular
  // to the glass page hangs on html.rkc-glass
  useEffect(() => {
    if (typeof document === 'undefined') return;
    let tag = document.getElementById('rkc-glass-css') as HTMLStyleElement | null;
    if (!tag) {
      tag = document.createElement('style');
      tag.id = 'rkc-glass-css';
      document.head.appendChild(tag);
    }
    tag.textContent = CSS;
  }, []);
  useEffect(() => {
    if (!on || typeof document === 'undefined') return;
    const root = document.documentElement;
    root.classList.add('rkc-glass');
    const skinClass = skin ? `rkc-btn-${skin}` : null;
    if (skinClass) root.classList.add(skinClass);
    return () => {
      root.classList.remove('rkc-glass');
      if (skinClass) root.classList.remove(skinClass);
    };
  }, [on, skin]);
}
