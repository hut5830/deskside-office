'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { context, recommend, teamOptions, splitOrders, orderList } = require('../lib/team');
const { pageUrl, describe, jpegSize, createLivePreview } = require('../lib/live-preview');

const agents = [
  { id:'a', name:'A', role:'Frontend', current:'task-id', queued:1, secret:'private' },
  { id:'b', name:'B', role:'Full-stack Dev', queued:0 },
  { id:'q', name:'C', role:'QA', isQA:true, queued:0 },
];
const data = context(agents, [{ no:1, status:'review', title:'UI', updatedAt:1, detail:'private' }],
  new Map([['p', { agentId:'a', input:'private' }]]));

test('Secretary omits private fields, separates jobs, approvals and queue', () => {
  assert.ok(!JSON.stringify(data).includes('private'));
  assert.equal(data.open, 1);
  assert.equal(data.agents[0].approvals, 1);
  assert.equal(data.agents[0].busy, true);
});

test('Smart Assignment validates model output and falls back to available skills', () => {
  const plan = recommend(data.agents,'แก้ปุ่มบนเว็บ','{"lead":"unknown"}',true);
  assert.deepEqual([plan.lead,plan.qa,plan.fallback], ['b','q',true]);
  assert.equal(recommend(data.agents,'web','{"lead":"a","qa":"a"}',true).qa,'q');
  assert.equal(recommend(data.agents,'web','invalid',false).qa,'');
  assert.throws(() => recommend([],'web','',true));
});

test('An order is split by the model, and falls back to everyone, the people named, or the best fit', () => {
  const raw = '{"orders":[{"agent":"a","text":"ทำหน้า"},{"agent":"ghost","text":"x"},{"agent":"a","text":"ทำปุ่ม"},{"agent":"q","text":""}]}';
  assert.deepEqual(splitOrders(agents,'ทำหน้าเว็บ',raw), { orders:[{ agent:'a', text:'ทำหน้า\nทำปุ่ม' }], fallback:false });
  assert.equal(splitOrders(agents,'ให้ทุกคนอ่านคู่มือ','').orders.length, 3);
  assert.deepEqual(splitOrders([{id:'x',name:'ฟ้า',role:''},{id:'y',name:'ภูมิ',role:''}],'ให้ภูมิแก้ปุ่ม','oops').orders.map(o => o.agent), ['y']);
  assert.equal(splitOrders(data.agents,'แก้ปุ่มบนเว็บ','{"orders":"no"}').orders[0].agent, 'b');
  assert.throws(() => splitOrders([],'x',''));
  // whoever tests waits for the fix; waiting for oneself, in a circle or for someone not on the list is dropped
  const chain = splitOrders(agents,'x','{"orders":[{"agent":"a","text":"1","after":"q"},{"agent":"q","text":"2","after":"a"},{"agent":"b","text":"3","after":"b"}]}').orders;
  assert.deepEqual(chain.map(o => o.after), [undefined,'a',undefined]);
  assert.deepEqual(orderList(chain,agents), chain);
  assert.throws(() => orderList([{agent:'q',text:'x',after:'a'}],agents));
});

test('Only a checked list for known people is sent, one job each', () => {
  assert.deepEqual(orderList([{ agent:'a', text:' ทำ ', extra:1 }],agents), [{ agent:'a', text:'ทำ' }]);
  for (const bad of [null, [], [{agent:'ghost',text:'x'}], [{agent:'a',text:' '}], [{agent:'a',text:'x'},{agent:'a',text:'y'}], Array(4).fill({agent:'a',text:'x'})]) assert.throws(() => orderList(bad,agents));
});

test('Only explicit team members and configured services can be started', () => {
  const args = { lead:'a', qa:'q', serviceId:'web' };
  const make = (patch,peer = true) => teamOptions({...args,...patch},agents,[{id:'web'}],peer);
  assert.equal(make().reviewer,'q');
  for (const bad of [{lead:'fake'},{qa:'a'},{serviceId:'http://localhost:80'}]) assert.throws(() => make(bad));
  assert.throws(() => make({},false));
  assert.equal(make({qa:''},false).reviewer,'');
});

test('Preview navigation stays on the selected origin and inspection never returns form values', () => {
  const base = 'http://localhost:8034';
  assert.equal(pageUrl(base,'/login?x=2'),base+'/login?x=2');
  for (const bad of ['//example.com/','http://localhost:8035','http://user@localhost:8034','file:///tmp','javascript:alert(1)','blob:'+base+'/test']) {
    assert.throws(() => pageUrl(base,bad));
  }
  assert.equal(describe({localName:'input',attributes:['type','password','value','private']}),'input[type="password"]');
  assert.equal(describe({localName:'button',attributes:['id','buy']}),'#buy');
});

