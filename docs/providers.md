# ผู้ให้บริการ AI หลายเจ้า (Codex, Gemini, Ollama, Chat Completions API)

คู่มือผู้ใช้อยู่ใน `docs/manual.md` "เลือก AI ให้พนักงานแต่ละคน" ไฟล์นี้เป็นฝั่งโค้ด

## ไฟล์

| ไฟล์ | หน้าที่ |
|---|---|
| `lib/ai-http.js` | `catalog` ของผู้ให้บริการทั้งหมด (`claude`, `codex`, `gemini`, `ollama` + ปลายทาง HTTP ที่ `register`), `complete()` เรียก API แบบ `chat` (`/v1/chat/completions`, ส่ง `reasoning_effort`) หรือ `ollama` (`/api/chat`, ส่ง `think`) ไม่ stream, `cost: 0` เสมอ |
| `lib/providers.js` | `external(a)` = provider ไม่ใช่ claude, `canWrite(a)` = codex/ollama และ `providerWrite === true`, `validate(provider, model)`, `command()` สร้างคำสั่ง CLI, `runProvider()` รันหนึ่งรอบ, `launchCli()` หา exe/cmd บน Windows |
| `lib/model-list.js` | `createModelList(launch, kill)`: `list(provider, refresh)` ดึงรายชื่อโมเดล (แคช 5 นาที), `levels(provider, model)` ระดับ Effort ต่อโมเดล, `validate(provider, model, effort)` |
| `scripts/providers.test.js`, `scripts/model-list.test.js` | `node scripts/<ชื่อ>.test.js` (node:test) |

## การรันแต่ละเจ้า

- **codex**: `codex exec --json --ephemeral --skip-git-repo-check --sandbox read-only|workspace-write [-c model_reasoning_effort=…] -` prompt ส่งทาง stdin อ่าน event `item.completed`/`turn.completed`/`turn.failed`
- **ollama** (ผ่าน Codex CLI): เหมือน codex + `--oss --local-provider ollama` ต้องใส่ชื่อโมเดล
- **gemini**: `gemini --approval-mode plan --output-format json` วางแผนอย่างเดียว ไม่มี Effort
- **local** (Ollama · Direct) และ **compatible** (Chat Completions, `OFFICE_AI_URL` + `OFFICE_KEY_API`): ข้อความอย่างเดียว อ่านหรือแก้ไฟล์ไม่ได้
- ปลายทางเพิ่มเติม: `data/ai-providers.json` `{providers:{id:{label,url,keyEnv,format,efforts,modelEfforts,modelsPath}}}` โหลดตอนเปิดเซิร์ฟเวอร์ URL ต้องเป็น HTTPS หรือ HTTP ของเครื่องเดียวกัน คีย์อยู่ในตัวแปร `OFFICE_KEY_*` เท่านั้น (ห้ามรับ URL หรือคีย์จากงาน)
- ตัวหา CLI: `CLAUDE_BIN`, `CODEX_BIN`, `GEMINI_BIN` ถ้าไม่ตั้ง หาใน PATH, `%USERPROFILE%\.local\bin`, `%APPDATA%\npm` และ Codex Desktop จาก Microsoft Store (`findDesktopCli`) ไฟล์ .cmd เรียกผ่าน cmd ได้เฉพาะอาร์กิวเมนต์ที่ผ่าน regex
- รายชื่อโมเดล: claude อ่าน `control_response` ของ stream-json, codex ใช้ `app-server` `model/list`, gemini ใช้ ACP (`--acp`) หรือ Gemini API ถ้ามี `GEMINI_API_KEY`, Ollama `/api/tags` + `/api/show`, HTTP `GET /v1/models` (หรือ `modelsPath`)

## บัญชี AI (`lib/ai-accounts.js`)

