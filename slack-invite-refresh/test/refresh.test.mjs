import assert from 'node:assert/strict';
import test from 'node:test';
import { learnAdminCode } from '../src/refresh.mjs';

const prefix = 'https://join.slack.com/t/seattleaisafety/shared_invite/';
const publicUrl = `${prefix}zt-public`;
const expiry = '2027-01-28T06:03:02Z';

// Builds the stand-ins learnAdminCode needs: Slack's public page (`pages` maps a code to
// its expiry; a missing code means "expired"), the admin page's list of codes, and the
// saved state. `calls.browser` counts how often the browser would have opened.
function setup({ pages, adminCodes = [], state = {} }) {
  const calls = { browser: 0 };
  let saved = state;
  const deps = {
    readConfig: async () => ({ url: publicUrl, expiresAt: new Date(expiry) }),
    inspect: async (url) => {
      const answer = pages[url.slice(prefix.length)];
      if (!answer) throw new Error('SLACK_INVITE_INACTIVE');
      return { url, expiresAt: new Date(answer) };
    },
    listCodes: async () => {
      calls.browser += 1;
      return adminCodes;
    },
    read: async () => saved,
    write: async (next) => {
      saved = next;
    },
  };
  return { deps, calls, saved: () => saved };
}

test('learns the admin code from the browser when none is remembered', async () => {
  const { deps, calls, saved } = setup({
    pages: { 'zt-public': expiry, 'zt-admin': expiry, 'zt-someone': '2026-12-27T21:01:11Z' },
    adminCodes: ['zt-someone', 'zt-admin'],
    state: { pendingCandidate: { url: publicUrl } },
  });
  assert.equal(await learnAdminCode(deps), 'zt-admin');
  assert.equal(calls.browser, 1);
  // Whatever else was saved is kept.
  assert.deepEqual(saved(), { pendingCandidate: { url: publicUrl }, adminCode: 'zt-admin' });
});

test('a remembered code that still matches needs no browser', async () => {
  const { deps, calls } = setup({
    pages: { 'zt-public': expiry, 'zt-admin': expiry },
    state: { adminCode: 'zt-admin' },
  });
  assert.equal(await learnAdminCode(deps), 'zt-admin');
  assert.equal(calls.browser, 0);
});

test('a remembered code that went stale is looked up again', async () => {
  // After a renewal the admin page lists the invite under a new code.
  const { deps, calls, saved } = setup({
    pages: { 'zt-public': expiry, 'zt-new': expiry },
    adminCodes: ['zt-old', 'zt-new'],
    state: { adminCode: 'zt-old' },
  });
  assert.equal(await learnAdminCode(deps), 'zt-new');
  assert.equal(calls.browser, 1);
  assert.equal(saved().adminCode, 'zt-new');
});

test('learns nothing, and keeps what it knew, once the invite has expired', async () => {
  const { deps, calls, saved } = setup({ pages: {}, state: { adminCode: 'zt-admin' } });
  assert.equal(await learnAdminCode(deps), undefined);
  assert.equal(calls.browser, 0);
  assert.equal(saved().adminCode, 'zt-admin');
});
