import { defineConfig } from 'vitest/config';
// @ts-expect-error pearkit/vite is plain CommonJS without a declaration file
import { pearkit } from 'pearkit/vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
// @ts-expect-error a plain .mjs plugin beside the scripts
import { devNotes } from './scripts/dev-notes-plugin.mjs';

// `npm run dev:phone` (Guy, 2026-12-07): the interface live on the network for a phone to open full screen, on the
// fake daemon, every saved file showing at once. HTTPS (self-signed) because a phone gives a page its microphone
// only on a secure page; debug notes from it stream to this Mac (scripts/dev-notes-plugin.mjs).
const DEV_PHONE = process.env.DEV_PHONE === '1';

// The daemon serves app/dist at /app/; in development Vite proxies the API to it.
const DAEMON = 'http://127.0.0.1:4455';
// PearKit is the released package (github:peardrive/pearkit#semver:^0.4.0, 2026-12-16): imported by name from
// 'pearkit' and 'pearkit/updates', built (lib/), nothing of it redirected or read from a folder beside the repo.

export default defineConfig({
  base: '/app/',
  plugins: [pearkit(), ...(DEV_PHONE ? [basicSsl({ name: 'rkeychat-dev' }), devNotes()] : [])],
  resolve: {
    // one React, one RNW, one NativeWind, whatever PearKit's own dependencies ask for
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
    // the rules the tests reach (askStatus, fileViewFrom, describeShareState, parseMarkdown…) come from 'pearkit' by
    // name like everything else; in Node its react-native is react-native-web, as in the bundle
    server: { deps: { inline: ['pearkit', 'react-native-svg'] } },
    alias: [
      { find: /^nativewind\/jsx-runtime$/, replacement: 'react/jsx-runtime' },
      { find: /^nativewind\/jsx-dev-runtime$/, replacement: 'react/jsx-dev-runtime' },
      { find: /^nativewind$/, replacement: new URL('./scripts/test-nativewind.ts', import.meta.url).pathname },
      // its ES build, so the .web files are taken (its CommonJS main is the native one)
      { find: /^react-native-svg$/, replacement: new URL('./node_modules/react-native-svg/lib/module/index.js', import.meta.url).pathname },
    ],
  },
});
