// Telegram Bot API: sending messages and receiving commands.

import { LIMITS } from './config.js';

const SEPARATOR = '\n\n━━━━━━━━━━\n\n';

async function api(env, method, payload) {
  if (!env.TELEGRAM_BOT_TOKEN) throw new Error('TELEGRAM_BOT_TOKEN secret is missing');
  const res = await fetch(`https://api.telegram.org/bot${String(env.TELEGRAM_BOT_TOKEN).trim()}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  let data = {};
  try {
    data = await res.json();
  } catch {
    /* handled below */
  }
  if (!res.ok || !data.ok) throw new Error(`Telegram ${method} failed: ${data.description || `HTTP ${res.status}`}`);
  return data.result;
}

/** Sends one message to the owner's chat. */
export async function sendOne(env, text) {
  if (!env.TELEGRAM_CHAT_ID) throw new Error('TELEGRAM_CHAT_ID secret is missing');
  await api(env, 'sendMessage', {
    chat_id: String(env.TELEGRAM_CHAT_ID).trim(),
    text,
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
  });
}

/**
 * Sends several alerts, packed into as few Telegram messages as possible
 * (and never more than LIMITS.telegramMessagesPerRun per run).
 */
export async function sendAlerts(env, alerts) {
  const chunks = [];
  let cur = '';
  for (const a of alerts) {
    const piece = a.length > LIMITS.telegramChars ? a.slice(0, LIMITS.telegramChars) : a;
    if (cur && cur.length + SEPARATOR.length + piece.length > LIMITS.telegramChars) {
      chunks.push(cur);
      cur = '';
    }
    cur = cur ? cur + SEPARATOR + piece : piece;
  }
  if (cur) chunks.push(cur);
  if (chunks.length > LIMITS.telegramMessagesPerRun) {
    chunks.splice(LIMITS.telegramMessagesPerRun - 1);
    chunks.push('… and more updates. Open Moodle to see them all.');
  }
  for (const text of chunks) await sendOne(env, text);
}

/**
 * The secret Telegram sends back with every update, so only Telegram can call /telegram.
 * Derived from RUN_KEY, so there is nothing extra to configure.
 */
export async function webhookSecret(env) {
  const data = new TextEncoder().encode(`telegram-webhook:${String(env.RUN_KEY || '').trim()}`);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}

export const COMMANDS = [
  { command: 'grades', description: 'Grades for all courses, or /grades CSAI203' },
  { command: 'deadlines', description: 'Upcoming deadlines' },
  { command: 'courses', description: 'Courses being watched' },
  { command: 'check', description: 'Check Moodle now' },
  { command: 'help', description: 'What this bot does' },
];

/** Points the bot at this worker and registers the command menu. */
export async function setupWebhook(env, origin) {
  await api(env, 'setWebhook', {
    url: `${origin}/telegram`,
    secret_token: await webhookSecret(env),
    allowed_updates: ['message'],
    drop_pending_updates: true,
  });
  await api(env, 'setMyCommands', { commands: COMMANDS });
  return { webhook: `${origin}/telegram`, commands: COMMANDS.map((c) => `/${c.command}`) };
}

/** "/grades@MyBot csai 203" → { name: "grades", arg: "csai 203" }; null for non-commands. */
export function parseCommand(text) {
  const m = /^\/([a-z_]+)(?:@\w+)?(?:\s+([\s\S]*))?$/i.exec(String(text || '').trim());
  return m ? { name: m[1].toLowerCase(), arg: (m[2] || '').trim() } : null;
}
