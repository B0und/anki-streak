import { readFileSync, readdirSync } from 'node:fs';
import { http, HttpResponse } from 'msw/http';

export type OtaFixtureMode = 'good' | 'corrupt';

export function otaHandlers(directory: string, mode: OtaFixtureMode) {
  if (mode !== 'good' && mode !== 'corrupt') throw new Error(`Unknown OTA fixture mode: ${String(mode)}`);
  const feed = `${directory.replace(/\/+$/, '')}/feed`;
  const readFeed = (name: string) => new Uint8Array(readFileSync(`${feed}/${name}`));
  const log = (pathname: string) => process.stdout.write(`${mode} ${pathname}\n`);

  const manifest = readFeed('latest.json');
  const signature = readFeed('latest.json.sig');
  const packages = readdirSync(feed).filter(name => /^interface(?:-[^/]+)?\.nshpkg$/.test(name));
  const [packageName] = packages;
  if (!packageName || packages.length !== 1) {
    throw new Error(`Expected one OTA fixture package in ${feed}, found ${packages.length}.`);
  }
  const pathname = `/${packageName}`;
  const pkg = readFeed(packageName);
  if (pkg.length === 0) throw new Error(`OTA fixture package is empty: ${packageName}`);
  const corrupt = pkg.slice();
  const middle = Math.floor(pkg.length / 2);
  const bytes = new DataView(corrupt.buffer, corrupt.byteOffset, corrupt.byteLength);
  bytes.setUint8(middle, bytes.getUint8(middle) ^ 1);

  return [
    http.post('/__e2e/reset/:mode', ({ params }) => {
      if (params.mode !== 'good' && params.mode !== 'corrupt') return new HttpResponse(null, { status: 400 });
      mode = params.mode;
      return new HttpResponse(null, { status: 204 });
    }),
    http.get('/latest.json', () => {
      log('/latest.json');
      return new HttpResponse(manifest, { headers: { 'content-type': 'application/json' } });
    }),
    http.get('/latest.json.sig', () => {
      log('/latest.json.sig');
      return new HttpResponse(signature);
    }),
    http.get(pathname, () => {
      log(pathname);
      return new HttpResponse(mode === 'corrupt' ? corrupt : pkg);
    }),
  ];
}
