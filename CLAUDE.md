# Deskside Office: what Claude needs to know (read before you start)

This file holds everything needed to carry on with the work right away, without the old chats.
Last updated: 24 Dec 2026 (version 0.4.0, added `AGENTS.md` for other AIs, real file sizes, the assistant's ball in the middle of the Dock, Live in the chat merged with Live Preview)
Other AIs (Codex, Gemini, Cursor and so on) start at `AGENTS.md`, a short version of the rules here. When you change a rule in section 2, 5 or 6, change it there too so the two agree.
This file, `AGENTS.md` and `GEMINI.md` are in English. The notes in `docs/` are in Thai. Button and menu names are quoted in Thai, as they appear in the app.

## 1. What this project is

A web app that runs on the user's own computer (Node.js + WebSocket) and turns Claude Code agents into characters in an isometric 2.5D office.
The user has a character of their own (default name "หัวหน้า", the boss) and walks up to teammates to hand out work and talk.
Each teammate runs `claude -p` in the background (or Codex / Gemini CLI / Ollama / a Chat Completions API, chosen per person, see `docs/providers.md`) and edits files in the real project folder on this machine.

**Main user**: a developer on Windows and Chrome who communicates in Thai
- The whole UI is in Thai. Technical terms can stay in English.
- Answer the user in Thai, short and friendly.
- Always report what really happened: what was tested and what was not (for example, never tested on real Windows or with real Tailscale).

## 2. Running and testing

```bash
npm install
npm start                 # http://localhost:4173
npm run mock              # mock mode, never calls the real Claude Code (for testing the UI)
./deskside-office.sh         # bash launcher: opens Chrome --app (Git Bash/macOS/Linux), takes --mock --no-window stop
```

- **Windows**: `windows/install-shortcut.cmd` creates the icon, double-click `Deskside Office.cmd` to open, `windows/stop-background.cmd` stops what runs in the background (details and pitfalls: `docs/windows.md`)
- **Node 22 or newer is required** because node-ical needs it
- **Environment variables**: `PORT` (4173), `HOST` (127.0.0.1), `REMOTE_PORT` (PORT+100), `OFFICE_CONFIG`, `OFFICE_DATA`, `CLAUDE_BIN`, `CODEX_BIN`, `GEMINI_BIN`, `OFFICE_AI_URL`, `OFFICE_KEY_*` (API keys, never passed on to a CLI), `MOCK`, `CHROME_PATH`, `DESKSIDE_PORT`, `DESKSIDE_BROWSER=edge`, `AO_TTS_URL` (test Azure voices against a fake server)
- **With `--mock`**: the server puts everyone in mock mode and answers at random with every tag, so flows can be tested. **Claude Code missing** but no `--mock` given = only teammates on Claude are mocked, other providers run for real
- Unit tests: `node scripts/providers.test.js`, `node scripts/model-list.test.js`, `node scripts/ai-accounts.test.js`, `node --test scripts/changes-git.test.js scripts/follow.test.js scripts/team.test.js scripts/servers.test.js scripts/office-ai.test.js`

**How testing has been done so far**
- Playwright + Chromium (`/opt/pw-browsers/...` in the sandbox) with `page.clock.install()` to control time, then look at screenshots
- Smoothness: `Office.fps` and `Office.frameMs`
- Can it be installed as an app: CDP `Page.getInstallabilityErrors`
- Phone: `p.devices['Pixel 7']` (remove the `default_browser_type` key before passing it to `launch_persistent_context`)
- PowerShell scripts: check with `[Parser]::ParseFile` through pwsh on Linux, and test the flow with stand-in scripts for Edge/MessageBox
- **No Playwright** (on the user's Windows the MCP may be removed midway): start headless Chrome (`--headless=new --remote-debugging-port`) and drive it over CDP with the project's own `ws` package (Runtime.evaluate, Input.dispatchMouseEvent, Page.captureScreenshot). To test the server from a script: `/api/lock/unlock {pin}` gives a cookie, then connect to WS `/ws` with it. Mock mode on a copy of the data: `PORT=4391 OFFICE_CONFIG=… OFFICE_DATA=… node server.js --mock`
- **A commit that touches `extension/` raises the extension's version by itself** (hook in `.githooks/`, needs `git config core.hooksPath .githooks` once per clone), see `docs/inbox.md`
- Editing server.js / app.js with a script: the files are CRLF, so convert to `\n` before replacing and back afterwards. In `String.replace` pass a function (`() => b`), because `$$` in a replacement string becomes `$`

## 3. File layout

| File | What it does |
|---|---|
| `server.js` (~9300 lines) | HTTP + WebSocket, runs the claude CLI, tickets, meetings, delegation, projects, calendar, access from a phone |
| `lib/permit-mcp.js` | MCP server (stdio, no dependencies) that Claude Code calls through `--permission-prompt-tool mcp__office__ask`; it POSTs to `/api/permit` and waits for the boss to answer. Also the tools `history` (the AI searches past work in the office, `/api/history`), `code_map`/`code_search`/`code_impact` (the AI uses the code map, `/api/code`), `worklog`/`worklog_edit` (the AI tidies the Log work, `/api/worklog`, edits need a permission click) and `skill` (opens the guide of a skill on this machine when it is about to be used, `/api/skill`, names from `lib/skills.js`). See `docs/server.md` |
| `lib/ai-accounts.js` | AI accounts: Sign in / Sign out / add / switch accounts of Claude Code and Codex (one folder per account in `data/ai-accounts/` through `CLAUDE_CONFIG_DIR`/`CODEX_HOME`, given to every program through `childEnv()`). See `docs/providers.md` |
| `lib/providers.js`, `lib/ai-http.js`, `lib/model-list.js` | AI providers other than Claude (Codex, Gemini CLI, Ollama, Chat Completions API), model names and Effort per model. Added endpoints are in `data/ai-providers.json`. See `docs/providers.md` |
| `lib/changes.js` | Builds diffs from an agent's Edit/MultiEdit/Write (uses `tool_use_result.structuredPatch` when present) and undoes edits either completely or not at all |
| `lib/servers.js`, `lib/srv-host.js` | Servers of several projects at once. When a port is taken, picks a free one and leaves the other process alone. See `docs/server.md` |
| `lib/team.js`, `lib/live-preview.js` | The secretary and team setup through `teamRequest` in `server.js`. Live Preview checks who owns the port through `servers.previewTarget` before it opens Chrome/Edge. See `docs/server.md`, heading "Server ของโปรเจกต์" |
| `lib/inbox.js` | Recipes that read task lists from other systems (the company's task site) and turn them into inbox items |
| `extension/` | Chrome extension (MV3, installed with Load unpacked), a Deskside Office button in the Chrome toolbar: pull tasks, teach a site, create tasks. Replaces the bookmarklet |
| `lib/shots.js` | Pictures of a web page before/after an agent's edit (headless Chrome + CDP, profile `data/shot-chrome`, localhost only), called through MCP `page_shot`. See `docs/server.md` |
| `lib/edge-tts.js` | Edge Natural voices through the server, no key needed (an unofficial route that may break when Microsoft changes it, see `docs/features.md`) |
| `lib/update.js`, `lib/whatsnew.js` | Checks GitHub Releases once a day + the update button; the "มีอะไรใหม่" page (reads `.github/release-notes/`) |
| `lib/testsplit.js` | Splits a message with several tests into one QA job per test |
| `lib/media.js` | The song now playing on Windows (`windows/media.ps1`) |
| `scripts/` | Unit tests and the translator (`i18n-extract.js`, `i18n-translate.js` = `npm run i18n`) |
| `AGENTS.md`, `GEMINI.md` | Where other AIs that help on this repo start (not in the installer) |
| `lib/calendar.js` | Reads Outlook's ICS with node-ical (RRULE, EXDATE, RECURRENCE-ID and Windows-style TZID) |
| `public/office.js` (~10600) | Draws the whole isometric office (vector, no images), characters, walking, camera, minimap |
| `public/office-ai.js`, `public/office-ai-art.js`, `public/office-ai-folk.js`, `public/office-ai.css` | The 10 Office AI characters in the scene, the ball in the middle of the Dock and the stage in settings where one is picked. See [picking a character and work states](docs/ui.md#ตัวละคร-office-ai) and [where the base sits in the 2.5D and 3D scene](docs/office.md#office-ai-position) |
| `public/team.js`, `public/team.css` | AI Secretary, Smart Assignment and Live Preview (inside the screen beside the chat, `#chatDesk`, tabs โค้ด \| เว็บ, opened through `openWeb()` in app.js). See [steps and test results](docs/ui.md) |
| `public/follow.js`, `public/follow-home.js` | Follow Task: a panel that follows one line of work (the camera zooms to the desk, timeline, permission requests) and the room at home outside office hours (SVG). See `docs/ui.md` "Follow Task" |
| `public/tour.js` | Full-screen practice mode for someone's first visit (send one job, then five more lessons to choose from). Shows by itself once and is not the app's home page. See `docs/ui.md` "โหมดฝึกสอน" |
| `public/office3d.js` | The 3D view (three.js, loaded only when switched to 3D). Uses the same 2.5D drawings for floors, walls and cards. Details in `docs/office.md` "มุมมอง 3D" |
| `public/app.js` (~13600) | The UI: chat, roster, tickets, meetings, feed, calendar, settings, sound, phone, PWA install |
| `public/index.html`, `style.css` | Page structure and styles (dark navy, gold accent #ffc845) |
| `public/sw.js`, `manifest.webmanifest`, `icon*.png` | PWA (a passthrough service worker + an offline page) |
| `site/index.html` | The project's web page on GitHub Pages (Thai, dark), deployed by `.github/workflows/pages.yml`, which copies pictures from `.github/assets` and the icons in at build time. Not in the installer |
| `deskside-office.sh` | bash launcher (Chrome --app, separate profile in `data/chrome`) |
| `windows/*.ps1`, `*.cmd` | Opening the app on Windows, creating the shortcut, stopping background work, the .ico icon |
| `installer/` | Windows installer (Inno Setup): `build.ps1` → `dist/DesksideOffice-Setup-<ver>.exe` with Node included, checks for private data before packing. `npm run release` (`release.js`) = guess the version from the commits, confirm, build, commit, tag, push, create the Release. See `docs/windows.md` "ตัวติดตั้ง" |
| `office.config.json` | Settings (team, rooms, projects, calendar and so on), all editable in the UI |
| `data/` (not in the zip) | `projects/<id>.json` state per project, `calendar.json`, `remote.json` (the code for access from a phone), logs, Chrome profiles |

## 4. Details live in docs/ (open only what you are about to change)

This file is loaded into every conversation, so it holds only what is needed every time. The details of each system are in `docs/`: **before changing a system, Read its file first**

| File | About |
|---|---|
| `docs/server.md` | **Server side: running agents, tags, main systems, teamwork, ways in** — running `claude -p`, tags in answers, meetings, projects, Workspace/side jobs, WebSocket messages, live permissions, plan before work, working as a team (ask/QA/split/chains), pictures in chat, project guide, snapshot, the launcher's HTTP, self-update, Tailscale, calendar |
| `docs/providers.md` | **Several AI providers** — the office's AI (`config.ai`, asked on first open, teammates `ownAI`/follow the office), Codex / Gemini CLI / Ollama / Chat Completions API per person, the shared AI for text jobs (`config.textAI`), what is switched off for other providers (session, quota, diff/Undo, attached pictures) |
| `docs/cost.md` | **Cost, cache, quota and models** — Claude quota, conversation size, sum up and start again, clearing conversations whose cache expired, real cost per run, coldStart, model by kind of work, % of quota per message, the "กฎ AI · ค่าใช้จ่าย" board (if you change how money/cache/models work, update the card on that board too) |
| `docs/worklog.md` | **Log work** — the daily work log, calendar, translation into 2 languages, merging the same subject, moving days, search |
| `docs/hub.md` | **The hub (code map, 3D, code search, ask AI, edit code in the app, Source Control, dev commands, hand mode)** — the hologram globe, lib/brain.js, hub3d.js, handctl.js/handworker.js, checking one thing at a time, impact before approval, Monaco editor, lib/git.js |
| `docs/inbox.md` | **Task inbox + Chrome extension** — pulling To-Dos from the company's task site and others, teaching a site with AI (lib/inbox.js), the `extension/`, automatic pulls, pulling without opening Chrome (token), tasks per system, the board + AI queueing, reporting back to the source site, MCP `work_tasks`, task links, triage one by one, duplicates |
| `docs/features.md` | **Other server-side features** — people removed from the team, the plugin shop, Web Push, Azure voices, spoken replies that sound like a person, screen lock (PIN, lib/lock.js) |
| `docs/office.md` | **The office renderer (`public/office.js`)** — read before changing office.js: the isometric projection, drawing architecture (cache/dirty rect/adaptive FPS, do not break it), every kind of character, the round/multi-level layout, rooms, the village, games, rules for adding things to the office, walking, the Office API |
| `docs/ui.md` | **UI side (`public/app.js`)** — chat (two styles, inviting friends, calls), sound, Dock, tabs, phone, laptop, telephone, standup, settings, attaching pictures, guide, review tray, PWA |
| `docs/i18n.md` | **Languages** — public/i18n.js, `npm run i18n` after adding Thai text, what is left |
| `docs/windows.md` | **Windows** — the launcher launcher.ps1, tray icon, shortcut, pitfalls with .ps1/.cmd, ports, Edge **(read before changing windows/)** |
| `docs/manual.md` | **User guide (Thai)**, goes with `README.md` / `README.th.md`: if you change a menu name, a button, the first steps, what is sent out of the machine or what runs by itself, update all three (menu names in the guide have gone stale in several places before). Pictures in `.github/assets/` are taken in mock mode with sample work; how to retake them and what not to do is at the end of `docs/ui.md` |
| `docs/config.md` | **Config format** — every field of office.config.json and the `ao.*` values in localStorage |
| `docs/history.md` | **Short history** — the order things were built in since v1 |

**Adding/changing a feature**: write the details in the `docs/` file for that subject (none fits = create one and add it to this table). CLAUDE.md gets only what every job needs to know, such as a new pitfall. Never write long feature details here again (it once grew to 326 KB ≈ 120k tokens, loaded into every conversation).

## 5. Access from a phone (security matters a lot here)

- The main port always listens on 127.0.0.1. The phone channel is a separate `http.Server` at `0.0.0.0:REMOTE_PORT`, open only while `remote.enabled`
- `isLoopback(req)` requires a Host of localhost / 127.0.0.1 / [::1] / *.localhost (`LOCAL_HOST`, against DNS rebinding: on 11 Dec 2026 a web page that pointed its own name at 127.0.0.1 could read the extension's key, and set the first PIN if none was set). A request with the header `x-forwarded-for`, `tailscale-user-login` or `x-forwarded-host` counts as **not local** (so `tailscale serve` cannot be used to get around it)
- Other devices need the `ao_key` cookie (from `?key=` in the QR code, compared with timingSafeEqual) for both HTTP and the WS upgrade (`noServer` + `handleUpgrade`)
- Files served without the code: icon, manifest and sw.js only
- `remote-*` works from local only
- `keepAwake` on Windows calls `SetThreadExecutionState` through PowerShell; on macOS it uses `caffeinate`

Tailscale (the tailnet's owner gets in without the code): see `docs/server.md`

## 6. Pitfalls (learned the hard way)

- **A dev server started by an agent once took the app's port**: an agent ran `nest start`, NestJS read the `PORT=4173` inherited from our server and listened on `::4173`, and the launcher could not start the server. So the app's own env (`OWN_ENV`: PORT HOST REMOTE_PORT OFFICE_* CLAUDE_BIN MOCK) is removed by `childEnv()` before anything goes to claude or a test command, and the launcher never picks a port listed by `Get-Listening` (a TcpListener on 127.0.0.1 succeeds even when another program listens on ::)
- **Pin npm versions** exactly, and choose one that has been out for at least 2 weeks (now ws 8.18.0, node-ical 0.27.2, qrcode 1.5.4, three 0.170.0, @mediapipe/tasks-vision 0.10.14, monaco-editor 0.52.2)
- **Editing the README**: replace one heading at a time, exactly. A wide replacement once wiped out other headings
- **Playwright**: if `evaluate` returns a function it is called at once; end with `; 0`
- **Sandbox**: `pkill -f <word>` may kill your own shell; use `pgrep -f '^node …'` and then kill
- **Before packing a zip**: always remove `data/`, `node_modules`, `workspace`, because `data/remote.json` holds the code for access from a phone, and set `calendar.icsUrl` in the config back to empty
- **FPS numbers in a sandbox** come from drawing on the CPU (no graphics card) and are lower than on a real machine; say so when you report them
- **Never put the user's e-mail or personal data in code**: it belongs in `data/` only (notification e-mail = `data/mail.json`, task-site token = `data/inbox-auth.json`). The privacy plugin blocks every command that touches a file containing the account's e-mail (on 27 Nov 2026 app.js had an e-mail in `MAIL_TO`, and neither `node --check` nor the tests worked until it was removed)
- **This repo is open source (public)** (3 Dec 2026: history restarted as a single commit to remove passwords/company names; 11 Dec 2026: again before going public, the GitHub repo was deleted and recreated without the old tags/branches. The old history exists only in local `backup/*` branches. **Never push those branches/tags**, and never use `git push --all`/`--mirror`/`--tags`): no real names, companies, clients, internal work sites (write "เว็บงานของบริษัท" or "the company's task site", `tasks.example.com`), passwords, cookies or internal IPs in code, docs or `office.config.example.json` (the user's own allowedTools once carried a password in). Grep before every commit; `installer/build.ps1` checks again when packing
- **The `inbox` loader is a whitelist**: a new field in data/inbox.json must also be added to the loader (`const inbox = (() => {…})()`), or it is lost on every restart (`auto` was forgotten once: after a restart the morning pull ran again and opened Chrome)
- **The "แสงเดียวทั้งแอป" design (one light for the whole app)** (chosen by the user from sketches, who asked for it everywhere on 22 Dec 2026; it replaces the old rule "soft look, no gradients or glow"): 3 materials from the variables in style.css, block "the lit look" (end of the file): glossy = buttons (`--en`, gold `--gold`, red `--ruby`), frosted glass = things floating over the office (`--glass-*`, `--thick-*`), sunken wells = input fields/switches (`--well-*`). New things use these variables, never their own shadow recipe. **The ball `.orb` and the light running along an edge = AI only**; they move only while the AI works, steady orange = waiting for the user. Gradient text is still forbidden. New glass must use `var(--glass-blur)` (the power-saving mode turns the blur off by itself). See docs/ui.md "แสงเดียวทั้งแอป"
- **The Dock has two halves, `.dk-wing`, with the assistant's ball `.oa-lift` between them** (24 Dec 2026): add buttons through `renderZones()`. Never write the whole `innerHTML` of `#zoneTabs`, or the ball disappears. See docs/ui.md "ลูกแก้วผู้ช่วยกลาง Dock"
- **The screen beside the chat, `#chatDesk`, has a live web page inside**: never write its whole `innerHTML`, write only `.dk-main`. See docs/ui.md "จอเดียวข้างแชท"
- **Class names clash across files** (twice on 24 Dec 2026): `.tm-body` in team.css laid out the terminal's steps sideways, and the chat's `.stop` (42px wide) squeezed the Stop buttons on the Server page. Use specific names (`.chat-stop`), put the container in front (`.team-flow .tm-body`) and search public/ for the name before using it. The test in `scripts/team.test.js` catches only `tm-`
- **Icons come only from `ic(name)` in app.js, never an emoji as an icon** (unslop, 2 Dec 2026): emoji are fine only as content (speech in the office, games). No gradient text, and no looping animation on something that is not working. Details: docs/ui.md "unslop"
- **A button with text never has an icon in front** (the user, 1 Dec 2026: "ไม่มีก็ไม่มีไปเลย", if there is none then none at all): no emoji/symbol (📤 ✨ ▶ ＋ ✓ ‹) or svg before the words on a button, including labels that change at run time. Show state in words (such as " · แจ้งแล้ว" instead of ✓). Icons are allowed only on icon-only buttons (✕, ‹ ›, toolbars) and on "←" back links. The topbar's `.btn-ico` shows only on screens <360px, where the words are hidden
- **The task inbox is split by system (project)**: every task has a `home`. The page uses `inboxItems()` (the open system) / `inboxAll()` (all systems), the server uses `inHere(x)` / `planCandidates(sys)`. New code that reads inbox tasks must pick the right one. Details in `docs/inbox.md`

## 7. What is left, and ideas

**Not tested yet**
- On real Windows: launcher, shortcut, keep-awake
- With real Tailscale
- With the real Claude Code CLI in every flow
- Installing the PWA on a real phone after setting the flag
- Practice mode (`public/tour.js`) on a real phone
- AI Secretary and Smart Assignment with real providers, and Claude Code calling MCP `project_web` by itself while working. What was checked is in `docs/ui.md`
- Live Preview with the user's real work site, and the page on the desk screen for one-monitor or laptop desks (only two-monitor desks with a sample site were tested)
- Installing from the real `DesksideOffice-Setup-0.4.0.exe`
- Live permissions + plan before work: tested with the real Claude Code only in a simple case (haiku, 1 command), not with an Edit outside the folder, WebFetch or other MCP tools
- Live diff / undo / cost with the real Claude Code CLI (only mock mode + unit tests of `lib/changes.js`), above all whether the CLI sends `tool_use_result`
- Tests (CI) with real commands on Windows
- Log work with the real Claude Code (do agents write [[LOG]] consistently?)
- Web Push reaching a real phone + the permission button in the notification (only encryption/signature were tested, and that FCM answers a fake endpoint and the device is then removed)

**If IT turns off calendar publishing**: use the Microsoft Graph API (IT has to register the app)

**Ideas that were proposed, not built**
- Folders on the boss's desk + seal coins (sketches exist, waiting for the user's decision, do not start on your own; must live in the existing office page)
- Arrange the rooms yourself (drag and drop furniture)
- A git worktree per person + the PR lands on the reviewer's desk
- Local Whisper instead of Web Speech
