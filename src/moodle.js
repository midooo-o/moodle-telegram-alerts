// Read-only Moodle web service client.
//
// Every call goes through moodle(), which refuses any function that is not on
// READ_ONLY_FUNCTIONS. Even if a bug or a contributor tried to submit, edit or
// send something, the request would be stopped here before it leaves the worker.

export const READ_ONLY_FUNCTIONS = new Set([
  'core_webservice_get_site_info',
  'core_enrol_get_users_courses',
  'gradereport_user_get_grade_items',
  'gradereport_user_get_grades_table',
  'mod_forum_get_forums_by_courses',
  'mod_forum_get_forum_discussions',
  'mod_forum_get_forum_discussions_paginated',
  'message_popup_get_popup_notifications',
  'core_calendar_get_calendar_events',
  'core_calendar_get_action_events_by_timesort',
]);

export class MoodleError extends Error {
  constructor(code, message) {
    super(`${code}: ${message}`);
    this.name = 'MoodleError';
    this.code = code;
  }
}

export function baseUrl(env) {
  const base = String(env.MOODLE_URL || '').trim().replace(/\/+$/, '');
  if (!base.startsWith('https://')) throw new Error('MOODLE_URL must start with https://');
  return base;
}

export async function moodle(env, fn, params = {}) {
  if (!READ_ONLY_FUNCTIONS.has(fn)) throw new Error(`blocked: ${fn} is not on the read-only list`);
  if (!env.MOODLE_TOKEN) throw new Error('MOODLE_TOKEN secret is missing');

  const body = new URLSearchParams({
    wstoken: String(env.MOODLE_TOKEN).trim(),
    wsfunction: fn,
    moodlewsrestformat: 'json',
  });
  for (const [k, v] of Object.entries(params)) body.set(k, String(v));

  // POST keeps the token out of URLs and server logs.
  const res = await fetch(`${baseUrl(env)}/webservice/rest/server.php`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!res.ok) throw new Error(`Moodle answered HTTP ${res.status} (${fn})`);

  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`Moodle did not return JSON (${fn}); the site may be blocking this server`);
  }
  if (data && typeof data === 'object' && !Array.isArray(data) && data.exception) {
    throw new MoodleError(data.errorcode || 'error', data.message || 'unknown Moodle error');
  }
  return data;
}

export async function siteUserId(env) {
  const info = await moodle(env, 'core_webservice_get_site_info');
  if (!info || !info.userid) throw new Error('Moodle did not return your user id');
  return info.userid;
}

export async function enrolledCourses(env, userid) {
  const all = await moodle(env, 'core_enrol_get_users_courses', { userid });
  return Array.isArray(all) ? all : [];
}

export async function gradeItems(env, courseid, userid) {
  const r = await moodle(env, 'gradereport_user_get_grade_items', { courseid, userid });
  return (r && r.usergrades && r.usergrades[0] && r.usergrades[0].gradeitems) || [];
}
