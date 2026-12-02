// Grades: which items to watch, how to name them, and what changed.

import { moodle } from './moodle.js';
import { cleanGrade, fmtNumber, stripHtml, truncate } from './text.js';

/**
 * Bump when the rules for which items are tracked change. The next run then records the
 * newly tracked items silently instead of announcing old grades as new.
 */
export const TRACKING_VERSION = 4;

export const isLeafItem = (i) => i.itemtype === 'mod' || i.itemtype === 'manual';

export function isIgnoredName(name, cfg) {
  const n = stripHtml(name).toLowerCase();
  return Boolean(n) && cfg.ignoreItems.some((w) => n.includes(w));
}

function isIgnoredItem(it, cfg) {
  if (it.itemmodule === 'attendance' && cfg.ignoreItems.includes('attendance')) return true;
  return isIgnoredName(it.itemname || '', cfg);
}

/** Category ids that directly contain at least one visible activity or manual item. */
function categoriesWithVisibleItems(items) {
  return new Set(items.filter(isLeafItem).map((i) => String(i.categoryid)));
}

/** True when some category total might be the only place a grade shows (e.g. a quiz with hidden questions). */
export function needsLayout(items) {
  const direct = categoriesWithVisibleItems(items);
  return items.some((i) => i.itemtype === 'category' && !direct.has(String(i.iteminstance)));
}

/**
 * Moodle does not send category names with grade items, and does not say which category
 * sits inside which. The student's grade report table does, so we read it:
 *
 *   category heading  class "levelN … category …", id "cat_<categoryId>_<userId>"
 *   grade item        class "levelN item …",       id "row_<itemId>_<userId>"   (one level below its category)
 *   category total    class "levelN … baggt …",    id "row_<itemId>_<userId>"   (same level as its heading)
 *
 * Returns Map(categoryId → { name, hasSub, hasVisibleItems }), or null when unavailable.
 */
export function parseGradebookLayout(rows, items) {
  const leafIds = new Set(items.filter(isLeafItem).map((i) => String(i.id)));
  const cats = new Map();
  const stack = []; // open category headings, outermost first
  for (const row of rows || []) {
    const cell = row && row.itemname;
    if (!cell || typeof cell !== 'object') continue;
    const cls = String(cell.class || '');
    const id = String(cell.id || '');
    const lm = /\blevel(\d+)\b/.exec(cls);
    if (!lm) continue;
    const level = Number(lm[1]);

    const head = /^cat_(\d+)_/.exec(id);
    if (head && /\bcategory\b/.test(cls)) {
      while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
      if (stack.length) stack[stack.length - 1].hasSub = true;
      const cat = { level, name: stripHtml(cell.content || ''), hasSub: false, hasVisibleItems: false };
      cats.set(head[1], cat);
      stack.push(cat);
      continue;
    }

    const item = /^row_(\d+)_/.exec(id);
    if (item && /\bitem\b/.test(cls) && leafIds.has(item[1])) {
      while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
      for (const c of stack) c.hasVisibleItems = true;
    }
    // Category total rows are matched later by category id (the total's iteminstance).
  }
  return cats.size ? cats : null;
}

export async function fetchGradebookLayout(env, courseid, userid, items) {
  try {
    const r = await moodle(env, 'gradereport_user_get_grades_table', { courseid, userid });
    const rows = (r && r.tables && r.tables[0] && r.tables[0].tabledata) || [];
    return { rows, layout: parseGradebookLayout(rows, items) };
  } catch (e) {
    console.log(`grade layout skipped for course ${courseid}: ${e.message}`);
    return { rows: [], layout: null };
  }
}

/** Only fetches the layout when the course has a category that might need it. */
export async function loadLayout(env, courseid, userid, items) {
  if (!needsLayout(items)) return null;
  return (await fetchGradebookLayout(env, courseid, userid, items)).layout;
}

/**
 * Which grade items to show and watch:
 *  - every activity and manual item, except ignored ones (attendance by default);
 *  - a category total only for a lowest-level category whose own items are all hidden from
 *    the student (e.g. "Quiz 1" whose questions are hidden and only "Quiz 1 total" shows).
 *    Categories with visible items or with sub-categories are skipped: those grades already
 *    show elsewhere, and a parent total would only repeat its children.
 */
export function selectGradeItems(items, layout, cfg) {
  const direct = categoriesWithVisibleItems(items);
  const out = [];
  for (const i of items) {
    if (isLeafItem(i)) {
      if (!isIgnoredItem(i, cfg)) out.push(i);
      continue;
    }
    if (i.itemtype !== 'category') continue;
    const cat = layout && layout.get(String(i.iteminstance));
    if (cat) {
      if (cat.hasSub || cat.hasVisibleItems || isIgnoredName(cat.name, cfg)) continue;
      out.push({ ...i, displayName: cat.name ? (/total$/i.test(cat.name) ? cat.name : `${cat.name} total`) : '' });
    } else if (!layout && !direct.has(String(i.iteminstance)) && !isIgnoredItem(i, cfg)) {
      out.push(i); // layout unavailable: best effort
    }
  }
  return out;
}

export function itemName(it) {
  if (it.displayName) return it.displayName;
  const name = stripHtml(it.itemname || '');
  if (it.itemtype === 'category') {
    if (!name) return 'Category total';
    return /total$/i.test(name) ? name : `${name} total`;
  }
  return name || 'Grade item';
}

export function percentOf(it) {
  const raw = it.graderaw === null || it.graderaw === undefined || it.graderaw === '' ? NaN : Number(it.graderaw);
  const max = Number(it.grademax);
  const min = Number(it.grademin) || 0;
  if (Number.isFinite(raw) && Number.isFinite(max) && max > min) {
    return `${Math.round(((raw - min) / (max - min)) * 100)}%`;
  }
  const p = cleanGrade(it.percentageformatted);
  return p ? p.replace(/\.0+\s*%$/, '%').replace(/\s+%$/, '%') : null;
}

export function scoreText(it, grade) {
  const max = fmtNumber(it.grademax);
  return max ? `${grade} / ${max}` : grade;
}

export function feedbackText(it) {
  return truncate(stripHtml(it.feedback || ''), 400);
}

export function courseTotal(items) {
  const total = items.find((i) => i.itemtype === 'course');
  return total ? cleanGrade(total.gradeformatted) : null;
}

/**
 * Compares one course's grades with the saved snapshot.
 * Returns { next, changes } where changes are { kind: 'new'|'changed'|'feedback', item, grade, oldGrade, feedback }.
 * When `known` is undefined (first time we see the course) nothing is reported.
 */
export function diffCourseGrades(tracked, known) {
  const next = {};
  const changes = [];
  let categoryReported = false; // a parent and child category total can change together: report once
  for (const it of tracked) {
    const grade = cleanGrade(it.gradeformatted);
    const feedback = feedbackText(it);
    next[it.id] = { g: grade, f: feedback };
    if (!known) continue;
    const old = known[it.id];
    const oldGrade = old ? old.g : null;
    if (grade !== null && grade !== oldGrade) {
      if (it.itemtype === 'category' && categoryReported) continue;
      if (it.itemtype === 'category') categoryReported = true;
      changes.push({ kind: oldGrade === null ? 'new' : 'changed', item: it, grade, oldGrade, feedback });
    } else if (grade !== null && old && feedback && feedback !== old.f) {
      changes.push({ kind: 'feedback', item: it, grade, oldGrade, feedback });
    }
  }
  return { next, changes };
}
