import assert from 'node:assert/strict';
import test from 'node:test';
import { launchAgentPlist, scheduledRun } from '../src/scheduler.mjs';

test('launch agent runs hourly and does not stay alive between runs', () => {
  const plist = launchAgentPlist({
    nodePath: '/opt/homebrew/bin/node',
    cliPath: '/Users/example/automation/slack-invite-refresh/src/cli.mjs',
  });
  assert.match(plist, /<key>StartCalendarInterval<\/key>/);
  assert.match(plist, /<string>scheduled-run<\/string>/);
  assert.doesNotMatch(plist, /KeepAlive/);
});

test('a run with nothing to do succeeds quietly', async () => {
  await scheduledRun(async () => {
    throw new Error('RENEWAL_NOT_DUE');
  });
});
