'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { officeAIBeside, officeAICovers, officeAINext, officeAIChoice, officeAIState, officeAISpot, officeAIProjection } = require('../public/office-ai');

test('Assistant stays on a free tile beside the globe, away from walls, stairs and drops', () => {
  const desk = { x:4, y:4, w:3, d:3 };
  const tiles = Array.from({length:11}, () => Array.from({length:11}, () => ({el:1.7})));
  const world = {tiles, edges:new Map(), walk:[{x:2,y:6}, {x:8,y:4}]};
  const other = {x:2.5, y:6.5};
  assert.deepEqual(officeAISpot(world,desk), {x:8.5,y:4.5});
  world.edges.set('9,4,W', true);
  assert.deepEqual(officeAISpot(world,desk), other);
  world.edges.clear();
  for (const change of [{stair:true},{ramp:{}},{el:0},{void:true},{zone:{}}]) {
    tiles[4][8] = {el:1.7,...change};
    assert.deepEqual(officeAISpot(world,desk), other);
  }
  world.walk = [{x:8,y:4}];
  assert.equal(officeAISpot(world,desk),null);
});

test('SVG base stays at the projected tile across pixel ratios, camera motion and zoom', () => {
  const spot = {x:5.5, y:2.5};
  for (const zoom of [.2, .5, 3.4]) {
    let original;
    for (const dpr of [1,1.25,1.5,2]) {
      const scrE = (x,y) => [dpr*(120+32*zoom*(x-y)),dpr*(87+16*zoom*(x+y))];
      const result = officeAIProjection({dpr,scrE},spot);
      const {left,top,size} = result;
      assert.ok(Math.abs(left+size/2-(120+96*zoom)) < .001);
      assert.ok(Math.abs(top+size*315/360-(87+128*zoom)) < .001);
      original ??= size;
      assert.equal(size, original);
    }
  }
});

test('The ball in the Dock never keeps the Dock on screen where another rule hides it', () => {
  const css = require('node:fs').readFileSync(require('node:path').join(__dirname, '../public/office-ai.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const shown = [...css.matchAll(/([^{};]*\.dock[^{};]*)\{([^{}]*)/g)].filter(m => /(^|[;\s])display:/.test(m[2])).map(m => m[1].trim());
  assert.equal(shown.length, 1);
  assert.match(shown[0], /^\.dock(:where\(.*\))+$/);   // :where adds no weight, so body.chatting .dock and the like win
});

test('It stands at the side of the boss on the screen, on a free tile, and never over them', () => {
  const boss = { x:10.5, y:10.5 };
  for (const from of [{x:9,y:12}, {x:12,y:9}, {x:12,y:12}, {x:8,y:8}, boss]) {
    const at = officeAIBeside(boss, from, () => true);
    assert.equal(officeAICovers(boss, at), false);
    assert.ok(Math.hypot(at.x-boss.x, at.y-boss.y) < 2.4);   // follow() sets off beyond that
  }
  const left = officeAIBeside(boss, boss, (x,y) => x-y < 0);
  assert.ok(left.x - left.y < 0);
  const colleague = { x:left.x, y:left.y };
  assert.equal(officeAICovers(colleague, officeAIBeside(boss, left, () => true, [colleague])), false);
  assert.equal(officeAIBeside(boss, boss, () => false), null);
});

const map = rows => new Map(rows.map(x => [x.id, x]));
const running = { id:'t', agentId:'dev', ticketId:'k', status:'running' };
const review = { id:'k', status:'review' };
function read({ tasks=[], tickets=[], permits=[], agents=[], meetings=[], ...fields } = {}) {
  return officeAIState({ tasks:map(tasks), tickets:map(tickets), permits:map(permits), agents:map(agents), meetings:map(meetings) },
    { waitsForYou: t => t.plan?.state === 'pending', ...fields });
}

test('Default and unknown choices use Mochi, with ten stable character keys', () => {
  assert.equal(officeAIChoice().key,'mochi');
  assert.equal(officeAIChoice('missing').key,'mochi');
  for (const key of ['mochi','iris','pim','lumi','saeng','beam','wit','nil','huk','malai']) assert.equal(officeAIChoice(key).key,key);
});

test('The round goes to the nearest person first and does not walk to those it cannot reach', () => {
  const cost = { a:9, b:3, home:null };
  const r = officeAINext(['a','home','b'], o => cost[o]);
  assert.deepEqual([r.next,r.cut], ['b',['home']]);
  assert.equal(officeAINext(['home'], () => null).next, null);
});

test('Idle office rests after hours without inventing task events', () => {
  assert.equal(read().mood,'idle');
  assert.equal(read({ offHours:true, tasks:[{...running,status:'done'}] }).mood,'sleeping');
  assert.equal(read({ offHours:true, meetings:[{id:'m',status:'live'}] }).action,'meeting');
  assert.equal(read({ offHours:true, pending:'ask' }).mood,'thinking');
  assert.equal(read({ pending:'suggest' }).mood,'thinking');
  assert.equal(read({ pending:'feedback' }).mood,'working');
  assert.equal(read({ pending:'orders' }).mood,'thinking');
  assert.equal(read({ offHours:true, pending:'round' }).mood,'working');
  assert.equal(read({ recent:{op:'ask'} }).mood,'success');
});

test('Follow points to the live task, and only its own activity drives thinking', () => {
  const agent = { id:'dev', activity:'think', current:'t' };
  const active = { agents:[agent], tasks:[running], offHours:true, tickets:[review] };
  assert.equal(read(active).mood,'thinking');
  assert.equal(read(active).task.id,'t');
  agent.activity = 'type';
  assert.equal(read(active).mood,'working');
  agent.current = 'other';
  agent.activity = 'think';
  assert.equal(read(active).mood,'working');
  assert.equal(read({ tasks:[{...running,status:'queued'}] }).action,'follow');
});

test('A live permit interrupts work, review and approved-plan prompts outrank celebration', () => {
  const permit = { id:'p', agentId:'dev', at:10 };
  const s = read({ permits:[{id:'late',at:12},permit], tasks:[running], pending:'ask', offHours:true });
  assert.equal(s.mood,'attention');
  assert.equal(s.permit,permit);
  const recent = { task:{...running,status:'done'} };
  assert.equal(read({ tickets:[review], recent }).action,'review');
  assert.equal(read({ tickets:[{id:'k',status:'todo',plan:{state:'pending'}}], offHours:true }).mood,'attention');
  assert.equal(read({ tickets:[{id:'k',status:'blocked'}], recent }).mood,'attention');
  assert.equal(read({ tickets:[{id:'k',status:'done'}], recent }).mood,'success');
  assert.equal(read({ tasks:[{...running,status:'failed'}] }).mood,'idle');
});
