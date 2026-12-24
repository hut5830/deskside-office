'use strict';

// Only short, public fields are sent to the tool-free office model. No file contents,
// task transcripts, service commands, permission arguments or connection settings.
function context(people, tickets, permits) {
  const agents = people.map(a => ({
    id: a.id, name: a.name, role: String(a.role || '').slice(0, 180),
    busy: !!(a.current || a.meeting), queued: a.queued, qa: a.isQA,
    approvals: [...permits.values()].filter(p => p.agentId === a.id).length,
  }));
  const sorted = [...tickets].sort((a,b) => b.updatedAt - a.updatedAt);
  const open = sorted.filter(t => t.status !== 'done');
  const work = [...open.slice(0, 60), ...sorted.filter(t => t.status === 'done').slice(0, 10)].map(t => ({
    no: t.no, title: t.title, status: t.status, owner: t.assignee, priority: t.priority,
    pending: ['ask','plan','split','handoff'].filter(k => t[k]?.state === 'pending'),
    review: t.peer?.state, updatedAt: new Date(t.updatedAt).toISOString(),
  }));
  return { agents, open: open.length, work };
}

function recommend(agents, brief, raw, peerReview) {
  const topics = [
    /front|full[- ]?stack|หน้าเว็บ|หน้าจอ|ปุ่ม|มือถือ|web|react|\bui\b|css|layout/i,
    /หลังบ้าน|back[- ]?end|full[- ]?stack|api|database|ฐานข้อมูล|sql/i,
    /ออกแบบ|ดีไซน์|design|ux/i,
    /ทดสอบ|test|qa/i,
    /เขียนบท|บทความ|copy|content|เนื้อหา/i,
  ];
  const score = a => topics.filter(r => r.test(brief) && r.test(a.role)).length * 5 -
    (a.busy ? 2 : 0) - a.queued - (a.qa && !topics[3].test(brief) ? 3 : 0);
  const ranked = [...agents].sort((a,b) => score(b) - score(a));
  if (!ranked.length) throw new Error('เพิ่มพนักงานก่อนจัดทีม');
  let plan;
  try { plan = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)); } catch {}
  const choice = agents.find(a => a.id === plan?.lead);
  const lead = choice || ranked[0];
  const others = ranked.filter(a => a.id !== lead.id);
  const qa = peerReview && (others.find(a => a.id === plan?.qa) || others.find(a => a.qa));
  const reason = choice && typeof plan.reason === 'string' && plan.reason.trim()
    ? plan.reason.trim().slice(0, 450)
    : [lead.name, lead.role, lead.busy ? 'กำลังทำงาน' : 'ว่าง', 'คิว ' + lead.queued].join(' · ');
  return { lead: lead.id, qa: qa?.id || '', reason, fallback: !choice };
}

function teamOptions(msg, agents, services, peerReview) {
  if (!agents.some(a => a.id === msg.lead)) throw new Error('เลือกผู้รับงานอีกครั้ง');
  if (msg.qa && (!peerReview || msg.qa === msg.lead || !agents.some(a => a.id === msg.qa))) throw new Error('เลือกผู้ตรวจอีกครั้ง');
  if (msg.serviceId && !services.some(s => s.id === msg.serviceId)) throw new Error('ไม่พบ Server นี้');
  return { lead: msg.lead, reviewer: msg.qa || '', serviceId: msg.serviceId || '' };
}

// One order for the team, split by the office model: who does what. Only known ids count, one job per person. Without a usable
// answer: everyone or the people named get the whole order, else whoever fits it best.
function splitOrders(agents, text, raw) {
  if (!agents.length) throw new Error('เพิ่มพนักงานก่อนสั่งงาน');
  let list;
  try { list = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)).orders; } catch {}
  const jobs = new Map(), after = new Map();
  for (const o of Array.isArray(list) ? list : []) {
    const job = typeof o?.text === 'string' ? o.text.trim() : '';
    if (!job || !agents.some(a => a.id === o.agent)) continue;
    if (o.after !== o.agent && jobs.has(o.after) && !jobs.has(o.agent)) after.set(o.agent, o.after);   // only someone above: no circles
    jobs.set(o.agent, [jobs.get(o.agent), job].filter(Boolean).join('\n').slice(0, 1500));
  }
  const fallback = !jobs.size;
  if (fallback) {
    const named = agents.filter(a => a.name && text.includes(a.name));
    const all = /ทุกคน|ทั้งทีม|everyone|everybody|whole team/i.test(text);
    for (const a of all ? agents : named.length ? named : [agents.find(x => x.id === recommend(agents, text, '', false).lead)]) jobs.set(a.id, text.slice(0, 1500));
  }
  return { orders: [...jobs].map(([agent, job]) => ({ agent, text: job, ...(after.has(agent) ? { after: after.get(agent) } : {}) })), fallback };
}
// what the user sends after checking the list
function orderList(orders, agents) {
  if (!Array.isArray(orders) || !orders.length) throw new Error('เลือกคนรับงานอย่างน้อย 1 คน');
  if (orders.length > agents.length) throw new Error('แต่ละคนรับได้ครั้งละ 1 งาน');
  const seen = new Set();
  return orders.map(o => {
    const text = String(o?.text || '').trim().slice(0, 1500);
    if (!agents.some(a => a.id === o?.agent)) throw new Error('เลือกผู้รับงานอีกครั้ง');
    if (seen.has(o.agent)) throw new Error('แต่ละคนรับได้ครั้งละ 1 งาน');
    if (!text) throw new Error('ใส่รายละเอียดก่อน');
    if (o.after && !seen.has(o.after)) throw new Error('เลือกผู้รับงานอีกครั้ง');
    seen.add(o.agent);
    return { agent: o.agent, text, ...(o.after ? { after: o.after } : {}) };
  });
}
module.exports = { context, recommend, teamOptions, splitOrders, orderList };
