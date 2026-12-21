import assert from 'node:assert/strict';
import test from 'node:test';
import {
  inspectInvite,
  assertSafeCandidate,
  findAdminCode,
  parseSlackInviteHtml,
  renewalDueAt,
} from '../src/public-invite.mjs';

test('parses an active Seattle AI Safety invite', () => {
  const html = `
    <title>Join Seattle AI Safety</title>
    {&quot;isSharedInviteError&quot;:false,&quot;InviteExpirationTs&quot;:1790550000}
  `;
  const result = parseSlackInviteHtml(html);
  assert.equal(result.expiresAt.toISOString(), '2026-09-27T23:00:00.000Z');
});

test('rejects a different workspace', () => {
  assert.throws(
    () =>
      parseSlackInviteHtml(
        'Join Somewhere Else {&quot;isSharedInviteError&quot;:false,&quot;InviteExpirationTs&quot;:1790550000}',
      ),
    /WRONG_SLACK_WORKSPACE/,
  );
});

test('rejects an inactive invite', () => {
  assert.throws(
    () =>
      parseSlackInviteHtml(
        'Join Seattle AI Safety {&quot;isSharedInviteError&quot;:true,&quot;InviteExpirationTs&quot;:1790550000}',
      ),
    /SLACK_INVITE_INACTIVE/,
  );
});

test('candidate must extend expiry and last between 20 and 40 days', () => {
  const now = new Date('2026-08-29T12:00:00Z');
  const current = { expiresAt: new Date('2026-09-01T12:00:00Z') };
  const candidate = {
    url: 'https://join.slack.com/t/seattleaisafety/shared_invite/zt-123456789-Abcdefghijklmnopqrstuv',
    expiresAt: new Date('2026-09-28T12:00:00Z'),
  };
  assert.doesNotThrow(() => assertSafeCandidate(candidate, current, now));
});

test('accepts a legacy Slack invite token with a tilde', () => {
  const now = new Date('2026-08-29T12:00:00Z');
  const current = { expiresAt: new Date('2026-09-01T12:00:00Z') };
  const candidate = {
    url: 'https://join.slack.com/t/seattleaisafety/shared_invite/zt-3rhoypy01-~KujjmpkESfRykseyMZyCg2',
    expiresAt: new Date('2026-09-28T12:00:00Z'),
  };
  assert.doesNotThrow(() => assertSafeCandidate(candidate, current, now));
});

test('renewal is due one minute after expiry', () => {
  assert.equal(
    renewalDueAt(new Date('2026-09-28T23:14:56Z')).toISOString(),
    '2026-09-28T23:15:56.000Z',
  );
});

// Slack's "browser is not supported" page comes back as a 403. It must be
// reported under its own name so nobody mistakes it for a dead invite.
test('names a rejected browser version separately from other 403s', async () => {
  const url =
    'https://join.slack.com/t/seattleaisafety/shared_invite/zt-48dv2pa5d-PjAcGmOcWJEavoVfhIBMZA';
  const reply = (body) => async () => new Response(body, { status: 403 });
  await assert.rejects(
    inspectInvite(url, reply("We're very sorry, but your browser is not supported!")),
    /SLACK_BROWSER_VERSION_REJECTED/,
  );
  await assert.rejects(inspectInvite(url, reply('Forbidden')), /SLACK_HTTP_403/);
});

test('accepts an invite extended early in Slack, 38 days out', () => {
  // What happened on 2026-12-20: extended eight days before expiry.
  const now = new Date('2026-12-21T06:03:14Z');
  const current = { expiresAt: new Date('2026-12-28T17:43:08Z') };
  const candidate = {
    url: 'https://join.slack.com/t/seattleaisafety/shared_invite/zt-123456789-Abcdefghijklmnopqrstuv',
    expiresAt: new Date('2027-01-28T06:03:02Z'),
  };
  assert.doesNotThrow(() => assertSafeCandidate(candidate, current, now));
  const tooFar = { ...candidate, expiresAt: new Date('2027-02-05T06:03:02Z') };
  assert.throws(
    () => assertSafeCandidate(tooFar, current, now),
    /CANDIDATE_EXPIRY_OUT_OF_RANGE/,
  );
});

// A stand-in for Slack's public join page: each code maps to an expiry, or to an error.
function fakeInspect(byCode) {
  return async (url) => {
    const answer = byCode[url.split('/').at(-1)];
    if (!answer) throw new Error('SLACK_INVITE_INACTIVE');
    return { url, expiresAt: new Date(answer) };
  };
}

test('finds the admin row whose expiry equals the public invite, to the second', async () => {
  const inspect = fakeInspect({
    'zt-other': '2026-12-27T21:01:11Z',
    'zt-ours': '2027-01-28T06:03:02Z',
    'zt-close': '2027-01-28T06:03:03Z',
  });
  const code = await findAdminCode(
    ['zt-expired', 'zt-other', 'zt-ours', 'zt-close'],
    new Date('2027-01-28T06:03:02Z'),
    inspect,
  );
  assert.equal(code, 'zt-ours');
});

test('refuses to guess when no admin row, or more than one, matches', async () => {
  const expiry = new Date('2027-01-28T06:03:02Z');
  await assert.rejects(
    findAdminCode(['zt-a'], expiry, fakeInspect({ 'zt-a': '2026-12-27T21:01:11Z' })),
    /ADMIN_CODE_NOT_FOUND/,
  );
  await assert.rejects(
    findAdminCode(
      ['zt-a', 'zt-b'],
      expiry,
      fakeInspect({ 'zt-a': expiry.toISOString(), 'zt-b': expiry.toISOString() }),
    ),
    /ADMIN_CODE_AMBIGUOUS/,
  );
});
