'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { setTimeout: pause } = require('node:timers/promises');
const { createServers } = require('../lib/servers');

test('concurrent project starts leave the original listener intact and expose actual URLs', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'office-ports-'));
  const original = http.createServer((req,res) => res.end('original'));
  await new Promise(resolve => original.listen(0,'127.0.0.1',resolve));
  const occupied = original.address().port;
  const servers = createServers({ dataDir:dir, env:extra => ({...process.env, ...extra}), onChange:()=>{} });
  t.after(async () => {
    original.close();
    for (const s of servers.list()) servers.stop(s.id);
    for (let i=0; i<40 && servers.list().some(s=>s.status === 'stopping'); i++) await pause(100);
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:5});
  });
  fs.writeFileSync(path.join(dir,'web.js'), "require('http').createServer((req,res)=>res.end(process.argv[2])).listen(Number(process.argv[3] || process.env.PORT))");
  const [a,b] = await Promise.all(['a','b'].map(id => servers.start({
    id:id+'~web', name:id, runCommand:'node web.js '+id+(id === 'a' ? ' {port}' : ''), runPort:occupied
  },dir)));
  assert.equal(new Set([occupied,a.port,b.port]).size,3);
  for (let i=0; i<100 && servers.list().some(s=>s.status === 'starting'); i++) await pause(100);
  assert.equal(await (await fetch('http://127.0.0.1:'+occupied)).text(),'original');
  for (const s of servers.list()) {
    assert.equal(s.status,'running');
    assert.equal(await (await fetch(s.url)).text(),s.id[0]);
    if (process.platform === 'win32') assert.equal((await servers.previewTarget(s.id)).port,s.port);
  }
  await assert.rejects(servers.previewTarget('unknown'));
});

// "pnpm dev" left open in a terminal: Nuxt refuses a second copy in the same folder, so the office uses the open one
test('an app already open from the same folder is used, not started twice', async t => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'office-open-'));
  const app = path.join(base, 'shop web'), other = path.join(base, 'shop web2'), tool = path.join('node_modules', 'devtool', 'dev.js');
  // serves on PORT; a second one in the same folder stops with Nuxt's words
  const code = `const fs=require('fs'),path=require('path');const lock=path.join(__dirname,'..','lock');let was;try{was=fs.readFileSync(lock,'utf8')}catch{}
    if(was){console.log('Another Nuxt dev server is already running:\\n\\n  URL:     http://0.0.0.0:'+was);process.exit(1)}
    const s=require('http').createServer((q,r)=>r.end(path.basename(process.cwd())));s.listen(Number(process.env.PORT||0),()=>{fs.writeFileSync(lock,String(s.address().port));console.log('up '+s.address().port)})`;
  for (const d of [app, other]) { fs.mkdirSync(path.join(d, 'node_modules', 'devtool'), { recursive: true }); fs.writeFileSync(path.join(d, tool), code); }
  const open = spawn(process.execPath, [path.join(app, tool)], { cwd: app, env: { ...process.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit'] });
  const port = Number(/up (\d+)/.exec(String(await new Promise(r => open.stdout.once('data', r))))[1]);
  const servers = createServers({ dataDir: base, env: extra => ({ ...process.env, ...extra }), onChange: () => {} });
  const settle = async () => { for (let i = 0; i < 150 && servers.list().some(s => ['starting', 'stopping'].includes(s.status)); i++) await pause(100); };
  t.after(async () => { open.kill(); for (const s of servers.list()) servers.stop(s.id); await settle(); await pause(200); fs.rmSync(base, { recursive: true, force: true, maxRetries: 8 }); });
  const run = 'node ' + tool.replace(/\\/g, '/');
  // the port the card names is taken by the app itself
  const a = await servers.start({ id: 'a', name: 'a', runCommand: run, runPort: port }, app);
  assert.deepEqual([a.status, a.port, a.pid, a.external], ['running', port, open.pid, true]);
  assert.equal((await servers.previewTarget('a')).port, port);
  // the card names another port: the tool itself says where the open one is
  await servers.start({ id: 'b', name: 'b', runCommand: run }, app);
  await settle();
  const b = servers.list().find(s => s.id === 'b');
  assert.equal(b.status, 'crashed');   // 'a' has that one already
  servers.remove('a');
  assert.equal(open.exitCode, null);   // let go of, still open
  await servers.start({ id: 'b', name: 'b', runCommand: run }, app);
  await settle();
  assert.deepEqual((({ status, port, external }) => [status, port, external])(servers.list().find(s => s.id === 'b')), ['running', port, true]);
  // a neighbour folder with a longer name is another app: it moves to a free port as before
  const c = await servers.start({ id: 'c', name: 'c', runCommand: run, runPort: port }, other);
  await settle();
  assert.notEqual(c.port, port); assert.equal(servers.list().find(s => s.id === 'c').external, false);
  // quitting the office leaves it open; closed by its owner = stopped, not crashed
  open.kill(); await pause(2500);
  assert.equal(servers.list().find(s => s.id === 'b').status, 'stopped');
});
