import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import {
  launchAgentFile,
  launchAgentLabel,
  profileDirectory,
} from './config.mjs';
import { readProductionConfig, renewalDueAt } from './public-invite.mjs';
import { preparePrivateDirectory, recordEvent, repositoryRoot } from './runtime.mjs';

const oneDayMilliseconds = 24 * 60 * 60 * 1_000;

// True when the invite runs out before tomorrow's pass would start.
export function expiresBeforeNextRun(expiresAt, now = new Date()) {
  const remaining = renewalDueAt(expiresAt).getTime() - now.getTime();
  return remaining > 0 && remaining <= oneDayMilliseconds;
}

// One scheduled pass. launchd starts this once a day (see the plist below), and again
// after the Mac wakes if it slept through the start time.
//
// Each pass asks Slack for the invite's real expiry and then does one of three things:
//   - nothing, when the invite is still good and the site already shows the right date;
//   - publish the new date, when the invite was renewed somewhere else;
//   - renew in the browser and publish, when the invite has expired.
//
// Slack only offers Renew after an invite has expired. So on the one day a month the
// invite runs out, this pass stays open and renews a minute after expiry; without that
// the link would stay dead until the next day's pass. It waits by re-reading the clock
// every minute. One long timer is what the old version used, and a timer stops counting
// while the Mac is asleep, which made it up to 4.6 days late.
//
// A failure is written to the event log and thrown again, so the process exits non-zero
// and the launchd health check (which reads exit codes) can see it.
export async function scheduledRun(runRefresh) {
  try {
    const current = await readProductionConfig();
    if (expiresBeforeNextRun(current.expiresAt)) {
      while (new Date() < renewalDueAt(current.expiresAt)) {
        await new Promise((resolve) => setTimeout(resolve, 60_000));
      }
    }
    await runRefresh();
  } catch (error) {
    if (error.message === 'RENEWAL_NOT_DUE') return;
    // Event codes are capitals, digits and underscores only; cut long browser errors short.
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
