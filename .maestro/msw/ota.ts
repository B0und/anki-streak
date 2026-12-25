import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Schema } from 'effect';
import { http, HttpResponse } from 'msw/http';

export type OtaFixtureMode = 'good' | 'corrupt' | 'apk';
const modes = new Set<string>(['good', 'corrupt', 'apk']);
function isMode(value: string): value is OtaFixtureMode {
  return modes.has(value);
}

const manifestSchema = Schema.Struct({
  package: Schema.Struct({ url: Schema.String }),
  platforms: Schema.Record(Schema.String, Schema.Struct({
    url: Schema.optional(Schema.String),
    sha256: Schema.optional(Schema.String),
  })),
});
const decodeManifest = Schema.decodeUnknownSync(Schema.fromJsonString(manifestSchema));

type Feed = {
  manifest: Uint8Array;
  signature: Uint8Array;
  betaManifest: Uint8Array;
  betaSignature: Uint8Array;
  packagePath: string;
  packageBytes: Uint8Array;
  corruptPackage: Uint8Array;
  assets: Map<string, Uint8Array>;
  legacyApk: Uint8Array;
};

function assetPath(url: string) {
  const pathname = new URL(url).pathname;
  if (!pathname.startsWith('/') || pathname.slice(1).includes('/')) {
    throw new Error(`Expected a root-level fixture asset URL, got ${url}`);
  }
  return pathname;
}

function loadFeed(directory: string, mode: OtaFixtureMode): Feed {
  const fixture = mode === 'apk' ? mode : '';
  const feed = join(directory, fixture, 'feed');
  const read = (name: string) => new Uint8Array(readFileSync(join(feed, name)));
  const manifest = read('latest.json');
  const signature = read('latest.json.sig');
  const betaManifest = read('beta/latest.json');
  const betaSignature = read('beta/latest.json.sig');
  const data = decodeManifest(Buffer.from(manifest).toString('utf8'));
  if (!data.package.url) throw new Error(`Expected a combined OTA manifest in ${feed}`);
  const packagePath = assetPath(data.package.url);
  const packageBytes = read(packagePath.slice(1));
  if (packageBytes.length === 0) throw new Error(`OTA fixture package is empty: ${packagePath}`);
  const corruptPackage = packageBytes.slice();
  const middle = Math.floor(corruptPackage.length / 2);
  const bytes = new DataView(corruptPackage.buffer, corruptPackage.byteOffset, corruptPackage.byteLength);
  bytes.setUint8(middle, bytes.getUint8(middle) ^ 1);

  const assets = new Map<string, Uint8Array>();
  for (const asset of Object.values(data.platforms)) {
    if (!asset.url || !asset.sha256) continue;
    const pathname = assetPath(asset.url);
    assets.set(pathname, read(pathname.slice(1)));
  }
  const legacy = data.platforms['android-x86_64']?.url;
  if (!legacy) throw new Error(`Expected an android-x86_64 APK in ${feed}`);
  const legacyApk = assets.get(assetPath(legacy));
  if (!legacyApk) throw new Error(`Missing android-x86_64 APK in ${feed}`);
  return {
    manifest, signature, betaManifest, betaSignature, packagePath, packageBytes, corruptPackage, assets, legacyApk,
  };
}

export function otaHandlers(directory: string, initialMode: OtaFixtureMode) {
  if (!isMode(initialMode)) throw new Error(`Unknown OTA fixture mode: ${String(initialMode)}`);
  let mode = initialMode;
  let feed = loadFeed(directory, mode);
  const log = (pathname: string) => process.stdout.write(`${mode} ${pathname}\n`);

  return [
    http.post('/__e2e/reset/:mode', ({ params }) => {
      const next = String(params.mode);
      if (!isMode(next)) return new HttpResponse(null, { status: 400 });
      mode = next;
      feed = loadFeed(directory, mode);
      return new HttpResponse(null, { status: 204 });
    }),
    http.get('/latest.json', () => {
      log('/latest.json');
      return new HttpResponse(feed.manifest, { headers: { 'content-type': 'application/json' } });
    }),
    http.get('/latest.json.sig', () => {
      log('/latest.json.sig');
      return new HttpResponse(feed.signature);
    }),
    http.get('/beta/latest.json', () => {
      log('/beta/latest.json');
      return new HttpResponse(feed.betaManifest, { headers: { 'content-type': 'application/json' } });
    }),
    http.get('/beta/latest.json.sig', () => {
      log('/beta/latest.json.sig');
      return new HttpResponse(feed.betaSignature);
    }),
    http.get('/Anki-Streak.apk', () => {
      log('/Anki-Streak.apk');
      return new HttpResponse(feed.legacyApk, { headers: { 'content-type': 'application/vnd.android.package-archive' } });
    }),
    http.get('/:asset', ({ params }) => {
      const pathname = '/' + String(params.asset);
      const asset = pathname === feed.packagePath
        ? (mode === 'corrupt' ? feed.corruptPackage : feed.packageBytes)
        : feed.assets.get(pathname);
      if (!asset) return new HttpResponse(null, { status: 404 });
      log(pathname);
      return new HttpResponse(asset);
    }),
  ];
}
