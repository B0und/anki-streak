import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { validateReleaseTag } from './release-meta';
import { parseTracksConfigText, resolveTrackForTag } from './release-tracks';

const root = fileURLToPath(new URL('../', import.meta.url));
const { values } = parseArgs({
  args: process.argv.slice(2),
  options: {
    tag: { type: 'string' },
  },
});
if (!values.tag) throw new Error('Usage: bun scripts/check-release-tags.ts --tag TAG < existing-tags');

const config = parseTracksConfigText(readFileSync(join(root, 'release-tracks.json'), 'utf8'));
const tagged = resolveTrackForTag(config, values.tag);
const existingTags = readFileSync(0, 'utf8').split('\n').map((line) => line.trim()).filter(Boolean);
const metadata = validateReleaseTag(tagged.track.tagPrefix, values.tag, existingTags);
process.stdout.write(
  `Release tag ${metadata.tag} is valid for track ${tagged.track.id}: versionCode ${metadata.versionCode}, build ${metadata.build}\n`,
);
