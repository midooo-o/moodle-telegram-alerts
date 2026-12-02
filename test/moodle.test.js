import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MoodleError, READ_ONLY_FUNCTIONS, moodle } from '../src/moodle.js';
import { fakeServers, makeEnv } from './helpers.js';

test('only read functions are allowed', () => {
  for (const fn of READ_ONLY_FUNCTIONS) assert.match(fn, /_get_/, `${fn} must be a read function`);
});

test('write functions are refused before any request is made', async () => {
  const s = fakeServers();
  const env = makeEnv();
  for (const fn of [
    'mod_assign_save_submission',
    'mod_assign_submit_for_grading',
    'mod_forum_add_discussion_post',
    'core_message_send_instant_messages',
    'core_user_update_users',
  ]) {
    await assert.rejects(moodle(env, fn), /blocked/);
  }
  assert.equal(s.moodleCalls.length, 0);
});

test('the token is sent in a POST body over https only', async () => {
  const s = fakeServers();
  await moodle(makeEnv(), 'core_webservice_get_site_info');
  assert.equal(s.moodleCalls[0].method, 'POST');
  assert.equal(s.moodleCalls[0].params.wstoken, 'moodle-token');
  assert.doesNotMatch(s.moodleCalls[0].url, /token/);
  await assert.rejects(moodle(makeEnv({ MOODLE_URL: 'http://moodle.example.edu' }), 'core_webservice_get_site_info'), /https/);
});

test('Moodle errors and non-JSON answers are reported clearly', async () => {
  fakeServers({ moodleError: { exception: 'x', errorcode: 'invalidtoken', message: 'Invalid token' } });
  await assert.rejects(moodle(makeEnv(), 'core_webservice_get_site_info'), (e) => e instanceof MoodleError && e.code === 'invalidtoken');

  globalThis.fetch = async () => new Response('<html>blocked</html>');
  await assert.rejects(moodle(makeEnv(), 'core_webservice_get_site_info'), /did not return JSON/);
});
