import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as dsai307 from './fixtures/dsai307.js';
import { check, fakeServers, item, makeEnv, runCron } from './helpers.js';

const now = () => Math.floor(Date.now() / 1000);

function setup() {
  const course = { id: 10, shortname: 'CSAI301', fullname: 'Artificial Intelligence-CSAI301-FALL2026', visible: 1, enddate: 0 };
  const s = fakeServers({
    courses: [course],
    items: {
      10: [
        item(1, 'mod', 'Quiz 1', null, 10, { categoryid: 1 }),
        item(2, 'mod', 'A1', 8, 10, { categoryid: 1 }),
        item(3, 'mod', 'Attendance', 50, 100, { categoryid: 1, itemmodule: 'attendance' }),
        item(99, 'course', null, 8, 20),
      ],
    },
    forums: [
      { id: 100, course: 10, type: 'news' },
      { id: 200, course: 10, type: 'general' },
    ],
    discussions: {
      100: [{ id: 1001, discussion: 501, subject: 'Welcome', message: '<p>Hi</p>', userfullname: 'Dr X', created: now() - 864000, timemodified: now() - 864000 }],
    },
    notifications: [{ id: 7, subject: 'Old', component: 'mod_assign', contexturl: 'https://moodle.example.edu/x' }],
  });
  return { s, env: makeEnv(), grades: s.data.items[10] };
}

test('first run saves a baseline and says hello; a quiet run sends and writes nothing', async () => {
  const { s, env } = setup();
  const r = await check(env);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.firstRun, true);
  assert.equal(s.sent.length, 1);
  assert.match(s.sent[0], /Moodle alerts are on/);
  assert.match(s.sent[0], /<b>CSAI301<\/b> · Artificial Intelligence/);

  s.clear();
  env.STATE.writes = 0;
  await runCron(env);
  assert.equal(s.sent.length, 0);
  assert.equal(env.STATE.writes, 0);
});

test('new grade, changed grade, feedback, announcement and notification are all reported once', async () => {
  const { s, env, grades } = setup();
  await check(env);
  s.clear();

  Object.assign(grades[0], { gradeformatted: '9.00', graderaw: 9, feedback: '<p>Good job</p>' });
  Object.assign(grades[1], { gradeformatted: '9.50', graderaw: 9.5 });
  Object.assign(grades[2], { gradeformatted: '100.00', graderaw: 100 }); // attendance: ignored
  s.data.discussions[100].unshift({ id: 1002, discussion: 502, subject: 'Quiz 2 next Sunday', message: '<p>Topics: A* &lt;search&gt;</p>', userfullname: 'Dr X', created: now() - 60, timemodified: now() - 60 });
  s.data.notifications = [
    { id: 9, subject: 'New forum post', component: 'mod_forum', contexturl: 'https://moodle.example.edu/mod/forum/discuss.php?d=502#p1' },
    { id: 8, subject: 'Feedback available', smallmessage: 'Your A1 was graded', component: 'mod_assign', contexturl: 'https://moodle.example.edu/mod/assign/view.php?id=1' },
    ...s.data.notifications,
  ];

  const r = await check(env);
  assert.equal(r.body.alerts, 4);
  const all = s.sent.join('\n');
  assert.match(all, /📊 <b>New grade<\/b> · <b>CSAI301<\/b>/);
  assert.match(all, /<b>Quiz 1<\/b>\n<code>9\.00 \/ 10<\/code>  ·  90%/);
  assert.match(all, /💬 Good job/);
  assert.match(all, /✏️ <b>Grade changed<\/b>/);
  assert.match(all, /Was <code>8\.00<\/code>/);
  assert.match(all, /📢 <b>New announcement<\/b>/);
  assert.match(all, /Topics: A\* &lt;search&gt;/);
  assert.match(all, /Feedback available/);
  assert.doesNotMatch(all, /New forum post/); // same post as the announcement
  assert.doesNotMatch(all, /Attendance/);

  s.clear();
  s.data.discussions[100][0].timemodified = now();
  const r2 = await check(env);
  assert.equal(r2.body.alerts, 1);
  assert.match(s.sent[0], /Announcement updated/);
});

test('if Telegram fails, nothing is saved and the alert is sent on the next run', async () => {
  const { s, env, grades } = setup();
  await check(env);
  s.clear();
  Object.assign(grades[0], { gradeformatted: '7.00', graderaw: 7 });
  s.data.telegramError = 'Bad Request';
  assert.equal((await check(env)).body.ok, false);
  delete s.data.telegramError;
  await check(env);
  assert.match(s.sent.join('\n'), /Quiz 1/);
});

test('a Moodle problem is reported once, then recovery is reported once', async () => {
  const { s, env } = setup();
  await check(env);
  s.clear();
  s.data.moodleError = { exception: 'x', errorcode: 'invalidtoken', message: 'Invalid token' };
  await check(env);
  await check(env);
  assert.equal(s.sent.length, 1);
  assert.match(s.sent[0], /Moodle alerts stopped/);
  assert.match(s.sent[0], /wrangler secret put MOODLE_TOKEN/);

  s.clear();
  delete s.data.moodleError;
  await check(env);
  assert.equal(s.sent.length, 1);
  assert.match(s.sent[0], /working again/);
});

test('real gradebook: upgrading is silent, then a regraded quiz gives exactly one alert', async () => {
  const s = fakeServers({ courses: [dsai307.course], items: { 7: dsai307.items() }, tables: { 7: dsai307.table } });
  const env = makeEnv();
  // state written by an older version that did not track "Quiz 1 total" yet
  await env.STATE.put(
    'state-v1',
    JSON.stringify({ v: 1, initialized: true, trackingVersion: 3, userid: 42, grades: { 7: { 34685: { g: '11.50', f: '' } } }, forums: {}, discussions: {}, notifInit: true, notifMax: 0 }),
  );
  assert.equal((await check(env)).body.alerts, 0);
  assert.equal(s.sent.length, 1); // only the one-time "deadline tracking is on" note
  assert.match(s.sent[0], /Deadline tracking is on/);
  s.clear();

  const items = s.data.items[7];
  Object.assign(items[0], { gradeformatted: '5.00', graderaw: 5 }); // Quiz 1 total
  Object.assign(items[4], { gradeformatted: '27.57', graderaw: 27.57 }); // Classwork total moves too
  const r = await check(env);
  assert.equal(r.body.alerts, 1);
  assert.match(s.sent[0], /<b>Quiz 1 total<\/b>/);
  assert.match(s.sent[0], /Was <code>4\.00<\/code>/);
});

test('missing settings are explained instead of crashing', async () => {
  fakeServers();
  const r = await check(makeEnv({ MOODLE_TOKEN: '' }));
  assert.equal(r.body.ok, false);
  assert.match(r.body.error, /MOODLE_TOKEN/);
});
