/**
 * Moodle Alerts — a read-only Moodle → Telegram notifier for Cloudflare Workers.
 *
 * Every few minutes (cron in wrangler.toml) it checks your Moodle grades, course
 * announcements and notifications, and messages you on Telegram when something changes.
 * It never submits, edits or sends anything on Moodle (see src/moodle.js).
 *
 * Routes
 *   (cron)                                   run a check
 *   POST /telegram                           Telegram commands (/grades, /deadlines, /courses, /check, /help)
 *   GET  /setup?key=RUN_KEY                  connect the Telegram commands to this worker
 *   GET  /check?key=RUN_KEY[&test=1]         run a check now [or send a test message]
 *   GET  /grades?key=RUN_KEY&course=CSAI203  send a course's grades (course=all for every course)
 *   GET  /deadlines?key=RUN_KEY              send the upcoming deadlines
 *                                            add &debug=1 to see what the bot reads, without sending
 */

import { coursesMessage, checkResultMessage, helpMessage, testMessage } from './messages.js';
import { runCheck } from './check.js';
import { deadlinesReport, gradesReport, resolveCourses } from './report.js';
import { parseCommand, sendOne, setupWebhook, webhookSecret } from './telegram.js';
import { esc, sameSecret, truncate } from './text.js';

const json = (o, status = 200) =>
  new Response(JSON.stringify(o, null, 2), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });

const notFound = () => new Response('Not found', { status: 404 });

async function handleCommand(env, text) {
  const cmd = parseCommand(text) || { name: 'help', arg: '' };
  try {
    switch (cmd.name) {
      case 'grades': {
        const r = await gradesReport(env, cmd.arg || 'all');
        if (!r.ok) await sendOne(env, `⚠️ ${esc(r.error)}`);
        return;
      }
      case 'deadlines': {
        await deadlinesReport(env);
        return;
      }
      case 'courses': {
        const { courses } = await resolveCourses(env, 'all');
        await sendOne(env, coursesMessage(courses));
        return;
      }
      case 'check': {
        await sendOne(env, checkResultMessage(await runCheck(env)));
        return;
      }
      default:
        await sendOne(env, helpMessage());
    }
  } catch (e) {
    console.log(`command /${cmd.name} failed: ${e.message}`);
    try {
      await sendOne(env, `⚠️ <b>Something went wrong</b>\n<code>${esc(truncate(e.message, 300))}</code>`);
    } catch {
      /* nothing more to do */
    }
  }
}

async function handleTelegram(request, env, ctx) {
  const expected = await webhookSecret(env);
  const got = request.headers.get('X-Telegram-Bot-Api-Secret-Token') || '';
  if (String(env.RUN_KEY || '').trim().length < 16 || !sameSecret(got, expected)) return notFound();

  let update;
  try {
    update = await request.json();
  } catch {
    return new Response('ok');
  }
  const msg = update && (update.message || update.edited_message);
  // Only the owner's chat is answered; everyone else is silently ignored.
  if (msg && String(msg.chat && msg.chat.id) === String(env.TELEGRAM_CHAT_ID).trim() && typeof msg.text === 'string') {
    ctx.waitUntil(handleCommand(env, msg.text));
  }
  return new Response('ok'); // answer Telegram right away; the work continues in the background
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runCheck(env));
  },

  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/{2,}/g, '/').replace(/\/$/, '');

    if (path === '/telegram' && request.method === 'POST') return handleTelegram(request, env, ctx);

    const key = (url.searchParams.get('key') || '').trim();
    const runKey = String(env.RUN_KEY || '').trim();
    if (!['/check', '/grades', '/deadlines', '/setup'].includes(path) || runKey.length < 16 || !sameSecret(key, runKey)) {
      return notFound();
    }

    try {
      if (path === '/setup') return json({ ok: true, ...(await setupWebhook(env, url.origin)) });
      if (path === '/deadlines') return json(await deadlinesReport(env));
      if (path === '/grades') {
        const r = await gradesReport(env, url.searchParams.get('course') || 'all', {
          debug: url.searchParams.get('debug') === '1',
        });
        return json(r, r.ok ? 200 : 400);
      }
      if (url.searchParams.get('test') === '1') {
        await sendOne(env, testMessage());
        return json({ ok: true, telegram: 'sent' });
      }
      return json(await runCheck(env));
    } catch (e) {
      return json({ ok: false, error: e.message }, 500);
    }
  },
};