- ต่อผู้ให้บริการ CLI (claude, codex, gemini): บัญชีหลัก `main` = การล็อกอินปกติของเครื่อง (ไม่ตั้ง env) + บัญชีเพิ่ม `a…` แต่ละบัญชีมีโฟลเดอร์ `data/ai-accounts/<id>` ส่งเป็น `CLAUDE_CONFIG_DIR` / `CODEX_HOME` Gemini มีบัญชีเดียว รายการและบัญชีที่ใช้อยู่เก็บใน `data/ai-accounts.json` `{active:{claude,codex,gemini}, list:[{id,provider,name}]}`
- **ใช้ทีละบัญชีต่อผู้ให้บริการ**: `childEnv()` ใส่ env ของบัญชีที่ใช้อยู่ (`accountEnv = accounts.env`) ให้ทุกโปรแกรมที่ออฟฟิศเปิด จึงครอบคลุมงานพนักงาน งานข้อความ รายการโมเดล ข่าว ฯลฯ `credPath()` อ่านโควตาจากบัญชี Claude ที่ใช้อยู่
- Sign in: Windows เขียน `data/ai-accounts/signin-<provider>-<id>.cmd` (ตั้ง env แล้ว `call "<cli>" auth login` / `login` / `gemini`) แล้ว `start` เป็นหน้าต่าง console ให้ CLI ทำ OAuth ในเบราว์เซอร์เอง ที่อื่นรันคำสั่ง login เบื้องหลัง จากนั้น `watch()` เช็กสถานะทุก 3 วินาทีนาน 5 นาที ออฟฟิศไม่เห็นรหัสผ่านหรือ token
- สถานะ: claude = `claude auth status --json` (loggedIn, email, subscriptionType), codex = อ่าน `auth.json` (email/plan จาก id_token) ไม่มีไฟล์ = `codex login status`, gemini = `~/.gemini/oauth_creds.json` / `GEMINI_API_KEY` ไม่พบ CLI = `missing` (ไม่มีปุ่ม Sign in)
- WS `{t:'ai-account', op: refresh|signin|cancel|signout|add|rename|remove|use, provider, id, name}` เครื่องหลักเท่านั้น ส่งกลับ `{t:'ai-accounts', accounts}` เฉพาะ client ในเครื่อง (`config.accounts` ใน snapshot เป็น null สำหรับมือถือ เพราะมีอีเมล)
- `use`: `accountBusy` รอคนที่ใช้ CLI นั้นว่าง `accountSwitched`: ล้างรายการโมเดลที่แคช, Claude = ล้าง session/sessions/bases ของทุกคนที่ใช้ Claude (บทสนทนาอยู่ในโฟลเดอร์ของบัญชี) + อ่านโควตาใหม่ `remove` ลบโฟลเดอร์ของบัญชี (ลบบัญชีที่ใช้อยู่ไม่ได้)
- บัญชีเพิ่มของ Claude เริ่มจากโฟลเดอร์ว่าง: skill/plugin/การตั้งค่าใน `~/.claude` ของบัญชีหลักไม่ตามไป
- **ดีไซน์ส่วนนี้ยกเว้นกฎแบบนุ่ม/ห้ามไล่สี** (ผู้ใช้สั่ง 17 ธ.ค. 2026 "ไม่ต้องสนใจกฏสำหรับส่วนนี้"): แต่ละ AI มีสีประจำ `--hue`/`--hue-2` (`.ai-<kind>`, `.ai-k-<kind>`, `[data-kind]`, ลงทะเบียนด้วย `@property` เพื่อให้เปลี่ยนสีแบบนุ่ม) โลโก้เป็นเม็ดไล่สีมีเงาวาว การ์ดที่เลือกและแสงด้านบนของหน้าต่างเลือก AI (`#aiFirstDialog[data-kind]`, `#officeAiCard[data-kind]`) เปลี่ยนเป็นสีของตัวที่เลือก ใช้เฉพาะส่วนเลือก AI / บัญชี AI / โลโก้ ส่วนอื่นของแอปยังใช้กฎเดิม
- โลโก้: `aiLogo(k, cls)` ใน app.js ขนาด xs/ปกติ/lg/xl (ภาพวาดเอง ไม่ใช่โลโก้จริงของบริษัท) `ai-claude/codex/gemini/ollama/api` ใช้ในการ์ดเลือก AI (`aiCardsHTML`), บัญชี AI, หัวแชท, roster (`.m-ai`), ป้ายโมเดลในฟอร์มพนักงาน
- ทดสอบ: `node scripts/ai-accounts.test.js` และ headless Chrome + `CLAUDE_BIN` ปลอม (`auth login` เขียนไฟล์, `auth status` อ่านไฟล์) ผ่าน: การ์ดแสดงอีเมล, เพิ่มบัญชี → หน้าต่าง Sign in → สถานะเปลี่ยนเอง, สลับบัญชี ยังไม่ได้ลองกับ `claude auth login` / `codex login` จริง

