// Every message the bot sends, in one place (Telegram HTML).

import { courseHeading, courseLabel } from './courses.js';
import { baseUrl } from './moodle.js';
import { itemName, percentOf, scoreText } from './grades.js';
import { GAP, cleanGrade, esc, lines, link, padEnd, padStart, stripHtml, truncate } from './text.js';

function header(emoji, title, course) {
  const h = courseHeading(course);
  return lines(h.code ? `${emoji} <b>${title}</b> · <b>${h.code}</b>` : `${emoji} <b>${title}</b>`, h.name ? `<i>${h.name}</i>` : '');
}

function gradesLink(env, course) {
  return link(`${baseUrl(env)}/grade/report/user/index.php?id=${course.id}`, 'Open grades →');
}

// ───────────── Alerts ─────────────

export function gradeMessage(env, course, change, total) {
  const { kind, item, grade, oldGrade, feedback } = change;
  const pct = percentOf(item);
  const title = { new: 'New grade', changed: 'Grade changed', feedback: 'New feedback' }[kind];
  const emoji = { new: '📊', changed: '✏️', feedback: '💬' }[kind];
  return lines(
    header(emoji, title, course),
    GAP,
    `<b>${esc(itemName(item))}</b>`,
    `<code>${esc(scoreText(item, grade))}</code>${pct ? `  ·  ${esc(pct)}` : ''}`,
    kind === 'changed' ? `Was <code>${esc(oldGrade)}</code>` : '',
    feedback ? `💬 ${esc(feedback)}` : '',
    GAP,
    total ? `Course total <code>${esc(total)}</code>` : '',
    gradesLink(env, course),
  );
}

export function announcementMessage(env, course, d, isUpdate) {
  const id = d.discussion ?? d.id;
  const who = isUpdate ? d.usermodifiedfullname || d.userfullname : d.userfullname;
  return lines(
    header(isUpdate ? '📝' : '📢', isUpdate ? 'Announcement updated' : 'New announcement', course),
    GAP,
    `<b>${esc(stripHtml(d.subject || d.name || ''))}</b>`,
    who ? `<i>${esc(who)}</i>` : '',
    GAP,
    isUpdate ? 'There is a new reply or edit.' : esc(truncate(stripHtml(d.message), 700)),
    GAP,
    link(`${baseUrl(env)}/mod/forum/discuss.php?d=${id}`, 'Open announcement →'),
  );
}

export function notificationMessage(n) {
  const subject = stripHtml(n.subject || '');
  const body = truncate(stripHtml(n.smallmessage || n.fullmessage || ''), 400);
  return lines(
    '🔔 <b>Moodle notification</b>',
    GAP,
    `<b>${esc(subject)}</b>`,
    body && body !== subject ? esc(body) : '',
    GAP,
    link(n.contexturl, 'Open →'),
  );
}

// ───────────── Status ─────────────

export function startupMessage(courses, summary) {
  return lines(
    '✅ <b>Moodle alerts are on</b>',
    GAP,
    `Watching ${courses.length} course${courses.length === 1 ? '' : 's'}:`,
    courses.map((c) => `• ${courseLabel(c)}`),
    GAP,
    summary.watchGrades ? `📊 Grades: <code>${summary.gradeItems}</code> items` : '',
    summary.watchAnnouncements ? `📢 Announcement forums: <code>${summary.newsForums}</code>` : '',
    summary.watchNotifications ? `🔔 Moodle notifications: ${summary.notifications ? 'on' : 'not available'}` : '',
    GAP,
    'I check Moodle regularly and message you only when something changes.',
    'Send /help to see what else I can do.',
  );
}

export function recoveredMessage() {
  return '✅ <b>Moodle alerts are working again</b>';
}

export function errorMessage(err) {
  const msg = String(err && err.message ? err.message : err);
  let hint = 'I will keep retrying and tell you when it works again.';
  if ((err && err.code === 'invalidtoken') || /invalidtoken|accessexception/i.test(msg)) {
    hint = 'Your Moodle token was revoked or is wrong. Get a new one, then run:\nnpx wrangler secret put MOODLE_TOKEN\n\n' + hint;
  } else if (/JSON|HTTP 403|HTTP 401/.test(msg)) {
    hint = 'Moodle may be blocking this server.\n\n' + hint;
  }
  return lines('⚠️ <b>Moodle alerts stopped</b>', GAP, `<code>${esc(truncate(msg, 300))}</code>`, GAP, esc(hint));
}

export function checkResultMessage(result) {
  if (!result.ok) return lines('⚠️ <b>Check failed</b>', `<code>${esc(truncate(result.error || '', 300))}</code>`);
  if (result.firstRun) return '✅ First check done. Your current grades are saved; you will hear about changes from now on.';
  return result.alerts ? `✅ Check done: ${result.alerts} update${result.alerts === 1 ? '' : 's'} sent above.` : '✅ Check done: nothing new.';
}

export function helpMessage() {
  return lines(
    '🤖 <b>Moodle alerts</b>',
    GAP,
    'I message you when a grade, announcement or Moodle notification appears.',
    GAP,
    '<b>Commands</b>',
    '/grades — grades for all your current courses',
    '/grades CSAI203 — grades for one course',
    '/courses — courses I am watching',
    '/check — check Moodle right now',
    '/help — this message',
  );
}

export function coursesMessage(courses) {
  if (!courses.length) return 'No current courses found.';
  return lines('📚 <b>Courses I am watching</b>', GAP, courses.map((c) => `• ${courseLabel(c)}`));
}

export function testMessage() {
  return '🧪 Test message from your Moodle alerts bot. Telegram is working.';
}

// ───────────── Grade report ─────────────

const NAME_W = 16;
const SCORE_W = 11;
const PCT_W = 4;

function table(rows) {
  const head = `${padEnd('Item', NAME_W)} ${padStart('Score', SCORE_W)} ${padStart('%', PCT_W)}`;
  const rule = '─'.repeat(NAME_W + SCORE_W + PCT_W + 2);
  const body = rows.map((r) => `${padEnd(r.name, NAME_W)} ${padStart(r.score, SCORE_W)} ${padStart(r.pct, PCT_W)}`);
  return `<pre>${esc([head, rule, ...body].join('\n'))}</pre>`;
}

/** One course → one or more Telegram messages: a table of graded items, then the ones still pending. */
export function gradeReportMessages(env, course, tracked, total) {
  const graded = [];
  const pending = [];
  for (const it of tracked) {
    const name = itemName(it);
    const g = cleanGrade(it.gradeformatted);
    if (g === null) pending.push(name);
    else graded.push({ name, score: scoreText(it, g).replace(/ \/ /, '/'), pct: percentOf(it) || '' });
  }

  const messages = [];
  const PER_MESSAGE = 25;
  const chunks = [];
  for (let i = 0; i < graded.length; i += PER_MESSAGE) chunks.push(graded.slice(i, i + PER_MESSAGE));
  if (!chunks.length) chunks.push([]);

  chunks.forEach((rows, i) => {
    messages.push(
      lines(
        i === 0 ? header('📋', 'Grades', course) : '',
        GAP,
        rows.length ? table(rows) : '<i>No grades yet.</i>',
      ),
    );
  });

  const tail = lines(
    pending.length ? ['⏳ <b>Not graded yet</b>', pending.map((n) => `• ${esc(n)}`)] : '',
    GAP,
    total ? `Course total <code>${esc(total)}</code>` : '',
    gradesLink(env, course),
  );
  messages[messages.length - 1] = lines(messages[messages.length - 1], GAP, tail);
  return { messages, graded: graded.length, pending: pending.length };
}
