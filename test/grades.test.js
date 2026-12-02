import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config.js';
import { itemName, parseGradebookLayout, selectGradeItems } from '../src/grades.js';
import * as dsai307 from './fixtures/dsai307.js';
import { RUN_KEY, fakeServers, getJSON, item, makeEnv } from './helpers.js';

const cfg = loadConfig({});

test('real gradebook: quiz with hidden questions shows as "Quiz 1 total"; parents and duplicates hidden', () => {
  const items = dsai307.items();
  const layout = parseGradebookLayout(dsai307.table, items);
  const shown = selectGradeItems(items, layout, cfg).map(itemName);
  assert.deepEqual(shown, [
    'Quiz 1 total', // leaf category, its items are hidden
    'Assignment total', // empty leaf category (pending)
    'Midterm Grades', // the Midterm category itself is hidden: its item is visible
    'Final Component total', // empty leaf category (pending)
    'Assignment 1',
    'Assignment 2',
    'Assignment 3',
  ]);
});

test('attendance is ignored by default, and IGNORE_ITEMS is configurable', () => {
  const items = [
    item(1, 'mod', 'Quiz 1', 9, 10, { categoryid: 1 }),
    item(2, 'mod', 'Lab', 10, 10, { categoryid: 1, itemmodule: 'attendance' }),
    item(3, 'manual', 'حضور السكشن', 5, 5, { categoryid: 1 }),
    item(4, 'manual', 'Bonus', 1, 2, { categoryid: 1 }),
  ];
  assert.deepEqual(selectGradeItems(items, null, cfg).map(itemName), ['Quiz 1', 'Bonus']);
  assert.deepEqual(selectGradeItems(items, null, loadConfig({ IGNORE_ITEMS: 'bonus' })).map(itemName), ['Quiz 1', 'Lab', 'حضور السكشن']);
});

test('without the gradebook table, category totals fall back to a best guess', () => {
  const items = [
    item(10, 'category', null, 4, 5, { iteminstance: 500 }), // no visible items → shown
    item(11, 'category', null, 40, 100, { iteminstance: 600 }), // has a visible item → hidden
    item(12, 'mod', 'Phase 1', 40, 100, { categoryid: 600 }),
  ];
  assert.deepEqual(selectGradeItems(items, null, cfg).map(itemName), ['Category total', 'Phase 1']);
});

test('/grades report for the real gradebook: table, pending list, total', async () => {
  const s = fakeServers({ courses: [dsai307.course], items: { 7: dsai307.items() }, tables: { 7: dsai307.table } });
  const r = await getJSON(makeEnv(), `/grades?key=${RUN_KEY}&course=dsai307`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.courses, [{ course: 'DSAI307', graded: 2, pending: 5 }]);

  const msg = s.sent[0];
  assert.match(msg, /📋 <b>Grades<\/b> · <b>DSAI307<\/b>\n<i>Statistical Inference<\/i>/);
  assert.match(msg, /Quiz 1 total +4\.00\/5 +80%/);
  assert.match(msg, /Midterm Grades +11\.50\/30 +38%/);
  assert.match(msg, /⏳ <b>Not graded yet<\/b>\n• Assignment total\n• Final Component total\n• Assignment 1\n• Assignment 2\n• Assignment 3/);
  assert.match(msg, /Course total <code>26\.57<\/code>/);
  assert.doesNotMatch(msg, /Attendance|Classwork total|Midterm total|Category total/);

  // every table row fits a phone screen
  const tableText = /<pre>([\s\S]*?)<\/pre>/.exec(msg)[1];
  for (const line of tableText.split('\n')) assert.ok(Array.from(line).length <= 34, line);
});

test('/grades all sends one report per current course; unknown codes explain what to do', async () => {
  const other = { id: 8, shortname: 'CSAI203', fullname: 'Introduction to Software Engineering-CSAI203-FALL2026', visible: 1, enddate: 0 };
  const s = fakeServers({
    courses: [dsai307.course, other],
    items: { 7: dsai307.items(), 8: [item(1, 'mod', 'Quiz 1', 9, 10, { categoryid: 1 })] },
    tables: { 7: dsai307.table },
  });
  const env = makeEnv();
  const r = await getJSON(env, `/grades?key=${RUN_KEY}&course=all`);
  assert.deepEqual(r.body.courses.map((c) => c.course), ['CSAI203', 'DSAI307']);
  assert.equal(s.sent.length, 2);
  // a course with no hidden-item categories never needs the extra gradebook call
  assert.equal(s.moodleCalls.filter((c) => c.fn === 'gradereport_user_get_grades_table' && c.params.courseid === '8').length, 0);

  const bad = await getJSON(env, `/grades?key=${RUN_KEY}&course=XYZ999`);
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /\/courses/);
});

test('/grades debug shows what the bot reads without sending anything', async () => {
  const s = fakeServers({ courses: [dsai307.course], items: { 7: dsai307.items() }, tables: { 7: dsai307.table } });
  const r = await getJSON(makeEnv(), `/grades?key=${RUN_KEY}&course=DSAI307&debug=1`);
  assert.equal(r.body.sentToTelegram, false);
  assert.equal(s.sent.length, 0);
  const byId = Object.fromEntries(r.body.courses[0].items.map((i) => [i.id, i]));
  assert.equal(byId[9985].name, 'Quiz 1 total');
  assert.equal(byId[9985].shown, true);
  assert.equal(byId[9983].shown, false);
  assert.ok(r.body.courses[0].layoutRows.length > 10);
});
