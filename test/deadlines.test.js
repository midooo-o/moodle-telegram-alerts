import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatLeft, formatWhen } from '../src/messages.js';
import { RUN_KEY, check, fakeServers, getJSON, makeEnv } from './helpers.js';

const HOUR = 3600;
const DAY = 86400;
const now = () => Math.floor(Date.now() / 1000);

const swe = { id: 8, shortname: 'CSAI203', fullname: 'Introduction to Software Engineering-CSAI203-FALL2026-LCTR03', visible: 1, enddate: 0 };
const math = { id: 9, shortname: 'MATH303', fullname: 'Linear and Non-linear Programming for CS-MATH303-FALL2026-LCTR01', visible: 1, enddate: 0 };

function ev(id, name, courseid, timestart, extra = {}) {
  return { id, name, courseid, timestart, timeduration: 0, visible: 1, eventtype: 'due', modulename: 'assign', instance: id * 10, timemodified: now() - 30 * DAY, ...extra };
}

function setup(events) {
  const s = fakeServers({ courses: [swe, math], events });
  return { s, env: makeEnv() };
}

test('dates: Cairo time, and Moodle midnight explained', () => {
  const t = Date.parse('2026-12-05T21:59:00Z') / 1000; // 11:59 PM Cairo
  assert.equal(formatWhen(t, 'Africa/Cairo'), 'Sat 5 Dec, 11:59 PM');
  const midnight = Date.parse('2026-12-04T22:00:00Z') / 1000; // 12:00 AM Sat 5 Dec Cairo
  assert.equal(formatWhen(midnight, 'Africa/Cairo'), 'Sat 5 Dec, 12:00 AM (midnight, the night of Fri 4 Dec)');
  assert.equal(formatLeft(1000 + 90 * 60, 1000), 'in 2 hours');
  assert.equal(formatLeft(1000 + 3 * DAY, 1000), 'in 3 days');
  assert.equal(formatLeft(500, 1000), 'passed');
});

test('first look records deadlines silently, and says tracking is on when added to a running bot', async () => {
  const { s, env } = setup([ev(1, 'Phase-4 Submission is due', 8, now() + 10 * DAY)]);
  await env.STATE.put('state-v1', JSON.stringify({ v: 1, initialized: true, trackingVersion: 4, userid: 42, grades: {}, forums: {}, discussions: {}, notifInit: true, notifMax: 0 }));
  const r = await check(env);
  assert.equal(r.body.alerts, 0);
  assert.equal(s.sent.length, 1);
  assert.match(s.sent[0], /Deadline tracking is on/);
  assert.match(s.sent[0], /<code>1<\/code> upcoming date/);

  s.clear();
  await check(env);
  assert.equal(s.sent.length, 0);
});

test('a brand new install mentions deadlines in the welcome message', async () => {
  const { s, env } = setup([ev(1, 'Phase-4 Submission is due', 8, now() + 10 * DAY)]);
  await check(env);
  assert.equal(s.sent.length, 1);
  assert.match(s.sent[0], /Moodle alerts are on/);
  assert.match(s.sent[0], /Upcoming deadlines: <code>1<\/code>/);
});

test('new, moved and removed deadlines are caught without any announcement', async () => {
  const events = [ev(1, 'Phase-4 Submission is due', 8, now() + 10 * DAY), ev(2, 'Q3 closes', 9, now() + 5 * DAY, { modulename: 'quiz', eventtype: 'close' })];
  const { s, env } = setup(events);
  await check(env);
  s.clear();

  // new quiz added today, existing deadline postponed by 2 days, quiz removed
  events.push(ev(3, 'Quiz 4 opens', 9, now() + 3 * DAY, { modulename: 'quiz', eventtype: 'open', timemodified: now() }));
  events[0].timestart += 2 * DAY;
  events.splice(1, 1);

  const r = await check(env);
  assert.equal(r.body.alerts, 3);
  const all = s.sent.join('\n');
  assert.match(all, /📅 <b>New deadline<\/b> · <b>MATH303<\/b>/);
  assert.match(all, /<b>Quiz 4 opens<\/b>\nOpens <b>/);
  assert.match(all, /🔁 <b>Deadline changed<\/b> · <b>CSAI203<\/b>/);
  assert.match(all, /Was <s>.*<\/s>\nNow <b>.*<\/b>\n⏩ 2 days later · in 12 days/);
  assert.match(all, /🗑️ <b>Deadline removed<\/b> · <b>MATH303<\/b>[\s\S]*Q3 closes[\s\S]*deleted or hidden/);

  s.clear();
  await check(env);
  assert.equal(s.sent.length, 0); // each change is reported once
});

test('Moodle recreating an event with a new id still counts as the same deadline', async () => {
  const events = [ev(1, 'Phase-4 Submission is due', 8, now() + 10 * DAY)];
  const { s, env } = setup(events);
  await check(env);
  s.clear();
  events[0] = { ...events[0], id: 99, timestart: events[0].timestart + DAY, timemodified: now() };
  const r = await check(env);
  assert.equal(r.body.alerts, 1);
  assert.match(s.sent[0], /Deadline changed/);
  assert.doesNotMatch(s.sent[0], /New deadline|removed/);
});

test('old events coming into the 120-day window and passed deadlines are not news', async () => {
  const events = [];
  const { s, env } = setup(events);
  await check(env);
  s.clear();
  events.push(ev(5, 'Final project is due', 8, now() + 100 * DAY)); // created long ago
  assert.equal((await check(env)).body.alerts, 0);
  events.push(ev(6, 'Old', 8, now() - HOUR, { timemodified: now() }));
  assert.equal((await check(env)).body.alerts, 0);
  // a deadline that simply passes is not "removed"
  events[0].timestart = now() + 30 * 60;
  await check(env);
  events.splice(0, 1);
  s.clear();
  assert.equal((await check(env)).body.alerts, 0);
});

