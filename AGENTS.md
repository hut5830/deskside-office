# AGENTS.md: a guide for every AI that helps on Deskside Office

For Codex, Gemini CLI, Cursor, Copilot or any other AI (Claude Code reads `CLAUDE.md` by itself)
This file has only how to start and the rules you must not miss. The full knowledge is in [`CLAUDE.md`](CLAUDE.md) and `docs/` (the notes in `docs/` are in Thai).

**What this project is:** a web app that runs on the user's own computer (Node.js 22+, WebSocket, plain JavaScript, no framework and no build step). It turns coding AIs into teammates in an isometric office. The user hands out work, reviews it and allows commands from the page.

**Where things stand (24 Dec 2026):** version 0.4.0 is out (the Office AI assistant, team setup, Live Preview, practice mode, new settings). The last items in `docs/history.md` tell how it got here. What is untested and the ideas waiting for the user's decision are in `CLAUDE.md` section 7. **Do not start any idea on that list on your own.**

## 1. Before you touch the code

1. Read all of `CLAUDE.md` (about 23 KB), above all the file table in section 3 and the pitfalls in section 6
2. Read the `docs/` file of the system you will change. The table in section 4 of `CLAUDE.md` says which file covers what. Several are over 100 KB (`ui.md`, `office.md`, `inbox.md`): search for a function or button name and read only that part
3. Run `git status` and `git diff --stat` to see work in progress. Anything uncommitted belongs to the user or another AI. **Do not revert, delete or overwrite it** (no `git checkout --`, `git reset --hard`, `git stash`, `git clean`)

## 2. Rules you must not miss

**Privacy (this repo is public)**
- No real names, e-mails, companies, clients, internal work sites, IPs, passwords, cookies, tokens or paths of the user's machine in code, docs or commits (write "เว็บงานของบริษัท" or "the company's task site", `tasks.example.com`)
- `data/` and `office.config.json` are the user's real data. Never commit them, copy their contents elsewhere or test with them

**Git**
- Commit, push or release only when the user asks for it in that turn
- Never push `backup/*` branches or tags, and never use `git push --all`, `--mirror`, `--tags` (the old history has private data)
- Do not name an AI as co-author (`Co-Authored-By`) in commits or PRs
- Release notes (`.github/release-notes/v<version>.md`) are in English only

**The user's machine**
- The app the user really works in is on port **4173** (phone 4273). Do not stop it, restart it or test on that port. Stop only processes you started, by PID
- Do not open or run scripts on the user's work sites without asking first
- Tests must not call a real AI: use `--mock` (`npm run i18n` is the exception, see section 4)

**UI**
- Text is in Thai. Technical terms can stay in English
- A button with text never has an icon or emoji in front. Icons come only from `ic(name)` in `public/app.js`
- Colours, shadows and glass use the variables in `public/style.css`, block "the lit look". No gradient text. The ball `.orb` and the light running along an edge are for AI only, and move only while it is really working
- The Dock has two halves, `.dk-wing`, with the assistant's ball `.oa-lift` between them. Add buttons through `renderZones()`. Never write the whole `innerHTML` of `#zoneTabs`
- The screen beside the chat, `#chatDesk`, has the tabs โค้ด | เว็บ (code | web). Write only to `.dk-main`, and open the web page through `openWeb()` in `public/app.js`. The Live switch = the window split in half, left and right. With the chat closed, the page stays on the screen on that teammate's desk
- New class names must be specific. No bare general words (`.stop`, `.body`), and keep rules under their own container, such as `.team-flow .tm-body`, because every CSS file applies to the whole page. Search for the name before using it, every time (this has broken the terminal and the buttons on the Server page)
- The team setup page has no choice of model or web page: the user had them removed. Jobs use the teammate's own model, like any other job
- Practice mode (`public/tour.js`) is a lesson only. Never make it the home page
- Big changes to the look: make sketches for the user to choose from first

## 3. How to edit files

- Most files are **CRLF** (`server.js`, `public/app.js`, `public/style.css`, `public/index.html`), some are LF (such as `public/tour.js`, `docs/history.md`). Check first and keep what the file has (`git ls-files --eol <file>`; git on Windows may change it after a commit). `.ps1` files must be UTF-8 **with a BOM** and CRLF, `.sh` files LF
- `server.js`, `app.js`, `office.js` are about 9,000–13,500 lines long. Search and edit the exact spot. Never rewrite the whole file and never run a formatter
- Editing with a JavaScript script: use `s.replace(a, () => b)`, because `$$` in a replacement string becomes `$`
- A new file loaded by the page must be added to `PAGE_FILES` in `server.js`, and to `FILES` in `scripts/i18n-extract.js` if it has Thai text
- A new field in `data/inbox.json` must also be added to the loader `const inbox`, or it is lost on restart
- New npm packages: ask the user first. Pin the exact version, and choose one that has been out for at least 2 weeks

