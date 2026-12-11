# Security

Deskside Office runs Claude Code agents that can edit files on your computer, so security reports matter.

## Your passwords and keys

Deskside Office has no accounts, no server of its own and no tracking. It never asks for your Claude or work-site password,
and nothing you save is sent to the developer. The secrets it keeps, on your own computer:

| What | When | How |
|---|---|---|
| Claude login | it belongs to Claude Code | read only to ask Anthropic how much quota is left; never copied |
| PIN | you set it on first start | scrypt hash in `data/lock.json`; five wrong tries mean a wait |
| Phone key (in the QR code) | created for you | `data/remote.json`; you can change it at any time |
| A work site's login token | only for sites read through their API | `data/inbox-auth.json`; you choose how long, or never |
| Gmail App Password | only if you turn on e-mail alerts | `data/mail.json`; a separate password you can revoke, not your Gmail password |
| Azure speech key | only if you use Azure voices | `data/voice.json` |
| Phone notification keys | only if you turn on push | `data/push.json` |
| Outlook calendar link | only if you connect a calendar | `office.config.json` |

Git ignores `data/` and `office.config.json`, and the installer build leaves them out and stops if it finds private data.
Apart from the PIN, these files are **not encrypted**: anyone who can use your computer account can read them, so don't share them.

### What to do on your side

- **Block secret files in your project.** Agents can read the files in your project, and what they read goes to Claude.
  Put this in the project's `.claude/settings.json`:
  ```json
  { "permissions": { "deny": ["Read(./.env)", "Read(./.env.*)"] } }
  ```
  It wins over any allow rule and covers commands like `cat`, but not a script that opens the file itself or a `grep -r` over the folder
  ([Claude Code docs](https://code.claude.com/docs/en/permissions)). Keep production secrets out of the project folder.
- **Don't choose "always allow" for a command that starts with a password,** like `PGPASSWORD=... psql`. The start of the command is saved in `office.config.json`.
- **Don't type passwords in chat.** Chat goes to Claude and stays in the history.
- **Teach a site after you sign in, never on its sign-in page.** While teaching, the extension records the requests the page makes,
  and the AI reads them.

## Reporting

Please report a vulnerability privately: on GitHub, open the **Security** tab of this repo and choose
**Report a vulnerability**. Don't post it in a public issue.

Include what is affected, how to reproduce it, and what an attacker could do with it.

## In scope

- Getting into the office from another device without the phone key (the `REMOTE_PORT` listener, `ao_key`)
- Getting around permission cards, so an agent runs a command that wasn't allowed
- A web page in your browser reaching the office on this computer (for example by DNS rebinding: the server only takes requests addressed to `localhost`, `127.0.0.1` or `[::1]` as local)
- Reading or writing files outside the project folders through the server's HTTP or WebSocket API
- Private data (config, `data/`) leaking into the repo or the Windows installer

## Out of scope

- What an agent does with permissions you granted it ("allow everything", or commands you added to the allow-list)
- Running the server with `HOST=0.0.0.0` on an untrusted network
- Problems in Claude Code itself: report those to [Anthropic](https://www.anthropic.com/responsible-disclosure-policy)
