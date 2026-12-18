import { expect, test } from 'bun:test';
import {
  buildForVersion,
  interfaceRevisionForBuild,
  parseVersion,
  releaseMetadata,
  resolveRelease,
  updatedMetadataText,
  updaterUrl,
  validateReleaseTag,
  versionCodeFor,
} from './release-meta';

test('stable releases derive versionCode, build and updater URL from the version', () => {
  expect(releaseMetadata('1.13.0')).toEqual({
    major: 1,
    minor: 13,
    patch: 0,
    beta: null,
    version: '1.13.0',
    channel: 'stable',
    tag: 'v1.13.0',
    versionCode: 11_300,
    build: 113_000_000,
    updaterUrl: 'https://github.com/B0und/anki-streak/releases/download/v1.13.0/latest.json',
  });
  expect(versionCodeFor('1.13.0-beta.1')).toBe(11_300);
  expect(versionCodeFor('1.13.1')).toBe(11_301);
  expect(buildForVersion('1.13.0', 1)).toBe(113_000_001);
  expect(buildForVersion('1.13.0', 499)).toBe(113_000_499);
  expect(buildForVersion('1.13.1')).toBe(113_010_000);
  expect(releaseMetadata('0.1.0', 'next-v')).toMatchObject({
    tag: 'next-v0.1.0',
    versionCode: 100,
    build: 1_000_000,
    updaterUrl: 'https://github.com/B0und/anki-streak/releases/download/next-v0.1.0/latest.json',
  });
});

test('beta builds share the stable versionCode and remain below the next version block', () => {
  expect(buildForVersion('1.13.0-beta.1')).toBe(113_000_510);
  expect(buildForVersion('1.13.0-beta.2')).toBe(113_000_520);
  expect(buildForVersion('1.13.0-beta.1', 9)).toBe(113_000_519);
  expect(buildForVersion('1.13.0-beta.949', 9)).toBe(113_009_999);
  expect(buildForVersion('1.13.0')).toBeLessThan(buildForVersion('1.13.0-beta.1'));
  expect(buildForVersion('1.13.0-beta.949', 9)).toBeLessThan(buildForVersion('1.13.1'));
  expect(buildForVersion('1.13.0-beta.1')).toBeGreaterThan(52_000);
  expect(() => buildForVersion('1.13.0-beta.1', 10)).toThrow();
  expect(() => buildForVersion('1.13.0', 500)).toThrow();
  expect(interfaceRevisionForBuild('1.13.0', 113_000_000)).toBe(0);
  expect(interfaceRevisionForBuild('1.13.0', 113_000_499)).toBe(499);
  expect(interfaceRevisionForBuild('1.13.0', 113_000_500)).toBeNull();
  expect(interfaceRevisionForBuild('1.13.0-beta.1', 113_000_510)).toBe(0);
  expect(interfaceRevisionForBuild('1.13.0-beta.1', 113_000_519)).toBe(9);
  expect(interfaceRevisionForBuild('1.13.0-beta.1', 113_000_520)).toBeNull();
  expect(interfaceRevisionForBuild('1.13.0-beta.2', 113_000_510)).toBeNull();
  expect(interfaceRevisionForBuild('1.12.1', 52_000)).toBeNull();
});

test('tracks resolve stable and beta targets from their own tag prefix', () => {
  const tags = [
    'v1.12.0',
    'v1.12.1',
    'v1.13.0',
    'v1.13.0-beta.1',
    'v1.13.0-beta.2',
    'next-v0.1.0',
    'next-v0.1.0-beta.1',
  ];
  expect(resolveRelease('v', 'patch', tags).version).toBe('1.13.1');
  expect(resolveRelease('v', 'minor', tags).version).toBe('1.14.0');
  expect(resolveRelease('v', 'major', tags).version).toBe('2.0.0');
  expect(resolveRelease('v', 'v1.13.1', tags).version).toBe('1.13.1');
  expect(resolveRelease('v', 'beta', tags)).toMatchObject({
    version: '1.13.0-beta.3',
    tag: 'v1.13.0-beta.3',
    versionCode: 11_300,
    build: 113_000_530,
    updaterUrl: 'https://github.com/B0und/anki-streak/releases/download/v1.13.0-beta.3/latest.json',
  });
  expect(resolveRelease('next-v', 'beta', tags)).toMatchObject({
    version: '0.1.0-beta.2',
    tag: 'next-v0.1.0-beta.2',
    versionCode: 100,
    build: 1_000_520,
  });
  expect(resolveRelease('next-v', 'patch', tags).tag).toBe('next-v0.1.1');
  expect(resolveRelease('next-v', 'next-v0.1.1', tags).version).toBe('0.1.1');
  expect(resolveRelease('rust-v', '0.1.0', []).tag).toBe('rust-v0.1.0');
  expect(updaterUrl('0.1.0', 'rust-v'))
    .toBe('https://github.com/B0und/anki-streak/releases/download/rust-v0.1.0/latest.json');
});

