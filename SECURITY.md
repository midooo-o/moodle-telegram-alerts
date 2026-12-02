# Security

## What this project can and cannot do

- It only **reads** from Moodle. `src/moodle.js` holds an allow-list of read-only web service functions; any other function is refused before a request is made, and `test/moodle.test.js` checks this.
- The Moodle token, Telegram bot token, chat id and `RUN_KEY` are Cloudflare secrets in the user's own account. The bot never writes them to the code, to KV storage or to its logs.
- The Moodle token is sent to Moodle in a POST body over HTTPS only, never in a URL.
- KV storage holds only the last seen grades, feedback, announcement ids and notification ids.
- HTTP routes (`/check`, `/grades`, `/setup`) require `RUN_KEY`, compared in constant time. Without it every path returns `404`.
- `/telegram` accepts only requests carrying the webhook secret Telegram was given at `/setup` (derived from `RUN_KEY`), and answers only the configured chat id.

## Your responsibilities

- A Moodle mobile token gives full access to your Moodle account. Never share it, commit it or paste it into issues.
- Protect your Cloudflare account with two-factor authentication.
- If you think a token leaked: log out of the Moodle app on all devices (or ask IT to revoke it), get a new token, and run `npx wrangler secret put MOODLE_TOKEN`. For Telegram, use `/revoke` in @BotFather, then update `TELEGRAM_BOT_TOKEN` and open `/setup` again.

## Reporting a vulnerability

Please report security problems privately using GitHub's **Report a vulnerability** button on the repository's Security tab, not in a public issue. Include steps to reproduce, and never include real tokens or grades.
