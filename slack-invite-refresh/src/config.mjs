import os from 'node:os';
import path from 'node:path';

export const workspaceSlug = 'seattleaisafety';
export const workspaceName = 'Seattle AI Safety';
export const invitePrefix = `https://join.slack.com/t/${workspaceSlug}/shared_invite/`;
export const publicConfigUrl = 'https://luthien.cc/slack/invite.json';
export const slackAdminUrl = `https://${workspaceSlug}.slack.com/admin/invites`;
export const renewAfterMilliseconds = 60_000;
export const minimumCandidateDays = 20;
// 40, not 31: "Extend Expiration" in Slack adds time to an invite that has not run out
// yet. On 2026-12-20 Scott had it extended eight days early, which left 38 days on it,
// and the old limit of 35 made this job refuse to publish the new date.
export const maximumCandidateDays = 40;

export const dataDirectory = path.join(
  os.homedir(),
  '.local',
  'share',
  'seattle-slack-invite-refresh',
);
export const profileDirectory = path.join(dataDirectory, 'playwright-profile');
// This job keeps its own copy of Chromium. The shared Playwright cache is used by other
// tools, and on Nov 27 2026 the version this job needs was gone from it.
export const browsersDirectory = path.join(dataDirectory, 'browsers');
export const errorLogFile = path.join(dataDirectory, 'stderr.log');
export const stateFile = path.join(dataDirectory, 'state.json');
export const lockDirectory = path.join(dataDirectory, 'run.lock');
export const logFile = path.join(dataDirectory, 'events.log');

export const githubOwner = 'LuthienResearch';
export const githubRepository = 'luthien-pbc-site';
export const githubConfigPath = 'site/slack/invite.json';

export const launchAgentLabel = 'com.scott.seattle-slack-invite-refresh';
export const launchAgentFile = path.join(
  os.homedir(),
  'Library',
  'LaunchAgents',
  `${launchAgentLabel}.plist`,
);
