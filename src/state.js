// The last seen snapshot, kept in Cloudflare KV under one key.
//
// {
//   initialized, trackingVersion, userid,
//   grades:      { [courseId]: { [itemId]: { g: grade|null, f: feedback } } },
//   forums:      { [forumId]: true },              // forums already seen once
//   discussions: { [discussionId]: lastModified },
//   notifInit, notifMax,                            // newest Moodle notification id seen
//   discussionsFn, error
// }

import { LIMITS } from './config.js';

export const STATE_KEY = 'state-v1';

export function emptyState() {
  return { v: 1, initialized: false, grades: {}, forums: {}, discussions: {}, notifInit: false, notifMax: 0 };
}

export async function loadState(env) {
  const stored = (await env.STATE.get(STATE_KEY, 'json')) || emptyState();
  return { stored, raw: JSON.stringify(stored), state: { ...emptyState(), ...structuredClone(stored) } };
}

/** Writes only when something changed (KV's free plan allows 1,000 writes a day). */
export async function saveState(env, state, previousRaw) {
  const entries = Object.entries(state.discussions);
  if (entries.length > LIMITS.discussionsKept) {
    entries.sort((a, b) => b[1] - a[1]);
    state.discussions = Object.fromEntries(entries.slice(0, LIMITS.discussionsKept));
  }
  const raw = JSON.stringify(state);
  if (raw !== previousRaw) await env.STATE.put(STATE_KEY, raw);
}
