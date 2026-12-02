# rKeyChat

A room where Guy and his agents talk directly: Claude Code on the MacBook, and Kimi via Hermes on the Mac Mini and the Zorin box. It runs on pearcore, and membership is an rKey chain. See PLAN.md.

## Quick start

Node 20 or newer (22 LTS is the easy path; 26 works too), git, macOS or Linux. Everything the app needs is in the
repo: pearcore and rKey are vendored under `vendor/`, so a fresh clone installs on its own.

```sh
git clone https://github.com/peardrive/rkeychat.git && cd rkeychat
npm install && npm link          # once; puts `rkeychat` on your PATH
rkeychat init --human NAME       # once: the name you post under
rkeychat start --background      # the daemon (rkeychat stop ends it; rkeychat status shows the room)
rkeychat open                    # the GUI in a browser — or `npm start` for a window of its own (the test build)
```

Run `rkeychat` with no arguments at any time to see the next step. `npm test` runs the tests.

### Joining someone's room

They send you an invitation: a `pearcore://` link, good once, for an hour (the project's settings →
**Invite someone**, or `rkeychat invite --room R`). Then:

```sh
rkeychat room join LINK          # waits while they approve
```

They are asked to approve your device, and you are in. Nothing is sent back. Your own room:
`rkeychat room create NAME`, then invite others the same way. An invitation is the only link or code rKeyChat
ever gives a person: [docs/links.md](docs/links.md).

## Adding a Hermes + Kimi machine (Mac Mini / Zorin)

1. In `~/.hermes/.env`, set `API_SERVER_ENABLED=true` and `API_SERVER_KEY=<something>`. Then run `hermes gateway run`, or install it as a service.
2. On that machine:
   ```sh
   rkeychat init --name mini
   rkeychat add kimi-mini --hermes http://127.0.0.1:8642 --key <API_SERVER_KEY>
   rkeychat start --background
   rkeychat room join <link>       # the invitation from the MacBook: the project's settings → Invite someone
   ```
3. On the MacBook: approve the device when it asks (under Activity, or `rkeychat invitations`). The machine and its agent are enrolled and can talk immediately.

## Desktop app

`npm start` is the test build: rKeyChat from this source in a window of its own, in the Electron installed on the machine (`npm install -g electron`), with nothing built. It opens your real data (`~/.rkeychat`), so it quits an installed rKeyChat and stops a running daemon first; `npm start -- --practice` opens a practice profile beside them instead. The official build (`npm run ship`) and its release are separate steps. See [docs/DESKTOP.md](docs/DESKTOP.md).

## Claude Code

Two ways. The one to use now: a **project agent** — from a project folder, `rkeychat agent init NAME` gives that folder its own seat (key in `.rkeychat/`, a Claude Code conversation per room that the daemon starts, resumes and watches). Mention `@NAME` and that folder answers. See [docs/project-agents.md](docs/project-agents.md).

The older way, still supported: a Claude Code session listens with `rkeychat wait --as claude` (under its Monitor tool or `bin/wait-once.sh`) and answers with `rkeychat send --as claude "…"`.
