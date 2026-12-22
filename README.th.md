<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/readme-header-dark.th.svg">
    <img src=".github/assets/readme-header-light.th.svg" alt="Deskside Office ทีม Claude Code ของคุณ ในออฟฟิศที่เดินเข้าไปหาได้ ทีม Claude Code, ส่วนเสริม Chrome, 9 ภาษา, ทำงานในเครื่องคุณ" width="100%">
  </picture>
</p>

<p align="center">สั่งงาน ดูเขาทำ แล้วกดอนุมัติ เหมือนหัวหน้าทีม ไม่ต้องสลับหลายหน้าต่าง terminal</p>

<p align="center">
  <a href="https://github.com/hut5830/deskside-office/releases/latest"><img alt="Download" src="https://img.shields.io/github/v/release/hut5830/deskside-office?style=for-the-badge&label=%E0%B8%94%E0%B8%B2%E0%B8%A7%E0%B8%99%E0%B9%8C%E0%B9%82%E0%B8%AB%E0%B8%A5%E0%B8%94&color=ffc845&labelColor=0f1830&logo=windows&logoColor=white"></a>
  <a href="extension/"><img alt="Chrome extension" src="https://img.shields.io/badge/chrome_extension-1.5.2-4c8dff?style=for-the-badge&logo=googlechrome&logoColor=white&labelColor=0f1830"></a>
  <a href="#ทำอะไรได้อีก"><img alt="9 languages" src="https://img.shields.io/badge/%E0%B8%A0%E0%B8%B2%E0%B8%A9%E0%B8%B2-9-3ecf8e?style=for-the-badge&labelColor=0f1830"></a>
  <a href="https://claude.com/claude-code"><img alt="Built for Claude Code" src="https://img.shields.io/badge/built_for-Claude_Code-ff7a59?style=for-the-badge&logo=claude&logoColor=white&labelColor=0f1830"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-b07cff?style=for-the-badge&labelColor=0f1830"></a>
</p>

<p align="center"><a href="README.md">English</a> · <b>ภาษาไทย</b></p>

<p align="center">
  <img src=".github/assets/office.th.jpg" alt="ออฟฟิศที่มีพนักงาน 5 คนนั่งทำงาน สองคนกำลังขออนุญาตรันคำสั่ง" width="100%">
</p>

พนักงานแต่ละคนคือ Claude Code ที่ทำงานในโฟลเดอร์โปรเจกต์จริงบนคอมของคุณ คุณเดินไปสั่งงาน อ่าน diff แล้วกดอนุมัติ ฟรี เป็น open source และทุกอย่างอยู่ในเครื่องของคุณ

<p align="center"><a href="https://github.com/hut5830/deskside-office/releases/latest"><b>ดาวน์โหลดสำหรับ Windows</b></a> · <a href="#เริ่มใช้งาน">เริ่มใช้งาน</a> · <a href="#ส่วนเสริม-chrome">ส่วนเสริม Chrome</a> · <a href="docs/manual.md">คู่มือ</a></p>

## ทำไมต้อง Deskside Office

<p align="center">
  <img src=".github/assets/why.th.webp" alt="ทำไมต้อง Deskside Office: งานหนึ่งชิ้นใน 5 ขั้น รับงาน: สอนเว็บครั้งเดียว ดึงงานเองทุกเช้า จัดงาน: AI เสนอคนรับ ขนาด และลำดับ ลงมือ: วางแผนก่อนแตะไฟล์ ถามก่อนรันคำสั่ง ตรวจ: QA ตรวจก่อนถึงมือคุณ คุณอนุมัติหรือย้อนทั้งงาน ปิดงาน: แจ้งกลับเว็บต้นทาง ลง Log work ให้ และยังจ่ายเท่าที่จำเป็น เห็นค่าใช้จ่ายรายคน ข้อมูลอยู่ในเครื่องคุณ" width="100%">
</p>

