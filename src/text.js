// Small, dependency-free text helpers shared by every module.

export function decodeEntities(s) {
  return String(s)
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** Moodle HTML → plain text, keeping paragraph breaks. */
export function stripHtml(s) {
  return decodeEntities(
    String(s ?? '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|h\d)>/gi, '\n')
      .replace(/<[^>]*>/g, ''),
  )
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}

/** Cuts to `max` characters (Unicode-safe, so Arabic and emoji are never split). */
export function truncate(s, max) {
  const chars = Array.from(String(s ?? ''));
  return chars.length <= max ? chars.join('') : chars.slice(0, max).join('') + '…';
}

/** Escapes text for Telegram's HTML parse mode. */
export function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function escAttr(s) {
  return esc(s).replace(/"/g, '&quot;');
}

/** Moodle shows "-" for "no grade". Returns the grade text or null. */
export function cleanGrade(g) {
  const v = stripHtml(g);
  return v === '' || v === '-' ? null : v;
}

/** 10 → "10", 7.5 → "7.5", 3.333 → "3.33"; null if not a number. */
export function fmtNumber(n) {
  if (n === null || n === undefined || n === '') return null;
  const x = Number(n);
  return Number.isFinite(x) ? String(Math.round(x * 100) / 100) : null;
}

/** An HTML link, only for https URLs. */
export function link(url, label) {
  return url && String(url).startsWith('https://') ? `<a href="${escAttr(url)}">${esc(label)}</a>` : '';
}

/** Marker for one intentional blank line inside lines(). */
export const GAP = Symbol('gap');

/**
 * Joins message parts with newlines. Empty parts are dropped, so optional lines can be
 * written inline as `cond ? text : ''`. GAP adds one blank line (never doubled, never at the ends).
 */
export function lines(...parts) {
  const out = [];
  for (const p of parts.flat(Infinity)) {
    if (p === GAP) {
      if (out.length && out[out.length - 1] !== '') out.push('');
    } else if (p !== null && p !== undefined && p !== '' && p !== false) {
      out.push(String(p));
    }
  }
  while (out.length && out[out.length - 1] === '') out.pop();
  return out.join('\n');
}

/** "csai 203", "CSAI-203" → "CSAI203". */
export function normCode(s) {
  return String(s ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

/** Pads or cuts to an exact width, for monospaced tables. */
export function padEnd(s, n) {
  const chars = Array.from(String(s));
  return chars.length > n ? chars.slice(0, n - 1).join('') + '…' : chars.join('') + ' '.repeat(n - chars.length);
}

export function padStart(s, n) {
  const chars = Array.from(String(s));
  return chars.length >= n ? chars.join('') : ' '.repeat(n - chars.length) + chars.join('');
}

/** Constant-time string comparison for secrets. */
export function sameSecret(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
