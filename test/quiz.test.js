const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const A = '../app/src/main/assets/';
const { SUBJECTS, TOPICS } = require(A + 'syllabus.js');
require(A + 'questions.js');
const Quiz = require(A + 'quiz.js');

test('every question has a real topic and a usable answer', () => {
  const ok = new Set([...SUBJECTS, ...TOPICS].map(x => x.id));
  const form = { m: /^[A-E](;[A-E])*$/, s: /^[A-E](;[A-E])*$/, t: /^(True|False)$/, n: /^[-\d.:;]+$/, r: /^$/ };
  for (const q of Quiz.list) {
    assert.ok(ok.has(q.topic), q.topic);
    assert.match(q.answer, form[q.type], q.title);
    if (q.type === 'm' || q.type === 's') for (const o of q.answer.split(';')) assert.ok(q.options.includes(o), `${q.id} ${q.title} ${o}`);
    assert.ok(q.year >= 1987 && q.year <= 2026, q.title);
  }
});
test('every question has a layout inside the page', () => {
  for (const v of [1, 2, 3]) (0, eval)(fs.readFileSync(`${__dirname}/${A}q${v}.js`, 'utf8'));
  for (const q of Quiz.list) {
    const pages = Quiz.LAYOUTS[q.vol][q.id];
    assert.ok(pages && pages.length && pages.every(([, rows]) => rows.length), q.title);
    for (const [, rows] of pages) for (const r of rows) assert.ok(r[0] >= 300 && r[0] + r[1] <= 8100 && r[1] > 0, q.title + r);
  }
});
test('answers are checked by type', () => {
  const q = (type, answer) => ({ type, answer });
  assert.ok(Quiz.isRight(q('m', 'B'), 'B') && !Quiz.isRight(q('m', 'B'), 'C'));
  assert.ok(Quiz.isRight(q('m', 'A;C'), 'C'));
  assert.ok(Quiz.isRight(q('s', 'A;C'), 'A;C') && !Quiz.isRight(q('s', 'A;C'), 'A'));
  assert.ok(Quiz.isRight(q('n', '2.32:2.33'), '2.325') && !Quiz.isRight(q('n', '2.32:2.33'), '2.4'));
  assert.ok(Quiz.isRight(q('n', '819:820;205:205'), '205') && Quiz.isRight(q('n', '-3'), ' -3 '));
  assert.ok(Quiz.isRight(q('n', '-2:-5'), '-3') && !Quiz.isRight(q('n', '0'), '') && !Quiz.isRight(q('n', '5'), 'x'));
  assert.equal(Quiz.answerText(q('n', '60:60')), '60');
});
