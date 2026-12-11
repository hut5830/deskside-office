'use strict';
// Reads an Outlook / Microsoft 365 published calendar (ICS link) and returns upcoming events.
const ical = require('node-ical');

const str = (v) => (v == null ? '' : typeof v === 'object' ? String(v.val ?? '') : String(v)).trim();
const TEAMS_RE = /https:\/\/teams\.microsoft\.com\/[^\s"<>]+|https:\/\/teams\.live\.com\/[^\s"<>]+/i;

async function fetchCalendar(url, { days = 7, back = 0, timeoutMs = 20000 } = {}) {
  url = String(url || '').trim().replace(/^webcal:\/\//i, 'https://');
  if (!/^https?:\/\//i.test(url)) throw new Error('ลิงก์ปฏิทินต้องขึ้นต้นด้วย https:// หรือ webcal://');
  let res;
  try {
    res = await fetch(url, { headers: { 'user-agent': 'DesksideOffice/1.0' }, signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    throw new Error(`เชื่อมต่อปฏิทินไม่ได้ (${e.name === 'TimeoutError' ? 'หมดเวลา' : e.message})`);
  }
  if (!res.ok) throw new Error(`โหลดปฏิทินไม่ได้ (HTTP ${res.status})${res.status === 404 ? ' ลิงก์อาจถูกยกเลิกการเผยแพร่แล้ว' : ''}`);
  const text = await res.text();
  if (!text.includes('BEGIN:VCALENDAR')) throw new Error('ลิงก์นี้ไม่ใช่ไฟล์ปฏิทิน (ICS) ใช้ลิงก์ที่ลงท้ายด้วย .ics จาก Outlook');
  return parseCalendar(text, { days, back });
}

// back = days before today to keep too (for paging a calendar view backwards)
function parseCalendar(text, { days = 7, back = 0, now = Date.now() } = {}) {
  const data = ical.sync.parseICS(text);
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  const from = new Date(today.getTime() - back * 86400000);
  const to = new Date(now + days * 86400000);
  const events = [];
  let calName = '';
  for (const v of Object.values(data)) {
    if (v.type === 'VCALENDAR' && v['WR-CALNAME']) calName = str(v['WR-CALNAME']);
    if (v.type !== 'VEVENT' || v.recurrenceid) continue;
    let instances = [];
    try { instances = ical.expandRecurringEvent(v, { from, to, expandOngoing: true }); } catch { continue; }
    for (const inst of instances) {
      const title = str(inst.summary || v.summary) || '(ไม่มีชื่อ)';
      const status = str((inst.event && inst.event.status) || v.status).toUpperCase();
      if (status === 'CANCELLED' || /^(canceled|cancelled|ยกเลิก)\s*:/i.test(title)) continue;
      const start = new Date(inst.start).getTime();
      let end = inst.end ? new Date(inst.end).getTime() : start + 30 * 60000;
      if (!(end > start)) end = start + (inst.isFullDay ? 86400000 : 30 * 60000);
      const src = inst.event || v;
      const blob = [str(src.location), str(src.description), str(src['MICROSOFT-SKYPETEAMSMEETINGURL'])].join(' ');
      const teams = (blob.match(TEAMS_RE) || [])[0] || '';
      events.push({
        id: `${str(v.uid) || title}|${start}`,
        title,
        start, end,
        allDay: !!inst.isFullDay,
        location: str(src.location).replace(TEAMS_RE, '').replace(/^Microsoft Teams Meeting;?\s*/i, '').trim(),
        busy: str(src['MICROSOFT-CDO-BUSYSTATUS']).toLowerCase() || 'busy',
        online: !!teams || /teams/i.test(str(src.location)),
        teams,
      });
    }
  }
  events.sort((a, b) => a.start - b.start || a.end - b.end);
  return { events: events.filter((e) => e.end > from.getTime()).slice(0, 2000), name: calName };
}

module.exports = { fetchCalendar, parseCalendar };
