import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import {
  errorLogFile,
  launchAgentFile,
  launchAgentLabel,
  profileDirectory,
} from './config.mjs';
import { readProductionConfig, renewalDueAt } from './public-invite.mjs';
import { preparePrivateDirectory, recordEvent, repositoryRoot } from './runtime.mjs';

const minute = 60_000;
const oneDay = 24 * 60 * minute;

// How long until the invite can be renewed (one minute after it expires). Negative once past.
function untilDue(expiresAt, now = new Date()) {
  return renewalDueAt(expiresAt).getTime() - now.getTime();
}

// True when the invite runs out before tomorrow's pass would start.
export function expiresBeforeNextRun(expiresAt, now = new Date()) {
  const remaining = untilDue(expiresAt, now);
  return remaining > 0 && remaining <= oneDay;
}

// True on the two mornings before the last one: close enough to expiry to be worth
// opening the browser, early enough that Scott has time to sign back in.
export function signInCheckIsDue(expiresAt, now = new Date()) {
  const remaining = untilDue(expiresAt, now);
  return remaining > oneDay && remaining <= 3 * oneDay;
}

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

// Runs `attempt`. While it fails with one of the listed error messages, waits and tries
// again, until `giveUpAfter` has passed. Any other error is thrown straight away.
async function retryWhile(attempt, messages, every, giveUpAfter) {
  const deadline = Date.now() + giveUpAfter;
  for (;;) {
    try {
      return await attempt();
    } catch (error) {
      if (!messages.includes(error.message) || Date.now() >= deadline) throw error;
      await wait(every);
    }
  }
}

// One scheduled pass. launchd starts this once a day (see the plist below), and again
// after the Mac wakes if it slept through the start time.
//
// Most days the pass asks Slack for the invite's real expiry and either does nothing or,
// when the invite was extended somewhere else, publishes the new date.
//
// Two and three days before expiry it also opens the browser to confirm Slack is still
// signed in. Signing in is the one repair only Scott can do, so it has to be found early.
//
// Slack only offers Renew after an invite has expired. So on the day the invite runs out,
// the pass stays open and renews a minute after expiry; without that the link would stay
// dead until the next day's pass. It waits by re-reading the clock every minute. One long
// timer is what the old version used, and a timer stops counting while the Mac is asleep,
// which made it up to 4.6 days late.
//
// A failure is written to the event log and thrown again, so the process exits non-zero
// and the launchd health check (which reads exit codes) can see it.
export async function scheduledRun(runRefresh, checkSignedIn, learnAdminCode) {
  try {
    // Right after the Mac wakes the network may not be up yet: allow ten minutes.
    const current = await retryWhile(readProductionConfig, ['fetch failed'], minute, 10 * minute);

    if (signInCheckIsDue(current.expiresAt)) await checkSignedIn();

    // Renewal needs to know which row on Slack's admin page is ours, and that can only
    // be worked out while the invite is still active. Far from expiry a failure here is
    // logged and the pass carries on (it will try again tomorrow). In the last three
    // days it fails the pass, so it is seen while there is still time to fix it.
    if (learnAdminCode) {
      try {
        await learnAdminCode();
      } catch (error) {
        if (untilDue(current.expiresAt) <= 3 * oneDay) throw error;
        await recordEvent('ADMIN_CODE_NOT_LEARNED');
      }
    }

    if (expiresBeforeNextRun(current.expiresAt)) {
      while (untilDue(current.expiresAt) > 0) await wait(minute);
    }

    // Slack can take a moment to mark an invite expired; until it does, Renew is not
    // offered. Try every five minutes for an hour before calling it a failure.
    await retryWhile(
      runRefresh,
      ['CURRENT_INVITE_STILL_ACTIVE', 'CURRENT_INVITE_NOT_EXPIRED'],
      5 * minute,
      60 * minute,
    );
  } catch (error) {
    if (error.message === 'RENEWAL_NOT_DUE') return;
    // Event codes are capitals, digits and underscores only; cut long browser errors short.
    // The full error text goes to stderr.log (see the plist below).
    const code =
      (error.message || '')
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 80) || 'REFRESH_FAILED';
    await recordEvent(code);
    throw error;
  }
}

function xmlEscape(value) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function launchAgentPlist({ nodePath, cliPath }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${launchAgentLabel}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${xmlEscape(nodePath)}</string>
    <string>${xmlEscape(cliPath)}</string>
    <string>scheduled-run</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>StartCalendarInterval</key>
  <dict>
    <key>Hour</key>
    <integer>9</integer>
    <key>Minute</key>
    <integer>7</integer>
  </dict>
  <key>StandardErrorPath</key>
  <string>${xmlEscape(errorLogFile)}</string>
  <key>ProcessType</key>
  <string>Background</string>
</dict>
</plist>
`;
}

function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'inherit' });
    child.once('error', reject);
    child.once('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`COMMAND_EXIT_${code}`)),
    );
  });
}

export async function installLaunchAgent() {
  await preparePrivateDirectory();
  try {
    await fs.access(profileDirectory);
  } catch {
    throw new Error('LOGIN_PROFILE_MISSING');
  }
  const cliPath = `${repositoryRoot()}/src/cli.mjs`;
  await fs.mkdir(path.dirname(launchAgentFile), { recursive: true });
  await fs.writeFile(
    launchAgentFile,
    launchAgentPlist({ nodePath: process.execPath, cliPath }),
    { mode: 0o644 },
  );

  const domain = `gui/${process.getuid()}`;
  await run('/bin/launchctl', ['bootout', domain, launchAgentFile]).catch(
    () => {},
  );
  await run('/bin/launchctl', ['bootstrap', domain, launchAgentFile]);
  await run('/bin/launchctl', ['enable', `${domain}/${launchAgentLabel}`]);
}
