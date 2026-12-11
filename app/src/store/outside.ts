/**
 * Open a web address outside the app, in the system's browser (Guy, 2026-12-11: "if there's a link ... I want to be
 * able to click on it, tap on it, and open it in a browser").
 *
 * - The phone app: its web view lets nothing replace the chat page, so the page asks the app
 *   (`window.rkcMobile.open`, mobile/App.js) and the app hands the address to the phone.
 * - The desktop window: `window.open` is caught by the window and given to the system's browser (electron/main.js).
 * - A browser (the dev page, the daemon's page in a tab): a new tab.
 *
 * Only http and https: a link in a message is somebody else's words, and nothing else is opened from them.
 */
export function openOutside(url: string): boolean {
  if (typeof window === 'undefined' || !/^https?:\/\/\S+$/i.test(url)) return false;
  if (window.rkcMobile?.open) return window.rkcMobile.open(url);
  window.open(url, '_blank', 'noopener');
  return true;
}
