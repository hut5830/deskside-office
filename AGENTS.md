# AGENTS.md: คู่มือสำหรับ AI ทุกตัวที่มาช่วยทำ Deskside Office

ใช้ได้กับ Codex, Gemini CLI, Cursor, Copilot หรือ AI อื่น (Claude Code อ่าน `CLAUDE.md` เองอยู่แล้ว)
ไฟล์นี้มีแค่วิธีเริ่มและกฎที่ห้ามพลาด ความรู้เต็มอยู่ใน [`CLAUDE.md`](CLAUDE.md) และ `docs/`

**โปรเจกต์นี้คืออะไร:** เว็บแอปที่รันในเครื่อง (Node.js 22+, WebSocket, JavaScript ล้วน ไม่มี framework และไม่มีขั้น build) ทำให้ AI ที่เขียนโค้ดกลายเป็นพนักงานในออฟฟิศ isometric ผู้ใช้สั่งงาน ตรวจงาน และอนุญาตคำสั่งจากหน้าเว็บ

**สถานะล่าสุด (24 ธ.ค. 2026):** ออกเวอร์ชัน 0.4.0 แล้ว (ผู้ช่วย Office AI, จัดทีม, Live Preview, โหมดฝึกสอน, หน้าตั้งค่าใหม่) ดูลำดับที่มาใน `docs/history.md` ข้อท้ายๆ สิ่งที่ยังไม่ได้ทดสอบและไอเดียที่รอผู้ใช้ตัดสินใจอยู่ใน `CLAUDE.md` ข้อ 7 **ไอเดียในรายการนั้นห้ามเริ่มเอง**

## 1. ก่อนแตะโค้ด

1. อ่าน `CLAUDE.md` ให้จบ (ราว 32 KB) โดยเฉพาะตารางไฟล์ในข้อ 3 และข้อควรระวังในข้อ 6
2. อ่านไฟล์ใน `docs/` ของระบบที่จะแก้ ตารางในข้อ 4 ของ `CLAUDE.md` บอกว่าเรื่องไหนอยู่ไฟล์ไหน หลายไฟล์ใหญ่เกิน 100 KB (`ui.md`, `office.md`, `inbox.md`) ให้ค้นชื่อฟังก์ชันหรือชื่อปุ่มแล้วอ่านเฉพาะหัวข้อนั้น
3. รัน `git status` และ `git diff --stat` ดูงานที่ค้างอยู่ ของที่ยังไม่ commit คืองานของผู้ใช้หรือ AI ตัวอื่น **ห้ามย้อน ลบ หรือเขียนทับ** (ห้าม `git checkout --`, `git reset --hard`, `git stash`, `git clean`)

## 2. กฎที่ห้ามพลาด

**ความเป็นส่วนตัว (repo นี้เป็น public)**
- ห้ามใส่ชื่อจริง อีเมล บริษัท ลูกค้า เว็บงานภายใน IP รหัสผ่าน cookie token หรือ path ของเครื่องผู้ใช้ ในโค้ด เอกสาร และ commit (ใช้ "เว็บงานของบริษัท", `tasks.example.com`)
- `data/` และ `office.config.json` เป็นข้อมูลจริงของผู้ใช้ ห้าม commit ห้ามคัดลอกเนื้อหาไปที่อื่น และห้ามใช้ทดสอบ

**Git**
- commit, push หรือออก release เฉพาะเมื่อผู้ใช้สั่งในรอบนั้น
- ห้าม push branch หรือ tag `backup/*` และห้ามใช้ `git push --all`, `--mirror`, `--tags` (ประวัติเก่ามีข้อมูลส่วนตัว)
- ไม่ใส่ชื่อ AI เป็นผู้ร่วมเขียน (`Co-Authored-By`) ใน commit และ PR
- release notes (`.github/release-notes/v<version>.md`) เขียนเป็นภาษาอังกฤษเท่านั้น

**เครื่องของผู้ใช้**
- แอปที่ผู้ใช้เปิดใช้จริงอยู่ที่พอร์ต **4173** (มือถือ 4273) ห้ามปิด รีสตาร์ต หรือทดสอบบนพอร์ตนั้น ปิดได้เฉพาะ process ที่คุณเปิดเอง โดยใช้ PID
- ห้ามเปิดหรือรันสคริปต์บนเว็บงานของผู้ใช้โดยไม่ถามก่อน
- การทดสอบต้องไม่เรียก AI จริง ใช้ `--mock` (`npm run i18n` เป็นข้อยกเว้น ดูข้อ 4)

