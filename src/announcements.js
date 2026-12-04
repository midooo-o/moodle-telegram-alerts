// Course announcements (news forums) and Moodle's own notifications.

import { LIMITS } from './config.js';
import { MoodleError, moodle } from './moodle.js';
import { announcementMessage, notificationMessage } from './messages.js';

async function latestDiscussions(env, state, forumid) {
  if (state.discussionsFn !== 'paginated') {
    try {
      const r = await moodle(env, 'mod_forum_get_forum_discussions', {
        forumid,
        sortorder: -1,
        page: 0,
        perpage: LIMITS.discussionsPerForum,
      });
      return (r && r.discussions) || [];
    } catch (e) {
      if (!(e instanceof MoodleError)) throw e;
      state.discussionsFn = 'paginated'; // older Moodle: remember and use the older function
    }
  }
  const r = await moodle(env, 'mod_forum_get_forum_discussions_paginated', {
    forumid,
    sortby: 'timemodified',
    sortdirection: 'DESC',
    page: 0,
    perpage: LIMITS.discussionsPerForum,
  });
  return (r && r.discussions) || [];
}

/** New announcements and replies in every course's news forum. Mutates state; returns alert texts. */
export async function checkAnnouncements(env, state, courses, { first, now }) {
  const alerts = [];
  if (!courses.length) return { alerts, newsForums: 0 };

  const params = {};
  courses.forEach((c, i) => {
    params[`courseids[${i}]`] = c.id;
  });
  let forums = [];
  try {
    forums = await moodle(env, 'mod_forum_get_forums_by_courses', params);
  } catch (e) {
    console.log(`forums skipped: ${e.message}`);
  }
  const courseById = new Map(courses.map((c) => [c.id, c]));
  const news = (Array.isArray(forums) ? forums : []).filter((f) => f.type === 'news');

  for (const f of news) {
    const forumKnown = Boolean(state.forums[f.id]);
    let discussions;
    try {
      discussions = await latestDiscussions(env, state, f.id);
    } catch (e) {
      console.log(`forum ${f.id} skipped: ${e.message}`);
      continue;
    }
    for (const d of discussions) {
      const id = String(d.discussion ?? d.id);
      const tm = Number(d.timemodified || d.modified || d.created || 0);
      const old = state.discussions[id];
      if (!first && forumKnown) {
        if (old === undefined) {
          // An unseen discussion created recently is new; an older one that moved up got a reply.
          const isNew = Number(d.created || tm) >= now - 2 * 3600;
          alerts.push(announcementMessage(env, courseById.get(f.course), d, !isNew));
        } else if (tm > old) {
          alerts.push(announcementMessage(env, courseById.get(f.course), d, true));
        }
      }
      state.discussions[id] = Math.max(tm, old || 0);
    }
    state.forums[f.id] = true;
  }
  return { alerts, newsForums: news.length };
}

/** New Moodle notifications (graded work, reminders, forum posts outside news forums…). */
export async function checkNotifications(env, state, userid, { first, skipDueSoon = false }) {
  const alerts = [];
  let available = false;
  try {
    const r = await moodle(env, 'message_popup_get_popup_notifications', {
      useridto: userid,
      newestfirst: 1,
      limit: LIMITS.notificationsPerRun,
      offset: 0,
    });
    const list = (r && r.notifications) || [];
    available = true;
    if (state.notifInit && !first) {
      for (const n of list.filter((n) => n.id > state.notifMax).sort((a, b) => a.id - b.id)) {
        // Moodle's own "due soon" notices repeat the deadline reminders; "overdue" ones are kept.
        if (skipDueSoon && /due_soon|due_digest/i.test(String(n.eventtype || ''))) continue;
        if (n.component === 'mod_forum') {
          const m = /[?&]d=(\d+)/.exec(n.contexturl || '');
          if (m && state.discussions[m[1]] !== undefined) continue; // already covered by the announcements check
        }
        alerts.push(notificationMessage(n));
      }
    }
    state.notifMax = list.reduce((m, n) => Math.max(m, n.id), state.notifMax || 0);
    state.notifInit = true;
  } catch (e) {
    console.log(`notifications skipped: ${e.message}`);
  }
  return { alerts, available };
}
