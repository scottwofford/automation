import assert from 'node:assert/strict';
import test from 'node:test';
import {
  expiresBeforeNextRun,
  launchAgentPlist,
  scheduledRun,
  signInCheckIsDue,
} from '../src/scheduler.mjs';

test('launch agent runs once a day and does not stay alive between runs', () => {
  const plist = launchAgentPlist({
    nodePath: '/opt/homebrew/bin/node',
    cliPath: '/Users/example/automation/slack-invite-refresh/src/cli.mjs',
  });
  assert.match(plist, /<key>StartCalendarInterval<\/key>/);
  assert.match(plist, /<key>Hour<\/key>/);
  assert.match(plist, /<string>scheduled-run<\/string>/);
  assert.doesNotMatch(plist, /KeepAlive/);
});

test('the pass waits for expiry only on the day the invite runs out', () => {
  const expiry = new Date('2026-12-28T17:43:08Z');
  // Two days out: tomorrow's pass comes first, so do not wait.
  assert.equal(expiresBeforeNextRun(expiry, new Date('2026-12-26T17:07:00Z')), false);
  // The morning it expires: wait.
  assert.equal(expiresBeforeNextRun(expiry, new Date('2026-12-28T17:07:00Z')), true);
  // Already expired: renew now, no waiting.
  assert.equal(expiresBeforeNextRun(expiry, new Date('2026-12-28T18:00:00Z')), false);
});

test('the sign-in check runs two and three days before expiry, not on other days', () => {
  const expiry = new Date('2026-12-28T17:43:08Z');
  assert.equal(signInCheckIsDue(expiry, new Date('2026-12-24T17:07:00Z')), false);
  assert.equal(signInCheckIsDue(expiry, new Date('2026-12-25T18:07:00Z')), true);
  assert.equal(signInCheckIsDue(expiry, new Date('2026-12-26T17:07:00Z')), true);
  assert.equal(signInCheckIsDue(expiry, new Date('2026-12-28T17:07:00Z')), false);
});

test('a failed pass is thrown so the process exits non-zero', async () => {
  await assert.rejects(
    scheduledRun(async () => {
      throw new Error('GITHUB_PUBLISH_FAILED');
    }, async () => {}),
    /GITHUB_PUBLISH_FAILED/,
  );
});
