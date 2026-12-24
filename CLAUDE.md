# Deskside Office: ความรู้สำหรับ Claude (อ่านก่อนเริ่มงาน)

ไฟล์นี้สรุปทุกอย่างที่ต้องรู้เพื่อทำงานต่อได้ทันทีโดยไม่ต้องมีแชทเก่า
อัปเดตล่าสุด: 24 ธ.ค. 2026 (เวอร์ชัน 0.4.0, เพิ่ม `AGENTS.md` สำหรับ AI ตัวอื่น, ขนาดไฟล์จริง, ลูกแก้วผู้ช่วยกลาง Dock, Live ในแชทรวมกับ Live Preview)
AI ตัวอื่น (Codex, Gemini, Cursor ฯลฯ) เริ่มที่ `AGENTS.md` ซึ่งย่อกฎจากไฟล์นี้ แก้กฎในข้อ 2, 5 หรือ 6 เมื่อไรให้แก้ที่นั่นให้ตรงกัน

## 1. โปรเจกต์นี้คืออะไร

เว็บแอปที่รันในเครื่อง (Node.js + WebSocket) ซึ่งทำให้ Claude Code agent กลายเป็นตัวละครในออฟฟิศแบบ isometric 2.5D
ผู้ใช้มีตัวละครของตัวเอง (ชื่อเริ่มต้น "หัวหน้า") เดินไปหาพนักงานเพื่อสั่งงานและคุย
พนักงานแต่ละคนรัน `claude -p` เบื้องหลัง (หรือ Codex / Gemini CLI / Ollama / Chat Completions API ตามที่เลือกต่อคน ดู `docs/providers.md`) และแก้ไฟล์ในโฟลเดอร์โปรเจกต์บนเครื่องจริง

**ผู้ใช้หลัก**: developer ใช้ Windows และ Chrome ในการสื่อสารใช้ภาษาไทย
- UI ทั้งหมดเป็นภาษาไทย ศัพท์เทคนิคใช้อังกฤษได้
- ตอบผู้ใช้เป็นภาษาไทย กระชับ เป็นกันเอง
- รายงานผลตามจริงเสมอ: อะไรทดสอบแล้ว อะไรยังไม่ได้ทดสอบ (เช่น ยังไม่เคยทดสอบบน Windows จริงหรือกับ Tailscale จริง)

## 2. วิธีรันและทดสอบ

```bash
npm install
npm start                 # http://localhost:4173
npm run mock              # โหมดจำลอง ไม่เรียก Claude Code จริง (ใช้ทดสอบ UI)
./deskside-office.sh         # bash launcher: เปิด Chrome --app (Git Bash/macOS/Linux) มี --mock --no-window stop
```

- **Windows**: `windows/install-shortcut.cmd` สร้างไอคอน, `Deskside Office.cmd` ดับเบิลคลิกเปิด, `windows/stop-background.cmd` ปิดงานเบื้องหลัง (รายละเอียดและข้อควรระวัง: `docs/windows.md`)
- **ต้องใช้ Node 22 ขึ้นไป** เพราะ node-ical ต้องการ
- **ตัวแปรระบบ**: `PORT` (4173), `HOST` (127.0.0.1), `REMOTE_PORT` (PORT+100), `OFFICE_CONFIG`, `OFFICE_DATA`, `CLAUDE_BIN`, `CODEX_BIN`, `GEMINI_BIN`, `OFFICE_AI_URL`, `OFFICE_KEY_*` (คีย์ API, ไม่ส่งต่อให้ CLI), `MOCK`, `CHROME_PATH`, `DESKSIDE_PORT`, `DESKSIDE_BROWSER=edge`, `AO_TTS_URL` (ทดสอบเสียง Azure กับ fake server)
- **ส่ง `--mock`**: เซิร์ฟเวอร์เข้าโหมดจำลองทุกคน ตอบแบบสุ่มพร้อม tag ครบ ใช้ทดสอบ flow ได้ **ไม่มี Claude Code** แต่ไม่ได้สั่ง `--mock` = จำลองเฉพาะพนักงานที่ใช้ Claude ส่วน provider อื่นรันจริง
- เทสต์ unit: `node scripts/providers.test.js`, `node scripts/model-list.test.js`, `node scripts/ai-accounts.test.js`, `node --test scripts/changes-git.test.js scripts/follow.test.js scripts/team.test.js scripts/servers.test.js scripts/office-ai.test.js`

