# Seattle AI Safety Slack invite refresh

Renews the public Seattle AI Safety Slack invitation one minute after Slack's 30-day expiry, then updates [the public Slack page](https://luthien.cc/slack/).

## Safety model

- The Chromium profile lives at `~/.local/share/seattle-slack-invite-refresh/playwright-profile`, outside Git and with owner-only permissions.
- Browser automation accepts only the `seattleaisafety` workspace.
- Slack must renew the same `seattleaisafety` URL for another 20 to 40 days.
- Slack's admin page can list the invitation under a different code than the public link (it does after any renewal). The job works out which row is ours while the invitation is still active, by matching expiry times to the second, and remembers that code in `state.json`.
- The automation never deactivates the current link.
- Logs contain fixed status codes, not cookies, page contents, or invite tokens.
- Only one refresh can run at a time.

## Setup

```bash
cd ~/build/automation/slack-invite-refresh
npm ci
npm run install-browser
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

launchd starts the job once a day at 9:07am, or when the Mac next wakes if it slept through that.

- **Most days:** it asks Slack for the invite's real expiry. If the invite was extended somewhere else, it publishes the new date. No browser.
- **Two and three days before expiry:** it also opens Chromium for a few seconds to confirm Slack is still signed in.
- **The day the invite runs out:** the run stays open, opens Chromium a minute after expiry and renews.

A failed run exits non-zero, writes a short code to `events.log` and the full error to `stderr.log`, both in `~/.local/share/seattle-slack-invite-refresh/`. The six-hour GitHub monitor on the site repository is the independent backstop, and the only alarm that reaches Scott while this Mac is off.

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

1. Read the last lines of `events.log` and `stderr.log` in `~/.local/share/seattle-slack-invite-refresh/`.
2. Fix by cause:
   - **`FETCH_FAILED`:** the network was down when the run started. Go to step 3.
   - **`SLACK_BROWSER_VERSION_REJECTED`:** Slack refused the Chrome version the check claims to be; the invite itself is not known to be dead. Raise the version in `browserIdentity` in `src/public-invite.mjs`, then go to step 3.
   - **`ADMIN_CODE_NOT_FOUND` or `ADMIN_CODE_AMBIGUOUS`:** the job could not tell which row on Slack's admin page is the public invitation. Run `npm run observe` and compare the rows with what `npm run check` reports. `ADMIN_CODE_NOT_LEARNED` in `events.log` is the same problem more than three days before expiry; the run still exits 0 and tries again the next day.
   - **`CURRENT_INVITE_RENEW_TARGET_NOT_UNIQUE`:** on renewal day the job did not find exactly one expired row for the remembered code. If `state.json` has no `adminCode`, the Mac was off on every day the code could have been learned; renew by hand in Slack, and the job publishes the new date on its next pass.
   - **`EXECUTABLE_DOESN_T_EXIST`:** the browser is missing. `npm run install-browser`.
   - **`INVITE_LINKS_TAB_NOT_UNIQUE`:** Slack is signed out. Only Scott can sign in. Give him this one command and nothing to decide: `cd ~/build/automation/slack-invite-refresh && npm run login`. He closes Chromium when done.
   - **`stderr.log` says the profile is already in use:** a Chromium window from an earlier `npm run login` is still open. Quit it.
   - **Anything else:** the full error is in `stderr.log`.
3. Confirm the fix with `npm run observe`: it opens the browser and prints the invite rows when Slack is signed in. Then `npm run scheduled-run`: exit code 0 means the job is healthy, and that also clears the alarm. On the day the invite expires that command waits for the expiry time, which is expected.
4. If `npm run check` does not print `PRODUCTION_INVITE_OK`, the public link is dead or its published date is wrong. Say that first: it is the only urgent part.