**UI**
- ข้อความเป็นภาษาไทย ศัพท์เทคนิคใช้อังกฤษได้
- ปุ่มที่มีข้อความห้ามมีไอคอนหรือ emoji นำหน้า ไอคอนใช้ `ic(name)` ใน `public/app.js` เท่านั้น
- สี เงา และกระจกใช้ตัวแปรใน `public/style.css` บล็อก "the lit look" ห้ามตัวอักษรไล่สี ลูกแก้ว `.orb` และแสงวิ่งขอบใช้กับ AI เท่านั้น และขยับเฉพาะตอนทำงานจริง
- Dock มีสองฝั่ง `.dk-wing` คั่นด้วยลูกแก้วผู้ช่วย `.oa-lift` เพิ่มปุ่มผ่าน `renderZones()` ห้ามเขียน `innerHTML` ของ `#zoneTabs` ทั้งก้อน
- จอข้างแชท `#chatDesk` มีแท็บ โค้ด | เว็บ เขียนได้เฉพาะ `.dk-main` เปิดเว็บผ่าน `openWeb()` ใน `public/app.js` สวิตช์ Live = แบ่งหน้าต่างครึ่งซ้ายขวา ปิดแชทแล้วเว็บยังอยู่บนจอที่โต๊ะพนักงาน
- ชื่อ class ใหม่ต้องเฉพาะเจาะจง ห้ามใช้คำกลางๆ เดี่ยวๆ (`.stop`, `.body`) และตั้งกฎให้อยู่ใต้กล่องของตัวเอง เช่น `.team-flow .tm-body` เพราะ CSS ทุกไฟล์ใช้ร่วมกันทั้งหน้า ค้นชื่อก่อนใช้ทุกครั้ง (เคยทำ terminal และปุ่มหน้า Server พัง)
- หน้าจัดทีมไม่มีตัวเลือกโมเดลและเว็บ ผู้ใช้สั่งตัดออก งานใช้โมเดลของพนักงานเหมือนสั่งงานปกติ
- โหมดฝึกสอน (`public/tour.js`) เป็นบทสอนเท่านั้น ห้ามทำเป็นหน้าแรก
- เปลี่ยนหน้าตาครั้งใหญ่: ทำภาพร่างให้ผู้ใช้เลือกก่อน

## 3. วิธีแก้ไฟล์

- ไฟล์ส่วนใหญ่เป็น **CRLF** (`server.js`, `public/app.js`, `public/style.css`, `public/index.html`) บางไฟล์เป็น LF (เช่น `public/tour.js`, `docs/history.md`) ตรวจก่อนแล้วคงแบบเดิมของไฟล์นั้น (`git ls-files --eol <ไฟล์>` git บน Windows อาจเปลี่ยนให้หลัง commit) ไฟล์ `.ps1` ต้องเป็น UTF-8 **มี BOM** และ CRLF, `.sh` เป็น LF
- `server.js`, `app.js`, `office.js` ยาวราว 9,000–13,500 บรรทัด ค้นแล้วแก้เฉพาะจุด ห้ามเขียนใหม่ทั้งไฟล์ และห้ามรัน formatter
- แก้ด้วยสคริปต์ JavaScript: ใช้ `s.replace(a, () => b)` เพราะ `$$` ในข้อความแทนที่กลายเป็น `$`
- ไฟล์ใหม่ที่หน้าเว็บโหลด ต้องเพิ่มใน `PAGE_FILES` ของ `server.js` และใน `FILES` ของ `scripts/i18n-extract.js` ถ้ามีข้อความไทย
- ช่องใหม่ใน `data/inbox.json` ต้องเพิ่มในตัวโหลด `const inbox` ด้วย ไม่งั้นหายตอนรีสตาร์ต
- แพ็กเกจ npm ใหม่: ถามผู้ใช้ก่อน pin เวอร์ชันตรงตัว และเลือกเวอร์ชันที่ออกมาแล้วอย่างน้อย 2 สัปดาห์

## 4. ทดสอบ

เปิดออฟฟิศทดลองที่แยกจากของจริง (config และข้อมูลใหม่ในโฟลเดอร์ชั่วคราว ไม่เรียก AI):

```powershell
# PowerShell
$t = Join-Path $env:TEMP 'deskside-test'; New-Item -ItemType Directory -Force $t | Out-Null
$env:PORT='4395'; $env:OFFICE_CONFIG="$t\config.json"; $env:OFFICE_DATA="$t\data"; node server.js --mock
```

```bash
# bash (บน Git Bash ใช้ path แบบ C:/... แทน /tmp)
mkdir -p /tmp/deskside-test
PORT=4395 OFFICE_CONFIG=/tmp/deskside-test/config.json OFFICE_DATA=/tmp/deskside-test/data node server.js --mock
```

แล้วเปิด http://localhost:4395 ห้ามใช้ `npm run mock` เปล่าๆ บนเครื่องผู้ใช้ เพราะใช้พอร์ต 4173 และข้อมูลจริง

```bash
node --check <ไฟล์ .js ที่แก้>
node scripts/providers.test.js
node scripts/model-list.test.js
node scripts/ai-accounts.test.js
node --test scripts/changes-git.test.js scripts/follow.test.js scripts/team.test.js scripts/servers.test.js scripts/office-ai.test.js
```