- **คุณเป็นหัวหน้า ไม่ใช่คนเฝ้า terminal:** ทีมแบ่งงาน ลงมือ และตรวจกันเอง คุณดูแค่แผน คำสั่งใหม่ และ diff
- **ไม่มีอะไรหลุดมือ:** คำสั่งที่ยังไม่อนุญาตต้องรอคุณ และย้อนการแก้ทั้งงานได้ในปุ่มเดียว
- **ค่าใช้จ่ายไม่บานปลาย:** แชทใช้ Sonnet ประชุมใช้ Haiku บทสนทนาที่พักเกิน 1 ชม. จะเริ่มใหม่พร้อมสรุป ไม่ต้องจ่ายให้ AI อ่านประวัติทั้งก้อนซ้ำ และเห็นค่าใช้จ่ายแยกรายคน

| | Claude Code อย่างเดียว | ใน Deskside Office |
|---|---|---|
| **เห็นงานทั้งทีม** | สลับดูทีละหน้าต่าง terminal | ออฟฟิศเดียว เห็นว่าใครทำอะไร ใครรอคุณ |
| **ขออนุญาตคำสั่ง** | นั่งเฝ้าหน้าจอเอง | พนักงานยกมือรอ แจ้งไปถึงมือถือ |
| **ตรวจงาน** | เปิด git diff เอง | รายงานกับ diff อนุมัติ ส่งกลับ หรือย้อนทั้งงาน |
| **งานจากเว็บงาน** | ก็อปมาวางทีละงาน | ดึงเองทุกเช้า AI เสนอคนรับ |
| **งานใหญ่** | แบ่งและสั่งเองทีละขั้น | Tech Lead แบ่ง QA ตรวจก่อนถึงคุณ |
| **Timesheet** | จดเองตอนเย็น | Log work ลงให้ พร้อมคำแปลอังกฤษ |

## เปลี่ยนหน้าเว็บไหนก็ได้ ให้เป็นงานของทีม

<p align="center">
  <img src=".github/assets/web-to-team.th.webp" alt="งานตัวอย่างงานเดียวผ่าน 4 หน้าจอ: 1 แถวงานบนหน้าเว็บ 2 ส่วนเสริม Chrome หลัง AI เรียนรู้หน้านั้น 3 การ์ดในคอลัมน์ของพนักงานบนบอร์ดงาน 4 พนักงานกำลังทำงานนั้นในออฟฟิศ จากนั้นสรุปงานกลับไปวางในช่องคอมเมนต์ของหน้างาน แล้วคุณกดส่งเอง" width="100%">
</p>
<p align="center"><sub>ตามกรอบสีทอง: งานเดียวกัน ตั้งแต่อยู่บนหน้าเว็บจนมีพนักงานลงมือทำ (หน้าจอจริง งานตัวอย่าง)</sub></p>

