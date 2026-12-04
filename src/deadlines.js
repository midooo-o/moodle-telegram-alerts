// Deadlines: reads the Moodle calendar itself and compares it with the last check, so new,
// moved and removed deadlines are caught even when nobody announces them. Also sends
// reminders before each deadline, skipping work that is already submitted.

import { LIMITS } from './config.js';
import { isIgnoredName } from './grades.js';
import { moodle } from './moodle.js';
import { stripHtml } from './text.js';

// Events that are not deadlines for a student.
const SKIP_TYPES = new Set(['gradingdue', 'expectcompletionon']);
// For these, "not on the timeline any more" means the student already did it.
const ACTION_TYPES = new Set(['due', 'close']);

/** Same activity + same kind of date = same deadline, even if Moodle recreated the event. */
export function eventKey(e) {
  return e.modulename && e.instance ? `${e.modulename}:${e.instance}:${e.eventtype || ''}` : `e${e.id}`;
}

function isIgnoredEvent(e, cfg) {
  if (e.modulename === 'attendance' && cfg.ignoreItems.includes('attendance')) return true;
  return isIgnoredName(e.name || '', cfg);
}

/** Calendar events for the current courses (plus site and personal events), in a time window. */
export async function fetchEvents(env, courses, cfg, from, to) {
  const params = {
    'options[userevents]': 1,
    'options[siteevents]': 1,
    'options[timestart]': from,
    'options[timeend]': to,
    'options[ignorehidden]': 1,
  };
  courses.forEach((c, i) => {
    params[`events[courseids][${i}]`] = c.id;
  });
  const r = await moodle(env, 'core_calendar_get_calendar_events', params);
  const ids = new Set(courses.map((c) => c.id));
  return ((r && r.events) || []).filter(
    (e) =>
      e.visible !== 0 &&
      !SKIP_TYPES.has(e.eventtype) &&
      !isIgnoredEvent(e, cfg) &&
      (!e.courseid || e.courseid <= 1 || ids.has(e.courseid)),
  );
}

/**
 * Ids of calendar events that still need action from the student (Moodle's "Timeline").
 * A submitted assignment or finished quiz drops off it. Returns null if unavailable.
 */
export async function fetchActionable(env, from, to) {
  try {
    const r = await moodle(env, 'core_calendar_get_action_events_by_timesort', {
      timesortfrom: from,
      timesortto: to,
      limitnum: LIMITS.timelineEvents,
    });
    return new Set(((r && r.events) || []).map((e) => e.id));
  } catch (e) {
    console.log(`timeline skipped: ${e.message}`);
    return null;
  }
}

/** True when the timeline says this deadline is already done. */
export function isDone(ev, actionable) {
  return Boolean(actionable) && ev.m !== '' && ACTION_TYPES.has(ev.y) && !actionable.has(ev.id);
}

function snapshot(e) {
  return {
    id: e.id,
    t: Number(e.timestart),
    n: stripHtml(e.name || 'Deadline'),
    c: e.courseid || 0,
    m: e.modulename || '',
    y: e.eventtype || '',
  };
}

/**
 * Compares the calendar with the saved snapshot. Mutates state; returns
 * { changes: [{ kind: 'new'|'moved'|'removed'|'reminder', ev, old?, hours? }], upcoming, firstTime }.
 */
export async function checkDeadlines(env, state, courses, cfg, { now }) {
  const windowEnd = now + LIMITS.deadlineWindowDays * 86400;
  const events = await fetchEvents(env, courses, cfg, now - 86400, windowEnd);

  const firstTime = !state.deadlinesInit;
  const prev = state.deadlines || {};
  const knownCourses = state.deadlineCourses || {};
  const lastCheck = state.deadlineChecked || 0;
  const currentIds = new Set(courses.map((c) => c.id));
  const courseKnown = (c) => !c || c <= 1 || Boolean(knownCourses[c]);

  const next = {};
  const changes = [];
  for (const e of events) {
    const ev = snapshot(e);
    const k = eventKey(e);
    next[k] = ev;
    if (firstTime || !courseKnown(ev.c)) continue; // first look at this course: record silently
    const old = prev[k];
    if (!old) {
      if (ev.t < now) continue; // already in the past
      // An old event that only now came into the 120-day window is not news.
      const modified = Number(e.timemodified || 0);
      if (modified && lastCheck && modified < lastCheck - 3600) continue;
      changes.push({ kind: 'new', ev });
    } else if (old.t !== ev.t) {
      changes.push({ kind: 'moved', ev, old });
    }
  }

  if (!firstTime) {
    for (const [k, old] of Object.entries(prev)) {
      if (next[k]) continue;
      // Gone while still in the future and well inside the window: deleted or hidden on Moodle.
      const stillCurrent = !old.c || old.c <= 1 || currentIds.has(old.c);
      if (stillCurrent && courseKnown(old.c) && old.t > now + 3600 && old.t < windowEnd - 86400) {
        changes.push({ kind: 'removed', ev: old });
      }
    }
  }

  // Reminders
  const hours = cfg.remindBeforeHours;
  const reminded = state.reminded || {};
  const nextReminded = {};
  const candidates = [];
  for (const [k, ev] of Object.entries(next)) {
    if (ev.t <= now) continue;
    const left = (ev.t - now) / 3600;
    const done = reminded[k] && reminded[k].t === ev.t ? reminded[k].h : [];
    const due = hours.filter((h) => left <= h && !done.includes(h));
    nextReminded[k] = { t: ev.t, h: [...done, ...due] };
    if (!due.length || firstTime) continue;
    const justAnnounced = changes.some((c) => c.kind !== 'removed' && c.ev === ev);
    if (justAnnounced) continue; // the new/moved message already says how long is left
    candidates.push({ ev, hours: Math.min(...due) });
  }

  if (candidates.length) {
    const maxH = Math.max(...hours);
    const actionable = await fetchActionable(env, now - 3600, now + maxH * 3600 + 3600);
    for (const c of candidates) {
      if (!isDone(c.ev, actionable)) changes.push({ kind: 'reminder', ev: c.ev, hours: c.hours });
    }
  }

  state.deadlines = next;
  state.reminded = nextReminded;
  state.deadlinesInit = true;
  state.deadlineChecked = now;
  state.deadlineCourses = Object.fromEntries(courses.map((c) => [c.id, true]));

  changes.sort((a, b) => a.ev.t - b.ev.t);
  const upcoming = Object.values(next).filter((ev) => ev.t > now).length;
  return { changes, upcoming, firstTime };
}