## AI ของออฟฟิศ (`config.ai`)

- `{provider, model, effort, write}` ไม่มีค่า = ยังไม่เคยเลือก: หน้าเว็บ (เครื่องหลักเท่านั้น) เปิด `#aiFirstDialog` (`askOfficeAI` หลัง snapshot) ส่ง WS `{t:'office-ai', ai}` ถ้าเลือก Claude ส่ง model/effort ไปตั้ง `config.claude.model/effort` แทน
- **AI ที่ยังไม่ Sign in ถูกปิดจนกว่าจะ Sign in** (ผู้ใช้สั่ง 17 ธ.ค. 2026): `aiOpen(p)` = `gateOf` เป็น in / free / unknown (อ่านสถานะไม่ได้ = ไม่ล็อก) การ์ดเจ้าที่ปิด (`.ai-vendor.off`) เป็นสีเทา เลือกไม่ได้ มีปุ่ม Sign in บนการ์ด (`data-card-signin`) หรือป้าย ยังไม่ติดตั้ง / รอ Sign in / กำลังตรวจ ทางเชื่อมต่อ (`.ai-via-opt.off`) และตัวเลือกผู้ให้บริการในฟอร์มพนักงาน (`fillAgentProviders`) ก็ปิดแบบเดียวกัน (ตัวที่ใช้อยู่ยังแสดง) หน้าต่างแรกสั่ง `refresh` บัญชีทุกครั้งที่เปิด server: `signinLock(p)` ใน `execRun` ไม่รันงานของ AI ที่ตรวจแล้วว่ายังไม่ติดตั้งหรือยังไม่ Sign in (ตอบเป็น error บอกทางแก้) ยกเว้น `--mock` และ Claude ตอนจำลอง Gemini CLI หยุดเฉพาะตอนยังไม่ติดตั้ง (Sign in ผ่าน env/Vertex/Cloud Shell ได้ ออฟฟิศมองไม่เห็นทั้งหมด)
- **ขั้นตอนเลือก (แบบ Cline/Zed)**: `makeChooser()` ใน app.js ใช้ทั้งหน้าต่างแรกและการ์ดในตั้งค่า การ์ดมีแค่เจ้า (`VENDORS`: Claude, ChatGPT, Gemini, Ollama, API อื่น ไม่โชว์เจ้าที่ไม่มี provider) และป้ายสถานะ (`gateOf`: in / out / wait / missing / free) ยังไม่เลือกอะไรตอนเปิดครั้งแรก กดเจ้าแล้วแผงด้านล่างเปิด: เจ้าที่มีหลายทาง (Ollama: ผ่าน Codex CLI / ต่อตรง, API หลายปลายทาง) เลือกทางก่อน แล้ว **ช่องโมเดลเปิดเฉพาะตอน Sign in แล้ว** (หรือเจ้าที่ไม่ต้อง Sign in) ไม่งั้นแสดงปุ่ม Sign in + ตรวจอีกครั้ง (ยังไม่ติดตั้ง = วิธีติดตั้ง) ปุ่ม "เริ่มใช้" กดไม่ได้จนพร้อม Sign in เสร็จแล้ว (`ai-accounts` จาก server) แผงรีเฟรชและเปิดช่องโมเดลเอง ในตั้งค่า ถ้าเจ้าที่เลือกยังไม่พร้อม จะไม่ส่ง `officeAI` (ค่าเดิมคงอยู่)
- ตั้งค่า → AI และบัญชี การ์ด `#officeAiCard` ส่ง `officeAI` ไปกับ `save-settings` (บันทึกหน้าตั้งค่าครั้งเดียว = ถือว่าเลือกแล้ว)
- พนักงาน `ownAI` false = ตามออฟฟิศ: `followOffice(a, config.ai)` เขียน provider/model/effort/providerWrite ให้ตรงกับออฟฟิศ (เก็บโมเดล Claude ของคนนั้นใน `claudeBrain` และคืนให้ตอนออฟฟิศกลับเป็น Claude) จึงไม่ต้องแก้จุดที่อ่าน `a.provider` ทั้งหมด ใต้ออฟฟิศ Claude คนที่ตามออฟฟิศยังตั้งโมเดล Claude ของตัวเองได้
- ค่าเดิม: พนักงานที่ไม่มี `ownAI` = provider ไม่ใช่ claude ถือเป็นของตัวเอง ที่เหลือตามออฟฟิศ
- `officeAIBusy` ห้ามเปลี่ยนถ้าคนที่ provider/สิทธิ์จะเปลี่ยนกำลังทำงาน รอคิว หรือประชุม `setOfficeAI` ล้าง session ของคนที่ provider เปลี่ยน + log `newSession`
- ฟอร์มพนักงาน: ตัวเลือกแรก `''` = "ตามออฟฟิศ · X" (`agProv()`/`agParked()`), ออฟฟิศไม่ใช่ Claude = ซ่อนช่องโมเดล (`setupModelSelect().park()`) เปลี่ยนโมเดลจากเมนู ⋯ ในแชทตอนตามออฟฟิศที่ไม่ใช่ Claude = กลายเป็น `ownAI`
- ทดสอบ: headless Chrome + `--mock` (เลือก ChatGPT → ทุกคนที่ตามออฟฟิศเป็น codex, คนที่ตั้ง codex เองไม่เปลี่ยน, รีโหลดไม่ถามซ้ำ, กลับเป็น Claude แล้วโมเดลรายคน (sonnet) กลับมา) ยังไม่ได้ลองรันงานจริงกับ Codex/Gemini หลังเปลี่ยนทั้งออฟฟิศ

