import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
// @ts-expect-error pearkit/vite is plain CommonJS without a declaration file
import { pearkit } from 'pearkit/vite';
// @ts-expect-error a plain .mjs of this repo's scripts, without a declaration file
import { pearkitProblem } from '../scripts/pearkit-beside.mjs';
import basicSsl from '@vitejs/plugin-basic-ssl';
// @ts-expect-error a plain .mjs plugin beside the scripts
import { devNotes } from './scripts/dev-notes-plugin.mjs';

// `npm run dev:phone` (Guy, 2026-12-07): the interface live on the network for a phone to open full screen, on the
// fake daemon, every saved file showing at once. HTTPS (self-signed) because a phone gives a page its microphone
// only on a secure page; debug notes from it stream to this Mac (scripts/dev-notes-plugin.mjs).
const DEV_PHONE = process.env.DEV_PHONE === '1';

// The daemon serves app/dist at /app/; in development Vite proxies the API to it.
const DAEMON = 'http://127.0.0.1:4455';
const here = path.dirname(fileURLToPath(import.meta.url));
// PearKit is a file: dependency on a worktree that is being extended as we go, so the app reads
// its sources directly (new components appear without rebuilding lib/).
/**
 * PearKit's AgentMark, replaced by rKeyChat's staged one (app/src/pending-pearkit/AgentMark.tsx: the filled robot,
 * Guy 2026-12-08) wherever PearKit itself imports it, so an agent looks the same on every page. Goes when rKeyChat
 * moves to PearKit develop, where the change is made in AgentMark itself.
 */
const STAGED_AGENT_MARK = path.resolve(here, 'src/pending-pearkit/AgentMark.tsx');
const STAGED_ICON = path.resolve(here, 'src/pending-pearkit/Icon.tsx');
// the message row with the emoji-plus and the pill of emoji (app/src/pending-pearkit/MessageRow.tsx, Guy 2026-12-09)
const STAGED_MESSAGE_ROW = path.resolve(here, 'src/pending-pearkit/MessageRow.tsx');
// the Dialog that sits inside the screen (under the phone's top zone, above the keyboard, title and buttons pinned):
// in place of PearKit's own, so every dialog in the app and in PearKit follows the same rule
const STAGED_DIALOG = path.resolve(here, 'src/pending-pearkit/Dialog.tsx');
function stagedAgentMark() {
  return {
    name: 'rkeychat-staged-pearkit-pieces',
    enforce: 'pre' as const,
    resolveId(source: string, importer?: string) {
      if (!importer || !importer.includes('pearkit--projects-shell/src/')) return null;
      if (/(^\.\/|\/Chat\/)AgentMark$/.test(source)) return STAGED_AGENT_MARK;
      if (/(^\.\/|\/Chat\/)MessageRow$/.test(source)) return STAGED_MESSAGE_ROW;
      if (/(^\.\/|\/)Dialog\/Dialog$/.test(source)) return STAGED_DIALOG;
      // every icon PearKit draws, bold and filled (app/src/pending-pearkit/Icon.tsx, Guy 2026-12-08)
      if ((importer.includes('/src/icons/') && source === './Icon') || /\/icons\/Icon$/.test(source)) return STAGED_ICON;
      return null;
    },
  };
}
const PEARKIT_SRC = path.resolve(here, '../../pearkit--projects-shell/src/index.ts');

// The PearKit beside this repo has to be the one the shell is built on: said here in one sentence, with the commands
// that mend it, before the bundler fails on five files it cannot load (scripts/pearkit-beside.mjs).
const PEARKIT_WRONG: string | null = pearkitProblem(path.resolve(here, '../../pearkit--projects-shell'));
if (PEARKIT_WRONG) throw new Error(`\n\n${PEARKIT_WRONG}\n`);

export default defineConfig({
  base: '/app/',
  plugins: [stagedAgentMark(), pearkit(), ...(DEV_PHONE ? [basicSsl({ name: 'rkeychat-dev' }), devNotes()] : [])],
  resolve: {
    alias: [
      { find: /^pearkit$/, replacement: PEARKIT_SRC },
      // the pure rules of a few PearKit pieces, importable without the components (unit tests run in Node)
      { find: /^pearkit\/sync$/, replacement: path.resolve(here, '../../pearkit--projects-shell/src/components/SyncBubble/syncState.ts') },
      { find: /^pearkit\/asks$/, replacement: path.resolve(here, '../../pearkit--projects-shell/src/components/Chat/askLogic.ts') },
      { find: /^pearkit\/files$/, replacement: path.resolve(here, '../../pearkit--projects-shell/src/components/FileViews/fileViewLogic.ts') },
      { find: /^pearkit\/share-state$/, replacement: path.resolve(here, '../../pearkit--projects-shell/src/components/ShareState/shareState.ts') },
    ],
    // pearkit lives behind a symlink with its own node_modules: one React, one RNW, one NativeWind.
    dedupe: ['react', 'react-dom', 'react-native', 'react-native-web', 'nativewind', 'react-native-css-interop', 'react-native-svg'],
  },
  build: { outDir: 'dist', emptyOutDir: true },
  server: {
    port: DEV_PHONE ? 5181 : 5180,
    strictPort: true,
    ...(DEV_PHONE ? { host: '0.0.0.0', allowedHosts: ['.ts.net'] } : {}),
    proxy: {
      '/api': {
        target: DAEMON,
        changeOrigin: true,
        ws: false,
        // SSE: keep the stream flowing; no buffering, no timeouts.
        proxyTimeout: 0,
        timeout: 0,
        configure(proxy) {
          proxy.on('proxyRes', (proxyRes) => {
            if (String(proxyRes.headers['content-type'] ?? '').includes('text/event-stream')) {
              proxyRes.headers['cache-control'] = 'no-cache';
              proxyRes.headers['x-accel-buffering'] = 'no';
            }
          });
        },
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