**วิธีทดสอบที่ใช้มาตลอด**
- Playwright + Chromium (`/opt/pw-browsers/...` ใน sandbox) ร่วมกับ `page.clock.install()` เพื่อควบคุมเวลา แล้วถ่ายภาพหน้าจอดูผล
- วัดความลื่น: ใช้ `Office.fps` และ `Office.frameMs`
- ตรวจว่าติดตั้งเป็นแอปได้ไหม: CDP `Page.getInstallabilityErrors`
- ทดสอบมือถือ: ใช้ `p.devices['Pixel 7']` (ต้องตัด key `default_browser_type` ออกก่อนส่งให้ `launch_persistent_context`)
- สคริปต์ PowerShell: ตรวจด้วย `[Parser]::ParseFile` ผ่าน pwsh บน Linux และทดสอบ flow โดยแทน Edge/MessageBox ด้วยสคริปต์จำลอง
- **ไม่มี Playwright** (บน Windows ของผู้ใช้ MCP อาจถูกถอดกลางคัน): เปิด Chrome headless (`--headless=new --remote-debugging-port`) แล้วคุมผ่าน CDP ด้วยแพ็กเกจ `ws` ของโปรเจกต์ (Runtime.evaluate, Input.dispatchMouseEvent, Page.captureScreenshot) ทดสอบ server แบบสคริปต์: `/api/lock/unlock {pin}` ได้ cookie แล้วต่อ WS `/ws` ด้วย cookie นั้น โหมดจำลองใช้ `PORT=4391 OFFICE_CONFIG=… OFFICE_DATA=… node server.js --mock` บนสำเนาข้อมูล
- **commit ที่แตะ `extension/` ขยับเลขส่วนเสริมเอง** (hook `.githooks/`, ต้องตั้ง `git config core.hooksPath .githooks` ต่อ clone) ดู `docs/inbox.md`
- แก้ server.js / app.js ด้วยสคริปต์: ไฟล์เป็น CRLF ให้แปลงเป็น `\n` ก่อนแทนที่แล้วแปลงกลับ, ใน `String.replace` ใช้ฟังก์ชัน (`() => b`) เพราะ `$$` ในข้อความแทนที่กลายเป็น `$`

## 3. โครงสร้างไฟล์

