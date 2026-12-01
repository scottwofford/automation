import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import {
  launchAgentFile,
  launchAgentLabel,
  profileDirectory,
} from './config.mjs';
import { preparePrivateDirectory, recordEvent, repositoryRoot } from './runtime.mjs';

// One scheduled pass. launchd starts this every hour (see the plist below), so nothing
// here waits or sleeps: a timer inside a long-running process stops counting while the
// Mac is asleep, which made the old version publish up to 4.6 days late.
//
// Each pass asks Slack for the invite's real expiry and then does one of three things:
//   - nothing, when the invite is still good and the site already shows the right date;
//   - publish the new date, when the invite was renewed somewhere else;
//   - renew in the browser and publish, when the invite has expired.
// A failure is written to the event log and thrown again, so the process exits non-zero
// and the ordinary launchd health check (which reads exit codes) can see it.
export async function scheduledRun(runRefresh) {
  try {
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
