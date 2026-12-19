import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  parseTracksConfigText,
  resolveTrackForTag,
} from './release-tracks';

const currentTrack = {
  applicationId: 'com.ankistreak.anime',
  title: 'Anki Streak',
  apk: 'Anki-Streak.apk',
  tagPrefix: 'v',
  metadata: 'native-shell/nsh.json',
  certificateSha256: '15ccfdb1ab164994b925cbe9667218be7073815cf7892af5c43300fed06e9a13',
  githubLatest: true,
  updater: 'nsh',
  checkCommand: ['bun', 'run', 'check'],
  buildCommands: [['host/gradlew', '-p', 'host', 'assembleRelease']],
  unsignedApk: 'host/build/outputs/apk/release/AnkiStreak-release-unsigned.apk',
  apkSizeCheck: 'scripts/check-apk-size.ts',
};

const rewriteTrack = {
  applicationId: 'com.ankistreak.anime.next',
  title: 'Anki Streak Next',
  apk: 'Anki-Streak-Next.apk',
  tagPrefix: 'next-v',
  metadata: 'next/release.json',
  certificateSha256: '15ccfdb1ab164994b925cbe9667218be7073815cf7892af5c43300fed06e9a13',
  githubLatest: false,
  updater: 'none',
  buildCommands: [['bun', 'scripts/build-next.ts']],
  unsignedApk: 'next/build/app-unsigned.apk',
  apkSizeCheck: null,
};

test('the repository release track configuration is valid', () => {
  const config = parseTracksConfigText(readFileSync(new URL('../release-tracks.json', import.meta.url), 'utf8'));
  expect(config.defaultTrack).toBe('anki-streak');
  expect(config.tracks['anki-streak']?.githubLatest).toBe(true);
  expect(Object.values(config.tracks).filter((track) => track.githubLatest)).toHaveLength(1);
});

test('a rewrite track can coexist with the current app without owning GitHub latest', () => {
  const config = parseTracksConfigText(JSON.stringify({
    defaultTrack: 'anki-streak',
    tracks: { 'anki-streak': currentTrack, next: rewriteTrack },
  }));
  expect(config.defaultTrack).toBe('anki-streak');
  expect(config.tracks.next).toMatchObject({
    id: 'next',
    applicationId: 'com.ankistreak.anime.next',
    tagPrefix: 'next-v',
    githubLatest: false,
    updater: 'none',
    apkSizeCheck: null,
    keystore: 'release.p12',
    keystorePassword: 'keystore-password',
    checkCommand: ['bun', 'run', 'check'],
  });
  expect(config.tracks['anki-streak']?.githubLatest).toBe(true);
});

test('tags resolve to exactly one coexisting track', () => {
  const config = parseTracksConfigText(JSON.stringify({
    defaultTrack: 'anki-streak',
    tracks: { 'anki-streak': currentTrack, next: rewriteTrack },
  }));
  expect(resolveTrackForTag(config, 'v1.13.0')).toMatchObject({
    track: { id: 'anki-streak' },
    version: { version: '1.13.0', channel: 'stable' },
    metadata: { tag: 'v1.13.0', versionCode: 11_300 },
  });
  expect(resolveTrackForTag(config, 'next-v0.1.0-beta.2')).toMatchObject({
    track: { id: 'next' },
    version: { version: '0.1.0-beta.2', channel: 'beta' },
    metadata: { tag: 'next-v0.1.0-beta.2', versionCode: 100, build: 1_000_520 },
  });
  expect(() => resolveTrackForTag(config, 'v0.1.0')).not.toThrow();
  expect(() => resolveTrackForTag(config, 'next-0.1.0')).toThrow();
  expect(() => resolveTrackForTag(config, 'other-v0.1.0')).toThrow();
});

test('coexisting tracks require distinct app IDs, tag prefixes and at most one latest owner', () => {
  expect(() => parseTracksConfigText(JSON.stringify({
    defaultTrack: 'anki-streak',
    tracks: {
      'anki-streak': currentTrack,
      next: { ...rewriteTrack, applicationId: currentTrack.applicationId },
    },
  }))).toThrow();
  expect(() => parseTracksConfigText(JSON.stringify({
    defaultTrack: 'anki-streak',
    tracks: {
      'anki-streak': currentTrack,
      next: { ...rewriteTrack, tagPrefix: 'v' },
    },
  }))).toThrow();
  expect(() => parseTracksConfigText(JSON.stringify({
    defaultTrack: 'anki-streak',
    tracks: {
      'anki-streak': currentTrack,
      next: { ...rewriteTrack, githubLatest: true },
    },
  }))).toThrow();
  expect(() => parseTracksConfigText(JSON.stringify({
    defaultTrack: 'anki-streak',
    tracks: {
      'anki-streak': currentTrack,
      next: { ...rewriteTrack, tagPrefix: 'v-next-' },
    },
  }))).toThrow();
  expect(() => parseTracksConfigText(JSON.stringify({
    defaultTrack: 'anki-streak',
    tracks: {
      'anki-streak': currentTrack,
      next: { ...rewriteTrack, apk: '../Anki-Streak-Next.apk' },
    },
  }))).toThrow();
  expect(() => parseTracksConfigText(JSON.stringify({
    defaultTrack: 'anki-streak',
    tracks: {
      'anki-streak': currentTrack,
      next: { ...rewriteTrack, metadata: 'next/release.txt' },
    },
  }))).toThrow();
});