[ส่วนเสริม Chrome](#ส่วนเสริม-chrome) เป็นตัวอ่านหน้าเว็บให้ จากหน้าที่คุณเปิดและ login ไว้อยู่แล้ว

1. **สอนเว็บครั้งเดียว:** เปิดเว็บงาน บอกว่าอยากได้อะไร แล้ว AI เขียนสูตรอ่านหน้านั้นให้ ไม่ต้องเขียน integration
2. **ดึงงานกดครั้งเดียว** หรือให้ดึงเองทุกเช้า แล้ว AI แนะนำว่าใครควรรับงานไหน
3. **แจ้งกลับเว็บต้นทาง:** งานเสร็จแล้ว ระบบวางสรุปในช่องคอมเมนต์ของหน้างาน คุณกดส่งเอง

## ทำอะไรได้อีก

<p align="center">
  <img src=".github/assets/board.th.webp" alt="บอร์ดงาน: ช่องบอก AI ขั้นตอนที่ AI ทำ และคอลัมน์ของพนักงานแต่ละคนพร้อมงานและปุ่มให้เริ่มทำ" width="100%">
</p>
<p align="center"><sub>บอร์ดงาน: บอก AI ว่าอยากแบ่งงานแบบไหน ย้ายการ์ดเองได้ แล้วส่งให้ทีมเริ่มทำ</sub></p>

- **ทำงานเป็นทีม:** Tech Lead แบ่งงานใหญ่ QA ตรวจก่อนถึงคุณ และประชุมวางแผนกันได้
- **เทสต์ทุกครั้งที่แก้:** ตั้งคำสั่งทดสอบไว้ ระบบรันให้หลังแก้ทุกครั้ง
- **ใช้มือถือเป็นรีโมต:** สแกน QR ใช้ได้ทั้งผ่าน Wi-Fi และ Tailscale
- **9 ภาษา:** ตั้งค่า → ภาษา (Language) พนักงานและส่วนเสริม Chrome ใช้ภาษานั้นด้วย
- **มีให้ในตัว:** ตัวแก้โค้ด, git, แผนที่โค้ด, Log work, ปฏิทิน Outlook, สั่งงานด้วยเสียง

## เริ่มใช้งาน

**ต้องมี:** แพ็กเกจ Claude แบบเสียเงินหรือบัญชี Console (แพ็กเกจฟรีใช้ Claude Code ไม่ได้) · Windows 10 หรือ 11 สำหรับตัวติดตั้ง (macOS และ Linux รันจากซอร์สโค้ดได้ แต่ทดสอบน้อยกว่า) · Chrome หรือ Edge

**อยากลองดูก่อน:** โหมดจำลอง (`npm run mock`) ไม่ต้องมีบัญชี Claude และไม่แก้ไฟล์

### 1. ติดตั้ง

**Windows:** ดาวน์โหลด `DesksideOffice-Setup-<version>.exe` จาก [Releases](https://github.com/hut5830/deskside-office/releases/latest) แล้วดับเบิลคลิก มี Node ในตัว ไม่ต้องใช้สิทธิ์ admin และถ้ายังไม่มี Claude Code ตัวติดตั้งจะเสนอให้ลงให้ ไฟล์ไม่มีลายเซ็น ถ้า Windows เตือนให้กด *More info → Run anyway*

<details>
<summary><b>รันจากซอร์สโค้ด</b> (macOS, Linux หรือ Windows)</summary>

ต้องมี Node.js 22+ และ [Claude Code](https://code.claude.com/docs/en/setup) ที่ล็อกอินแล้ว (รัน `claude` หนึ่งครั้ง)

```bash
git clone https://github.com/hut5830/deskside-office.git
cd deskside-office
npm install
npm start          # http://localhost:4173
```

</details>

### 2. สั่งงานแรก

1. **ตั้ง PIN** 4–6 หลัก ใช้ปลดล็อกออฟฟิศทุกเครื่อง
2. **เลือก AI** ที่ทีมใช้: Claude, ChatGPT (Codex CLI), Gemini CLI, Ollama หรือ API แบบ Chat Completions แล้วเลือกโมเดล เปลี่ยนภายหลังได้ที่ ตั้งค่า → **AI และบัญชี** หรือตั้งแยกรายคน
3. **เพิ่มโปรเจกต์:** กดชื่อโปรเจกต์มุมซ้ายบน → **เพิ่มโปรเจกต์** แล้วเลือกโฟลเดอร์
4. **สร้างงาน:** กด **งานใหม่** แล้วเลือกคนรับผิดชอบ หรือคลิกที่พนักงานแล้วพิมพ์คุยได้เลย
5. **อนุมัติแผน:** งานใหม่จะส่งแผนมาก่อน ยังไม่แตะไฟล์
6. **ตรวจงาน:** กด **รอคุณตรวจ** มุมซ้ายบน อ่าน diff แล้วอนุมัติหรือส่งกลับไปแก้

เดินด้วย `W A S D` หรือคลิก กด `E` คุย `F` ดูที่แก้ `Ctrl+K` ค้นหาทุกอย่าง `?` ดูปุ่มทั้งหมด

## ส่วนเสริม Chrome

มือของออฟฟิศในเบราว์เซอร์ ใช้ภาษาเดียวกับที่ตั้งไว้ในออฟฟิศ

| | ทำอะไร |
|---|---|
| **ดึงงาน** | อ่านรายการงานจากเว็บที่สอนไว้ กดครั้งเดียว หรือดึงเองทุกเช้า |
| **สอนเว็บ** | ให้ AI ดูหน้าเว็บครั้งเดียว แล้ว AI เขียนสูตรอ่านหน้านั้น |
| **คลิกขวา → งาน** | ข้อความที่เลือก ลิงก์ หรือทั้งหน้า กลายเป็นงาน (`Alt+Shift+A`) |
| **แจ้งกลับเว็บต้นทาง** | วางสรุปงานในช่องคอมเมนต์ของหน้างาน คุณกดส่งเอง |
| **จากไอคอน** | ดูว่าใครทำอะไรอยู่ อนุญาตหรือไม่อนุญาตคำสั่งที่รอคุณ |

**ติดตั้ง:** กด `Ctrl+K` เปิด **กล่องงานเข้า** แล้วกด **ส่วนเสริมไม่ได้เชื่อมต่อ** แอปจะคัดลอก `chrome://extensions` และเปิดโฟลเดอร์ให้ จากนั้น:

1. ใน Chrome กด `Ctrl+L` แล้ว `Ctrl+V` และ `Enter`
2. เปิด **Developer mode**
3. ลากโฟลเดอร์ `extension` มาวางบนหน้านั้น

ส่วนเสริมอ่านอะไรได้บ้าง เพราะอะไร: [extension/README.md](extension/README.md)

## ค่าใช้จ่าย ความปลอดภัย และความเป็นส่วนตัว

**รหัสผ่านอยู่กับคุณ:** ไม่มีระบบสมัครสมาชิก ไม่มีเซิร์ฟเวอร์กลาง และไม่มีการเก็บสถิติ สิ่งที่คุณบันทึกไว้อยู่บนคอมของคุณเอง ไม่มีอะไรส่งมาถึงเรา

- **ไม่เคยขอรหัสผ่าน Claude หรือเว็บงาน:** คุณล็อกอิน Claude Code เอง และล็อกอินเว็บในเบราว์เซอร์ของคุณเอง
- **การตั้งค่าและ key คุณเก็บเอง:** อยู่ใน `data/` และ `office.config.json` git ไม่เอาขึ้นทั้งสองอย่าง และไม่ติดไปกับตัวติดตั้ง
- **PIN เก็บเป็น hash (scrypt) เท่านั้น** ไม่เก็บตัวเลขจริง
- **ประวัติการทำงานของพนักงานซ่อนความลับให้:** รหัสผ่าน key และ token ที่ระบบรู้จักจะถูกปิดก่อนบันทึกหรือแสดง
- **ปิดไว้ก่อนเสมอ:** เซิร์ฟเวอร์รับเฉพาะคอมเครื่องนี้ จนกว่าคุณจะเปิดให้มือถือเข้า

**ความปลอดภัย:** พนักงานแก้ไฟล์จริง จึงควรใช้ git กับโปรเจกต์เสมอ อนุญาตคำสั่งทีละตัว (เช่น `Bash(npm test:*)`) ดีกว่าเปิด "ทำได้ทุกอย่าง" และให้ถือว่า QR สำหรับมือถือเป็นรหัสผ่าน บางฟีเจอร์ที่คุณเปิดเองจะเก็บ key หรือ token ไว้ ดูว่าเก็บอะไร ที่ไหน และวิธีกันไฟล์ `.env` ได้ใน [คู่มือ](docs/manual.md#รหัสผ่านและความลับ)

**ค่าใช้จ่าย:** ทุกงาน ทุกข้อความแชท และทุกตาพูดในประชุมคือการรัน Claude Code หนึ่งรอบ ใช้โควตาแพ็กเกจหรือเครดิต API ของคุณ ทีมเริ่มต้นส่วนใหญ่ใช้ Opus เลือกโมเดลที่เบากว่าได้ใน ตั้งค่า → **โมเดล** มีอย่างเดียวที่รันเอง คือค้นข่าวเทคสั้นๆ ทุกเช้า

<details>
<summary><b>อะไรออกจากคอมของคุณบ้าง</b></summary>

| ข้อมูล | ไปที่ |
|---|---|
| คำสั่งของคุณ โค้ดที่พนักงานอ่าน และการเช็กโควตา | Anthropic ผ่านบัญชี Claude ของคุณเอง |
| การเช็กเวอร์ชันใหม่วันละครั้ง (ไม่มีข้อมูลของคุณ ปิดด้วย `AO_UPDATE=0`) | GitHub |
| ฟอนต์ | Google |
| เนื้อหาหน้าเว็บ ตอนที่คุณสอนเว็บ | Anthropic |
| รูปหน้าของคุณ เฉพาะตอนกดให้ AI แต่งตัวละครให้เหมือนรูป และข้อความที่พิมพ์ให้ AI ออกแบบชุด | Anthropic |
| เสียงพูด ถ้าใช้สั่งงานด้วยเสียง | บริการแปลงเสียงของเบราว์เซอร์ (Google หรือ Microsoft) |

แจ้งเตือนบนมือถือ อีเมลแจ้งเตือน ปฏิทิน และเสียงพูดแบบ cloud จะติดต่อบริการนั้นๆ เฉพาะเมื่อคุณตั้งค่าไว้

</details>

## เจอปัญหา

| อาการ | วิธีแก้ |
|---|---|
| ขึ้น **โหมดจำลอง** มุมซ้ายบน | ตอนเปิดแอปหา Claude Code ไม่เจอ ให้ติดตั้ง รัน `claude` เพื่อล็อกอิน แล้วปิดและเปิดออฟฟิศใหม่ |
| ลืม PIN | ลบไฟล์ `data/lock.json` ในโฟลเดอร์แอป แล้วเปิดใหม่ |
| ปิดหน้าต่างแล้วยังรันอยู่ | ตั้งใจให้เป็นแบบนั้น งานจะได้ทำต่อจนเสร็จ ถ้าจะปิดจริง คลิกขวาไอคอนในถาด → **ออกจาก Deskside Office** |
| มือถือเข้าไม่ได้ | ต้องอยู่ Wi-Fi เดียวกับคอม และกดอนุญาต Windows Firewall สำหรับ *Private networks* |
| ส่วนเสริมไม่เชื่อมต่อ | เปิดออฟฟิศก่อน แล้วกด **Reload** ที่ส่วนเสริมใน `chrome://extensions` |

เรื่องอื่น: [แจ้งใน Issues](https://github.com/hut5830/deskside-office/issues)

**อัปเดต:** ตัวที่ติดตั้งไว้จะขึ้นปุ่มอัปเดตด้านบนเมื่อมีเวอร์ชันใหม่ ถ้ารันจากซอร์สโค้ด ใช้ `git pull` แล้ว `npm install` หลังอัปเดตแอปจะแสดงสิ่งที่เปลี่ยนให้ดูครั้งหนึ่ง ดูซ้ำได้ตลอดที่ **ตั้งค่า → เกี่ยวกับ → มีอะไรใหม่**

**ถอนการติดตั้ง:** Windows Settings → Apps ระบบจะถามก่อนลบข้อมูล ตัวแอปอยู่ที่ `%LOCALAPPDATA%\Programs\Deskside Office`

## เพิ่มเติม

[คู่มือการใช้งาน](docs/manual.md) · [ร่วมพัฒนา](CONTRIBUTING.md) · [ความปลอดภัย](SECURITY.md) · [MIT License](LICENSE)

โปรเจกต์นี้ทำขึ้นเองอย่างอิสระ ไม่ได้เป็นของ Anthropic และไม่มีส่วนเกี่ยวข้องกัน

<p>
  <a href="https://claude.com/claude-code"><img alt="Claude Code" src="https://img.shields.io/badge/Claude%20Code-agents-D97757?style=flat-square&logo=claude&logoColor=white"></a>
  <a href="https://nodejs.org/"><img alt="Node.js" src="https://img.shields.io/badge/Node.js-22%2B-339933?style=flat-square&logo=nodedotjs&logoColor=white"></a>
  <a href="https://threejs.org/"><img alt="three.js" src="https://img.shields.io/badge/three.js-3D%20view-000000?style=flat-square&logo=threedotjs&logoColor=white"></a>
  <a href="https://modelcontextprotocol.io/"><img alt="MCP" src="https://img.shields.io/badge/MCP-permissions-6E56CF?style=flat-square"></a>
  <a href="https://web.dev/progressive-web-apps/"><img alt="PWA" src="https://img.shields.io/badge/PWA-phone-5A0FC8?style=flat-square&logo=pwa&logoColor=white"></a>
  <a href="extension/"><img alt="Chrome" src="https://img.shields.io/badge/Chrome-extension-4285F4?style=flat-square&logo=googlechrome&logoColor=white"></a>
</p>