test('reminders 24h and 2h before, once each, and none for work already submitted', async () => {
  const events = [ev(1, 'Phase-4 Submission is due', 8, now() + 3 * DAY), ev(2, 'Essay is due', 9, now() + 3 * DAY)];
  const { s, env } = setup(events);
  await check(env);
  s.clear();

  // 20 hours left
  events[0].timestart = now() + 20 * HOUR;
  events[1].timestart = now() + 20 * HOUR;
  s.data.done = [2]; // Essay already submitted
  await check(env); // moved → reported as a change, not as a reminder
  s.clear();
  await check(env);
  assert.equal(s.sent.length, 0); // the 24h reminder was folded into the change message

  // now 90 minutes left
  events[0].timestart = now() + 90 * 60;
  events[1].timestart = now() + 90 * 60;
  await check(env);
  s.clear();

  // fresh scenario to see a pure reminder
  const ev2 = [ev(7, 'Lab 5 is due', 8, now() + 25 * HOUR)];
  const t = setup(ev2);
  await check(t.env);
  t.s.clear();
  ev2[0].timemodified = now() - 30 * DAY;
  ev2[0].timestart = ev2[0].timestart; // unchanged
  // simulate time passing by moving the deadline closer without "changing" it: rebuild state with same time
  const state = JSON.parse(t.env.STATE.map.get('state-v1'));
  const k = 'assign:70:due';
  ev2[0].timestart = now() + 23 * HOUR;
  state.deadlines[k].t = ev2[0].timestart;
  state.reminded[k] = { t: ev2[0].timestart, h: [] };
  t.env.STATE.map.set('state-v1', JSON.stringify(state));
  const r = await check(t.env);
  assert.equal(r.body.alerts, 1);
  assert.match(t.s.sent[0], /⏰ <b>Due in 23 hours<\/b> · <b>CSAI203<\/b>/);
  assert.match(t.s.sent[0], /🔴 in 23 hours/);
  t.s.clear();
  assert.equal((await check(t.env)).body.alerts, 0); // only once

  // submitted work gets no reminder
  t.s.data.done = [7];
  const st2 = JSON.parse(t.env.STATE.map.get('state-v1'));
  ev2[0].timestart = now() + 1 * HOUR;
  st2.deadlines[k].t = ev2[0].timestart;
  st2.reminded[k] = { t: ev2[0].timestart, h: [24] };
  t.env.STATE.map.set('state-v1', JSON.stringify(st2));
  assert.equal((await check(t.env)).body.alerts, 0);
});

test('attendance sessions, teacher-only and ignored-course dates are skipped', async () => {
  const events = [];
  const { s, env } = setup(events);
  await check(env);
  s.clear();
  events.push(
    ev(11, 'Attendance session', 8, now() + 2 * DAY, { modulename: 'attendance', timemodified: now() }),
    ev(12, 'Grading due', 8, now() + 2 * DAY, { eventtype: 'gradingdue', timemodified: now() }),
    ev(13, 'Other course', 77, now() + 2 * DAY, { timemodified: now() }),
  );
  assert.equal((await check(env)).body.alerts, 0);
});

test("Moodle's own 'due soon' notifications are not repeated, 'overdue' ones still come", async () => {
  const { s, env } = setup([]);
  await check(env);
  s.clear();
  s.data.notifications = [
    { id: 20, subject: 'Phase-4 Submission is due soon', component: 'mod_assign', eventtype: 'assign_due_soon', contexturl: 'https://moodle.example.edu/a' },
    { id: 21, subject: 'Overdue: Essay', component: 'mod_assign', eventtype: 'assign_overdue', contexturl: 'https://moodle.example.edu/b' },
  ];
  await check(env);
  assert.equal(s.sent.length, 1);
  assert.match(s.sent[0], /Overdue: Essay/);
});

test('/deadlines lists the next 30 days by day, marking urgent and submitted work', async () => {
  const s = fakeServers({
    courses: [swe, math],
    events: [
      ev(1, 'Phase-4 Submission is due', 8, now() + 20 * HOUR),
      ev(2, 'Q3 closes', 9, now() + 5 * DAY, { modulename: 'quiz', eventtype: 'close' }),
      ev(3, 'Essay is due', 9, now() + 6 * DAY),
      ev(4, 'Far away', 9, now() + 60 * DAY),
    ],
    done: [3],
  });
  const r = await getJSON(makeEnv(), `/deadlines?key=${RUN_KEY}`);
  assert.equal(r.body.deadlines, 3);
  const msg = s.sent[0];
  assert.match(msg, /📅 <b>Upcoming deadlines<\/b>/);
  assert.match(msg, /CSAI203 · Phase-4 Submission is due 🔴/);
  assert.match(msg, /MATH303 · Q3 closes\n/);
  assert.match(msg, /MATH303 · Essay is due ✅/);
  assert.doesNotMatch(msg, /Far away/);
  assert.ok(msg.indexOf('Phase-4') < msg.indexOf('Q3') && msg.indexOf('Q3') < msg.indexOf('Essay'));
});

test('deadlines can be turned off', async () => {
  const s = fakeServers({ courses: [swe], events: [ev(1, 'x', 8, now() + DAY)] });
  await check(makeEnv({ WATCH_DEADLINES: 'false' }));
  assert.ok(!s.moodleCalls.some((c) => c.fn.startsWith('core_calendar')));
});
