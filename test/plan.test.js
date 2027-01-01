const test = require('node:test');
const assert = require('node:assert');
const { SUBJECTS, TOPICS } = require('../app/src/main/assets/syllabus.js');
const Plan = require('../app/src/main/assets/plan.js');

const T = '2027-01-01';
const fresh = () => ({ targets: { CS: '2027-01-30', DA: '2027-02-07' }, marks: {}, sizes: {}, pdfs: {} });
const load = (d, s) => d.topics.reduce((n, t) => n + Plan.sizeOf(t, s), 0);
const flat = p => p.days.flatMap(d => d.topics);

test('syllabus ids are unique and entries are valid', () => {
  assert.equal(new Set(TOPICS.map(t => t.id)).size, TOPICS.length);
  for (const t of TOPICS) assert.ok([1, 2, 3].includes(t.size) && t.papers.length && t.name);
  assert.equal(new Set(SUBJECTS.map(s => s.id)).size, SUBJECTS.length);
});
test('every topic is planned once, on or before its deadline', () => {
  const s = fresh(), p = Plan.makePlan(TOPICS, s, T);
  assert.equal(flat(p).length, TOPICS.length);
  assert.equal(new Set(flat(p)).size, TOPICS.length);
  for (const d of p.days) for (const t of d.topics) assert.ok(d.date >= T && d.date <= Plan.deadlineOf(t, s.targets));
});
test('work is even and mixes CS with DA', () => {
  const s = fresh(), p = Plan.makePlan(TOPICS, s, T);
  const loads = p.days.filter(d => d.date < '2027-01-30').map(d => load(d, s));
  assert.ok(Math.max(...loads) - Math.min(...loads) <= 5, loads.join());
  const today = p.days[0].topics;
  assert.ok(today.some(t => t.papers.includes('CS')) && today.some(t => !t.papers.includes('CS')));
});
test('a later target lightens the day and an earlier one fills it', () => {
  const at = cs => { const s = fresh(); s.targets.CS = cs; return load(Plan.makePlan(TOPICS, s, T).days[0], s); };
  assert.ok(at('2027-01-10') > at('2027-01-30') && at('2027-01-30') > at('2027-03-30'));
});
test('ticking today keeps today the same; finishing early lightens tomorrow', () => {
  const s = fresh(), before = Plan.makePlan(TOPICS, s, T).days[0].topics.map(t => t.id).sort();
  s.marks[before[0]] = { s: 'done', d: T };
  assert.deepEqual(Plan.makePlan(TOPICS, s, T).days[0].topics.map(t => t.id).sort(), before);
  for (const t of TOPICS.slice(0, 40)) s.marks[t.id] = { s: 'done', d: T };
  const tomorrow = Plan.makePlan(TOPICS, s, '2027-01-02');
  assert.equal(flat(tomorrow).length, TOPICS.length - Object.keys(s.marks).length);
  assert.ok(load(tomorrow.days[0], s) < load(Plan.makePlan(TOPICS, fresh(), '2027-01-02').days[0], s));
});
test('missed days are shared out over the days left', () => {
  const s = fresh(), p = Plan.makePlan(TOPICS, s, '2027-01-15');
  assert.equal(flat(p).length, TOPICS.length);
  assert.ok(p.days.every(d => d.date >= '2027-01-15'));
});
test('skipped topics leave the plan and the percentage', () => {
  const s = fresh(); s.marks['ds.c'] = { s: 'skip', d: T };
  assert.ok(!flat(Plan.makePlan(TOPICS, s, T)).some(t => t.id === 'ds.c'));
  assert.equal(Plan.progress(TOPICS, s).total, TOPICS.length - 1);
});
test('a passed target is reported; a finished syllabus gives an empty plan', () => {
  const s = fresh(), p = Plan.makePlan(TOPICS, s, '2027-02-01');
  assert.deepEqual(p.late, ['2027-01-30']);
  assert.equal(flat(p).length, TOPICS.length);
  for (const t of TOPICS) s.marks[t.id] = { s: 'done', d: T };
  const end = Plan.makePlan(TOPICS, s, '2027-02-01');
  assert.deepEqual(end, { late: [], days: [] });
  assert.equal(Plan.progress(TOPICS, s).percent, 100);
});
test('shared topics follow whichever target is first', () => {
  const shared = TOPICS.find(t => t.papers.length === 2);
  assert.equal(Plan.deadlineOf(shared, { CS: '2027-02-05', DA: '2027-01-20' }), '2027-01-20');
});
test('dates cross months and use the phone\'s own day', () => {
  assert.equal(Plan.addDays('2027-01-31', 1), '2027-02-01');
  assert.equal(Plan.localToday(new Date(2027, 0, 5, 0, 5)), '2027-01-05');
});
