/**
 * A file handed to the device's own share list: another app, the phone's Files, Photos, AirDrop.
 *
 * Guy, memo 2027-01-01T21-04-00: "it should have a save or like send option, which opens up the iOS list to be able
 * to use it in another app or send it to files or save it to photos ... because right now these files, they're kind
 * of not even accessible on my phone basically because I can't take them anywhere else."
 *
 * Two ways there, and nothing is offered where there is neither:
 *  - inside the phone app, the app does it (`rkcMobile.shareFile`, rkeychat--mobile App.js): the page has no share
 *    list of its own there (plain http in a web view). The app answers with an `rkc-share-file` event.
 *  - a page open in a phone's browser (the live dev page, the page reached from outside): the browser's own
 *    `navigator.share`, with the file's bytes.
 * A computer has "Save a copy" instead (FilesView, `canSaveCopy`).
 */
import { isTouch } from './hooks';

export type OutFile = { url: string; name: string; mime?: string };
type Bridge = { shareFile?: (f: { id: string; url: string; name: string }) => boolean };
type Page = { rkcMobile?: Bridge; navigator?: { canShare?: (d: { files: File[] }) => boolean; share?: (d: { files: File[] }) => Promise<void> } };

const page = (): Page => (typeof window === 'undefined' ? {} : (window as unknown as Page));

/** The browser's own list takes files (asked with an empty one: the answer is about the kind of thing, not its size). */
function browserTakesFiles(w: Page): boolean {
  try {
    return typeof w.navigator?.share === 'function' && !!w.navigator.canShare?.({ files: [new File([''], 'a.txt', { type: 'text/plain' })] });
  } catch {
    return false;
  }
}

/** Can a file leave the app through the device's own list here? */
export function canSendOut(w: Page = page(), touch: boolean = isTouch()): boolean {
  if (w.rkcMobile) return typeof w.rkcMobile.shareFile === 'function'; // the phone app: only a build that knows how
  return touch && browserTakesFiles(w);
}

/** The press is asked for again: the browser gave the list only to a press, and the file was not ready within it. */
export const PRESS_AGAIN = 'press-again';

// a file fetched for the browser's list, kept for the second press (one at a time: they can be large)
let ready: { url: string; file: File } | null = null;
let asked = 0;
const APP_WAIT_MS = 60_000;

/**
 * Open the device's list with this file. Resolves when the list was shown (or closed without a choice); throws with
 * the reason in words, or `PRESS_AGAIN`.
 */
export async function sendOut(f: OutFile, w: Page = page()): Promise<void> {
  const bridge = w.rkcMobile?.shareFile;
  if (bridge) {
    const id = `out-${Date.now()}-${++asked}`;
    const url = new URL(f.url, window.location.href).href;
    await new Promise<void>((resolve, reject) => {
      const done = (err?: string) => {
        clearTimeout(timer);
        window.removeEventListener('rkc-share-file', on);
        if (err) reject(new Error(err));
        else resolve();
      };
      const on = (e: Event) => {
        const d = (e as CustomEvent<{ id?: string; error?: string }>).detail;
        if (d?.id === id) done(d.error);
      };
      // the list can stay open as long as the person likes: no answer is not a failure
      const timer = setTimeout(() => done(), APP_WAIT_MS);
      window.addEventListener('rkc-share-file', on);
      bridge({ id, url, name: f.name });
    });
    return;
  }
  if (!w.navigator?.share) throw new Error('This device has no list of apps to send a file to.');
  let file = ready?.url === f.url ? ready.file : null;
  if (!file) {
    const res = await fetch(f.url);
    if (!res.ok) throw new Error(`The file could not be read (${res.status}).`);
    file = new File([await res.blob()], f.name, { type: f.mime || res.headers.get('content-type') || 'application/octet-stream' });
  }
  try {
    await w.navigator.share({ files: [file] });
    ready = null;
  } catch (e) {
    const name = (e as Error)?.name;
    if (name === 'AbortError') return void (ready = null); // the list was closed: nothing went wrong
    if (name === 'NotAllowedError') {
      ready = { url: f.url, file };
      throw new Error(PRESS_AGAIN);
    }
    throw new Error((e as Error)?.message || 'The file could not be sent.');
  }
}
