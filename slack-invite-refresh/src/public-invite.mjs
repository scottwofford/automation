import {
  invitePrefix,
  maximumCandidateDays,
  minimumCandidateDays,
  publicConfigUrl,
  renewAfterMilliseconds,
  workspaceName,
} from './config.mjs';

const millisecondsPerDay = 86_400_000;

// The browser we tell Slack we are when reading the public invite page.
// Slack rejects old Chrome versions (138 and 142 were refused on 2026-12-19;
// 146 and 150 were accepted), so raise the number when
// SLACK_BROWSER_VERSION_REJECTED shows up in events.log.
const browserIdentity =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36';

export function assertInviteUrl(url) {
  if (typeof url !== 'string' || !url.startsWith(invitePrefix)) {
    throw new Error('INVALID_WORKSPACE_INVITE_URL');
  }

  const suffix = url.slice(invitePrefix.length);
  if (!/^zt-[a-z0-9]{9}-~?[A-Za-z0-9_]{22}$/.test(suffix)) {
    throw new Error('INVALID_SLACK_INVITE_TOKEN');
  }
}

export function parseSlackInviteHtml(html) {
  if (!html.includes(`Join ${workspaceName}`)) {
    throw new Error('WRONG_SLACK_WORKSPACE');
  }

  if (!/isSharedInviteError(?:&quot;|")\s*:\s*false/.test(html)) {
    throw new Error('SLACK_INVITE_INACTIVE');
  }

  const match = html.match(
    /InviteExpirationTs(?:&quot;|")\s*:\s*(?:&quot;|")?(\d+)/,
  );
  if (!match) {
    throw new Error('SLACK_EXPIRY_NOT_FOUND');
  }

  const expiresAt = new Date(Number(match[1]) * 1_000);
  if (Number.isNaN(expiresAt.getTime())) {
    throw new Error('SLACK_EXPIRY_INVALID');
  }

  return { expiresAt };
}

export async function inspectInvite(url, fetchImplementation = fetch) {
  assertInviteUrl(url);
  const response = await fetchImplementation(url, {
    redirect: 'follow',
    headers: {
      'user-agent': browserIdentity,
    },
  });
  // Slack answers 403 with a "your browser is not supported" page once the
  // Chrome version we claim gets too old. That is not a dead invite, so give
  // it its own name: the fix is to raise the version in browserIdentity.
  if (response.status === 403) {
    const body = await response.text();
    if (body.includes('browser is not supported')) {
      throw new Error('SLACK_BROWSER_VERSION_REJECTED');
    }
    throw new Error('SLACK_HTTP_403');
  }
  if (!response.ok) {
    throw new Error(`SLACK_HTTP_${response.status}`);
  }

  const { expiresAt } = parseSlackInviteHtml(await response.text());
  return { url, expiresAt };
}

export async function readProductionConfig(fetchImplementation = fetch) {
  const response = await fetchImplementation(publicConfigUrl, {
    cache: 'no-store',
    headers: { 'cache-control': 'no-cache' },
  });
  if (!response.ok) {
    throw new Error(`PRODUCTION_CONFIG_HTTP_${response.status}`);
  }

  const config = await response.json();
  assertInviteUrl(config.url);
  const expiresAt = new Date(config.expiresAt);
  if (Number.isNaN(expiresAt.getTime())) {
    throw new Error('PRODUCTION_EXPIRY_INVALID');
  }

  return { ...config, expiresAt };
}

export async function validateProductionInvite(fetchImplementation = fetch) {
  const config = await readProductionConfig(fetchImplementation);
  const live = await inspectInvite(config.url, fetchImplementation);
  if (live.expiresAt.getTime() !== config.expiresAt.getTime()) {
    throw new Error('PRODUCTION_EXPIRY_MISMATCH');
  }

  return live;
}

export function assertSafeCandidate(candidate, current, now = new Date()) {
  assertInviteUrl(candidate.url);
  const daysRemaining =
    (candidate.expiresAt.getTime() - now.getTime()) / millisecondsPerDay;
  if (
    daysRemaining < minimumCandidateDays ||
    daysRemaining > maximumCandidateDays
  ) {
    throw new Error('CANDIDATE_EXPIRY_OUT_OF_RANGE');
  }

  if (candidate.expiresAt.getTime() <= current.expiresAt.getTime()) {
    throw new Error('CANDIDATE_DOES_NOT_EXTEND_EXPIRY');
  }
}

export function renewalDueAt(expiresAt) {
  return new Date(expiresAt.getTime() + renewAfterMilliseconds);
}

// Slack's admin page does not always list our invitation under the code in the public
// link. When an invitation is renewed after it expired, the admin page shows it under a
// new code, while the old public link keeps working (seen after the 2026-11-28 renewal).
// So the code on the public page cannot be used to find the row to click.
//
// What the two codes do share is the expiry time, to the second. Given the codes listed
// on the admin page, this asks Slack's public join page about each one and returns the
// code whose expiry equals our invitation's. Codes that are expired or unreadable are
// skipped. Only works while our invitation is still active.
export async function findAdminCode(codes, liveExpiresAt, inspect = inspectInvite) {
  const matches = [];
  for (const code of codes) {
    try {
      const { expiresAt } = await inspect(`${invitePrefix}${code}`);
      if (expiresAt.getTime() === liveExpiresAt.getTime()) matches.push(code);
    } catch {
      // Not an active Seattle AI Safety invite: cannot be ours.
    }
  }
  if (matches.length === 0) throw new Error('ADMIN_CODE_NOT_FOUND');
  if (matches.length > 1) throw new Error('ADMIN_CODE_AMBIGUOUS');
  return matches[0];
}
