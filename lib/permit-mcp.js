#!/usr/bin/env node
// Tiny stdio MCP server that Claude Code calls (--permission-prompt-tool mcp__office__ask)
// whenever an agent wants to use a tool it has no permission for. It forwards the request
// to the Deskside Office server and waits for the boss to approve or deny it in the office.
'use strict';
const http = require('http');

const URL_ = process.env.AO_PERMIT_URL;
const KEY = process.env.AO_PERMIT_KEY;
const AGENT = process.env.AO_AGENT;

function ask(args) {
  return new Promise((resolve) => {
    const deny = (message) => resolve({ behavior: 'deny', message });
    let body;
    try { body = JSON.stringify({ agentId: AGENT, tool: args.tool_name, input: args.input || {}, toolUseId: args.tool_use_id || null }); } catch { return deny('ส่งคำขอไม่ได้'); }
    const req = http.request(URL_, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ao-permit': KEY, 'content-length': Buffer.byteLength(body) } }, (res) => {
      let s = '';
      res.setEncoding('utf8');
      res.on('data', (d) => { s += d; });
      res.on('end', () => {
        try {
          const j = JSON.parse(s);
          if (j.behavior === 'allow') resolve({ behavior: 'allow', updatedInput: args.input || {} });
          else deny(j.message || 'หัวหน้าไม่อนุญาต');
        } catch { deny('Deskside Office ไม่ตอบ'); }
      });
    });
    req.on('error', () => deny('ติดต่อ Deskside Office ไม่ได้'));
    req.end(body);
  });
}

// the office's record of earlier work (what was asked, what the agent answered, the diffs) and its code map: agents look them up themselves
function lookup(route, args) {
  return new Promise((resolve) => {
    const body = JSON.stringify({ ...args, agentId: AGENT });
    const req = http.request(URL_.replace(/\/api\/permit$/, route), { method: 'POST', headers: { 'content-type': 'application/json', 'x-ao-permit': KEY, 'content-length': Buffer.byteLength(body) } }, (res) => {
      let s = '';
      res.setEncoding('utf8');
      res.on('data', (d) => { s += d; });
      res.on('end', () => { try { resolve(JSON.parse(s).text || 'ไม่พบ'); } catch { resolve('Deskside Office ไม่ตอบ'); } });
    });
    req.setTimeout(route === '/api/project-web' ? 960000 : 90000, () => req.destroy());
    req.on('error', () => resolve('ติดต่อ Deskside Office ไม่ได้'));
    req.end(body);
  });
}

