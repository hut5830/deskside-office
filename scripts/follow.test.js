'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { followPath, followMode } = require('../public/follow');

const index = list => new Map(list.map(o => [o.id, o]));
function state(tasks, tickets = []) {
  return {
    tasks: index(tasks), tickets: index(tickets), permits: new Map(),
    agents: index(['dev', 'qa', 'lead'].map(id => ({ id }))),
  };
}
const run = (id, agentId, status, ticketId, createdAt) => ({ id, agentId, status, ticketId, createdAt });

test('plan, edit, QA and a second edit keep their ticket across agents', () => {
  const s = state([run('a','dev','done','k',1), run('b','dev','done','k',2),
    run('c','qa','running','k',3), run('d','dev','running','other',4)], [{ id:'k' }]);
  const key = { taskId:'a' };
  assert.equal(followPath(s,key).agent.id, 'qa');
  s.tasks.get('c').status = 'done';
  s.tasks.set('e', run('e','dev','queued','k',5));
  assert.equal(followPath(s,key).current.id, 'e');
  assert.equal(followPath(s,key).runs.length, 4);
  s.tickets.clear();
  assert.equal(followPath(s,key), null);
});
test('a chat follows explicit SEND and guest links only', () => {
  const s = state([run('a','dev','done',null,1), run('b','dev','running',null,2),
    {...run('c','qa','done',null,3),parentTaskId:'a'},
    {...run('d','lead','running',null,4),parentTaskId:'c'}]);
  const path = followPath(s,{ taskId:'a' });
  assert.deepEqual(path.runs.map(t => t.id), ['a','c','d']);
  assert.equal(path.agent.id,'lead');
  assert.equal(followPath(s,{taskId:'missing'}), null);
});
test('parallel subtasks do not steal the camera except for a related permission', () => {
  const s = state([run('x','qa','running','a',1),run('y','dev','running','b',2)],
    [{id:'k'}, {id:'a',parentId:'k'}, {id:'b',parentId:'k'}]);
  s.permits.set('p', {taskId:'unrelated'});
  const key = {ticketId:'k'};
  assert.equal(followPath(s,key,'y').current.id,'y');
  s.permits.set('q',{taskId:'x'});
  assert.equal(followPath(s,key,'y').current.id,'x');
});
test('a chain is included only after the user approves it', () => {
  const s = state([run('x','dev','done','a',1),run('y','qa','running','b',2)],
    [{id:'a'},{id:'b',handoff:{from:'a',state:'pending'}}]);
  const key = {ticketId:'a'};
  assert.equal(followPath(s,key).current.id,'x');
  s.tickets.get('b').handoff.state='approved';
  assert.equal(followPath(s,key).current.id,'y');
});
test('an assigned ticket can be followed before its first run', () => {
  const s = state([], [{id:'k',assignee:'dev'}]);
  const path = followPath(s,{ticketId:'k'});
  assert.equal(path.agent.id,'dev');
  assert.equal(followMode(path, false), 'idle');
});
test('the home desk wakes only for the selected run and sleeps on disconnect or completion', () => {
  const s = state([run('a','dev','running',null,1), run('b','dev','queued',null,2)]);
  const key = { taskId: 'a' };
  s.agents.get('dev').current = 'a';
  const mode = () => followMode(followPath(s,key), false);
  assert.equal(mode(), 'working');
  assert.equal(followMode(followPath(s,{taskId:'b'}),false),'queued');
  s.permits.set('p',{taskId:'b'});
  assert.equal(mode(), 'working');
  s.permits.set('q',{taskId:'a'});
  assert.equal(mode(),'permission');
  assert.equal(followMode(followPath(s,key),true),'offline');
  s.permits.clear();
  s.agents.get('dev').current = 'b';
  assert.equal(mode(), 'idle');
  s.tasks.get('a').status = 'done';
  assert.equal(mode(), 'idle');
});
