import { Effect, Schema } from 'effect';

const releaseTagPattern = /^v([0-9]+)\.([0-9]+)\.([0-9]+)(?:-beta\.([1-9][0-9]*))?$/;
const APK_ASSET = 'Anki-Streak.apk';

type ReleaseOrder = readonly [number, number, number, number];

function isBeta(version: string) {
  return version.includes('-beta.');
}

function baseVersion(version: string) {
  const beta = version.indexOf('-beta.');
  return beta < 0 ? version : version.slice(0, beta);
}

function releaseOrder(version: string): ReleaseOrder | null {
  const match = releaseTagPattern.exec(`v${version}`);
  if (!match) return null;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  const beta = match[4] === undefined ? 0 : Number(match[4]);
  if (![major, minor, patch, beta].every(Number.isSafeInteger)) return null;
  return [major, minor, patch, beta];
}

function compareOrders(left: ReleaseOrder, right: ReleaseOrder) {
  for (let index = 0; index < 4; index++) {
    const a = left[index] ?? 0;
    const b = right[index] ?? 0;
    if (a !== b) return a < b ? -1 : 1;
  }
  return 0;
}

export function canOffer(candidate: string, installed: string) {
  const candidateOrder = releaseOrder(candidate);
  const installedOrder = releaseOrder(installed);
  if (!candidateOrder || !installedOrder) return false;
  if (isBeta(candidate)) return compareOrders(candidateOrder, installedOrder) > 0;
  const installedBase = releaseOrder(baseVersion(installed));
  if (!installedBase) return false;
  const order = compareOrders(candidateOrder, installedBase);
  return order > 0 || (order === 0 && isBeta(installed));
}

export function releaseRetention(files: readonly string[], installed: string) {
  const remove: string[] = [];
  const candidates: { name: string; version: string; order: ReleaseOrder }[] = [];
  for (const name of files) {
    if (!name.endsWith('.apk')) continue;
    const tag = name.slice(0, -4);
    if (tag.startsWith('update-')) {
      remove.push(name);
      continue;
    }
    if (!releaseTagPattern.test(tag)) continue;
    const version = tag.slice(1);
    const order = releaseOrder(version);
    if (order) candidates.push({ name, version, order });
  }
  const channels = new Map<boolean, typeof candidates>();
  for (const candidate of candidates) {
    const beta = candidate.version.includes('-beta.');
    const channel = channels.get(beta);
    if (channel) channel.push(candidate);
    else channels.set(beta, [candidate]);
  }
  for (const channel of channels.values()) {
    let latest: (typeof candidates)[number] | undefined;
    for (const candidate of channel) {
      if (!canOffer(candidate.version, installed)) continue;
      if (latest === undefined || compareOrders(candidate.order, latest.order) > 0) latest = candidate;
    }
    for (const candidate of channel) {
      if (candidate !== latest) remove.push(candidate.name);
    }
  }
  return remove;
}

const nullableString = Schema.optional(Schema.NullOr(Schema.String));


const githubAssetSchema = Schema.Struct({
  name: nullableString,
  state: nullableString,
  browser_download_url: nullableString,
  digest: nullableString,
  size: Schema.optional(Schema.NullOr(Schema.Number)),
});

const githubReleaseSchema = Schema.Struct({
  tag_name: nullableString,
  prerelease: Schema.Boolean,
  draft: Schema.Boolean,
  body: nullableString,
  assets: Schema.optional(Schema.NullOr(Schema.Array(githubAssetSchema))),
});

const selectRequest = Schema.Struct({
  op: Schema.Literal('select'),
  stable: Schema.Boolean,
  installed: Schema.String,
  body: Schema.String,
});
const pruneRequest = Schema.Struct({
  op: Schema.Literal('prune'),
  installed: Schema.String,
  files: Schema.Array(Schema.String),
});
const updaterRequestSchema = Schema.Union([selectRequest, pruneRequest]);

class UpdaterPolicyError extends Schema.TaggedError<UpdaterPolicyError>()('UpdaterPolicyError', {
  message: Schema.String,
}) {}

const selectRelease = Effect.fnUntraced(function*(request: typeof selectRequest.Type) {
  const responseSchema = request.stable ? githubReleaseSchema : Schema.Array(githubReleaseSchema);
  const response = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(responseSchema))(request.body);
  const releases: readonly (typeof githubReleaseSchema.Type)[] = Array.isArray(response) ? response : [response];
  let selected: { release: typeof githubReleaseSchema.Type; version: string; order: ReleaseOrder } | undefined;
  for (const release of releases) {
    const tag = release.tag_name ?? '';
    if (!tag.startsWith('v')) continue;
    if (tag.includes('-beta.') === request.stable) continue;
    if (release.prerelease === request.stable) continue;
    if (release.draft) continue;
    const version = tag.slice(1);
    if (!canOffer(version, request.installed)) continue;
    const order = releaseOrder(version);
    if (!order) continue;
    if (selected === undefined || compareOrders(order, selected.order) > 0) {
      selected = { release, version, order };
    }
  }
  if (selected === undefined) return { kind: 'current' as const };
  const assets = (selected.release.assets ?? []).filter((asset) => asset.name === APK_ASSET);
  if (assets.length !== 1) {
    return yield* new UpdaterPolicyError({ message: 'Release APK asset is missing or ambiguous' });
  }
  const asset = assets[0];
  if (!asset) return yield* new UpdaterPolicyError({ message: 'Release APK asset is missing' });
  const notes = (selected.release.body ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('- '))
    .slice(0, 3)
    .map((line) => `• ${line.slice(2).replaceAll('**', '')}`)
    .join('\n')
    .slice(0, 460);
  return {
    kind: 'release' as const,
    version: selected.version,
    notes,
    asset: {
      name: asset.name ?? '',
      state: asset.state ?? '',
      browser_download_url: asset.browser_download_url ?? '',
      digest: asset.digest ?? '',
      size: asset.size ?? -1,
    },
  };
});

const updaterRequest = Effect.fnUntraced(function*(input: unknown) {
  const request = yield* Schema.decodeUnknownEffect(updaterRequestSchema)(input);
  switch (request.op) {
    case 'select':
      return yield* selectRelease(request);
    case 'prune':
      return { remove: releaseRetention(request.files, request.installed) };
  }
});

export function runUpdater(input: unknown) {
  return Effect.runSync(updaterRequest(input));
}
