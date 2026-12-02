// On-demand grade reports (/grades in Telegram, or the /grades URL).

import { loadConfig } from './config.js';
import { courseCode, courseLabel, currentCourses, findCourse } from './courses.js';
import { courseTotal, fetchGradebookLayout, itemName, loadLayout, selectGradeItems } from './grades.js';
import { gradeReportMessages } from './messages.js';
import { enrolledCourses, gradeItems, siteUserId } from './moodle.js';
import { GAP, cleanGrade, esc, lines, normCode, stripHtml, truncate } from './text.js';
import { sendOne } from './telegram.js';

/** Resolves "all", "" or a course code to a list of courses. */
export async function resolveCourses(env, query) {
  const cfg = loadConfig(env);
  const userid = await siteUserId(env);
  const all = await enrolledCourses(env, userid);
  const q = normCode(query);
  if (!q || q === 'ALL') return { userid, cfg, courses: currentCourses(all, cfg) };
  const match = findCourse(all, query);
  return { userid, cfg, courses: match ? [match] : [] };
}

/**
 * Sends grade tables to Telegram. With `debug`, sends nothing and returns what the bot
 * sees instead (used to troubleshoot unusual gradebooks).
 */
export async function gradesReport(env, query, { debug = false } = {}) {
  const { userid, cfg, courses } = await resolveCourses(env, query);
  if (!courses.length) {
    const error = `No current course matches "${query}". Send /courses to see the codes.`;
    return { ok: false, error };
  }

  const summary = [];
  for (const course of courses) {
    let items;
    try {
      items = await gradeItems(env, course.id, userid);
    } catch (e) {
      if (!debug) await sendOne(env, lines(`📋 ${courseLabel(course)}`, GAP, `Could not read grades: ${esc(e.message)}`));
      summary.push({ course: courseCode(course), error: e.message });
      continue;
    }

    if (debug) {
      const { rows, layout } = await fetchGradebookLayout(env, course.id, userid, items);
      const selected = new Map(selectGradeItems(items, layout, cfg).map((i) => [String(i.id), i]));
      summary.push({
        course: courseCode(course),
        layoutRead: Boolean(layout),
        items: items.map((i) => ({
          id: i.id,
          type: i.itemtype,
          name: itemName(selected.get(String(i.id)) || i),
          grade: cleanGrade(i.gradeformatted),
          shown: selected.has(String(i.id)),
          categoryid: i.categoryid,
          iteminstance: i.iteminstance,
        })),
        layoutRows: rows.slice(0, 80).map((row) => {
          const cell = (row && row.itemname) || {};
          return { class: cell.class, id: cell.id, text: truncate(stripHtml(cell.content || ''), 60) };
        }),
      });
      continue;
    }

    const layout = await loadLayout(env, course.id, userid, items);
    const tracked = selectGradeItems(items, layout, cfg);
    const r = gradeReportMessages(env, course, tracked, courseTotal(items));
    for (const m of r.messages) await sendOne(env, m);
    summary.push({ course: courseCode(course), graded: r.graded, pending: r.pending });
  }
  return { ok: true, sentToTelegram: !debug, courses: summary };
}
