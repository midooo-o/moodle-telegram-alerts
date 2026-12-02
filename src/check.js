// One full check: grades, announcements, notifications → Telegram.

import { checkConfig, loadConfig } from './config.js';
import { currentCourses } from './courses.js';
import { checkAnnouncements, checkNotifications } from './announcements.js';
import { TRACKING_VERSION, courseTotal, diffCourseGrades, loadLayout, selectGradeItems } from './grades.js';
import { errorMessage, gradeMessage, recoveredMessage, startupMessage } from './messages.js';
import { enrolledCourses, gradeItems, siteUserId } from './moodle.js';
import { STATE_KEY, loadState, saveState } from './state.js';
import { sendAlerts } from './telegram.js';

export async function runCheck(env) {
  try {
    checkConfig(env);
  } catch (e) {
    console.log(e.message);
    return { ok: false, error: e.message };
  }
  const { stored, raw, state } = await loadState(env);
  const now = Math.floor(Date.now() / 1000);

  try {
    const cfg = loadConfig(env);
    if (!state.userid) state.userid = await siteUserId(env);
    const userid = state.userid;
    const first = !state.initialized;
    const rulesChanged = state.trackingVersion !== TRACKING_VERSION;
    const alerts = [];
    const summary = { ...cfg, courses: 0, gradeItems: 0, newsForums: 0, notifications: false };

    const courses = currentCourses(await enrolledCourses(env, userid), cfg, now);
    summary.courses = courses.length;

    // 1) Grades
    if (cfg.watchGrades) {
      const kept = {};
      for (const c of courses) {
        let items;
        try {
          items = await gradeItems(env, c.id, userid);
        } catch (e) {
          console.log(`grades skipped for course ${c.id}: ${e.message}`);
          if (state.grades[c.id]) kept[c.id] = state.grades[c.id];
          continue;
        }
        const layout = await loadLayout(env, c.id, userid, items);
        const tracked = selectGradeItems(items, layout, cfg);
        summary.gradeItems += tracked.length;
        // undefined = first time we see this course, or the tracking rules changed: record silently
        const known = rulesChanged ? undefined : state.grades[c.id];
        const { next, changes } = diffCourseGrades(tracked, known);
        const total = courseTotal(items);
        for (const ch of changes) alerts.push(gradeMessage(env, c, ch, total));
        kept[c.id] = next;
      }
      state.grades = kept;
    }

    // 2) Announcements (before notifications, so forum notifications can be de-duplicated)
    if (cfg.watchAnnouncements) {
      const r = await checkAnnouncements(env, state, courses, { first, now });
      alerts.push(...r.alerts);
      summary.newsForums = r.newsForums;
    }

    // 3) Moodle notifications
    if (cfg.watchNotifications) {
      const r = await checkNotifications(env, state, userid, { first });
      alerts.push(...r.alerts);
      summary.notifications = r.available;
    }

    // 4) Send, then save. If Telegram fails nothing is saved, so the next run tries again.
    const outgoing = [...alerts];
    if (state.error && state.error.active) outgoing.unshift(recoveredMessage());
    if (first) outgoing.push(startupMessage(courses, summary));
    if (outgoing.length) await sendAlerts(env, outgoing);

    state.error = null;
    state.initialized = true;
    state.trackingVersion = TRACKING_VERSION;
    await saveState(env, state, raw);

    return {
      ok: true,
      firstRun: first,
      courses: summary.courses,
      gradeItems: summary.gradeItems,
      newsForums: summary.newsForums,
      notifications: summary.notifications,
      alerts: alerts.length,
    };
  } catch (err) {
    console.log(`check failed: ${err.message}`);
    // Keep the last good snapshot. Record the error state and report it only once.
    if (!(stored.error && stored.error.active)) {
      try {
        await sendAlerts(env, [errorMessage(err)]);
        await env.STATE.put(STATE_KEY, JSON.stringify({ ...stored, error: { active: true, since: now } }));
      } catch (e) {
        console.log(`could not report the error: ${e.message}`);
      }
    }
    return { ok: false, error: err.message };
  }
}