test('The real size of a picture is read from its header, so a stretched one is never shown', () => {
  const head = Buffer.from([0xff,0xd8, 0xff,0xe0,0,4,1,2, 0xff,0xc0,0,17,8, 0x03,0x34, 0x05,0x56, 3,0,0]);
  assert.deepEqual(jpegSize(head), [1366, 820]);
  assert.equal(jpegSize(Buffer.from('not a picture at all')), null);
});

test('A closed or superseded viewer never emits frames for an old project', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const messages = [];
  const preview = createLivePreview({ binary: () => 'unused', target: () => gate, current: () => false, send: (_,m) => messages.push(m) });
  const ws = { isLocal:true };
  assert.throws(() => preview.handle({isLocal:false},{action:'open'}));
  preview.handle(ws,{action:'open',token:'a'});
  preview.handle(ws,{action:'open',token:'b'});
  preview.handle(ws,{action:'close',token:'a'});
  release({});
  await new Promise(r => setImmediate(r));
  assert.deepEqual(messages.map(m=>m.token), ['b']);
  assert.ok(messages[0].error);
  preview.reset();
});

// the sign-in of a real site: it leaves the Server, or opens a tab of its own, and comes back
const chrome = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(f => f && require('node:fs').existsSync(f));
test('A sign-in outside the Server is shown, in the same tab or in a new one, and comes back', { skip: !chrome && 'no Chrome', timeout: 90000 }, async () => {
  const http = require('node:http');
  const serve = page => new Promise(resolve => {
    const srv = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end('<style>a,button{position:fixed;left:0;width:300px;height:80px}</style>' + page(q.url)); });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
  let site, sso;
  const at = srv => 'http://127.0.0.1:' + srv.address().port;
  site = await serve(url => url === '/home' ? '<h1>in</h1>' :
    '<a style="top:0" href="' + at(sso) + '/same?code=secret">go</a><button style="top:100px" onclick="window.open(\'' + at(sso) + '/popup\')">popup</button>' +
    '<a style="top:200px" target="_blank" href="/home">blank</a><script>onmessage=()=>{location="/home"}</script>');
  sso = await serve(url => url.startsWith('/same') ? '<a style="top:0" href="' + at(site) + '/home">back</a>' : '<button style="top:0" onclick="opener.postMessage(1,\'*\');window.close()">ok</button>');
  const seen = [], ws = { isLocal: true, bufferedAmount: 0 };
  const preview = createLivePreview({ binary: () => chrome, env: () => process.env, current: () => true,
    target: async () => ({ url: at(site) }), send: (_, m) => seen.push(m) });
  const until = async (what, ok) => {
    for (let i = 0; i < 150; i++) {
      const bad = seen.find(m => m.error || m.warning);
      assert.ok(!bad, what + ': ' + (bad?.error || bad?.warning));
      const last = seen.filter(m => m.image).pop();
      if (last && ok(last)) return last;
      await new Promise(r => setTimeout(r, 100));
    }
    const last = seen.filter(m => m.image).pop();
    assert.fail(what + ' never came, last ' + JSON.stringify({ ...last, image: undefined }));
  };
  const act = m => preview.handle(ws, { token: 'a', ...m });
  const click = async y => { act({ action: 'down', x: 50, y }); act({ action: 'up', x: 50, y }); };
  const host = new URL(at(sso)).host;
  const login = m => m.path === '/login' && !m.outside && !m.popup;
  try {
    preview.handle(ws, { action: 'open', token: 'a', path: '/login', device: 'mobile' });
    await until('login', login);
    await click(40);
    const out = await until('outside page', m => m.outside === host && !m.popup);
    assert.ok(!JSON.stringify(out).includes('secret'));
    await click(40);
    await until('back', m => m.path === '/home' && !m.outside);
    act({ action: 'navigate', path: '/login' });
    await until('login again', login);
    await click(140);
    await until('popup', m => m.popup && m.outside === host);
    await click(40);
    await until('signed in by the popup', m => m.path === '/home' && !m.popup && !m.outside);
    act({ action: 'navigate', path: '/login' });
    await until('login a third time', login);
    await click(240);
    await until('a tab of the same site', m => m.popup && m.path === '/home' && !m.outside);
    act({ action: 'closeTab' });
    await until('the first tab again', login);
  } finally {
    preview.reset();
    site.closeAllConnections(); sso.closeAllConnections(); site.close(); sso.close();
  }
});

test('team.css never styles the terminal window, which uses tm- names too', () => {
  const read = (f) => require('node:fs').readFileSync(require('node:path').join(__dirname, '../public', f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const app = new Set(read('app.js').match(/\btm-[a-z]+/g));
  const loose = [...read('team.css').matchAll(/([^{}]+)\{/g)].flatMap((m) => m[1].split(',')).map((x) => x.trim())
    .filter((x) => !/team-flow|#chatDesk/.test(x) && (x.match(/tm-[a-z]+/g) || []).some((c) => app.has(c) && c !== 'tm-key'));
  assert.deepEqual(loose, []);
});
