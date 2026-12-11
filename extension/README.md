# Deskside Office Chrome extension

A button on the Chrome toolbar that connects the browser you work in to the Deskside Office running on the same computer.
It works in Chrome and Edge, and sends what it reads only to that office (`127.0.0.1` / `localhost`).

## What it does

- **Pull your tasks.** On your task tracker's page, click the button and choose *pull*: your to-do list goes into the office's task inbox.
  It uses the sign-in you already have in the browser and never asks for a password.
- **Teach a new site.** On a site it doesn't know yet, say what you want from the page and the AI writes a recipe for it.
  You check the result, then use it, retry with a note, or cancel.
- **Send anything as a task.** Select text or right-click a link on any page and choose *ส่งเข้า Deskside Office เป็นงาน*,
  or press `Alt+Shift+A`. Give it a title and priority, then keep it in the inbox or create the task right away.
- **Report back.** When a task is done, the extension can paste a summary into the comment box on the task's page.
  It never presses send for you.
- **Keep an eye on the team.** The popup shows who is working and lets you answer permission requests.
  The badge shows how many new tasks came in.

## Install

**From the app (easiest).** Open the task inbox and click **ส่วนเสริมไม่ได้เชื่อมต่อ** ("extension not connected").
The app opens this folder and copies `chrome://extensions` for you. Then:

1. In Chrome, press `Ctrl+L`, `Ctrl+V`, `Enter`.
2. Turn on **Developer mode** (top right).
3. Drag the `extension` folder onto that page.

Browsers don't open `chrome://` pages from a link, so the app copies the address for you instead of linking to it.

**By hand.** Open `chrome://extensions` (Edge: `edge://extensions`), turn on **Developer mode**, click **Load unpacked**
and choose the `extension` folder. With the Windows installer, it is `%LOCALAPPDATA%\Programs\Deskside Office\extension`.

Then pin the button: click the puzzle icon on the toolbar, then the pin next to Deskside Office.

Open Deskside Office, then click the button. It finds the office on ports 4173–4199 by itself.

## Updating

After Deskside Office updates, the extension reloads itself the next time it checks the app (within half a minute, not while it is pulling tasks) when the app's `extension` folder holds a newer version. If you loaded the extension from another folder, open `chrome://extensions` and press **Reload** on the extension card.

## Permissions

| Permission | Why |
|---|---|
| `activeTab`, `scripting` | read the page you clicked the button on |
| Access to a site (asked once per site, you can refuse) | pull that site again later without a click, and paste the summary into its comment box. It may open the site in a minimized window and close it again |
| `storage`, `alarms` | remember where the office is, and check in with it every 30 seconds |
| `declarativeContent` | light up the button on sites it has a recipe for |
| `contextMenus` | the right-click *send as a task* item |
| `notifications` | tell you when a teammate asks for permission, so you can answer without opening the office |
| `http://127.0.0.1/*`, `http://localhost/*`, `http://*.localhost/*` | talk to the office on this computer |

## What happens to your data

- **Pulled tasks** stay in the office's `data/` folder on your computer. If a recipe lets the AI read or plan the tasks, their text goes to Claude.
- **Teaching a site** reloads the page once and sends its text, part of its HTML, the requests it makes and samples of the answers to Claude,
  through your own login, to write the recipe. Teach a page after you sign in, never the sign-in page,
  and not a page whose content may not be shared with an AI service.
- **Sites read through their API:** the extension passes that site's login token to the office, which keeps it in `data/inbox-auth.json`
  so the next pull works without opening Chrome. In the task inbox, **เก็บ token ไว้** ("keep token") sets how long, including never, and you can delete it there.

Developer notes (in Thai) are in [docs/inbox.md](../docs/inbox.md).
