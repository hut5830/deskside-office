# Contributing to Deskside Office

Thanks for helping. Issues and pull requests are welcome, in English or Thai (ภาษาไทยก็ได้).

## How to send a change

1. Fork the repo and create a branch from `main`.
2. Make your change. Keep it to one thing per pull request.
3. Try it in practice mode, which needs no Claude Code and changes no files:
   ```bash
   npm install
   npm run mock        # http://localhost:4173
   ```
   If you changed how agents run, also try it with real Claude Code (`npm start`).
4. Check the syntax: `node --check server.js` (and any other file you touched).
5. Open a pull request against `main`, and say what you changed and how you tested it.
   For a UI change, add a screenshot.

`main` only takes changes through pull requests. The maintainer reviews each one before merging.

## Before you start

- Every area has notes in `docs/` (written in Thai). Read the note for the area you change, for example
  `docs/office.md` before you edit `public/office.js`. `CLAUDE.md` has the short version and the known pitfalls.
- Working with an AI assistant? Codex, Cursor and others read `AGENTS.md`, Gemini CLI reads `GEMINI.md`, Claude Code reads
  `CLAUDE.md`. Point any other tool to `AGENTS.md`.
- For a big change, open an issue first so we can agree on the approach.
- The UI is in Thai. Keep new UI text in Thai. Technical terms can stay in English.
- No build step and no framework: plain Node.js on the server, vanilla JS in the browser.
  Pin any new npm package to an exact version that has been out for at least two weeks.
- Follow the look of the app: use the "lit look" variables in `public/style.css` for buttons, glass and wells, no gradient text,
  icons only through `ic()` in `public/app.js`, and no icons on buttons that have text.

## Project layout

```
server.js            HTTP + WebSocket server: runs claude -p, tickets, meetings, projects, phone access
lib/                 permission MCP server, diffs and undo, task inbox recipes, code map, git, calendar, dev servers
public/office.js     the isometric office: layout, furniture, characters, walking, camera
public/office3d.js   the 3D view (three.js)
public/app.js        the UI: chat, tickets, meetings, review, settings, phone mode
public/team.js       AI secretary, team setup and the Live Preview page (server side: lib/team.js, lib/live-preview.js)
public/office-ai*.js the assistant's characters, in the scene and in the dock
public/tour.js       practice mode for new users
extension/           Chrome extension (MV3) for the task inbox
windows/             Windows launcher, tray icon, shortcuts
installer/           Windows installer (Inno Setup) and its build script
docs/                developer notes, one file per area (in Thai); docs/manual.md is the full user guide
CLAUDE.md            what an AI needs to know to work on this repo (in Thai)
AGENTS.md            where any other AI starts: first steps, hard rules, how to test (in Thai)
```

Settings live in `office.config.json` (created from `office.config.example.json` on first run) and state in `data/`.
Environment variables: `PORT` (4173), `REMOTE_PORT` (PORT+100), `CLAUDE_BIN`, `OFFICE_CONFIG`, `OFFICE_DATA`, `MOCK=1`.
Launchers: `./deskside-office.sh` (`--mock`, `--no-window`, `stop`) or `Deskside Office.cmd` on Windows.

## Building the Windows installer

Needs [Inno Setup 6](https://jrsoftware.org/isinfo.php) (`winget install JRSoftware.InnoSetup`):

```powershell
npm run build
```

It writes `dist\DesksideOffice-Setup-<version>.exe`, with Node included, and stops if it finds e-mail addresses,
passwords or local paths in the files it would ship.

## Releasing a new version

Installed copies check the latest GitHub Release once a day (`lib/update.js`) and show an **อัปเดต** button.
One click downloads the installer, checks its size and SHA-256 against what GitHub publishes, waits until no one
is working, then installs silently and reopens the office. Data is kept.

One command on a Windows machine with Inno Setup and the [GitHub CLI](https://cli.github.com) does it all:

```powershell
npm run release
```

1. It lists the commits since the last tag and guesses the next version: `feat!:` or `BREAKING CHANGE` → major,
   `feat:` → minor, anything else → patch. Press Enter to take it, or type `patch`, `minor`, `major` or a version.
   `npm run release -- minor` starts from your choice, `-- --dry` only checks and shows the plan.
2. It builds the installer, commits `Version x.y.z`, tags `vx.y.z`, pushes both, and publishes the GitHub release with
   `DesksideOffice-Setup-<version>.exe`, then checks GitHub's SHA-256 against the file it built.
   It stops first on a branch other than `main`, files not committed, a `main` behind GitHub, or a missing tool.
   If the build fails, the version goes back and nothing reaches GitHub.

Notes people see in the update dialog: write `.github/release-notes/v<version>.md` before you run it (it may stay
uncommitted: it goes into the version commit). Without it GitHub lists the commits.
Only for a security fix that older copies must not keep running: add `<!-- min-version: 0.1.2 -->` to the notes.
Copies older than that take no new work until they update.

Pushing the tag also starts GitHub Actions (`.github/workflows/release.yml`) where it can run: it finds the release
already there and only replaces the file. Keep the file name `DesksideOffice-Setup-<version>.exe`: the in-app update looks for it.

Copies run from git only see that there is a new version; they update with `git pull` and `npm install`.

## Keep personal data out

This is a public repo. Never commit:

- `office.config.json` or anything in `data/` (both are ignored by git for this reason)
- names, e-mail addresses, company or client names, internal sites or IP addresses
- passwords, cookies, tokens or API keys, including inside `office.config.example.json`
- paths from your own machine

## Reporting a security problem

Don't open a public issue. See [SECURITY.md](SECURITY.md).

## License

By contributing, you agree that your contribution is licensed under the [MIT License](LICENSE).
