# Seattle AI Safety Slack invite refresh

Renews the public Seattle AI Safety Slack invitation one minute after Slack's 30-day expiry, then updates [the public Slack page](https://luthien.cc/slack/).

## Safety model

- The Chromium profile lives at `~/.local/share/seattle-slack-invite-refresh/playwright-profile`, outside Git and with owner-only permissions.
- Browser automation accepts only the `seattleaisafety` workspace.
- Slack must renew the same `seattleaisafety` URL for another 20 to 35 days.
- The automation never deactivates the current link.
- Logs contain fixed status codes, not cookies, page contents, or invite tokens.
- Only one refresh can run at a time.

## Setup

```bash
cd ~/build/automation/slack-invite-refresh
npm ci
npx playwright install chromium
npm run login
```

Sign in to Seattle AI Safety in the dedicated Chromium window, then close it. Use a dedicated, least-privilege Slack administrator identity if the workspace supports one. Keep a second human workspace owner for recovery.

After login, inspect the authenticated invite controls without changing Slack:

```bash
npm run observe
```

The automation targets the row whose token exactly matches the production URL. It clicks Renew only when that row says it is expired, and it never clicks Deactivate.

The renewal uses the existing GitHub CLI login to create a branch containing only `site/slack/invite.json`, open a pull request, wait for checks, merge it, and verify the exact configuration on production. A pending renewal is saved outside Git so a failed publish resumes without clicking Renew again.

## Schedule

launchd starts the job once a day at 9:07am, or when the Mac next wakes if it slept through that. Each run asks Slack for the invite's real expiry. If the invite was renewed somewhere else, the run publishes the new date without a browser. On the day the invite runs out, the run stays open, opens Chromium a minute after expiry and renews it. A failed run exits non-zero and writes a line to `events.log`. The six-hour GitHub monitor on the site repository remains the independent backstop.

Install the agent after Slack login:

```bash
npm run install-agent
```

## Manual checks

```bash
npm test
npm run check
npm run run
```

Slack documents that invite links expire after 30 days and that workspace owners and administrators can manage or renew them:

- [Invite new members to your workspace](https://slack.com/help/articles/201330256-Invite-new-members-to-your-workspace-Invite-new-members-to-your-workspace)
- [Manage pending invitations and invite links](https://slack.com/help/articles/360060363633-Manage-pending-invitations-and-invite-links-for-your-workspace)

## When a run fails

For Claude or Codex: fix it, then report what was broken and what you did. Do not ask Scott whether to look into it.

1. Read the newest line of `~/.local/share/seattle-slack-invite-refresh/events.log`, then run `npm run check`. If it prints `PRODUCTION_INVITE_OK`, the public link works and only the job is broken.
2. Fix by cause:
   - **`EXECUTABLE_DOESN_T_EXIST` (browser missing):** `npx playwright install chromium`.
   - **`INVITE_LINKS_TAB_NOT_UNIQUE` or a sign-in page in `npm run observe` (Slack signed out):** only Scott can sign in. Give him this one command and nothing else to decide: `cd ~/build/automation/slack-invite-refresh && npm run login`. He closes Chromium when done.
   - **Profile already in use:** a Chromium window from an earlier `npm run login` is still open. Quit it.
   - **Anything else:** run `npm run run` in a terminal and read the error.
3. Run `npm run run`. `REFRESH_COMPLETE` in the event log means the link is renewed and published. Nothing printed and no new log line means there was nothing to do.
4. If the public link is dead and step 3 cannot run yet, say so first: that is the only part that is urgent.
