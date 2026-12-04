# Moodle Alerts for Telegram

[العربية](README.ar.md)

Get a Telegram message the moment something changes on Moodle: a new grade, a regraded quiz, teacher feedback, a new or moved deadline, a course announcement or a Moodle notification. Get reminded before deadlines, and ask the bot for your grades or deadlines any time.

It runs on your own free Cloudflare account, around the clock, so your laptop can be off. It only **reads** from Moodle and never submits, edits or sends anything there.

Built for Zewail City's Moodle, and works with any Moodle site that allows the official Moodle mobile app.

```
📊 New grade · CSAI203
Introduction to Software Engineering

Phase-2 Submission
95.00 / 100  ·  95%
💬 Great diagrams, fix the use-case naming.

Open grades →
```

```
🔁 Deadline changed · CSAI203
Introduction to Software Engineering

Phase-4 Submission is due
Was Sat 5 Dec, 11:59 PM
Now Mon 7 Dec, 11:59 PM
⏩ 2 days later · in 4 days
```


## Features

- **Grades:** new and changed grades, and new feedback, in every current course. Catches grades that Moodle itself never notifies you about (quizzes, manual items, quiz totals whose questions are hidden).
- **Deadlines:** reads your Moodle calendar itself, so you hear about new, postponed, moved-earlier and removed deadlines even when nobody announces them. Reminders 24 hours and 2 hours before each one, skipped for work you already submitted. Moodle's "12:00 AM" midnight deadlines are spelled out so you don't miss them by a day.
- **Announcements:** new posts and replies in each course's announcements forum.
- **Moodle notifications:** anything else Moodle notifies you about.
- **Commands:** `/grades`, `/grades CSAI203`, `/deadlines`, `/courses`, `/check`, `/help`.
- **Quiet:** messages you only when something changes. Attendance is ignored by default.
- **Private:** each student runs their own copy. Your token stays in your own Cloudflare account; nobody else can see your grades.
- **Free:** fits comfortably in Cloudflare's free plan.

## How it works

Every 15 minutes, Cloudflare runs the bot. It asks Moodle for your grades, calendar, announcements and notifications (the same way the Moodle app does), compares them with what it saw last time, and sends you a Telegram message for anything new. The last snapshot is kept in Cloudflare KV storage in your account.

## Before you start

You need:

- A Telegram account
- A free [Cloudflare account](https://dash.cloudflare.com/sign-up) (turn on two-factor authentication)
- [Node.js](https://nodejs.org) 22 or newer on your computer
- About 20 minutes

> **Please be a good citizen.** Keep the check interval at 15 minutes or more. If many students at your university plan to use this, talk to your IT department first.

## Setup

Commands below are for Windows PowerShell; macOS and Linux versions are given where they differ. Run every command from inside the project folder.

### 1. Create your Telegram bot

1. In Telegram, open **@BotFather** (check for the blue verified badge) and send `/newbot`.
2. Choose a name, then a username ending in `bot`, for example `mido_moodle_bot`.
3. BotFather replies with a token like `123456789:AAH…`. Keep it private.

### 2. Get your chat id

1. Open **your** new bot, press **Start** and send it any message.
2. In a browser, open (replace the token):
   ```
   https://api.telegram.org/bot<YOUR_BOT_TOKEN>/getUpdates
   ```
3. Find `"chat":{"id":123456789` — that number is your chat id.

If you see `"result": []`, you have not messaged the right bot yet; send it a message and refresh.

### 3. Get your Moodle token

The bot uses the same kind of token as the official Moodle app. Pick the method that matches how you log into the Moodle app.

<details>
<summary><b>A. You log in with Microsoft / Google (single sign-on)</b> — Zewail City uses this</summary>

1. Log into Moodle in your browser.
2. Press **F12**, open the **Network** tab and tick **Preserve log**.
3. In the same tab, open (use your Moodle address):
   ```
   https://moodle.zewailcity.edu.eg/admin/tool/mobile/launch.php?service=moodle_mobile_app&passport=12345&urlscheme=moodlemobile
   ```
   The browser tries to open the Moodle app. Close that prompt.
4. In the Network list, click the `launch.php` request. Under **Response Headers**, find `location: moodlemobile://token=…` and copy everything after `token=`.
   (If it is not there, look in the **Console** tab for the same link.)
5. Decode it and take the **second** part:

   PowerShell:
   ```powershell
   $b = (Read-Host "Paste").Trim()
   ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b)) -split ':::')[1]
   ```
   macOS / Linux:
   ```bash
   echo 'PASTE_HERE' | base64 -d | awk -F':::' '{print $2}'
   ```
   The token is 32 letters and digits. The first part of the decoded text looks similar but is **not** the token.
</details>

<details>
<summary><b>B. You type a username and password in the Moodle app</b></summary>

PowerShell:
```powershell
$cred = Get-Credential
Invoke-RestMethod -Method Post -Uri "https://YOUR-MOODLE/login/token.php" -Body @{ username = $cred.UserName; password = $cred.GetNetworkCredential().Password; service = "moodle_mobile_app" }
```
macOS / Linux:
```bash
curl -s https://YOUR-MOODLE/login/token.php --data-urlencode username=YOU --data-urlencode password='YOUR_PASSWORD' -d service=moodle_mobile_app
```
Use the value of `token` (not `privatetoken`).
</details>

**Check the token** before using it. You should see your name:

PowerShell:
```powershell
$t = (Read-Host "Token").Trim()
Invoke-RestMethod -Method Post -Uri "https://YOUR-MOODLE/webservice/rest/server.php" -Body @{ wstoken=$t; wsfunction="core_webservice_get_site_info"; moodlewsrestformat="json" } | Format-List errorcode, fullname
```
macOS / Linux:
```bash
curl -s https://YOUR-MOODLE/webservice/rest/server.php -d wstoken=TOKEN -d wsfunction=core_webservice_get_site_info -d moodlewsrestformat=json
```

Never share this token: it gives full access to your Moodle account. Logging out of the Moodle mobile app may revoke it; the bot will tell you if that happens.

### 4. Deploy to Cloudflare

1. Download this project (green **Code** button → **Download ZIP**, or `git clone`) and open a terminal in its folder.
2. Install and log in:
   ```
   npm install
   npx wrangler login
   ```
3. Create the storage and copy the `id` it prints:
   ```
   npx wrangler kv namespace create STATE
   ```
   Open `wrangler.toml` and replace `PUT_YOUR_KV_ID_HERE` with that id. If the tool offers to add it for you, say no, so it isn't added twice.
4. In `wrangler.toml`, set `MOODLE_URL` to your Moodle address (already set for Zewail City).
5. Save your secrets. Each command asks you to paste a value (it stays hidden while you paste):
   ```
   npx wrangler secret put MOODLE_TOKEN
   npx wrangler secret put TELEGRAM_BOT_TOKEN
   npx wrangler secret put TELEGRAM_CHAT_ID
   npx wrangler secret put RUN_KEY
   ```
   For `RUN_KEY`, make up a password of **letters and digits only**, at least 16 characters, and keep it. If asked to create a new Worker, answer yes.
6. Deploy:
   ```
   npx wrangler deploy
   ```
   It prints your worker's address, like `https://moodle-alerts.yourname.workers.dev`.

### 5. Turn it on

Open these links in a browser, using your address and `RUN_KEY`:

1. Test Telegram — you should get a test message:
   ```
   https://moodle-alerts.yourname.workers.dev/check?test=1&key=YOUR_RUN_KEY
   ```
2. First check — saves your current grades and sends "Moodle alerts are on":
   ```
   https://moodle-alerts.yourname.workers.dev/check?key=YOUR_RUN_KEY
   ```
3. Enable the Telegram commands:
   ```
   https://moodle-alerts.yourname.workers.dev/setup?key=YOUR_RUN_KEY
   ```

Done. Send `/grades` to your bot to try it.

## Commands

| Command | What it does |
|---|---|
| `/grades` | Grades for all your current courses |
| `/grades CSAI203` | Grades for one course (code or part of its name) |
| `/deadlines` | Upcoming deadlines for the next 30 days (🔴 within 48 hours, ✅ already submitted) |
| `/courses` | The courses being watched |
| `/check` | Check Moodle right now |
| `/help` | Show the commands |

The bot answers only your chat id and ignores everyone else.

## Configuration

Edit the `[vars]` section of `wrangler.toml`, then run `npx wrangler deploy`.

| Setting | Default | Meaning |
|---|---|---|
| `MOODLE_URL` | Zewail City | Your Moodle address, `https://…`, no trailing slash |
| `IGNORE_ITEMS` | `attendance,حضور,غياب` | Grade items whose name contains any of these words are ignored |
| `IGNORE_COURSES` | *(empty)* | Course codes to skip, e.g. `ENGL004,PHYS101` |
| `WATCH_GRADES` | `true` | Watch grades |
| `WATCH_ANNOUNCEMENTS` | `true` | Watch announcement forums |
| `WATCH_NOTIFICATIONS` | `true` | Watch Moodle notifications |
| `WATCH_DEADLINES` | `true` | Watch the Moodle calendar for deadlines |
| `REMIND_BEFORE_HOURS` | `24,2` | Reminders before each deadline, in hours. Empty = none |
| `TIMEZONE` | `Africa/Cairo` | Time zone for dates in messages |

The schedule is `crons` under `[triggers]` (default every 15 minutes).

## Updating

Download the new version, keep your `wrangler.toml` (it holds your storage id and settings), then:
```
npm install
npx wrangler deploy
```
Your saved grades carry over; you will not get old grades again. If a new version adds commands, open the `/setup` link once more to update the command menu.

## Troubleshooting

| You see | Fix |
|---|---|
| `Not found` when opening a link | Wrong `RUN_KEY`, or a missing `/check`. Use letters and digits only in `RUN_KEY`. |
| `invalidtoken` | The Moodle token is wrong or revoked. Repeat step 3 (take the **second** part), then `npx wrangler secret put MOODLE_TOKEN`. |
| `getUpdates` shows `[]` | Message your own bot first. After `/setup`, `getUpdates` stops working; that is normal. |
| `Moodle did not return JSON` | Your Moodle may block Cloudflare's servers. Ask your IT department. |
| A grade looks wrong or missing | Open `/grades?key=YOUR_RUN_KEY&course=CODE&debug=1`. It shows what the bot reads without sending anything; include it (without secrets) when you report an issue. |
| Commands do nothing | Open the `/setup` link again. |

To watch the bot live: `npx wrangler tail`.

## Security and privacy

- **Read only:** every Moodle call goes through an allow-list of read functions (`src/moodle.js`). Anything else is refused before it leaves the worker. A test checks this.
- **Your data stays yours:** each student deploys their own copy. Tokens are stored as encrypted Cloudflare secrets in your account, never in the code.
- **No public access:** the HTTP links need your `RUN_KEY`; the Telegram webhook is verified with a secret derived from it and only answers your chat.
- **Minimal storage:** only the last grades, announcement ids and notification ids are kept, to detect changes.

See [SECURITY.md](SECURITY.md) to report a problem.

## Development

```
npm test              # run the tests (fake Moodle and Telegram, no network)
npm run check-build   # check that the worker bundles
```

Code lives in `src/`: `check.js` (one run), `grades.js`, `announcements.js`, `report.js`, `messages.js` (every message text), `telegram.js`, `moodle.js`, `courses.js`, `config.js`, `state.js`, `text.js`.

Contributions are welcome: open an issue or a pull request, and keep `npm test` green.

## Disclaimer

Not affiliated with Moodle Pty Ltd or any university. Use it with your own account, in line with your university's policies.

## License

[MIT](LICENSE)