## ใน server.js

- พนักงานมี `provider` (ค่าเริ่มต้น `claude`) และ `providerWrite` การ์ดดูที่ `normalizeConfig` / `sanitizeAgentInput` provider ที่ถูกลบจาก ai-providers.json แสดงเป็น "(ไม่พบการตั้งค่า API)" แทนการส่งไปเจ้าอื่นเงียบๆ
- `execRun`: ถ้า `ai.external(agent)` และไม่ใช่ `--mock` เรียก `ai.runProvider` แทน `claude -p` ก่อนแก้ไฟล์ขอสิทธิ์ `WorkspaceWrite` ครั้งเดียวต่อรอบ (ไม่มี "อนุญาตเสมอ" ไม่ข้ามด้วย `allowedTools`) โหมด plan ประชุม และรีวิวเป็นอ่านอย่างเดียว
- ไม่มี session ต่อเนื่อง: `startTask` ล้าง `sessionId`/`memo` และใส่ `recapOf(providerHistory(...))` = ข้อความล่าสุดไม่เกิน 8 ข้อความของ provider เดียวกันในโฟลเดอร์เดียวกัน นับตั้งแต่ log `newSession` ล่าสุด (เริ่มบทสนทนาใหม่ / เปลี่ยน provider)
- **โควตา Codex** (`quotas.codex`, `refreshCodexQuota`, ส่งเป็น WS `quotas`): รูปแบบเดียวกับ `limits` ของ Claude อ่านจาก `https://chatgpt.com/backend-api/wham/usage` (endpoint ที่ Codex เองใช้ ไม่มีเอกสารทางการ อาจเปลี่ยนได้) ด้วย `tokens.access_token` + `account_id` ใน auth.json ของบัญชีที่ใช้อยู่ (token อยู่ใน server เท่านั้น) อ่านไม่ได้ = อ่าน `rate_limits` ล่าสุดจาก log `sessions/YYYY/MM/DD/*.jsonl` ของ Codex (8 วัน) อ่านทุก 5 นาทีเฉพาะตอนมีคนใช้ Codex (`codexInUse`) + 20 วิหลังงาน Codex จบ + ปุ่มรีเฟรช + สลับบัญชี 429/401 รอ 10 นาที หน้าเว็บ: แผงค่าใช้จ่ายแสดงโควตาทุก AI ที่มีคนใช้ (`QUOTA_AI`), ชิปโควตาและแบตมือถือตาม AI ของออฟฟิศ (`mainQuota`, ไม่มีโควตาให้อ่าน = Claude) Gemini CLI / API ไม่มีโควตาให้อ่าน ≈% ใต้คำตอบยังเป็นของ Claude เท่านั้น ทดสอบกับบัญชี Codex จริงในเครื่อง (Plus) แล้ว
- ปิดสำหรับ provider อื่น: ≈% โควตาใต้คำตอบ (`q0`), `reachOf` (skill/connector), โหมดแยกทีละงานของ QA (`testOn`), สรุปบทสนทนา (`chatCompact` ปิดใน UI), รูปแนบ (error)
- **บันทึกการแก้จาก git** (22 ธ.ค. 2026, `gitWrites`/`gitRecord` ใน server.js, `gitRunChanges` ใน lib/git.js): รอบที่เจ้าอื่นแก้ไฟล์ได้ (Codex/Ollama เปิดสิทธิ์เขียน ไม่ใช่ plan/ประชุม/รีวิว/โทร ไม่ใช่ `--mock`) `startTask` เก็บ `gitSnap(cwd, true)` (รวมเนื้อไฟล์ที่ค้างแก้อยู่ ≤512 KB/ไฟล์ รวม ≤8 MB) พอจบรอบ (ก่อน `finishTask`) เทียบกับตอนนี้: ไฟล์ที่ size/mtime ขยับ = เทียบกับเนื้อก่อนรอบ (หรือ HEAD ถ้าก่อนรอบไม่ได้แก้, ไฟล์ใหม่ = ว่าง) ด้วย `git diff --no-index -U2` แล้ว `recordChange` แบบเดียวกับ Edit ของ Claude (tool `git`, undo = `restore` เนื้อเดิม / `delete` ไฟล์ใหม่, CRLF ตาม working copy) ทุกอย่างที่อ่านการแก้ของออฟฟิศจึงใช้ได้: diff/Undo, ที่มาของการแก้, QA, `[[SEND]]`, Log work, เทสต์หลังแก้ ข้อจำกัด: ไม่มี diff สดระหว่างทำ (บันทึกตอนจบรอบ), ไฟล์ไบนารี/ใหญ่ >2 MB/ไฟล์ที่ค้างแก้ก่อนรอบแต่ใหญ่เกินเก็บ ข้าม, โฟลเดอร์ไม่มี git ไม่บันทึก, ไฟล์ที่พนักงานอื่นบันทึกไว้ระหว่างรอบถูกตัดออก แต่เจ้าอื่นสองคนในโฟลเดอร์เดียวพร้อมกันแยกไม่ออก ทดสอบ: Codex ปลอม (`CODEX_BIN` = สคริปต์ที่แก้ไฟล์แล้วพิมพ์ JSON แบบ `codex exec --json`) ใน repo ซ้อนที่มีไฟล์ค้างแก้: บันทึก 2 ไฟล์ (แก้ + ใหม่) ไฟล์ที่ค้างไม่ติด, diff-get/ที่มาของการแก้/Log work มีไฟล์ครบ, Undo คืนไฟล์และลบไฟล์ใหม่ ยังไม่ได้ลองกับ Codex จริง
- ชวนเพื่อนเข้าแชทข้ามเจ้า: คุยกันผ่านข้อความที่ออฟฟิศส่งให้ (คำสั่ง คำตอบ diff) และ "ความจำพื้นฐาน" ที่สรุปจาก log ของออฟฟิศตอนชวน (`makeBrief` ดู docs/ui.md) เหมือนกันทุกเจ้า diff: เจ้าของแชทที่ออฟฟิศไม่ได้บันทึกการแก้ (เจ้าอื่นนอกจาก Claude หรือแก้ด้วยคำสั่ง) ใช้ git แทน (22 ธ.ค. 2026): `startTask` ของรอบแชทที่มี guest เก็บ `gitSnap(cwd)` (lib/git.js: ไฟล์ที่ git เห็นว่าเปลี่ยน + size:mtime ทุก repo ในโฟลเดอร์ รวม repo ซ้อน) ใน `gitBefore` (Map ไม่ลง state, ≤20) แล้ว `inviteGuests` (async) ที่ไม่มี changeset เรียก `gitRunDiff` = ไฟล์ที่ใหม่ในรายการหรือ size/mtime ขยับ + `git diff HEAD` (ไฟล์ใหม่ = 60 บรรทัดแรก) ≤6000 ตัว บอก guest ว่าเทียบกับ commit ล่าสุด และไฟล์ไหนมีที่แก้ค้างไว้ก่อนรอบนี้ปน ไม่มี git = "ไม่ได้แก้ไฟล์ (หรือแก้แต่ออฟฟิศไม่เห็น)" ข้อจำกัด: guest ที่เป็น Ollama/API อ่านไฟล์เองไม่ได้ ทดสอบ: lib กับ repo ซ้อนชั่วคราว (ไฟล์ที่ค้างก่อนรอบไม่ติด, ไฟล์ใหม่ติด) และโหมดจำลองที่ไฟล์เปลี่ยนระหว่างรอบโดยไม่มี changeset = prompt ของ guest มี diff จาก git
- เปลี่ยน provider หรือสิทธิ์เขียนได้เฉพาะตอนพนักงานว่าง (ไม่มีงานรันหรือรอคิว) เปลี่ยน provider = ล้าง session ทุกโฟลเดอร์
- `childEnv()` ตัด `OFFICE_KEY_*` ออกก่อนส่งให้ทุก CLI
- `config.textAI {provider, model, effort}` = **AI สำหรับงานเบื้องหลัง** (ตั้งค่า → ขั้นสูง, เดิมชื่อ "งานข้อความส่วนกลาง") (ตั้งได้จากเครื่องหลักเท่านั้น `ws.isLocal`, ต้องเป็น API แบบ HTTP) `officeText()` ใช้แทน `claude -p` ไม่มีเครื่องมือ ในงาน: แปล/จัดกลุ่ม Log work, เขียนหน้าที่, ร่าง commit, อ่านเว็บ, เรียน/ปรับตัวกรองเว็บ, แบ่งงานจากเว็บ ส่วนข่าว ถามโค้ดในศูนย์กลาง สร้างลุค และร้าน plugin ยังใช้ Claude
- `config.assistantAI {provider, model, effort}` = **AI ของผู้ช่วย** (ตั้งค่า → ผู้ช่วย AI, 24 ธ.ค. 2026) ใช้ใน `teamRequest` (ถาม จัดทีม แบ่งคำสั่ง) ไม่มี = `assistantDefault()` คือ `textAI` ถ้าตั้งไว้ ไม่งั้น Claude Haiku ไม่ตาม AI ของออฟฟิศ เลือกได้ทุกเจ้ารวม CLI (Codex, Gemini, Ollama) ผ่านพารามิเตอร์ `own` ของ `officeText()`: รันอ่านอย่างเดียวในโฟลเดอร์ชั่วคราว ตรวจ Sign in ก่อน ล้มเหลว = แจ้งสาเหตุ (`why`) ไม่สลับไปเจ้าอื่นเงียบๆ ตั้งได้จากเครื่องหลักเท่านั้น
- ไม่พบ Claude Code และไม่ได้สั่ง `--mock`: `ENV.claudeOnly` = จำลองเฉพาะ Claude provider อื่นรันจริง (ชิป "จำลองเฉพาะ Claude")
- `addUsage` เก็บ `provider` ค่าใช้จ่ายของเจ้าอื่นเป็น 0 ยอดรวมจึงไม่ครบ (ดู docs/cost.md)

## UI (public/app.js)

- `setupModelSelect(sel, effort, input, onUpdate)`: dropdown โมเดล + ปุ่ม "↻ รีเฟรช" + "พิมพ์ชื่อโมเดลเอง…" ขอรายการด้วย WS `{t:'model-list', provider, refresh}` ใช้ในฟอร์มพนักงาน (สมอง AI → ผู้ให้บริการ AI) และเมนู ⋯ ในแชท (`#chatMore`)
- `state.config.providers` = `ai.catalog` จาก snapshot (`label`, `efforts`, `write`, `http`, `required`, `host`)
- หัวแชทของ provider อื่นแสดง `provider · model` แทนชื่อรุ่น Claude
