import { test } from 'node:test';
import assert from 'node:assert/strict';
import { webhookSecret } from '../src/telegram.js';
import { RUN_KEY, fakeServers, getJSON, item, makeEnv, request } from './helpers.js';

const course = { id: 8, shortname: 'CSAI203', fullname: 'Introduction to Software Engineering-CSAI203-FALL2026', visible: 1, enddate: 0 };

function servers() {
  return fakeServers({ courses: [course], items: { 8: [item(1, 'mod', 'Quiz 1', 9, 10, { categoryid: 1 })] } });
}

async function telegramUpdate(env, text, { chatId = '1001', secret } = {}) {
  return request(env, '/telegram', {
    method: 'POST',
    headers: { 'X-Telegram-Bot-Api-Secret-Token': secret ?? (await webhookSecret(env)), 'Content-Type': 'application/json' },
    body: JSON.stringify({ update_id: 1, message: { message_id: 1, chat: { id: Number(chatId) }, text } }),
  });
}

test('links need the right key; a double slash in the link still works', async () => {
  servers();
  const env = makeEnv();
  assert.equal((await getJSON(env, '/check?key=wrong')).status, 404);
  assert.equal((await getJSON(env, '/')).status, 404);
  assert.equal((await getJSON(makeEnv({ RUN_KEY: 'short' }), '/check?key=short')).status, 404);
  assert.equal((await getJSON(env, `//check?key=${RUN_KEY}`)).status, 200);
});

test('test=1 sends a Telegram test message', async () => {
  const s = servers();
  const r = await getJSON(makeEnv(), `/check?key=${RUN_KEY}&test=1`);
  assert.equal(r.body.ok, true);
  assert.match(s.sent[0], /Test message/);
});

test('/setup connects the webhook with a secret and registers the command menu', async () => {
  const s = servers();
  const env = makeEnv();
  const r = await getJSON(env, `/setup?key=${RUN_KEY}`);
  assert.equal(r.body.ok, true);
  const hook = s.telegramCalls.find((c) => c.method === 'setWebhook').body;
  assert.equal(hook.url, 'https://moodle-alerts.example.workers.dev/telegram');
  assert.equal(hook.secret_token, await webhookSecret(env));
  assert.match(hook.secret_token, /^[a-f0-9]{64}$/);
  const cmds = s.telegramCalls.find((c) => c.method === 'setMyCommands').body.commands.map((c) => c.command);
  assert.deepEqual(cmds, ['grades', 'deadlines', 'courses', 'check', 'help']);
});

test('Telegram commands: /grades, /grades CODE, /courses, /check, /help', async () => {
  const s = servers();
  const env = makeEnv();

  await telegramUpdate(env, '/grades');
  assert.match(s.sent.at(-1), /Grades<\/b> · <b>CSAI203/);
  await telegramUpdate(env, '/grades@MyMoodleBot csai 203');
  assert.match(s.sent.at(-1), /Quiz 1 +9\.00\/10 +90%/);
  await telegramUpdate(env, '/grades XYZ999');
  assert.match(s.sent.at(-1), /No current course matches/);
  await telegramUpdate(env, '/deadlines');
  assert.match(s.sent.at(-1), /Upcoming deadlines/);
  await telegramUpdate(env, '/courses');
  assert.match(s.sent.at(-1), /Courses I am watching[\s\S]*CSAI203/);
  await telegramUpdate(env, '/check');
  assert.match(s.sent.at(-1), /First check done|Check done/);
  await telegramUpdate(env, 'hello');
  assert.match(s.sent.at(-1), /\/grades CSAI203 — grades for one course/);
});

test('Telegram webhook ignores strangers and fake requests', async () => {
  const s = servers();
  const env = makeEnv();
  const bad = await telegramUpdate(env, '/grades', { secret: 'not-the-secret' });
  assert.equal(bad.status, 404);
  const stranger = await telegramUpdate(env, '/grades', { chatId: '999' });
  assert.equal(stranger.status, 200);
  assert.equal(s.sent.length, 0);
  assert.equal(s.moodleCalls.length, 0);
});
