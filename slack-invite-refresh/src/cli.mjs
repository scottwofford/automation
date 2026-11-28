#!/usr/bin/env node
import { check, refresh } from './refresh.mjs';
import { installLaunchAgent, schedulerLoop } from './scheduler.mjs';
import {
  login,
  observeInviteControls,
  preflight,
} from './slack-browser.mjs';

const command = process.argv[2];

try {
  switch (command) {
    case 'login':
      await login();
      break;
    case 'preflight':
      await preflight();
      process.stdout.write('PREFLIGHT_OK\n');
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
    case 'schedule':
      await schedulerLoop(refresh, preflight);
      break;
    case 'install-agent':
      await installLaunchAgent();
      process.stdout.write('LAUNCH_AGENT_INSTALLED\n');
      break;
    default:
      throw new Error(
        'Usage: node src/cli.mjs <login|preflight|observe|check|run|schedule|install-agent>',
      );
  }
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
}
