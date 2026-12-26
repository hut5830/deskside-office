<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/readme-header-dark.svg">
    <img src=".github/assets/readme-header-light.svg" alt="Deskside Office. Your Claude Code agents, at work in an office you can walk around. Claude Code agents, Chrome extension, 9 languages, runs on your PC." width="100%">
  </picture>
</p>

<p align="center">Give a task, watch it happen, approve it. Like leading a team, without juggling terminal windows.</p>

<p align="center">
  <a href="https://github.com/hut5830/deskside-office/releases/latest"><img alt="Download" src="https://img.shields.io/github/v/release/hut5830/deskside-office?style=for-the-badge&label=download&color=ffc845&labelColor=0f1830&logo=windows&logoColor=white"></a>
  <a href="extension/"><img alt="Chrome extension" src="https://img.shields.io/badge/chrome_extension-1.5.2-4c8dff?style=for-the-badge&logo=googlechrome&logoColor=white&labelColor=0f1830"></a>
  <a href="#what-else-you-get"><img alt="9 languages" src="https://img.shields.io/badge/languages-9-3ecf8e?style=for-the-badge&labelColor=0f1830"></a>
  <a href="https://claude.com/claude-code"><img alt="Built for Claude Code" src="https://img.shields.io/badge/built_for-Claude_Code-ff7a59?style=for-the-badge&logo=claude&logoColor=white&labelColor=0f1830"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-b07cff?style=for-the-badge&labelColor=0f1830"></a>
</p>

<p align="center"><b>English</b> · <a href="README.th.md">ภาษาไทย</a></p>

<p align="center">
  <img src=".github/assets/office.jpg" alt="The office: five agents at their desks, one of them asking permission to run a command" width="100%">
</p>

Each teammate is a Claude Code agent working in your real project folder, on your own computer. You walk up, give the task, read the diff and approve. Free, open source, and everything stays on your machine.

<p align="center"><a href="https://github.com/hut5830/deskside-office/releases/latest"><b>Download for Windows</b></a> · <a href="#get-started">Get started</a> · <a href="#chrome-extension">Chrome extension</a> · <a href="docs/manual.md">User guide (Thai)</a></p>

## Why Deskside Office

<p align="center">
  <img src=".github/assets/why.webp" alt="Why Deskside Office: one task in five steps. Take in: teach a site once and tasks arrive every morning. Plan: AI suggests who, how big and in what order. Do: a plan before any file and a question before any new command. Check: QA checks before it reaches you, you approve or undo the whole task. Close: a summary goes back to the source and the Log work is filled in. Also: pay only for what it needs, see the cost per teammate, and everything stays on your computer." width="100%">
</p>

- **You lead, you don't babysit a terminal.** The team splits the work, does it and checks it. You look at the plan, new commands and the diff.
- **Nothing slips past you.** A command that isn't allowed yet waits for you, and a whole task can be undone in one click.
- **Costs stay in check.** Chat runs on Sonnet and meetings on Haiku. A conversation idle for over an hour restarts with a recap instead of paying to reread the whole history. You see what each teammate spent.

| | Claude Code alone | In Deskside Office |
|---|---|---|
| **See the whole team** | Switch between terminal windows | One office: who is doing what, who is waiting for you |
| **Permission to run a command** | Watch the screen yourself | The agent raises a hand and your phone hears about it |
| **Review** | Open git diff yourself | Report and diff: approve, send back, or undo the whole task |
| **Tasks from your tracker** | Copy and paste them one by one | Pulled every morning, with AI suggesting who takes each |
| **Big tasks** | Split and prompt each step yourself | A tech lead splits them, QA checks before you see them |
| **Timesheet** | Write it up in the evening | The Log work is filled in for you |

## Turn any web page into work for your team

<p align="center">
  <img src=".github/assets/web-to-team.webp" alt="One sample task through four screens: 1, a row on a web page; 2, the Chrome extension after AI learned that page; 3, a card in a teammate's column on the task board; 4, the teammate working on it in the office. Then a summary goes back into the page's comment box, and you press send." width="100%">
</p>
<p align="center"><sub>Follow the gold outline: the same task, from a web page to a teammate's desk. Real screens, sample tasks.</sub></p>