- แก้ CSS หรือกล่องที่ใช้ร่วมกัน: เปิดดูหน้าต่างอื่นที่ใช้ class เดียวกันด้วย ไม่ใช่เฉพาะหน้าที่แก้
- แก้ Live Preview: ลองกับหน้าเว็บที่ขยับตลอดด้วย หน้านิ่งจับบั๊กภาพยืดไม่ได้
- แก้ UI: เปิดดูจริงที่ 1440×900, 390×844 และ 844×390 (วิธีคุม Chrome headless อยู่ใน `CLAUDE.md` ข้อ 2)
- เพิ่มหรือแก้ข้อความไทย: ต้องรัน `npm run i18n` ซึ่งเรียก Claude Code และมีค่าใช้จ่ายเล็กน้อย ถ้าเครื่องคุณใช้ Claude ไม่ได้ ให้เขียนในรายงานว่ายังไม่ได้แปล

## 5. ทำงานพร้อม AI ตัวอื่น

- หนึ่งงานต่อ AI หนึ่งตัว ตกลงกับผู้ใช้ก่อนว่าใครแก้ระบบไหน ไฟล์ใหญ่ทั้งสาม (`server.js`, `app.js`, `style.css`) มักถูกแตะพร้อมกัน ให้อ่านส่วนที่จะแก้ใหม่ก่อนเขียนทุกครั้ง
- เจอการแก้ที่ไม่ใช่ของคุณในจุดเดียวกัน ให้หยุดแล้วถามผู้ใช้
- เจอบั๊กนอกงานที่ได้รับ ให้รายงาน ไม่ต้องแก้เอง

**เสร็จงานต้องมีครบ**
1. ทดสอบตามข้อ 4
2. อัปเดต `docs/` ของระบบนั้น ถ้าเปลี่ยนชื่อปุ่ม เมนู หรือขั้นตอนแรก แก้ `docs/manual.md`, `README.md`, `README.th.md` ด้วย `CLAUDE.md` ใส่เฉพาะเรื่องที่ต้องรู้ทุกงาน
3. รายงานผู้ใช้เป็นภาษาไทยสั้นๆ 3–5 บรรทัด: ทำอะไร ทดสอบอะไรแล้ว **อะไรยังไม่ได้ทดสอบ** และผู้ใช้ต้องทำอะไรต่อ

## 6. งานประเภทไหนเริ่มที่ไหน

| อยากแก้ | โค้ด | อ่านก่อน |
|---|---|---|
| การรัน AI, tickets, ประชุม, สิทธิ์ | `server.js`, `lib/permit-mcp.js` | `docs/server.md` |
| โมเดลออฟฟิศ (`config.ai`), Codex, Gemini, Ollama, บัญชี AI | `lib/providers.js`, `lib/ai-http.js`, `lib/ai-accounts.js` | `docs/providers.md` |
| โควตา แคช ค่าใช้จ่าย | `server.js` | `docs/cost.md` |
| ตัวละคร Office AI ทั้ง 10 แบบ (เริ่มด้วยโมจิ) | `public/office-ai.js`, `public/office-ai-art.js`, `public/office-ai-folk.js`, `public/office-ai.css`, `scripts/office-ai.test.js` | [ตัวละครและสถานะงาน](docs/ui.md#ตัวละคร-office-ai) · [ฐานลอยทะลุผนังและสเกลจอ](docs/office.md#office-ai-position) |
| AI Secretary, Smart Assignment, Live Preview | `public/team.js`, `public/team.css`, `lib/team.js`, `lib/live-preview.js`, `lib/servers.js`, `server.js`, จอข้างแชท `renderDesk()` ใน `public/app.js`, จอบนโต๊ะ `setDeskWeb()` ใน `public/office.js` | [ขั้นตอนใช้งาน](docs/manual.md), [หน้าจอและผลทดสอบ](docs/ui.md), [Server และพอร์ต](docs/server.md) |
| หน้าจอ แชท ตั้งค่า มือถือ | `public/app.js`, `public/style.css` | `docs/ui.md` |
| ภาพออฟฟิศ ตัวละคร 3D | `public/office.js`, `public/office3d.js` | `docs/office.md` |
| กล่องงานเข้า บอร์ด ส่วนเสริม Chrome | `lib/inbox.js`, `extension/` | `docs/inbox.md` |
| แผนที่โค้ด Source Control | `lib/brain.js`, `lib/git.js`, `public/hub3d.js` | `docs/hub.md` |
| Log work | `server.js`, `public/app.js` | `docs/worklog.md` |
| ภาษา | `public/i18n.js`, `scripts/i18n-*.js` | `docs/i18n.md` |
| ตัวเปิดแอป ตัวติดตั้ง release | `windows/`, `installer/` | `docs/windows.md`, `CONTRIBUTING.md` |

แก้กฎในไฟล์นี้เมื่อไร ให้ตรวจว่าตรงกับ `CLAUDE.md` ด้วย ถ้าขัดกันให้ยึด `CLAUDE.md`
