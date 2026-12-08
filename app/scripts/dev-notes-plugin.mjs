// Debug notes from the live dev page (`npm run dev:phone`), written on this Mac as they are taken.
//
// Guy, 2026-12-07: "add a mic or some way for me to communicate and do the equivalent of a debug note to the desktop
// MacBook so that my movements, taps, and comments are received immediately". The dev page runs on the fake daemon,
// so its notes cannot go through the real one; this Vite middleware takes them instead. PearKit's debug notes stream
// while they record (its NoteSink: the voice about once a second, the steps every few seconds), and each piece lands
// here at once:
//
//   ~/.anjou/dev-notes/rkeychat/<id>/note.json     what the note is (written at the start, completed at the stop)
//                                   /note.webm     the voice, growing as it records (.m4a on iOS)
//                                   /trace.jsonl   every step so far: taps, typing, pages, with their times
//
// the same three files a phone note has, so the rKeyChat debug-notes watcher (Pear Watchers) transcribes the note and
// wakes the agent once that folder is in its list. Every new step is also printed in this terminal as it arrives.
// Only on the dev server: nothing here is in the app's build.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DEV_NOTES = path.join(os.homedir(), '.anjou', 'dev-notes', 'rkeychat');
const ID = /^[0-9A-Za-z_.-]{1,64}$/;
const extOf = (type) => (/mp4|m4a|aac/.test(type ?? '') ? 'm4a' : /ogg/.test(type ?? '') ? 'ogg' : 'webm');

function readBody(req, limit = 64 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const parts = [];
    let n = 0;
    req.on('data', (c) => {
      n += c.length;
      if (n > limit) reject(new Error('too large'));
      else parts.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(parts)));
    req.on('error', reject);
  });
}

const stepLine = (s) => {
  const t = typeof s?.t === 'number' ? `${s.t.toFixed(1)}s` : '';
  return `${t.padStart(7)}  ${s?.kind ?? 'step'}  ${String(s?.text ?? '').slice(0, 120)}`;
};

export function devNotes({ dir = DEV_NOTES, print = (l) => console.log(l) } = {}) {
  // per note: its folder, the recording's file name, how many steps were printed already
  const live = new Map();
  const noteDir = (id) => {
    if (!ID.test(String(id ?? ''))) throw new Error('bad note id');
    const d = path.join(dir, id);
    fs.mkdirSync(d, { recursive: true });
    return d;
  };
  const writeMeta = (id, meta) => fs.writeFileSync(path.join(noteDir(id), 'note.json'), JSON.stringify(meta, null, 2));
  const writeSteps = (id, steps) => {
    fs.writeFileSync(path.join(noteDir(id), 'trace.jsonl'), steps.map((s) => JSON.stringify(s)).join('\n') + (steps.length ? '\n' : ''));
    const n = live.get(id)?.printed ?? 0;
    for (const s of steps.slice(n)) print(`[dev note ${id}] ${stepLine(s)}`);
    if (live.has(id)) live.get(id).printed = steps.length;
  };

  const routes = {
    async begin(req) {
      const { id, type, meta } = JSON.parse(String(await readBody(req)) || '{}');
      const d = noteDir(id);
      const audio = type ? `note.${extOf(type)}` : null;
      if (audio) fs.writeFileSync(path.join(d, audio), Buffer.alloc(0));
      live.set(id, { audio, printed: 0 });
      writeMeta(id, { ...meta, id, app: 'rkeychat', from: 'dev page', recording: true, audio, trace: 'trace.jsonl' });
      print(`[dev note ${id}] started${audio ? ', with the voice' : ''} → ${d}`);
      return { ok: true, dir: d };
    },
    async chunk(req, url) {
      const id = url.searchParams.get('id');
      const audio = live.get(id)?.audio ?? `note.${extOf(url.searchParams.get('type'))}`;
      fs.appendFileSync(path.join(noteDir(id), audio), await readBody(req));
      return { ok: true };
    },
    async steps(req, url) {
      const id = url.searchParams.get('id');
      const { steps } = JSON.parse(String(await readBody(req)) || '{}');
      writeSteps(id, Array.isArray(steps) ? steps : []);
      return { ok: true };
    },
    // the whole recording at the stop, when the pieces did not all arrive (or there was no sink)
    async audio(req, url) {
      const id = url.searchParams.get('id');
      const audio = `note.${extOf(url.searchParams.get('type'))}`;
      fs.writeFileSync(path.join(noteDir(id), audio), await readBody(req));
      live.set(id, { ...(live.get(id) ?? { printed: 0 }), audio });
      return { ok: true, file: audio };
    },
    async save(req) {
      const n = JSON.parse(String(await readBody(req)) || '{}');
      const d = noteDir(n.id);
      const steps = Array.isArray(n.trace) ? n.trace : [];
      writeSteps(n.id, steps);
      let audio = live.get(n.id)?.audio ?? (fs.readdirSync(d).find((f) => /^note\.(webm|m4a|ogg)$/.test(f)) || null);
      // Safari often names no type when it starts, so the file was opened as .webm; its bytes say MP4 ("ftyp")
      if (audio === 'note.webm') {
        const head = Buffer.alloc(8);
        const fd = fs.openSync(path.join(d, audio), 'r');
        fs.readSync(fd, head, 0, 8, 0);
        fs.closeSync(fd);
        if (head.toString('latin1', 4, 8) === 'ftyp') {
          fs.renameSync(path.join(d, audio), path.join(d, 'note.m4a'));
          audio = 'note.m4a';
        }
      }
      const meta = { ...(n.meta ?? {}), id: n.id, app: 'rkeychat', from: 'dev page', steps: steps.length, audio, trace: 'trace.jsonl' };
      writeMeta(n.id, meta);
      live.delete(n.id);
      print(`[dev note ${n.id}] saved: ${steps.length} steps${audio ? `, voice ${(fs.statSync(path.join(d, audio)).size / 1024).toFixed(0)} KB` : ''} → ${d}`);
      return { id: n.id, dir: d, recorded: !!audio, shared: false, mac: true };
    },
  };

  return {
    name: 'rkeychat-dev-notes',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://x');
        const m = /^\/__dev-notes\/(\w+)$/.exec(url.pathname);
        if (!m || req.method !== 'POST' || !routes[m[1]]) return next();
        try {
          const out = await routes[m[1]](req, url);
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify(out));
        } catch (e) {
          res.statusCode = 400;
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify({ error: e.message }));
        }
      });
    },
  };
}