test('invalid or incompatible releases are rejected per track', () => {
  const tags = ['v1.12.1', 'v1.13.0', 'v1.13.0-beta.1', 'next-v0.1.0'];
  expect(() => resolveRelease('v', 'v1.13.0', tags)).toThrow();
  expect(() => resolveRelease('v', 'v1.12.2', tags)).toThrow();
  expect(() => resolveRelease('v', 'v1.14.0-beta.1', tags)).toThrow();
  expect(() => resolveRelease('v', 'v1.13.0-beta.1', tags)).toThrow();
  expect(() => resolveRelease('next-v', '0.2.0-beta.1', tags)).toThrow();
  expect(() => resolveRelease('next-v', 'beta', [])).toThrow();
  expect(() => parseVersion('1.13.0-beta.0')).toThrow();
  expect(() => parseVersion('v1.13.0+meta')).toThrow();
  expect(() => versionCodeFor('0.0.0')).toThrow();
});

test('tag validation checks ordering against existing tags for the track', () => {
  const tags = ['v1.12.1', 'v1.13.0', 'v1.13.0-beta.1', 'next-v0.1.0'];
  expect(validateReleaseTag('v', 'v1.13.1', tags).versionCode).toBe(11_301);
  expect(validateReleaseTag('v', 'v1.13.0-beta.2', tags).versionCode).toBe(11_300);
  expect(validateReleaseTag('next-v', 'next-v0.1.1', tags).version).toBe('0.1.1');
  expect(() => validateReleaseTag('v', 'v1.13.0-beta.1', tags)).toThrow();
  expect(() => validateReleaseTag('v', 'v1.12.1', tags)).toThrow();
  expect(() => validateReleaseTag('v', 'v1.13.2-beta.1', tags)).toThrow();
});

test('release config updates keep NSH layout and trust roots', () => {
  const original = `{
  "name": "Anki Streak",
  "id": "com.ankistreak.anime",
  "version": "1.12.1",
  "build": 52000,
  "updater": {
    "url": "https://github.com/B0und/anki-streak/releases/download/v1.12.1/latest.json",
    "publicKey": "key",
    "packages": { "roots": ["root"] }
  },
  "capabilities": { "host": ["connect"] }
}
`;
  const updated = updatedMetadataText(original, releaseMetadata('1.13.0'), 'nsh', 'com.ankistreak.anime');
  expect(updated).toContain('"version": "1.13.0"');
  expect(updated).toContain('"build": 113000000');
  expect(updated).toContain(`"url": "${updaterUrl('1.13.0')}"`);
  expect(updated).toContain('"packages": { "roots": ["root"] }');
  expect(JSON.parse(updated).updater.publicKey).toBe('key');
  expect(() => updatedMetadataText(original, releaseMetadata('1.13.0'), 'nsh', 'com.other.app')).toThrow();
});

test('non-NSH tracks update their version metadata without adding NSH fields', () => {
  const minimal = '{\n  "version": "0.1.0"\n}\n';
  const updated = updatedMetadataText(minimal, releaseMetadata('0.1.1', 'next-v'), 'none', 'com.example.next');
  expect(JSON.parse(updated)).toEqual({ version: '0.1.1' });
  const withBuild = '{\n  "name": "Next",\n  "version": "0.1.0",\n  "build": 1000000\n}\n';
  const buildUpdated = updatedMetadataText(withBuild, releaseMetadata('0.1.1', 'next-v'), 'none');
  expect(JSON.parse(buildUpdated)).toEqual({ name: 'Next', version: '0.1.1', build: 1_010_000 });
});
