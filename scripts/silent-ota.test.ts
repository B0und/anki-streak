import { expect, mock, setSystemTime, test } from 'bun:test';
import { bundledBuild } from '../native-shell/generated/data';

let offered = bundledBuild;
let allowed = true;
let fail = false;
let attempts = 0;
const signals: string[] = [];
await mock.module('nsh', () => ({
  signal<T>(value: T) {
    return Object.assign(() => value, { set(next: T) { value = next; } });
  },
  computed: <T>(fn: () => T) => fn,
  cleanup() {},
  Storage: { getItem: async () => null },
  host: {
    call(id: string) {
      signals.push(id);
      return Promise.resolve(id === 'canPrefetch' ? allowed : null);
    },
    post(id: string) { signals.push(id); },
  },
}));
await mock.module('nsh/updater', () => ({
  runningPackage: () => null,
  shellInfo: () => ({ build: bundledBuild }),
  checkForPackage: () => Promise.resolve({ build: offered, version: 'test', size: 1024 }),
  downloadPackage() {
    attempts++;
    return fail ? Promise.reject(new Error('offline')) : Promise.resolve();
  },
}));

test('only newer interfaces are staged, with no APK UI, installer or forced restart', async () => {
  const { checkRelease, state, change } = await import('../native-shell/store');
  const check = async () => {
    setSystemTime(Date.now() + 300_001);
    await checkRelease(false);
    expect(state().update).toBeUndefined();
    expect(state().prompt).toBeFalsy();
    expect(state().ready).toBeFalsy();
    expect(state().updating).toBeFalsy();
    expect(state().apkStatus).toBeFalsy();
  };
  try {
    await check();
    expect(attempts).toBe(0);
    offered++;
    allowed = false;
    await check();
    allowed = true;
    change({ prefs: { autoDownload: 'off' } });
    await check();
    expect(attempts).toBe(0);
    change({ prefs: { autoDownload: 'on' } });
    fail = true;
    await check();
    expect(attempts).toBe(1);
    expect(state().stagedBuild).toBeUndefined();
    fail = false;
    await check();
    await check();
    expect(attempts).toBe(2);
    expect(state().stagedBuild).toBe(offered);
    expect(signals.every((id) => id === 'check' || id === 'canPrefetch')).toBe(true);
  } finally {
    setSystemTime();
  }
});