| ไฟล์ | หน้าที่ |
|---|---|
| `server.js` (~9300 บรรทัด) | HTTP + WebSocket, รัน claude CLI, tickets, meetings, delegation, projects, ปฏิทิน, การเข้าจากมือถือ |
| `lib/permit-mcp.js` | MCP server (stdio, ไม่มี dependency) ที่ Claude Code เรียกผ่าน `--permission-prompt-tool mcp__office__ask` แล้ว POST ไป `/api/permit` รอหัวหน้าตอบ และเครื่องมือ `history` ให้ AI ค้นประวัติงานในออฟฟิศเอง (`/api/history`) กับ `code_map`/`code_search`/`code_impact` ให้ใช้แผนที่โค้ดเอง (`/api/code`) และ `worklog`/`worklog_edit` ให้จัด Log work (`/api/worklog`, แก้ต้องกดอนุญาต) และ `skill` เปิดคู่มือ skill ในเครื่องเมื่อจะใช้ (`/api/skill`, รายชื่อจาก `lib/skills.js`) ดู `docs/server.md` |
| `lib/ai-accounts.js` | บัญชี AI: Sign in / Sign out / เพิ่ม / สลับบัญชีของ Claude Code และ Codex (โฟลเดอร์ต่อบัญชีใน `data/ai-accounts/` ผ่าน `CLAUDE_CONFIG_DIR`/`CODEX_HOME`, ใส่ให้ทุกโปรแกรมผ่าน `childEnv()`) ดู `docs/providers.md` |
| `lib/providers.js`, `lib/ai-http.js`, `lib/model-list.js` | ผู้ให้บริการ AI อื่นนอกจาก Claude (Codex, Gemini CLI, Ollama, Chat Completions API) รายชื่อโมเดลและ Effort ต่อโมเดล ปลายทางเพิ่มใน `data/ai-providers.json` ดู `docs/providers.md` |
| `lib/changes.js` | สร้าง diff จาก Edit/MultiEdit/Write ของ agent (ใช้ `tool_use_result.structuredPatch` ถ้ามี) และย้อนการแก้แบบทั้งหมดหรือไม่แตะเลย |
| `lib/servers.js`, `lib/srv-host.js` | Server หลายโปรเจกต์พร้อมกัน เมื่อพอร์ตชนให้เลือกพอร์ตว่างและเก็บโปรเซสเดิมไว้ ดู `docs/server.md` |
| `lib/team.js`, `lib/live-preview.js` | เลขาและจัดทีมผ่าน `teamRequest` ใน `server.js` ส่วน Live Preview ตรวจเจ้าของพอร์ตผ่าน `servers.previewTarget` ก่อนเปิด Chrome/Edge ดู `docs/server.md` หัวข้อ Server ของโปรเจกต์ |
| `lib/inbox.js` | สูตรอ่านรายการงานจากระบบอื่น (เว็บงานของบริษัท) และแปลงเป็นรายการในกล่องงานเข้า |
| `extension/` | Chrome extension (MV3, ติดตั้งแบบ Load unpacked) ปุ่ม Deskside Office บนแถบ Chrome: ดึงงาน/สอนเว็บ/สร้างงาน แทน bookmarklet |
| `lib/shots.js` | ถ่ายภาพหน้าเว็บก่อน/หลัง agent แก้ (Chrome headless + CDP, โปรไฟล์ `data/shot-chrome`, localhost เท่านั้น) เรียกผ่าน MCP `page_shot` ดู `docs/server.md` |
| `lib/edge-tts.js` | เสียง Edge Natural ผ่านเซิร์ฟเวอร์ ไม่ต้องใช้ key (ช่องทางไม่เป็นทางการ อาจพังเมื่อ Microsoft เปลี่ยน ดู `docs/features.md`) |
| `lib/update.js`, `lib/whatsnew.js` | เช็ก GitHub Release วันละครั้ง + ปุ่มอัปเดต, หน้า "มีอะไรใหม่" (อ่าน `.github/release-notes/`) |
| `lib/testsplit.js` | แยกข้อความที่มีหลายเทสต์เป็นงาน QA ทีละเทสต์ |
| `lib/media.js` | เพลงที่กำลังเล่นบน Windows (`windows/media.ps1`) |
| `scripts/` | เทสต์ unit และตัวแปลภาษา (`i18n-extract.js`, `i18n-translate.js` = `npm run i18n`) |
| `AGENTS.md`, `GEMINI.md` | จุดเริ่มของ AI ตัวอื่นที่มาช่วยแก้ repo นี้ (ไม่อยู่ในตัวติดตั้ง) |
| `lib/calendar.js` | อ่าน ICS ของ Outlook ด้วย node-ical (รองรับ RRULE, EXDATE, RECURRENCE-ID, TZID แบบ Windows) |
| `public/office.js` (~10600) | ตัววาดออฟฟิศ isometric ทั้งหมด (vector ไม่มีรูปภาพ) ตัวละคร การเดิน กล้อง มินิแมพ |
| `public/office-ai.js`, `public/office-ai-art.js`, `public/office-ai-folk.js`, `public/office-ai.css` | ตัวละคร Office AI 10 ตัวในฉาก ลูกแก้วกลาง Dock และเวทีเลือกในตั้งค่า ดู [การเลือกตัวละครและสถานะงาน](docs/ui.md#ตัวละคร-office-ai) กับ [ตำแหน่งฐานในฉาก 2.5D และ 3D](docs/office.md#office-ai-position) |
| `public/team.js`, `public/team.css` | AI Secretary, Smart Assignment และ Live Preview (อยู่ในจอข้างแชท `#chatDesk` แท็บ โค้ด \| เว็บ เปิดผ่าน `openWeb()` ใน app.js) ดู [ขั้นตอนและผลทดสอบ](docs/ui.md) |
| `public/follow.js`, `public/follow-home.js` | Follow Task: แผงตามงานทีละสาย (กล้องซูมโต๊ะ ไทม์ไลน์ คำขออนุญาต) และฉากห้องที่บ้านนอกเวลางาน (SVG) ดู `docs/ui.md` "Follow Task" |
| `public/tour.js` | โหมดฝึกสอนเต็มจอสำหรับคนเข้าครั้งแรก (ส่งงานหนึ่งใบ แล้วเลือกฝึกต่อได้อีก 5 เรื่อง) ขึ้นเองครั้งเดียว ไม่ใช่หน้าแรกของระบบ ดู `docs/ui.md` "โหมดฝึกสอน" |
| `public/office3d.js` | มุมมอง 3D (three.js, โหลดเฉพาะตอนสลับเป็น 3D) ใช้ภาพวาด 2.5D ชุดเดิมเป็นพื้น ผนัง และการ์ด รายละเอียดใน `docs/office.md` "มุมมอง 3D" |
| `public/app.js` (~13600) | UI: แชท, roster, tickets, meetings, feed, ปฏิทิน, ตั้งค่า, เสียง, มือถือ, ติดตั้ง PWA |
| `public/index.html`, `style.css` | โครงหน้าและสไตล์ (dark navy, accent สีทอง #ffc845) |
| `public/sw.js`, `manifest.webmanifest`, `icon*.png` | PWA (service worker แบบ passthrough + หน้าออฟไลน์) |
| `site/index.html` | หน้าเว็บโปรเจกต์บน GitHub Pages (ไทย, dark) deploy ด้วย `.github/workflows/pages.yml` ซึ่งคัดลอกรูปจาก `.github/assets` และไอคอนเข้าไปตอน build ไม่อยู่ในตัวติดตั้ง |
| `deskside-office.sh` | bash launcher (Chrome --app, โปรไฟล์แยกที่ `data/chrome`) |
| `windows/*.ps1`, `*.cmd` | ตัวเปิดบน Windows, สร้าง shortcut, ปิดงานเบื้องหลัง, ไอคอน .ico |
| `installer/` | ตัวติดตั้ง Windows (Inno Setup): `build.ps1` → `dist/DesksideOffice-Setup-<ver>.exe` มี Node ในตัว ตรวจข้อมูลส่วนตัวก่อนแพ็ก, `npm run release` (`release.js`) = เดาเลขเวอร์ชันจาก commit ถามยืนยัน build commit tag push สร้าง Release ดู `docs/windows.md` "ตัวติดตั้ง" |
| `office.config.json` | การตั้งค่า (ทีม ห้อง โปรเจกต์ ปฏิทิน ฯลฯ) แก้ผ่าน UI ได้ทั้งหมด |
| `data/` (ไม่อยู่ใน zip) | `projects/<id>.json` สถานะต่อโปรเจกต์, `calendar.json`, `remote.json` (รหัสเข้าจากมือถือ), log, โปรไฟล์ Chrome |

## 4. รายละเอียดแยกไว้ใน docs/ (เปิดอ่านเฉพาะเรื่องที่จะแก้)

ไฟล์นี้ถูกโหลดทุกบทสนทนา จึงเก็บแค่สิ่งที่ต้องรู้ทุกครั้ง รายละเอียดของแต่ละระบบอยู่ใน `docs/`: **ก่อนแก้ระบบไหนให้ Read ไฟล์ของระบบนั้นก่อน**

| ไฟล์ | เรื่อง |
|---|---|
| `docs/server.md` | **ฝั่งเซิร์ฟเวอร์: การรัน agent, tag, ระบบหลัก, ทีม, ช่องทางเข้า** — การรัน `claude -p`, tag ในคำตอบ, ประชุม, โปรเจกต์, Workspace/งานเสริม, ข้อความ WebSocket, อนุญาตสด, แผนก่อนลงมือ, ทำงานเป็นทีม (ถาม/QA/แบ่งงาน/สายงาน), รูปในแชท, คู่มือโปรเจกต์, snapshot, HTTP ของตัวเปิดแอป, อัปเดตตัวเอง, Tailscale, ปฏิทิน |
| `docs/providers.md` | **ผู้ให้บริการ AI หลายเจ้า** — AI ของออฟฟิศ (`config.ai`, ถามตอนเปิดครั้งแรก, พนักงาน `ownAI`/ตามออฟฟิศ), Codex / Gemini CLI / Ollama / Chat Completions API ต่อพนักงาน, AI ส่วนกลางสำหรับงานข้อความ (`config.textAI`), สิ่งที่ปิดไว้สำหรับเจ้าอื่น (session, โควตา, diff/Undo, รูปแนบ) |
| `docs/cost.md` | **ค่าใช้จ่าย แคช โควตา และโมเดล** — โควตา Claude, ขนาดบทสนทนา, สรุปแล้วเริ่มใหม่, ล้างบทสนทนาที่แคชหมด, ค่าใช้จ่ายจริงต่อรอบ, coldStart, โมเดลตามประเภทงาน, % โควตาต่อข้อความ, บอร์ดกฎ AI · ค่าใช้จ่าย (ถ้าเปลี่ยนกลไกเรื่องเงิน/แคช/โมเดล ต้องแก้การ์ดในบอร์ดด้วย) |
| `docs/worklog.md` | **Log work** — บันทึกงานรายวัน ปฏิทิน แปล 2 ภาษา รวมเรื่องเดียวกัน ย้ายวัน ค้นหา |
| `docs/hub.md` | **ศูนย์กลางระบบ (แผนที่โค้ด, 3D, ค้นโค้ด, ถาม AI, แก้โค้ดในแอป, Source Control, สั่ง Dev, โหมดมือ)** — ลูกโลกโฮโลแกรม, lib/brain.js, hub3d.js, handctl.js/handworker.js, ตรวจทีละเรื่อง, ผลกระทบก่อนอนุมัติ, Monaco editor, lib/git.js |
| `docs/inbox.md` | **กล่องงานเข้า + Chrome extension** — ดึง To-Do จาก เว็บงานของบริษัท และเว็บอื่น, สอนเว็บด้วย AI (lib/inbox.js), ส่วนเสริม `extension/`, ดึงอัตโนมัติ, ดึงโดยไม่เปิด Chrome (token), แยกงานตามระบบ, บอร์ด + AI จัดคิว, แจ้งกลับเว็บต้นทาง, MCP `work_tasks`, ลิงก์ของงาน, คัดทีละงาน, งานซ้ำ |
| `docs/features.md` | **ฟีเจอร์อื่นฝั่งเซิร์ฟเวอร์** — คนที่ถูกลบออกจากทีม, ร้าน plugin, Web Push, เสียง Azure, พูดตอบแบบคุยกับคน, ล็อกหน้าจอ (PIN, lib/lock.js) |
| `docs/office.md` | **ตัววาดออฟฟิศ (`public/office.js`)** — อ่านก่อนแก้ office.js: การฉาย isometric, สถาปัตยกรรมการวาด (cache/dirty rect/adaptive FPS ห้ามทำพัง), ตัวละครทุกแบบ, ผังวงกลม/หลายระดับ, ห้องต่างๆ, หมู่บ้าน, เกม, กฎเวลาเพิ่มของในออฟฟิศ, การเดิน, API ของ Office |
| `docs/ui.md` | **ฝั่ง UI (`public/app.js`)** — แชท (สองแบบ ชวนเพื่อน โทร) เสียง Dock แท็บ มือถือ โน้ตบุ๊ก โทรศัพท์ standup ตั้งค่า แนบรูป คู่มือ ถาดตรวจ PWA |
| `docs/i18n.md` | **หลายภาษา** — public/i18n.js, `npm run i18n` หลังเพิ่มข้อความไทย, งานค้าง |
| `docs/windows.md` | **Windows** — ตัวเปิดแอป launcher.ps1, ไอคอนในถาด, shortcut, ข้อควรระวังเรื่อง .ps1/.cmd, พอร์ต, Edge **(อ่านก่อนแก้ windows/)** |
| `docs/manual.md` | **คู่มือผู้ใช้ (ไทย)** คู่กับ `README.md` / `README.th.md`: ถ้าเปลี่ยนชื่อเมนู ปุ่ม ขั้นตอนแรก สิ่งที่ส่งออกนอกเครื่อง หรือสิ่งที่รันเอง ต้องแก้ทั้งสามไฟล์ (ชื่อเมนูในคู่มือเคยล้าสมัยหลายจุด) ภาพใน `.github/assets/` ถ่ายจากโหมดจำลองด้วยงานตัวอย่าง วิธีถ่ายใหม่และข้อห้ามอยู่ท้าย `docs/ui.md` |
| `docs/config.md` | **รูปแบบ config** — ทุกช่องของ office.config.json และค่า `ao.*` ใน localStorage |
| `docs/history.md` | **ประวัติโดยย่อ** — ลำดับการพัฒนาตั้งแต่ v1 |

**เพิ่ม/แก้ฟีเจอร์**: เขียนรายละเอียดลงไฟล์ใน `docs/` ของเรื่องนั้น (ไม่มีไฟล์ที่ตรง = สร้างใหม่แล้วเพิ่มในตารางนี้) ใน CLAUDE.md ใส่เฉพาะสิ่งที่ต้องรู้ทุกงาน เช่น ข้อควรระวังใหม่ ห้ามเขียนรายละเอียดฟีเจอร์ยาวๆ ที่นี่อีก (เคยโตถึง 326 KB ≈ 120k token ที่ทุกบทสนทนาต้องโหลด)

## 5. การเข้าจากมือถือ (สำคัญมากเรื่องความปลอดภัย)

- พอร์ตหลักฟังที่ 127.0.0.1 เสมอ ช่องทางมือถือเป็น `http.Server` แยกที่ `0.0.0.0:REMOTE_PORT` และเปิดเฉพาะตอน `remote.enabled`
- `isLoopback(req)` ต้องมี Host เป็น localhost / 127.0.0.1 / [::1] / *.localhost (`LOCAL_HOST`, กัน DNS rebinding: 11 ธ.ค. 2026 หน้าเว็บที่ชี้ชื่อตัวเองมา 127.0.0.1 อ่าน key ของส่วนเสริมได้ และตั้ง PIN แรกได้ถ้ายังไม่ได้ตั้ง) และถือว่าคำขอที่มี header `x-forwarded-for`, `tailscale-user-login` หรือ `x-forwarded-host` **ไม่ใช่ local** (กันการข้ามผ่าน `tailscale serve`)
- เครื่องอื่นต้องมี cookie `ao_key` (ได้จาก `?key=` ใน QR, เทียบด้วย timingSafeEqual) ทั้ง HTTP และ WS upgrade (`noServer` + `handleUpgrade`)
- ไฟล์ที่เข้าได้โดยไม่ต้องมีรหัส: icon, manifest, sw.js เท่านั้น
- `remote-*` ทำได้จาก local เท่านั้น
- `keepAwake` บน Windows ใช้ PowerShell เรียก `SetThreadExecutionState`, บน macOS ใช้ `caffeinate`

Tailscale (เข้าโดยไม่ต้องใช้รหัสสำหรับเจ้าของ tailnet) ดู `docs/server.md`

## 6. ข้อควรระวัง (เรียนรู้มาแล้ว)

- **dev server ที่ agent สั่งรันเคยแย่งพอร์ตแอป**: agent รัน `nest start` แล้ว NestJS อ่าน `PORT=4173` ที่สืบทอดมาจากเซิร์ฟเวอร์ ไปฟังที่ `::4173` launcher เปิดเซิร์ฟเวอร์ไม่ขึ้น จึงตัด env ของแอป (`OWN_ENV`: PORT HOST REMOTE_PORT OFFICE_* CLAUDE_BIN MOCK) ด้วย `childEnv()` ก่อนส่งให้ claude และคำสั่งเทสต์ และ launcher ไม่เลือกพอร์ตที่อยู่ใน `Get-Listening` (TcpListener บน 127.0.0.1 ผ่านได้แม้มีโปรแกรมฟังที่ ::)
- **Pin เวอร์ชัน npm** ให้ตรงตัว และเลือกเวอร์ชันที่ออกมาแล้วอย่างน้อย 2 สัปดาห์ (ตอนนี้ ws 8.18.0, node-ical 0.27.2, qrcode 1.5.4, three 0.170.0, @mediapipe/tasks-vision 0.10.14, monaco-editor 0.52.2)
- **แก้ README**: แทนที่ทีละหัวข้อให้ตรงจุด เคยเผลอแทนที่ช่วงกว้างจนหัวข้ออื่นหายไป
- **Playwright**: ถ้า `evaluate` คืนค่าเป็น function จะถูกเรียกทันที ให้ต่อท้ายด้วย `; 0`
- **Sandbox**: `pkill -f <คำ>` อาจฆ่า shell ตัวเอง ให้ใช้ `pgrep -f '^node …'` แล้วค่อย kill
- **ก่อนแพ็ก zip**: ลบ `data/`, `node_modules`, `workspace` ทุกครั้ง เพราะ `data/remote.json` มีรหัสเข้าจากมือถือ และตั้ง `calendar.icsUrl` ใน config กลับเป็นค่าว่าง
- **ตัวเลข FPS ใน sandbox** มาจากการวาดด้วย CPU (ไม่มีการ์ดจอ) จะต่ำกว่าเครื่องจริง เวลารายงานให้บอกเงื่อนไขนี้ด้วย
- **ห้ามใส่อีเมลหรือข้อมูลส่วนตัวของผู้ใช้ในโค้ด**: เก็บใน `data/` เท่านั้น (อีเมลแจ้งเตือน = `data/mail.json`, token เว็บงาน = `data/inbox-auth.json`) ปลั๊กอินความเป็นส่วนตัวบล็อกทุกคำสั่งที่แตะไฟล์ที่มีอีเมลของบัญชี (27 พ.ย. 2026 app.js มี `MAIL_TO` ใส่อีเมลไว้ ทั้ง `node --check` และการทดสอบใช้ไม่ได้จนลบออก)
- **repo นี้เป็น open source (public)** (3 ธ.ค. 2026 เริ่มประวัติใหม่ commit เดียวเพื่อลบรหัสผ่าน/ชื่อบริษัทออก, 11 ธ.ค. 2026 อีกครั้งก่อนเปิด public: ลบ repo บน GitHub แล้วสร้างใหม่ ลบ tag/branch เก่า; ประวัติเก่าอยู่ใน branch `backup/*` ในเครื่องเท่านั้น **ห้าม push branch/tag เหล่านั้น** และห้ามใช้ `git push --all`/`--mirror`/`--tags`): ห้ามใส่ชื่อจริง บริษัท ลูกค้า เว็บงานภายใน (ใช้ "เว็บงานของบริษัท", `tasks.example.com`) รหัสผ่าน/cookie/IP ภายใน ทั้งในโค้ด เอกสาร และ `office.config.example.json` (allowedTools ของเครื่องผู้ใช้เคยมีรหัสผ่านติดมา) ก่อน commit ให้ grep ตรวจ, `installer/build.ps1` ตรวจซ้ำตอนแพ็ก
- **ตัวโหลด `inbox` เป็น whitelist**: ช่องใหม่ใน data/inbox.json ต้องเพิ่มในตัวโหลด (`const inbox = (() => {…})()`) ด้วย ไม่งั้นหายทุกครั้งที่รีสตาร์ท (เคยลืม `auto`: รีสตาร์ทแล้วดึงงานตอนเช้าซ้ำและเปิด Chrome)
- **ดีไซน์ "แสงเดียวทั้งแอป"** (ผู้ใช้เลือกจากภาพร่างและสั่ง "เอาทุกจุดเลย" 22 ธ.ค. 2026, แทนกฎเดิม "แบบนุ่ม ห้ามไล่สี/เรืองแสง"): วัสดุ 3 แบบจากตัวแปรใน style.css บล็อก "the lit look" (ท้ายไฟล์): เคลือบเงา = ปุ่ม (`--en`, ทอง `--gold`, แดง `--ruby`), กระจกฝ้า = ของที่ลอยเหนือออฟฟิศ (`--glass-*`, `--thick-*`), ร่องลึก = ช่องกรอก/สวิตช์ (`--well-*`) ของใหม่ใช้ตัวแปรเหล่านี้ ไม่คิดสูตรเงาเอง **ลูกแก้ว `.orb` และแสงวิ่งขอบ = AI เท่านั้น** ขยับเฉพาะตอน AI ทำงาน ส้มนิ่ง = รอผู้ใช้ ยังห้ามตัวอักษรไล่สี กระจกใหม่ต้องใช้ `var(--glass-blur)` (โหมดประหยัดเครื่องปิดเบลอให้เอง) ดู docs/ui.md "แสงเดียวทั้งแอป"
- **Dock มีสองฝั่ง `.dk-wing` คั่นด้วยลูกแก้วผู้ช่วย `.oa-lift`** (24 ธ.ค. 2026): เพิ่มปุ่มผ่าน `renderZones()` ห้ามเขียน `innerHTML` ของ `#zoneTabs` ทั้งก้อน ลูกแก้วจะหาย ดู docs/ui.md "ลูกแก้วผู้ช่วยกลาง Dock"
- **จอข้างแชท `#chatDesk` มีเว็บจริงอยู่ข้างใน** ห้ามเขียน `innerHTML` ทั้งก้อน เขียนเฉพาะ `.dk-main` ดู docs/ui.md "จอเดียวข้างแชท"
- **ชื่อ class ชนกันข้ามไฟล์** (24 ธ.ค. 2026 เจอ 2 ครั้ง): `.tm-body` ใน team.css ทำขั้นตอนใน terminal เรียงแนวนอน และ `.stop` ของแชท (กว้าง 42px) บีบปุ่ม Stop ในหน้า Server ตั้งชื่อให้เฉพาะ (`.chat-stop`) ใส่กล่องนำหน้า (`.team-flow .tm-body`) และค้นชื่อใน public/ ก่อนใช้ เทสต์ใน `scripts/team.test.js` จับเฉพาะ `tm-`
- **ไอคอนใช้ `ic(name)` ใน app.js เท่านั้น ห้ามใช้ emoji เป็นไอคอน** (unslop 2 ธ.ค. 2026): emoji ได้เฉพาะเนื้อหา (คำพูดในออฟฟิศ เกม) ห้ามตัวอักษรไล่สี อนิเมชันวนกับของที่ไม่ได้กำลังทำงาน รายละเอียด docs/ui.md "unslop"
- **ปุ่มที่มีข้อความ ห้ามมีไอคอนนำหน้า** (ผู้ใช้สั่ง 1 ธ.ค. 2026 "ไม่มีก็ไม่มีไปเลย"): ไม่ใส่ emoji/สัญลักษณ์ (📤 ✨ ▶ ＋ ✓ ‹) หรือ svg หน้าคำบนปุ่ม รวมถึงป้ายที่เปลี่ยนตอนรัน สถานะใช้คำ (เช่น " · แจ้งแล้ว" แทน ✓) ไอคอนใช้ได้เฉพาะปุ่มที่มีแต่ไอคอน (✕, ‹ ›, แถบเครื่องมือ) และลิงก์ย้อนกลับ "←" topbar `.btn-ico` แสดงเฉพาะจอ <360px ที่ซ่อนคำ
- **กล่องงานเข้าแยกตามระบบ (โปรเจกต์)**: งานแต่ละงานมี `home`; หน้าเว็บใช้ `inboxItems()` (ระบบที่เปิดอยู่) / `inboxAll()` (ทุกระบบ), server ใช้ `inHere(x)` / `planCandidates(sys)` ของใหม่ที่อ่านงานในกล่องต้องเลือกให้ถูกตัว รายละเอียดใน `docs/inbox.md`

## 7. งานค้างและไอเดีย

**ยังไม่ได้ทดสอบ**
- บน Windows จริง: launcher, shortcut, keep-awake
- กับ Tailscale จริง
- กับ Claude Code CLI จริงในทุก flow
- ติดตั้ง PWA บนมือถือจริงหลังตั้ง flag
- โหมดฝึกสอน (`public/tour.js`) บนมือถือจริง
- AI Secretary และ Smart Assignment กับผู้ให้บริการจริง รวมถึงให้ Claude Code เรียก MCP `project_web` เองระหว่างทำงาน ดูขอบเขตที่ตรวจแล้วใน `docs/ui.md`
- Live Preview กับเว็บงานจริงของผู้ใช้ และเว็บบนจอโต๊ะแบบจอเดียวหรือโน้ตบุ๊ก (ทดสอบแค่โต๊ะสองจอกับเว็บตัวอย่าง)
- ติดตั้งจาก `DesksideOffice-Setup-0.4.0.exe` จริง
- อนุญาตสด + แผนก่อนลงมือ ทดสอบกับ Claude Code จริงแค่เคสง่าย (haiku, 1 คำสั่ง) ยังไม่ได้ลองกับ Edit นอกโฟลเดอร์ WebFetch หรือ MCP tool อื่น
- live diff / ย้อนการแก้ / ค่าใช้จ่าย กับ Claude Code CLI จริง (ทดสอบแค่โหมดจำลอง + unit test ของ `lib/changes.js`) โดยเฉพาะว่า CLI ส่ง `tool_use_result` มาหรือไม่
- เทสต์ (CI) กับคำสั่งจริงบน Windows
- Log work กับ Claude Code จริง (agent ใส่ [[LOG]] สม่ำเสมอไหม)
- Web Push ส่งถึงมือถือจริง + ปุ่มอนุญาตใน notification (ทดสอบแค่เข้ารหัส/ลายเซ็น และ FCM ตอบ endpoint ปลอมแล้วลบเครื่องออก)

**ถ้า IT ปิดการ publish ปฏิทิน**: ทำทาง Microsoft Graph API (ต้องให้ IT ลงทะเบียนแอป)

**ไอเดียที่เสนอไว้ ยังไม่ได้ทำ**
- แฟ้มบนโต๊ะหัวหน้า + เหรียญตา (มีภาพร่างแล้ว รอผู้ใช้ตัดสินใจ ห้ามเริ่มเอง ต้องอยู่ในหน้าออฟฟิศเดิม)
- แต่งห้องเอง (ลากวางเฟอร์นิเจอร์)
- git worktree ต่อคน + PR ไปวางที่โต๊ะ reviewer
- Whisper ในเครื่องแทน Web Speech