The [Chrome extension](#chrome-extension) does the reading, on the pages you already have open and signed in to.

1. **Teach a site once.** Open your task tracker, say what you need, and the AI writes a recipe for that page. No integration to build.
2. **Pull with one click,** or automatically every morning. The AI suggests who takes which task.
3. **Report back.** When a task is done, a summary is pasted into the task page's comment box. You press send.

## Plan and check work from the office

Pick your assistant from ten characters in **Settings → AI assistant**, where you also choose which AI and model it runs on: robots, a living globe, a butler, a black cat, an owl and more. Type an order in the AI Secretary panel and press **Assign to team**: AI splits it, you check who gets what, and your assistant goes to each teammate to hand it over. Mochi is the default, and you can try each one's gestures before you save. The assistant walks beside you through the office: click it to follow live work or review a request. Your browser remembers the character without changing the team’s AI model.

Click the assistant in the middle of the dock to open **AI Secretary** and ask about the current project's queue. **Smart Assignment** suggests a lead and reviewer. Adjust the team before starting the ticket. On the office computer, **Live Preview** opens the actual site next to the chat, in the same screen as the code being edited (tabs for code and web). Clicks and form submissions are real. To ask for a change, pick a spot on the page and type what you want in the chat. Use `PORT` or `{port}` in the service command so a busy port can be replaced safely.

## What else you get

<p align="center">
  <img src=".github/assets/board.webp" alt="The task board: a note to the AI, the steps it took, and a column per teammate with their tasks and a button to start them" width="100%">
</p>
<p align="center"><sub>The task board: tell the AI how to split the work, move any card yourself, then send it to the team.</sub></p>

- **Teamwork:** a tech lead splits big tasks, QA checks work before it reaches you, and the team holds planning meetings.
- **Tests on every change:** set a test command and it runs after every change.
- **Your phone as a remote:** scan a QR code, over Wi-Fi or Tailscale.
- **Nine languages:** the interface starts in Thai. Change it under the gear icon, first page, **ภาษา (Language)**: English, 中文, Italiano, Français, Português, Español, 한국어, 日本語 or ไทย. The agents and the Chrome extension follow it too (translations are made by AI).
- **Also inside:** code editor, git, code map, work log, Outlook calendar, voice commands.

## Get started

**You need:** a paid Claude plan or a Console account (the free plan does not include Claude Code) · Windows 10 or 11 for the installer (macOS and Linux run from source and are less tested) · Chrome or Edge.

**Want to look around first?** Practice mode (`npm run mock`) needs no Claude account and changes no files.

### 1. Install

**Windows:** download `DesksideOffice-Setup-<version>.exe` from [Releases](https://github.com/hut5830/deskside-office/releases/latest) and run it. Node is included, no admin rights needed, and it offers to install Claude Code if you don't have it. The file is unsigned, so Windows may warn you: choose *More info → Run anyway*.

<details>
<summary><b>Run from source</b> (macOS, Linux or Windows)</summary>

Needs Node.js 22+ and [Claude Code](https://code.claude.com/docs/en/setup), signed in (run `claude` once).

```bash
git clone https://github.com/hut5830/deskside-office.git
cd deskside-office
npm install
npm start          # http://localhost:4173
```

</details>

### 2. Your first task

1. **Set a PIN** (4–6 digits). It unlocks the office on every device.
2. **Choose the AI** the team runs on: Claude, ChatGPT (Codex CLI), Gemini CLI, Ollama or a chat-completions API, then a model. Change it later in Settings → **AI และบัญชี**, or per teammate.
3. **Add your project:** click the project name at the top left, then **เพิ่มโปรเจกต์** (add project), and choose its folder.
4. **Create a task:** click **งานใหม่** (new task) and pick who does it. Or click a teammate and just type.
5. **Approve the plan.** New tasks start with a plan, before any file is touched.
6. **Review.** Click **รอคุณตรวจ** (waiting for you) at the top left, read the diff, and approve or send it back.

Walk with `W A S D` or click, `E` to talk, `F` to see the diff, `Ctrl+K` to find anything, `?` for all keys.

## Chrome extension

The office's hands in your browser. It speaks the language you chose in the office.

| | What it does |
|---|---|
| **Pull tasks** | Reads your task list from a site you taught it, with one click or every morning |
| **Teach a site** | Shows the page to the AI once, and the AI writes a recipe for reading it |
| **Right-click → task** | Selected text, a link or the whole page becomes a task (`Alt+Shift+A`) |
| **Report back** | Pastes the task summary into the page's comment box. You press send |
| **From the icon** | Who is doing what, and allow or deny a command that waits for you |

**Install it:** press `Ctrl+K`, open **กล่องงานเข้า** (task inbox) and click **ส่วนเสริมไม่ได้เชื่อมต่อ** (extension not connected). The app copies `chrome://extensions` and opens the folder. Then:

1. In Chrome: `Ctrl+L`, `Ctrl+V`, `Enter`
2. Turn on **Developer mode**
3. Drag the `extension` folder onto the page

What it can read, and why: [extension/README.md](extension/README.md).

## Cost, safety and privacy

**Your passwords stay with you.** No accounts, no server of its own and no tracking. What you save stays on your own computer. None of it is sent to us.

- **It never asks for your Claude or work-site password.** You sign in to Claude Code yourself, and to websites in your own browser.
- **Your settings and keys are yours to keep.** They live in `data/` and `office.config.json`. Git ignores both, and the installer never includes them.
- **Your PIN is stored only as a scrypt hash,** never as the number.
- **The agents' work log hides secrets.** Passwords, keys and tokens it recognizes are masked before anything is saved or shown.
- **Closed by default.** The server answers only this computer until you turn on phone access.

**Safety.** Agents edit real files, so keep your project in git. Allow commands one by one (like `Bash(npm test:*)`) instead of "allow everything", and treat the phone QR code like a password. Some features you switch on yourself keep a key or a token. Exactly what is kept, where, and how to block `.env`: [SECURITY.md](SECURITY.md).

**Cost.** Every task, chat message and meeting turn is a Claude Code run on your plan's quota or API credits. Most of the team starts on Opus; choose a lighter model in Settings → **AI และบัญชี**. One thing runs by itself: a short tech-news search each morning.

<details>
<summary><b>What leaves your computer</b></summary>

| What | Goes to |
|---|---|
| Your prompts and the code the agents read, and your quota check | Anthropic, through your own Claude login |
| A daily check for a new version (nothing about you; `AO_UPDATE=0` turns it off) | GitHub |
| Fonts | Google |
| Page content, when you teach a site | Anthropic |
| Your photo, only when you ask the AI to dress your character like it; your costume prompt | Anthropic |
| Your voice, if you use voice commands | your browser's speech service (Google or Microsoft) |

Phone notifications, e-mail alerts, calendar and cloud voices contact their own services only if you set them up.

</details>

## Something wrong?

| You see | Do this |
|---|---|
| **โหมดจำลอง** (practice mode) at the top left | Claude Code wasn't found at start. Install it, run `claude` to sign in, then quit and reopen the office |
| Forgot the PIN | Delete `data/lock.json` in the app's folder, then reopen |
| Still running after you close the window | That's on purpose, so work can finish. Right-click the tray icon → **ออกจาก Deskside Office** (quit) |
| The phone can't connect | Same Wi-Fi as the computer, and allow Windows Firewall for *Private networks* |
| The extension isn't connected | Open the office first, then press **Reload** on the extension in `chrome://extensions` |

Anything else: [open an issue](https://github.com/hut5830/deskside-office/issues).

**Update:** installed copies show an update button at the top when a new version is out. From source: `git pull`, then `npm install`. After an update the app shows what changed once; see it again any time in **Settings → About → What's new**.

**Uninstall:** Windows Settings → Apps. It asks before deleting your data. The installed app lives in `%LOCALAPPDATA%\Programs\Deskside Office`.

## More

[User guide (Thai)](docs/manual.md) · [Contributing](CONTRIBUTING.md) · [For AI assistants](AGENTS.md) · [Security](SECURITY.md) · [MIT License](LICENSE)

This is an independent project, not made by or affiliated with Anthropic.

<p>
  <a href="https://claude.com/claude-code"><img alt="Claude Code" src="https://img.shields.io/badge/Claude%20Code-agents-D97757?style=flat-square&logo=claude&logoColor=white"></a>
  <a href="https://nodejs.org/"><img alt="Node.js" src="https://img.shields.io/badge/Node.js-22%2B-339933?style=flat-square&logo=nodedotjs&logoColor=white"></a>
  <a href="https://threejs.org/"><img alt="three.js" src="https://img.shields.io/badge/three.js-3D%20view-000000?style=flat-square&logo=threedotjs&logoColor=white"></a>
  <a href="https://modelcontextprotocol.io/"><img alt="MCP" src="https://img.shields.io/badge/MCP-permissions-6E56CF?style=flat-square"></a>
  <a href="https://web.dev/progressive-web-apps/"><img alt="PWA" src="https://img.shields.io/badge/PWA-phone-5A0FC8?style=flat-square&logo=pwa&logoColor=white"></a>
  <a href="extension/"><img alt="Chrome" src="https://img.shields.io/badge/Chrome-extension-4285F4?style=flat-square&logo=googlechrome&logoColor=white"></a>
</p>
