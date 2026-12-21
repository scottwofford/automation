import { createOrExtendInvite, listInviteCodes } from './slack-browser.mjs';
import { publishCandidate } from './github-update.mjs';
import {
  assertSafeCandidate,
  findAdminCode,
  inspectInvite,
  readProductionConfig,
  renewalDueAt,
  validateProductionInvite,
} from './public-invite.mjs';
import {
  acquireLock,
  readState,
  recordEvent,
  writeState,
} from './runtime.mjs';
import { invitePrefix } from './config.mjs';

// Makes sure the job knows which row on Slack's admin page is our invitation, and
// remembers it in state.json. Must run while the invitation is still active, because
// an expired row can no longer be matched (see findAdminCode).
//
// Most days this is one web request and no browser: the remembered code is still right
// if Slack's public page gives it the same expiry as our public link. The browser opens
// only when nothing is remembered or the remembered code went stale, which happens once
// after each renewal.
//
// `deps` exists so tests can replace the network, the browser and the state file.
export async function learnAdminCode(deps = {}) {
  const {
    readConfig = readProductionConfig,
    inspect = inspectInvite,
    listCodes = listInviteCodes,
    read = readState,
    write = writeState,
  } = deps;
  const current = await readConfig();
  let live;
  try {
    live = await inspect(current.url);
  } catch (error) {
    // Already expired: nothing can be learned now. Renewal uses what was remembered.
    if (error.message === 'SLACK_INVITE_INACTIVE') return undefined;
    throw error;
  }

  const state = await read();
  if (state.adminCode) {
    try {
      const remembered = await inspect(`${invitePrefix}${state.adminCode}`);
      if (remembered.expiresAt.getTime() === live.expiresAt.getTime()) {
        return state.adminCode;
      }
    } catch {
      // The remembered code no longer works; look it up again below.
    }
  }

  const adminCode = await findAdminCode(await listCodes(), live.expiresAt, inspect);
  await write({ ...(await read()), adminCode });
  return adminCode;
}

export async function refresh() {
  const release = await acquireLock();
  try {
    const current = await readProductionConfig();
    const state = await readState();
    // The admin code survives every state write below. If a renewal changes the code,
    // learnAdminCode sees that it no longer matches and looks it up again.
    const remembered = state.adminCode ? { adminCode: state.adminCode } : {};
    let candidate;

    if (state.pendingCandidate) {
      candidate = await inspectInvite(state.pendingCandidate.url);
      if (
        candidate.url === current.url &&
        candidate.expiresAt.getTime() === current.expiresAt.getTime()
      ) {
        await writeState(remembered);
        await recordEvent('REFRESH_COMPLETE');
        return candidate;
      }
    } else {
      try {
        const live = await inspectInvite(current.url);
        if (live.expiresAt.getTime() > current.expiresAt.getTime()) {
          candidate = live;
        } else if (new Date() < renewalDueAt(current.expiresAt)) {
          throw new Error('RENEWAL_NOT_DUE');
        } else {
          throw new Error('CURRENT_INVITE_STILL_ACTIVE');
        }
      } catch (error) {
        if (
          !['WRONG_SLACK_WORKSPACE', 'SLACK_INVITE_INACTIVE'].includes(
            error.message,
          )
        ) {
          throw error;
        }
        const browserResult = await createOrExtendInvite(
          current,
          state.adminCode,
        );
        candidate = await inspectInvite(browserResult.url);
      }
      assertSafeCandidate(candidate, current);

      await writeState({
        ...remembered,
        pendingCandidate: {
          url: candidate.url,
          expiresAt: candidate.expiresAt.toISOString(),
        },
      });
    }

    assertSafeCandidate(candidate, current);
    await publishCandidate(candidate);
    await writeState(remembered);
    await recordEvent('REFRESH_COMPLETE');
    return candidate;
  } finally {
    await release();
  }
}

export async function check() {
  const invite = await validateProductionInvite();
  await recordEvent('PRODUCTION_INVITE_OK');
  return invite;
}
