import { deepEqual, equal, ok, rejects } from 'node:assert/strict';
import { mock } from 'bun:test';
import { Effect } from 'effect';
import { createActor, waitFor } from 'xstate';

const base = 'https://github.com/B0und/anki-streak/releases/download';
const digest = 'a'.repeat(64);
function release(tag: string) {
  return {
    draft: false, prerelease: tag.includes('-beta.'), tag_name: tag,
    assets: [{ name: 'Anki-Streak.apk', state: 'uploaded', size: 10, digest: `sha256:${digest}`,
      browser_download_url: `${base}/${tag}/Anki-Streak.apk` }],
  };
}

let installed = '1.5.0';
let permitted = false;
const downloads: string[] = [];
const installs: string[] = [];
const listener = () => ({ remove() {} });
await mock.module('react-native', () => ({ AppState: { currentState: 'active', addEventListener: listener } }));
await mock.module('expo', () => ({ requireNativeModule: () => ({
  getInstalledBuild: () => ({ version: installed, canUpdate: true }),
  addListener: listener,
  canInstallUpdates: () => permitted,
  openInstallSettings: () => Promise.resolve(),
  downloadUpdate(tag: string, hash: string, size: number) {
    equal(hash, digest);
    equal(size, 10);
    downloads.push(tag);
    return Promise.resolve();
  },
  installUpdate(tag: string) {
    installs.push(tag);
    return Promise.resolve();
  },
}) }));

const { updatesMachine } = await import('../src/updateMachine');
const { checkForAppUpdate } = await import('../src/appUpdateRelease');
const stable = release('v1.5.0');
const beta = release('v1.5.0-beta.12');
const releases = [stable, release('v1.6.0-beta.1'), release('v1.5.0-beta.3'), beta,
  { ...release('v1.5.0-beta.13'), draft: true }, { ...release('v1.5.0-beta.14'), prerelease: false }];
const pending = Promise.withResolvers<Response>();
let holdStable = true;
let signal: AbortSignal | null | undefined;
const originalFetch = globalThis.fetch;
globalThis.fetch = Object.assign((input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  if (url.endsWith('/releases/latest')) {
    if (!holdStable) return Promise.resolve(Response.json(stable));
    signal = init?.signal;
    return pending.promise;
  }
  ok(url.includes('/releases?'));
  return Promise.resolve(Response.json(releases));
}, { preconnect: originalFetch.preconnect });

const options = { timeout: 3000 };
try {
  const actor = createActor(updatesMachine).start();
  try {
    equal(actor.getSnapshot().context.channel, 'stable');
    equal(actor.getSnapshot().value, 'checking');
    actor.send({ type: 'chooseChannel', channel: 'beta' });
    holdStable = false;
    pending.resolve(Response.json(stable));
    const selected = await waitFor(actor, (state) => state.matches('available'), options);
    equal(signal?.aborted, true);
    equal(selected.context.update?.tag, beta.tag_name);
    equal(selected.context.showPrompt, false);
    actor.send({ type: 'install' });
    actor.send({ type: 'chooseChannel', channel: 'stable' });
    await waitFor(actor, (state) => state.matches('permission'), options);
    equal(actor.getSnapshot().context.channel, 'beta');
    permitted = true;
    actor.send({ type: 'install' });
    await waitFor(actor, (state) => state.matches('ready'), options);
    actor.send({ type: 'chooseChannel', channel: 'stable' });
    equal(actor.getSnapshot().context.update, null);
    actor.send({ type: 'install' });
    await waitFor(actor, (state) => state.matches('current'), options);
  } finally {
    actor.stop();
  }

  installed = beta.tag_name.slice(1);
  const betaActor = createActor(updatesMachine).start();
  try {
    const current = await waitFor(betaActor, (state) => state.matches('current'), options);
    equal(current.context.channel, 'beta');
    betaActor.send({ type: 'chooseChannel', channel: 'stable' });
    await waitFor(betaActor, (state) => state.matches('available'), options);
    betaActor.send({ type: 'install' });
    await waitFor(betaActor, (state) => state.matches('ready'), options);
    deepEqual(downloads, [beta.tag_name, stable.tag_name]);
    deepEqual(installs, downloads);
  } finally {
    betaActor.stop();
  }

  equal((await Effect.runPromise(checkForAppUpdate('1.4.0', 'stable')))?.tag, stable.tag_name);
  equal(await Effect.runPromise(checkForAppUpdate('1.6.0-beta.1', 'stable')), null);
  equal(await Effect.runPromise(checkForAppUpdate('1.4.0', 'beta')), null);
  equal((await Effect.runPromise(checkForAppUpdate('1.5.0-beta.3', 'beta')))?.tag, beta.tag_name);
  releases.push({ ...release('v1.5.0-beta.15'), assets: stable.assets });
  await rejects(Effect.runPromise(checkForAppUpdate('1.5.0', 'beta')));
  releases.splice(0, releases.length, release('v1.5.0-beta.2'));
  equal(await Effect.runPromise(checkForAppUpdate('1.5.0', 'beta')), null);
} finally {
  globalThis.fetch = originalFetch;
}
console.log('Stable and beta checks, cancellation, permission retry and both installation directions passed.');
