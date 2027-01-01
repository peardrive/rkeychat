import { createRoot } from 'react-dom/client';
import '@fontsource/plus-jakarta-sans/400.css';
import '@fontsource/plus-jakarta-sans/500.css';
import '@fontsource/plus-jakarta-sans/600.css';
import '@fontsource/plus-jakarta-sans/700.css';
import 'pearkit/global.css';
import { MOCK, setApi } from './api';
import { setEventSourceFactory } from './events';
import { App } from './App';
import { setClipboardWriter } from 'pearkit';

/**
 * iOS scrolls the page to a focused field and shrinks the visual viewport under the keyboard. Size the root to
 * the visual viewport and keep the page at scroll 0, so the top bar stays where it is while typing.
 */
function followVisualViewport() {
  const vv = window.visualViewport;
  const root = document.getElementById('root');
  if (!vv || !root) return;
  const apply = () => {
    root.style.height = `${Math.round(vv.height)}px`;
    // Some phone browsers leave the visible part shifted down the page after a keyboard goes, and the scroll back to
    // 0 below does not take: the page's own top bar is then above the glass (heard 2026-12-11: "it's really hard to
    // hit the back button or the settings button up in the top right"). So the page starts where the visible part
    // starts. 0 everywhere else. (Top, not a transform: a transform would capture every fixed layer inside.)
    const off = Math.max(0, Math.round(vv.offsetTop));
    root.style.position = off ? 'relative' : '';
    root.style.top = off ? `${off}px` : '';
    if (window.scrollY || document.documentElement.scrollTop || document.body.scrollTop) window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  };
  vv.addEventListener('resize', apply);
  vv.addEventListener('scroll', apply);
  window.addEventListener('scroll', () => window.scrollTo(0, 0), { passive: true });
  apply();
}

// Inside the phone app the page has no browser clipboard (plain http in a WebView): the app bridges it.
declare global { interface Window { rkcMobile?: { copy: (t: string) => boolean; share?: (t: string) => boolean; open?: (url: string) => boolean; shareFile?: (f: { id: string; url: string; name: string }) => boolean } } }
function useAppClipboard() {
  if (window.rkcMobile?.copy) setClipboardWriter((text) => window.rkcMobile!.copy(text));
}

async function boot() {
  followVisualViewport();
  useAppClipboard();
  if (MOCK) {
    const { mockApi, mockEventSource } = await import('./mock');
    setApi(mockApi);
    setEventSourceFactory(mockEventSource);
    document.title = 'rKeyChat (mock)';
  }
  createRoot(document.getElementById('root')!).render(<App />);
}

void boot();