const CODE_MAP = {
  name: 'code_map',
  description: 'แผนที่โค้ดของโปรเจกต์ (ระบบสแกนไว้ให้แล้ว): ส่วนของโค้ดและไฟล์หลักของแต่ละส่วน ส่วนไหน import/เรียก API ส่วนไหน ' +
    'เพื่อนคนไหนกำลังแก้ไฟล์อะไรอยู่ และไฟล์ที่ทีมแก้ใน 3 วัน ใช้ตอนเริ่มงานในส่วนที่ยังไม่รู้จัก ' +
    'ใส่ part (โฟลเดอร์ เช่น "api/src/zone") เพื่อดูทุกไฟล์ในส่วนนั้น พร้อมจำนวนไฟล์ที่ใช้มัน/ที่มันใช้',
  inputSchema: { type: 'object', properties: { part: { type: 'string', description: 'โฟลเดอร์ที่จะดูละเอียด (เทียบจาก root ของโปรเจกต์) ไม่ใส่ = ภาพรวม' } } },
};
const CODE_SEARCH = {
  name: 'code_search',
  description: 'ค้นคำในโค้ดทั้งโปรเจกต์ บอกไฟล์ เลขบรรทัด และฟังก์ชัน/คลาสที่บรรทัดนั้นอยู่ ไฟล์ที่ประกาศชื่อนั้น (★ประกาศ) ขึ้นก่อน ' +
    'ค้นแบบตรงตัว (ไม่ใช่ regex) พิมพ์ตัวเล็กทั้งหมด = ไม่สนตัวพิมพ์ ใช้หาว่าฟังก์ชัน/ตัวแปร/ข้อความอยู่ตรงไหนและใครเรียก',
  inputSchema: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'คำที่ค้น เช่น "createZone" หรือ "/api/zones"' },
      part: { type: 'string', description: 'จำกัดเฉพาะโฟลเดอร์ (ไม่ใส่ = ทั้งโปรเจกต์)' },
    },
    required: ['query'],
  },
};
const CODE_IMPACT = {
  name: 'code_impact',
  description: 'ไฟล์นี้ใช้ไฟล์ไหน ใคร import หรือเรียกมัน (ต่อกันได้ 3 ระดับ รวมหน้าเว็บที่เรียก API ของมัน) ' +
    'เทสต์ไหนควรรันหลังแก้ ส่วนไหนยังไม่มีเทสต์ และเพื่อนคนไหนกำลังแก้หรือเพิ่งแก้ไฟล์นี้ (กันแก้ชนกัน)',
  inputSchema: {
    type: 'object',
    properties: { files: { type: 'array', items: { type: 'string' }, description: 'path ไฟล์ (เทียบจาก root ของโปรเจกต์ หรือ path เต็ม) สูงสุด 30' } },
    required: ['files'],
  },
};
const send = (m) => process.stdout.write(JSON.stringify(m) + '\n');
const TOOL = {
  name: 'ask',
  description: 'Ask the boss in Deskside Office to approve a tool call',
  inputSchema: { type: 'object', properties: { tool_name: { type: 'string' }, input: { type: 'object' }, tool_use_id: { type: 'string' } }, required: ['tool_name', 'input'] },
};
const HISTORY = {
  name: 'history',
  description: 'ค้นประวัติงานที่ทีมเคยทำในออฟฟิศนี้ (Deskside Office): แต่ละรอบหัวหน้าสั่งอะไร ใครทำ ตอบไว้ว่าอะไร แก้ไฟล์ไหน และ diff ' +
    'ใช้เมื่อหัวหน้าถามหรือพูดถึงงานเก่า ("เคยแก้...ยังไง", "ไปเช็คเรื่อง...", "ทำต่อจากเรื่อง...", "#12") หรือก่อนทำต่อจากงานเดิมที่จำไม่ได้ ' +
    'ค้นด้วย query (คำหรือชื่อเรื่อง), file (ชื่อหรือ path ไฟล์), ticket (เลขงาน) ได้อย่างใดอย่างหนึ่งหรือผสม ' +
    'ผลลัพธ์หลายรายการจะแสดง diff ของรายการแรก ถ้าต้องการ diff ของรายการอื่นให้เรียกอีกครั้งด้วย taskId ของรายการนั้น ' +
    'มีเฉพาะงานที่ทำผ่าน Deskside Office (diff ล่าสุดราว 80 รอบต่อโปรเจกต์) งานที่แก้นอกออฟฟิศให้ดูจาก git',
  inputSchema: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'คำที่ค้น เช่น "cron token" หรือชื่อเรื่อง' },
      file: { type: 'string', description: 'ชื่อไฟล์หรือ path บางส่วน เช่น "config/cron.php"' },
      ticket: { type: 'number', description: 'เลขหัวข้องาน เช่น 12' },
      taskId: { type: 'string', description: 'รหัสรอบจากผลค้นครั้งก่อน เพื่อดูรอบนั้นเต็มพร้อม diff' },
      limit: { type: 'number', description: 'จำนวนรายการ (ค่าเริ่ม 6 สูงสุด 12)' },
    },
  },
};
const WORK = {
  name: 'work_tasks',
  description: 'งานจากเว็บงานของบริษัท (เว็บที่สอนไว้) ที่ Deskside Office ดึงมา: ชื่องาน โปรเจกต์ กำหนดส่ง ลิงก์ รายละเอียด ' +
    'และสถานะในออฟฟิศ (ยังไม่สร้างงาน / งาน #N สถานะอะไร ใครทำ) ใช้เมื่อหัวหน้าถามถึงงานในเว็บงาน หรือต้องการรายละเอียดของงานจากเว็บต้นทาง ' +
    'pull: true = ดึงใหม่จาก API ของเว็บตอนนี้ (ไม่เปิด browser ใช้ได้เมื่อ token ยังไม่หมด) อ่านอย่างเดียว ไม่แก้อะไรในเว็บงาน',
  inputSchema: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'คำที่ค้นในชื่อ รายละเอียด หรือโปรเจกต์ (ไม่ใส่ = ทั้งหมด ล่าสุด 60 งาน)' },
      pull: { type: 'boolean', description: 'ดึงใหม่จากเว็บงานก่อน (ค่าเริ่ม false = ใช้ที่ดึงไว้ล่าสุด)' },
    },
  },
};
const PROJECT_WEB = {
  name: 'project_web',
  description: 'Live Preview: list configured servers and actual URLs in the current project. Pass serviceId to reuse or launch a configured server on a free port. Never launch a second dev server from a shell. Poll for running before testing.',
  inputSchema: { type: 'object', additionalProperties: false, properties: {
    serviceId: { type: 'string', description: 'Exact id from the list. Omit to list only.' },
    port: { type: 'integer', minimum: 1024, maximum: 65535, description: 'Optional preferred port for this run only' },
  } },
};
const SHOT = {
  name: 'page_shot',
  description: 'ให้ Deskside Office ถ่ายภาพหน้าเว็บที่รันในเครื่อง (localhost) เก็บไว้แนบในคำตอบให้หัวหน้าดูเทียบก่อน/หลัง ' +
    'ภาพไม่ถูกส่งกลับมาให้คุณ (ไม่เปลือง token) เรียก when=before ก่อนแก้หน้าเว็บ และ when=after หลังแก้เสร็จ ด้วยหน้าเดียวกัน ' +
    'ใส่ path (เช่น /orders/create ระบบเติม server ของเว็บในโปรเจกต์ให้) หรือ URL เต็มของ localhost',
  inputSchema: {
    type: 'object',
    properties: {
      url: { type: 'string', description: 'path เช่น "/orders/create" หรือ URL เต็ม เช่น "http://localhost:3000/orders/create"' },
      when: { type: 'string', enum: ['before', 'after'], description: 'before = ก่อนแก้, after = หลังแก้' },
    },
    required: ['url', 'when'],
  },
};
const WORKLOG = {
  name: 'worklog',
  description: 'อ่าน Log work (บันทึกงานรายวันที่ Deskside Office ลงไว้ใช้ทำ timesheet) ของช่วงวันที่ขอ: จำนวนรายการและนาทีของแต่ละวัน ' +
    'แล้วรายการของแต่ละวันพร้อม id ชื่อ โปรเจกต์ นาที ลงแล้วหรือยัง ใช้เมื่อหัวหน้าถามหรือสั่งจัดการ Log work ' +
    '(ไม่ใส่วัน = สัปดาห์นี้ จันทร์ถึงอาทิตย์ วันทำงานตัดที่ 06:00) รายการที่ซ่อนไว้ไม่อยู่ใน timesheet จึงไม่แสดง ยกเว้นใส่ hidden: true',
  inputSchema: {
    type: 'object',
    properties: {
      from: { type: 'string', description: 'วันแรก YYYY-MM-DD (ไม่ใส่ = วันจันทร์ของสัปดาห์นี้)' },
      to: { type: 'string', description: 'วันสุดท้าย YYYY-MM-DD รวมวันนั้น (ไม่ใส่ = วันอาทิตย์ของสัปดาห์ของ from)' },
      query: { type: 'string', description: 'คำที่ต้องอยู่ในชื่อหรือรายละเอียด' },
      project: { type: 'string', description: 'เฉพาะโปรเจกต์นี้ (id หรือชื่อ)' },
      hidden: { type: 'boolean', description: 'รวมรายการที่ซ่อนไว้ด้วย' },
    },
  },
};
const WORKLOG_EDIT = {
  name: 'worklog_edit',
  description: 'แก้ Log work: ย้ายวัน แก้ชื่อ/รายละเอียด ตั้งว่าลงแล้ว ซ่อน ทุกครั้งหัวหน้าต้องกดอนุญาตก่อน (การ์ดบอกว่าจะเปลี่ยนอะไร) ' +
    'สั่งกระจายงานให้แต่ละวันเท่าๆ กัน ใช้ spread (ระบบคำนวณเอง: เรียงตามเวลาที่ทำ แล้วแบ่งให้วันจันทร์ถึงศุกร์ที่ผ่านมาแล้วในช่วงนั้น ' +
    'ตามจำนวนรายการ หรือ by: "minutes" ตามนาที) อย่าคำนวณย้ายทีละรายการเอง ' +
    'แก้รายการเจาะจง ใช้ changes (id จากเครื่องมือ worklog) ห้ามย้ายไปวันที่ยังไม่ถึง ' +
    'การจัด Log work ไม่ใช่งานที่ต้องลง จึงไม่ต้องเขียน [[LOG]] ในรอบนี้',
  inputSchema: {
    type: 'object',
    properties: {
      spread: {
        type: 'object',
        description: 'กระจายรายการในช่วงนี้ให้วันทำงานเท่าๆ กัน',
        properties: {
          from: { type: 'string', description: 'YYYY-MM-DD (ไม่ใส่ = วันจันทร์ของสัปดาห์นี้)' },
          to: { type: 'string', description: 'YYYY-MM-DD รวมวันนั้น (ไม่ใส่ = วันอาทิตย์ของสัปดาห์ของ from)' },
          by: { type: 'string', enum: ['count', 'minutes'], description: 'count = จำนวนรายการเท่ากัน (ค่าเริ่ม), minutes = นาทีใกล้กัน' },
          weekend: { type: 'boolean', description: 'ให้เสาร์อาทิตย์ได้งานด้วย (ค่าเริ่ม false)' },
          project: { type: 'string', description: 'เฉพาะโปรเจกต์นี้' },
        },
      },
      changes: {
        type: 'array',
        description: 'แก้ทีละรายการ (ใช้แทน spread)',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            day: { type: 'string', description: 'ย้ายไปวันนี้ YYYY-MM-DD' },
            title: { type: 'string' },
            titleEn: { type: 'string' },
            note: { type: 'string', description: 'รายละเอียด บรรทัดละข้อ' },
            logged: { type: 'boolean', description: 'ติ๊ก "ลงแล้ว" (เลือกไปใช้ใน timesheet)' },
            hidden: { type: 'boolean', description: 'ซ่อน (ไม่ลง timesheet)' },
          },
          required: ['id'],
        },
      },
    },
  },
};
const SKILL = {
  name: 'skill',
  description: 'เปิดคู่มือ skill ที่ติดตั้งในเครื่องนี้ (Claude Code skill) ซึ่งไม่ได้โหลดมากับบทสนทนาเพื่อประหยัด token ' +
    'ไม่ใส่อะไร = รายชื่อ skill พร้อมคำอธิบายสั้น, query = ค้นในชื่อและคำอธิบาย, name = คู่มือเต็ม (SKILL.md) ให้อ่านแล้วทำตาม, ' +
    'name + file = ไฟล์ที่คู่มืออ้างถึงในโฟลเดอร์ของ skill ใช้เมื่องานตรงกับ skill เท่านั้น',
  inputSchema: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'ชื่อ skill เช่น "frontend-design" หรือ "figma:figma-use"' },
      query: { type: 'string', description: 'คำค้นในชื่อหรือคำอธิบาย เช่น "chart"' },
      file: { type: 'string', description: 'path ในโฟลเดอร์ของ skill เช่น "references/api.md" (ใช้คู่กับ name)' },
    },
  },
};
// AO_TOOLS: which tools this run gets ("history" alone when live permission is off)
const TOOLS = String(process.env.AO_TOOLS || 'ask,history,code').split(',').flatMap((t) => ({ ask: [TOOL], history: [HISTORY, WORK, WORKLOG, WORKLOG_EDIT], code: [CODE_MAP, CODE_SEARCH, CODE_IMPACT], shot: [SHOT, PROJECT_WEB], skill: [SKILL] })[t.trim()] || []);
const CODE_OP = { code_map: 'map', code_search: 'search', code_impact: 'impact' };

