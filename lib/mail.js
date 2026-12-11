'use strict';
/* Email through Gmail (or any SMTP server with implicit TLS), with no dependency: a short SMTP talk over tls.
   Used for "a permission has waited too long", "a ticket got stuck" and "a ticket waits for your check too long" mails. Gmail needs an App Password (Google account → Security →
   2-Step Verification → App passwords); the normal password is refused.
   The settings live in data/mail.json (not office.config.json: the password must never go into a zip or a snapshot). */
const fs = require('fs');
const path = require('path');
const tls = require('tls');
const os = require('os');

const EMAIL_RE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
const DEF = { on: false, to: '', user: '', pass: '', host: 'smtp.gmail.com', port: 465, delayMin: 10, blocked: true, reviewMin: 60 };

function createMail(dataDir) {
  const file = path.join(dataDir, 'mail.json');
  let cfg = { ...DEF };
  try { cfg = { ...DEF, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { /* none yet */ }
  const save = () => { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(file, JSON.stringify(cfg, null, 2), { mode: 0o600 }); };

  // what the browser sees: never the password
  const pub = () => ({ on: !!cfg.on, to: cfg.to, user: cfg.user, hasPass: !!cfg.pass, delayMin: cfg.delayMin, blocked: cfg.blocked !== false, reviewMin: Number(cfg.reviewMin) || 0, ready: ready() });
  const ready = () => !!(cfg.on && EMAIL_RE.test(cfg.to) && EMAIL_RE.test(cfg.user) && cfg.pass);

  function update(input = {}) {
    const next = { ...cfg };
    if (input.on !== undefined) next.on = !!input.on;
    if (input.to !== undefined) next.to = String(input.to).trim().slice(0, 200);
    if (input.user !== undefined) next.user = String(input.user).trim().slice(0, 200);
    if (input.pass) next.pass = String(input.pass).replace(/\s+/g, '').slice(0, 200);   // Google shows it as 4 groups of 4
    if (input.clearPass) next.pass = '';
    if (input.delayMin !== undefined) next.delayMin = Math.min(14, Math.max(1, Math.round(Number(input.delayMin) || DEF.delayMin)));
    if (input.blocked !== undefined) next.blocked = !!input.blocked;
    // a ticket waiting for your check longer than this (0 = never)
    if (input.reviewMin !== undefined) next.reviewMin = Math.min(1440, Math.max(0, Math.round(Number(input.reviewMin) || 0)));
    for (const k of ['to', 'user']) if (next[k] && !EMAIL_RE.test(next[k])) throw new Error(`อีเมล${k === 'to' ? 'ผู้รับ' : 'ผู้ส่ง'}ไม่ถูกต้อง`);
    cfg = next;
    save();
    return pub();
  }

  // RFC 2047 for Thai subjects / names
  const enc = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s).toString('base64')}?=`);
  function message({ to, subject, text, html }) {
    const b = 'ao' + Date.now().toString(36);
    const b64 = (s) => Buffer.from(s).toString('base64').replace(/.{76}/g, '$&\r\n');
    return [
      `From: ${enc('Deskside Office')} <${cfg.user}>`, `To: <${to}>`, `Subject: ${enc(subject)}`,
      `Date: ${new Date().toUTCString()}`, `Message-ID: <${b}.${Math.random().toString(36).slice(2)}@deskside-office>`,
      'MIME-Version: 1.0', `Content-Type: multipart/alternative; boundary="${b}"`, '',
      `--${b}`, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', b64(text),
      `--${b}`, 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', b64(html || text),
      `--${b}--`, '',
    ].join('\r\n');
  }

  // one SMTP conversation: each step waits for the server's whole reply and checks its code
  function send({ subject, text, html, to = cfg.to }) {
    if (!EMAIL_RE.test(to) || !EMAIL_RE.test(cfg.user) || !cfg.pass) return Promise.reject(new Error('ยังตั้งค่าอีเมลไม่ครบ (ผู้รับ, Gmail ผู้ส่ง, App Password)'));
    return new Promise((resolve, reject) => {
      const sock = tls.connect({ host: cfg.host, port: cfg.port, servername: cfg.host });
      let buf = '', waiting = null, done = false;
      const fail = (e) => { if (done) return; done = true; sock.destroy(); reject(e); };
      sock.setTimeout(20000, () => fail(new Error('เซิร์ฟเวอร์อีเมลไม่ตอบ (หมดเวลา)')));
      sock.on('error', (e) => fail(new Error(`ต่อเซิร์ฟเวอร์อีเมลไม่ได้: ${e.code || e.message}`)));
      sock.setEncoding('utf8');
      sock.on('data', (d) => {
        buf += d;
        // a reply ends with a line "NNN text" (a dash after the code means more lines follow)
        const lines = buf.split('\r\n');
        const last = lines[lines.length - 2];
        if (last === undefined || !/^\d{3} /.test(last)) return;
        const reply = buf; buf = '';
        if (waiting) { const w = waiting; waiting = null; w(reply); }
      });
      const expect = (code, reply, what) => {
        if (reply.startsWith(String(code))) return;
        const msg = reply.trim().split('\r\n').pop();
        if (/^535/.test(msg)) throw new Error('Gmail ไม่รับรหัส: ต้องใช้ App Password (ไม่ใช่รหัส Gmail ปกติ) และต้องเปิด 2-Step Verification ก่อน');
        throw new Error(`${what}: ${msg}`);
      };
      const step = (line, code, what) => new Promise((ok, no) => {
        waiting = (reply) => { try { expect(code, reply, what); ok(reply); } catch (e) { no(e); } };
        if (line !== null) sock.write(line + '\r\n');
      });
      (async () => {
        await step(null, 220, 'เซิร์ฟเวอร์ไม่พร้อม');
        await step(`EHLO ${os.hostname().replace(/[^\w.-]/g, '') || 'localhost'}`, 250, 'EHLO');
        await step(`AUTH PLAIN ${Buffer.from(`\0${cfg.user}\0${cfg.pass}`).toString('base64')}`, 235, 'เข้าสู่ระบบไม่ได้');
        await step(`MAIL FROM:<${cfg.user}>`, 250, 'ผู้ส่งไม่ถูกต้อง');
        await step(`RCPT TO:<${to}>`, 250, 'ผู้รับไม่ถูกต้อง');
        await step('DATA', 354, 'DATA');
        // dot-stuffing: a line that starts with "." gets one more
        await step(message({ to, subject, text, html }).replace(/\r\n\./g, '\r\n..') + '\r\n.', 250, 'ส่งไม่สำเร็จ');
        sock.write('QUIT\r\n');
        done = true;
        sock.end();
        resolve();
      })().catch(fail);
    });
  }

  return { pub, ready, update, send, get delayMs() { return cfg.delayMin * 60000; }, get blocked() { return cfg.blocked !== false; }, get reviewMs() { return (Number(cfg.reviewMin) || 0) * 60000; } };
}

module.exports = { createMail };
