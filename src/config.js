// Settings come from wrangler.toml [vars] (plain) and `wrangler secret put` (secrets).
// See README.md → Configuration.

import { normCode } from './text.js';

/** Hard limits that keep one run inside Cloudflare's free plan (50 outgoing requests per run). */
export const LIMITS = {
  courses: 15,
  discussionsPerForum: 5,
  discussionsKept: 400,
  notificationsPerRun: 20,
  telegramMessagesPerRun: 5,
  telegramChars: 3800, // Telegram allows 4096
};

const DEFAULT_IGNORE_ITEMS = 'attendance,حضور,غياب';

function list(value, fallback = '') {
  return String(value ?? fallback)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function flag(value, fallback) {
  if (value === undefined || value === null || String(value).trim() === '') return fallback;
  return !/^(0|false|no|off)$/i.test(String(value).trim());
}

export function loadConfig(env) {
  const moodleUrl = String(env.MOODLE_URL || '').trim().replace(/\/+$/, '');
  return {
    moodleUrl,
    // Grade items (and categories) whose name contains any of these words are ignored.
    ignoreItems: list(env.IGNORE_ITEMS, DEFAULT_IGNORE_ITEMS).map((w) => w.toLowerCase()),
    // Course codes to ignore completely, e.g. "ENGL004,PHYS101".
    ignoreCourses: new Set(list(env.IGNORE_COURSES).map(normCode)),
    watchGrades: flag(env.WATCH_GRADES, true),
    watchAnnouncements: flag(env.WATCH_ANNOUNCEMENTS, true),
    watchNotifications: flag(env.WATCH_NOTIFICATIONS, true),
  };
}

/** Throws a clear message when a required setting is missing. */
export function checkConfig(env) {
  const missing = [];
  if (!env.MOODLE_URL) missing.push('MOODLE_URL (wrangler.toml)');
  if (!env.MOODLE_TOKEN) missing.push('MOODLE_TOKEN (secret)');
  if (!env.TELEGRAM_BOT_TOKEN) missing.push('TELEGRAM_BOT_TOKEN (secret)');
  if (!env.TELEGRAM_CHAT_ID) missing.push('TELEGRAM_CHAT_ID (secret)');
  if (!env.STATE) missing.push('STATE (KV binding in wrangler.toml)');
  if (missing.length) throw new Error(`Missing settings: ${missing.join(', ')}`);
  if (!/^https:\/\//.test(String(env.MOODLE_URL).trim())) throw new Error('MOODLE_URL must start with https://');
}
