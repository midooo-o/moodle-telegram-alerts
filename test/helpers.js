// Test harness: an in-memory KV, a fake Moodle and a fake Telegram behind globalThis.fetch.

import worker from '../src/index.js';

export const RUN_KEY = 'test-run-key-0123456789';

export function makeKV() {
  const map = new Map();
  return {
    map,
    writes: 0,
    async get(k, type) {
      const v = map.get(k);
      if (v == null) return null;
      return type === 'json' ? JSON.parse(v) : v;
    },
    async put(k, v) {
      this.writes++;
      map.set(k, v);
    },
  };
}

export function makeEnv(overrides = {}) {
  return {
    MOODLE_URL: 'https://moodle.example.edu',
    MOODLE_TOKEN: 'moodle-token',
    TELEGRAM_BOT_TOKEN: '123:bot-token',
    TELEGRAM_CHAT_ID: '1001',
    RUN_KEY,
    STATE: makeKV(),
    ...overrides,
  };
}

/** A grade item as Moodle's gradereport_user_get_grade_items returns it. */
export function item(id, type, name, grade, max, extra = {}) {
  const graded = grade !== null && grade !== undefined;
  return {
    id,
    itemtype: type,
    itemname: name,
    gradeformatted: graded ? Number(grade).toFixed(2) : '-',
    graderaw: graded ? Number(grade) : null,
    grademin: 0,
    grademax: max,
    feedback: '',
    ...extra,
  };
}

/**
 * Installs a fake Moodle + Telegram. `data` is mutable during a test:
 *   courses, items {courseId: []}, tables {courseId: rows}, forums [], discussions {forumId: []},
 *   notifications [], moodleError (object returned for every call), telegramError (string)
 */
export function fakeServers(data = {}) {
  const sent = []; // texts sent to Telegram
  const telegramCalls = []; // { method, body }
  const moodleCalls = []; // { fn, params }
  const d = {
    userid: 42,
    courses: [],
    items: {},
    tables: {},
    forums: [],
    discussions: {},
    notifications: [],
    events: [],
    done: [],
    ...data,
  };

  globalThis.fetch = async (url, opts = {}) => {
    const J = (o, status = 200) => new Response(JSON.stringify(o), { status });
    if (String(url).startsWith('https://api.telegram.org/')) {
      const method = String(url).split('/').pop();
      const body = JSON.parse(opts.body);
      telegramCalls.push({ method, body });
      if (d.telegramError) return J({ ok: false, description: d.telegramError }, 400);
      if (method === 'sendMessage') sent.push(body.text);
      return J({ ok: true, result: true });
    }
    if (!String(url).endsWith('/webservice/rest/server.php')) throw new Error(`unexpected URL ${url}`);
    const p = new URLSearchParams(opts.body.toString());
    const fn = p.get('wsfunction');
    moodleCalls.push({ fn, params: Object.fromEntries(p), method: opts.method, url });
    if (d.moodleError) return J(d.moodleError);
    switch (fn) {
      case 'core_webservice_get_site_info':
        return J({ userid: d.userid });
      case 'core_enrol_get_users_courses':
        return J(d.courses);
      case 'gradereport_user_get_grade_items':
        return J({ usergrades: [{ gradeitems: d.items[p.get('courseid')] || [] }] });
      case 'gradereport_user_get_grades_table':
        if (!d.tables[p.get('courseid')]) return J({ exception: 'x', errorcode: 'nopermissions', message: 'no' });
        return J({ tables: [{ tabledata: d.tables[p.get('courseid')] }] });
      case 'mod_forum_get_forums_by_courses':
        return J(d.forums);
      case 'mod_forum_get_forum_discussions':
        return J({ discussions: d.discussions[p.get('forumid')] || [] });
      case 'message_popup_get_popup_notifications':
        return J({ notifications: d.notifications });
      case 'core_calendar_get_calendar_events': {
        const from = Number(p.get('options[timestart]'));
        const to = Number(p.get('options[timeend]'));
        return J({ events: (d.events || []).filter((e) => e.timestart >= from && e.timestart <= to), warnings: [] });
      }
      case 'core_calendar_get_action_events_by_timesort': {
        // d.done: ids of events the student already completed (they drop off the timeline)
        const done = new Set(d.done || []);
        return J({ events: (d.events || []).filter((e) => !done.has(e.id)).map((e) => ({ id: e.id })) });
      }
      default:
        throw new Error(`unexpected Moodle function ${fn}`);
    }
  };
  return { data: d, sent, telegramCalls, moodleCalls, clear: () => (sent.length = 0) };
}

/** Calls the worker's fetch handler and waits for any background work. */
export async function request(env, path, init = {}) {
  const pending = [];
  const ctx = { waitUntil: (p) => pending.push(p) };
  const res = await worker.fetch(new Request(`https://moodle-alerts.example.workers.dev${path}`, init), env, ctx);
  await Promise.all(pending);
  return res;
}

export async function getJSON(env, path) {
  const res = await request(env, path);
  return { status: res.status, body: res.status === 404 ? null : await res.json() };
}

export async function runCron(env) {
  const pending = [];
  await worker.scheduled({ cron: '*/15 * * * *' }, env, { waitUntil: (p) => pending.push(p) });
  return Promise.all(pending);
}

export const check = (env) => getJSON(env, `/check?key=${RUN_KEY}`);
