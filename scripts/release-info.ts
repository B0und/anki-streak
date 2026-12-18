import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { parseTracksConfigText, resolveTrackForTag } from './release-tracks';

const root = fileURLToPath(new URL('../', import.meta.url));
const { values } = parseArgs({
  args: process.argv.slice(2),
  options: {
    tag: { type: 'string' },
  },
});
if (!values.tag) throw new Error('Usage: bun scripts/release-info.ts --tag TAG');

const config = parseTracksConfigText(readFileSync(join(root, 'release-tracks.json'), 'utf8'));
const tagged = resolveTrackForTag(config, values.tag);
process.stdout.write(`${JSON.stringify({
  tag: values.tag,
  version: tagged.version.version,
  channel: tagged.version.channel,
  prerelease: tagged.version.channel === 'beta',
  publishLatest: tagged.track.githubLatest && tagged.version.channel === 'stable',
  versionCode: tagged.metadata.versionCode,
  build: tagged.metadata.build,
  updaterUrl: tagged.metadata.updaterUrl,
  track: tagged.track,
}, null, 2)}\n`);
