import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GAP, cleanGrade, esc, lines, normCode, padEnd, padStart, stripHtml, truncate } from '../src/text.js';
import { courseCode, courseLabel, courseName, currentCourses, findCourse } from '../src/courses.js';
import { loadConfig } from '../src/config.js';

test('stripHtml keeps paragraphs and decodes entities', () => {
  assert.equal(stripHtml('<p>Hi &amp; welcome</p><p>Quiz&nbsp;2 &lt;A*&gt;</p>'), 'Hi & welcome\nQuiz 2 <A*>');
  assert.equal(stripHtml(null), '');
});

test('truncate and padding are Unicode-safe', () => {
  assert.equal(truncate('محاضرة الذكاء الاصطناعي', 6), 'محاضرة…');
  assert.equal(padEnd('Quiz 1', 8), 'Quiz 1  ');
  assert.equal(padEnd('A very long item name', 8), 'A very …');
  assert.equal(padStart('9/10', 6), '  9/10');
});

test('lines drops empty parts and keeps single blank lines', () => {
  assert.equal(lines('a', '', null, GAP, GAP, 'b', GAP), 'a\n\nb');
  assert.equal(lines(GAP, 'a', ['b', 'c']), 'a\nb\nc');
});

test('esc and cleanGrade', () => {
  assert.equal(esc('<b>&'), '&lt;b&gt;&amp;');
  assert.equal(cleanGrade('-'), null);
  assert.equal(cleanGrade(' 9.00 '), '9.00');
});

test('course codes and names from Zewail City course titles', () => {
  const math = { id: 1, shortname: 'MATH303-FALL2026-LCTR01', fullname: 'Linear and Non-linear Programming for CS-MATH303-FALL2026-LCTR01' };
  const engl = { id: 2, shortname: 'x', fullname: 'Remedial English 3-ENGL004-FALL2026-LCTR13' };
  assert.equal(courseCode(math), 'MATH303');
  assert.equal(courseName(math), 'Linear and Non-linear Programming for CS');
  assert.equal(courseCode(engl), 'ENGL004');
  assert.equal(courseName(engl), 'Remedial English 3');
  assert.equal(courseLabel({ id: 3, shortname: 'CSAI 301', fullname: '' }), '<b>CSAI301</b>');
  assert.equal(normCode('csai 203'), 'CSAI203');
});

test('currentCourses skips hidden, finished and ignored courses', () => {
  const now = 2_000_000_000;
  const cfg = loadConfig({ IGNORE_COURSES: 'engl004' });
  const all = [
    { id: 1, fullname: 'A-CSAI203-F', visible: 1, enddate: 0 },
    { id: 2, fullname: 'B-ENGL004-F', visible: 1, enddate: 0 },
    { id: 3, fullname: 'C-PHYS101-S', visible: 1, enddate: now - 100 * 86400 },
    { id: 4, fullname: 'D-MATH303-F', visible: 0, enddate: 0 },
    { id: 5, fullname: 'E-DSAI307-F', visible: 1, enddate: now + 86400 },
  ];
  assert.deepEqual(currentCourses(all, cfg, now).map((c) => c.id), [1, 5]);
  assert.equal(findCourse(all, 'dsai 307').id, 5);
  assert.equal(findCourse(all, 'nope'), null);
});
