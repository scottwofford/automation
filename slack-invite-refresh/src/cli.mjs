#!/usr/bin/env node
import { check, refresh } from './refresh.mjs';
import { installLaunchAgent, scheduledRun } from './scheduler.mjs';
import {
  checkSignedIn,
  login,
  observeInviteControls,
} from './slack-browser.mjs';

const command = process.argv[2];

try {
  switch (command) {
    case 'login':
      await login();
      break;
    case 'observe':
      await observeInviteControls();
      break;
    case 'check': {
      const invite = await check();
      process.stdout.write(
        `PRODUCTION_INVITE_OK expires=${invite.expiresAt.toISOString()}\n`,
      );
      break;
    }
    case 'run':
      await refresh();
      break;
    case 'scheduled-run':
      await scheduledRun(refresh, checkSignedIn);
      break;
    case 'install-agent':
      await installLaunchAgent();
      process.stdout.write('LAUNCH_AGENT_INSTALLED\n');
      break;
    default:
      throw new Error(
        'Usage: node src/cli.mjs <login|observe|check|run|scheduled-run|install-agent>',
      );
  }
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
}