## 4. Testing

Start a test office separate from the real one (new config and data in a temporary folder, no AI calls):

```powershell
# PowerShell
$t = Join-Path $env:TEMP 'deskside-test'; New-Item -ItemType Directory -Force $t | Out-Null
$env:PORT='4395'; $env:OFFICE_CONFIG="$t\config.json"; $env:OFFICE_DATA="$t\data"; node server.js --mock
```

```bash
# bash (in Git Bash use a path like C:/... instead of /tmp)
mkdir -p /tmp/deskside-test
PORT=4395 OFFICE_CONFIG=/tmp/deskside-test/config.json OFFICE_DATA=/tmp/deskside-test/data node server.js --mock
```

Then open http://localhost:4395. Never run a bare `npm run mock` on the user's machine: it uses port 4173 and the real data.

```bash
node --check <the .js file you changed>
node scripts/providers.test.js
node scripts/model-list.test.js
node scripts/ai-accounts.test.js
node --test scripts/changes-git.test.js scripts/follow.test.js scripts/team.test.js scripts/servers.test.js scripts/office-ai.test.js
```

- Changed CSS or a shared box: also look at the other windows that use the same class, not only the page you changed
- Changed Live Preview: also try a page that keeps moving. A still page does not show the stretched-picture bug
- Changed the UI: look at it for real at 1440×900, 390×844 and 844×390 (how to drive headless Chrome is in `CLAUDE.md` section 2)
- Added or changed Thai text: `npm run i18n` must be run. It calls Claude Code and costs a little. If you cannot use Claude on this machine, say in your report that it is not translated yet

## 5. Working alongside other AIs

- One job per AI. Agree with the user who changes which system. The three big files (`server.js`, `app.js`, `style.css`) are often touched at the same time, so read the part you will change again before every write
- If you find edits that are not yours in the same spot, stop and ask the user
- If you find a bug outside your job, report it. Do not fix it on your own

**A job is done when**
1. It is tested as in section 4
2. The system's `docs/` file is updated. If a button name, a menu or the first steps changed, so are `docs/manual.md`, `README.md` and `README.th.md`. `CLAUDE.md` gets only what every job needs to know
3. The user has a short report in Thai, 3–5 lines: what was done, what was tested, **what was not tested**, and what the user has to do next

## 6. Where to start for each kind of work

| To change | Code | Read first |
|---|---|---|
| Running AIs, tickets, meetings, permissions | `server.js`, `lib/permit-mcp.js` | `docs/server.md` |
| The office's model (`config.ai`), Codex, Gemini, Ollama, AI accounts | `lib/providers.js`, `lib/ai-http.js`, `lib/ai-accounts.js` | `docs/providers.md` |
| Quota, cache, cost | `server.js` | `docs/cost.md` |
| The 10 Office AI characters (โมจิ is the default) | `public/office-ai.js`, `public/office-ai-art.js`, `public/office-ai-folk.js`, `public/office-ai.css`, `scripts/office-ai.test.js` | [characters and work states](docs/ui.md#ตัวละคร-office-ai) · [the base showing through walls, and screen scale](docs/office.md#office-ai-position) |
| AI Secretary, Smart Assignment, Live Preview | `public/team.js`, `public/team.css`, `lib/team.js`, `lib/live-preview.js`, `lib/servers.js`, `server.js`, the screen beside the chat: `renderDesk()` in `public/app.js`, the desk screen: `setDeskWeb()` in `public/office.js` | [how it is used](docs/manual.md), [screens and test results](docs/ui.md), [servers and ports](docs/server.md) |
| Pages, chat, settings, phone | `public/app.js`, `public/style.css` | `docs/ui.md` |
| The office picture, characters, 3D | `public/office.js`, `public/office3d.js` | `docs/office.md` |
| Task inbox, board, Chrome extension | `lib/inbox.js`, `extension/` | `docs/inbox.md` |
| Code map, Source Control | `lib/brain.js`, `lib/git.js`, `public/hub3d.js` | `docs/hub.md` |
| Log work | `server.js`, `public/app.js` | `docs/worklog.md` |
| Languages | `public/i18n.js`, `scripts/i18n-*.js` | `docs/i18n.md` |
| Launcher, installer, release | `windows/`, `installer/` | `docs/windows.md`, `CONTRIBUTING.md` |

When you change a rule here, check that it agrees with `CLAUDE.md`. If the two disagree, `CLAUDE.md` wins.
