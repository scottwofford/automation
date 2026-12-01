import fs from 'node:fs/promises';
import path from 'node:path';
import { dataDirectory, lockDirectory, logFile, stateFile } from './config.mjs';

export async function preparePrivateDirectory() {
  await fs.mkdir(dataDirectory, { recursive: true, mode: 0o700 });
  await fs.chmod(dataDirectory, 0o700);
}

export async function acquireLock() {
  await preparePrivateDirectory();
  try {
    await fs.mkdir(lockDirectory, { mode: 0o700 });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    // A refresh takes minutes. A lock older than an hour was left by a run that was
    // killed (restart, logout), so clear it; otherwise every later run would refuse to start.
    const { mtimeMs } = await fs.stat(lockDirectory);
    if (Date.now() - mtimeMs < 60 * 60 * 1_000) {
      throw new Error('REFRESH_ALREADY_RUNNING');
    }
    await fs.rm(lockDirectory, { recursive: true, force: true });
    await fs.mkdir(lockDirectory, { mode: 0o700 });
  }

  return async () => {
    await fs.rm(lockDirectory, { recursive: true, force: true });
  };
}

export async function readState() {
  try {
    return JSON.parse(await fs.readFile(stateFile, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
}

export async function writeState(state) {
  await preparePrivateDirectory();
  const temporaryFile = `${stateFile}.${process.pid}.tmp`;
  await fs.writeFile(temporaryFile, `${JSON.stringify(state, null, 2)}\n`, {
    mode: 0o600,
  });
  await fs.rename(temporaryFile, stateFile);
  await fs.chmod(stateFile, 0o600);
}

export async function recordEvent(code) {
  await preparePrivateDirectory();
  if (!/^[A-Z0-9_]+$/.test(code)) {
    throw new Error('INVALID_EVENT_CODE');
  }
  await fs.appendFile(logFile, `${new Date().toISOString()},${code}\n`, {
    mode: 0o600,
  });
  await fs.chmod(logFile, 0o600);
}

export function repositoryRoot() {
  return path.resolve(import.meta.dirname, '..');
}
