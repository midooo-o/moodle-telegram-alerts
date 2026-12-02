// Course naming and selection.

import { LIMITS } from './config.js';
import { esc, normCode, stripHtml } from './text.js';

const CODE = /([A-Z]{2,5})\s?-?(\d{3})/;

/** "Linear and Non-linear Programming for CS-MATH303-FALL2026-LCTR01" → "MATH303". */
export function courseCode(c) {
  const m = CODE.exec(`${c.shortname || ''} ${c.fullname || ''}`.toUpperCase());
  return m ? m[1] + m[2] : stripHtml(c.shortname) || `Course ${c.id}`;
}

/** "Linear and Non-linear Programming for CS-MATH303-FALL2026-LCTR01" → "Linear and Non-linear Programming for CS". */
export function courseName(c) {
  const full = stripHtml(c.fullname || '');
  const name = full.replace(/\s*[-–]\s*[A-Z]{2,5}\s?\d{3}\b.*$/i, '').trim();
  return name || full || stripHtml(c.shortname) || '';
}

/** Two lines for message headers: bold code, then the course name (when it adds something). */
export function courseHeading(c) {
  if (!c) return { code: '', name: '' };
  const code = courseCode(c);
  const name = courseName(c);
  return { code: esc(code), name: name && normCode(name) !== normCode(code) ? esc(name) : '' };
}

/** One line: "<b>CSAI203</b> · Introduction to Software Engineering". */
export function courseLabel(c) {
  const h = courseHeading(c);
  return h.name ? `<b>${h.code}</b> · ${h.name}` : `<b>${h.code}</b>`;
}

/** Visible courses that ended less than 30 days ago (or have no end date), minus ignored ones. */
export function currentCourses(all, cfg, now = Math.floor(Date.now() / 1000)) {
  return all
    .filter((c) => c.visible !== 0)
    .filter((c) => !c.enddate || c.enddate > now - 30 * 86400)
    .filter((c) => !cfg.ignoreCourses.has(normCode(courseCode(c))))
    .sort((a, b) => courseCode(a).localeCompare(courseCode(b)))
    .slice(0, LIMITS.courses);
}

/** Finds a course by code ("CSAI203", "csai 203") or by part of its name. */
export function findCourse(all, query) {
  const q = normCode(query);
  if (!q) return null;
  return (
    all.find((c) => normCode(courseCode(c)) === q) ||
    all.find((c) => normCode(c.shortname).includes(q)) ||
    all.find((c) => normCode(c.fullname).includes(q)) ||
    null
  );
}