async function onMessage(m) {
  if (m.id === undefined || m.id === null) return;   // notifications
  if (m.method === 'initialize') {
    return send({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: (m.params && m.params.protocolVersion) || '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'deskside-office', version: '1.0.0' } } });
  }
  if (m.method === 'tools/list') return send({ jsonrpc: '2.0', id: m.id, result: { tools: TOOLS } });
  if (m.method === 'tools/call') {
    const name = m.params && m.params.name, a = (m.params && m.params.arguments) || {};
    if (name === 'skill') return send({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: await lookup('/api/skill', a) }] } });
    if (name === 'project_web' || name === 'history' || name === 'work_tasks' || name === 'page_shot' || name === 'worklog' || name === 'worklog_edit' || CODE_OP[name]) {
      const text = name === 'project_web' ? await lookup('/api/project-web', { serviceId: a.serviceId, port: a.port }) : name === 'worklog' || name === 'worklog_edit' ? await lookup('/api/worklog', { ...a, op: name === 'worklog' ? 'list' : 'edit' }) : name === 'page_shot' ? await lookup('/api/shot', a) : name === 'history' ? await lookup('/api/history', a) : name === 'work_tasks' ? await lookup('/api/work', a) : await lookup('/api/code', { ...a, op: CODE_OP[name] });
      return send({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text }] } });
    }
    const out = await ask((m.params && m.params.arguments) || {});
    return send({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: JSON.stringify(out) }] } });
  }
  if (m.method === 'ping') return send({ jsonrpc: '2.0', id: m.id, result: {} });
  send({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Method not found' } });
}

let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!line) continue;
    let m;
    try { m = JSON.parse(line); } catch { continue; }
    onMessage(m).catch(() => {});
  }
});
process.stdin.on('end', () => process.exit(0));
