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

test('team.css never styles the terminal window, which uses tm- names too', () => {
  const read = (f) => require('node:fs').readFileSync(require('node:path').join(__dirname, '../public', f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const app = new Set(read('app.js').match(/\btm-[a-z]+/g));
  const loose = [...read('team.css').matchAll(/([^{}]+)\{/g)].flatMap((m) => m[1].split(',')).map((x) => x.trim())
    .filter((x) => !/team-flow|#chatDesk/.test(x) && (x.match(/tm-[a-z]+/g) || []).some((c) => app.has(c) && c !== 'tm-key'));
  assert.deepEqual(loose, []);
});
