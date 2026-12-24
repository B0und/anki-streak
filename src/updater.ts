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
const channelName = Schema.Literals(['stable', 'beta']);
const nonNegativeInt = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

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
const channelRequest = Schema.Struct({
  op: Schema.Literal('channel'),
  installed: Schema.String,
  requested: Schema.optional(channelName),
});
const sourceRequest = Schema.Struct({
  op: Schema.Literal('source'),
  auto: Schema.Boolean,
  stable: Schema.Boolean,
  version: Schema.String,
  offeredVersion: Schema.optional(Schema.NullOr(Schema.String)),
  cached: Schema.Boolean,
});
const jobRequest = Schema.Struct({
  op: Schema.Literal('job'),
  outcome: Schema.Literals(['ok', 'io', 'cancelled', 'other']),
});
export const updateSchema = Schema.Struct({
  version: Schema.String,
  size: nonNegativeInt,
  digest: Schema.String,
  notes: nullableString,
});
const checkGateRequest = Schema.Struct({
  op: Schema.Literal('checkGate'),
  manual: Schema.Boolean,
  channel: channelName,
  installedChannel: channelName,
  now: nonNegativeInt,
  lastCheck: nonNegativeInt,
  updating: Schema.Boolean,
  checking: Schema.Boolean,
});
const checkOutcomeRequest = Schema.Struct({
  op: Schema.Literal('checkOutcome'),
  manual: Schema.Boolean,
  channel: channelName,
  installedChannel: channelName,
  update: Schema.optional(Schema.NullOr(updateSchema)),
  previous: Schema.optional(Schema.NullOr(updateSchema)),
  ready: Schema.Boolean,
  prompt: Schema.Boolean,
  apkFailed: Schema.Boolean,
  autoDownloadEnabled: Schema.Boolean,
  prefetchAllowed: Schema.Boolean,
  otaFailure: Schema.optional(Schema.NullOr(Schema.Literals(['check', 'download']))),
  stagedBuild: Schema.optional(Schema.NullOr(nonNegativeInt)),
});
const channelSelectRequest = Schema.Struct({
  op: Schema.Literal('channelSelect'),
  requested: Schema.String,
  installed: Schema.String,
  current: channelName,
  updating: Schema.Boolean,
  downloadingBuild: Schema.optional(Schema.NullOr(nonNegativeInt)),
  lastCheck: nonNegativeInt,
});
const installStartRequest = Schema.Struct({
  op: Schema.Literal('installStart'),
  ready: Schema.Boolean,
});
const installOutcomeRequest = Schema.Struct({
  op: Schema.Literal('installOutcome'),
  outcome: Schema.Literals(['prepared', 'current', 'permission', 'downloaded', 'failed']),
  prepare: Schema.Boolean,
  pageIsUpdates: Schema.Boolean,
});
const stagePlanRequest = Schema.Struct({
  op: Schema.Literal('stagePlan'),
  manual: Schema.Boolean,
  autoDownloadEnabled: Schema.Boolean,
  prefetchAllowed: Schema.Boolean,
  packageBuild: Schema.optional(Schema.NullOr(nonNegativeInt)),
  bundledBuild: nonNegativeInt,
  runningBuild: nonNegativeInt,
  stagedBuild: Schema.optional(Schema.NullOr(nonNegativeInt)),
});

const updaterRequestSchema = Schema.Union([
  selectRequest,
  pruneRequest,
  channelRequest,
  sourceRequest,
  jobRequest,
  checkGateRequest,
  checkOutcomeRequest,
  channelSelectRequest,
  installStartRequest,
  installOutcomeRequest,
  stagePlanRequest,
]);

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

const CHECK_INTERVAL_MS = 300_000;

function channelPolicy(request: typeof channelRequest.Type) {
  const installed = isBeta(request.installed) ? 'beta' : 'stable';
  const channel = request.requested ?? installed;
  return {
    installed,
    channel,
    stable: channel === 'stable',
    releasesPath: channel === 'stable' ? '/latest' : '?per_page=100',
  } as const;
}

function prunePolicy(request: typeof pruneRequest.Type) {
  return { remove: releaseRetention(request.files, request.installed) };
}

function downloadSource(request: typeof sourceRequest.Type) {
  if (releaseOrder(request.version) === null || isBeta(request.version) === request.stable) {
    return { action: 'current' as const };
  }
  const previous = request.offeredVersion === request.version;
  if (request.auto && previous) return { action: 'useOffered' as const };
  if (previous && request.cached) return { action: 'checkOrFallback' as const };
  return { action: 'check' as const };
}

function jobPolicy(request: typeof jobRequest.Type) {
  return { reschedule: request.outcome === 'io' };
}

function checkGatePolicy(request: typeof checkGateRequest.Type) {
  if (request.updating || request.checking) return { run: false, lastCheck: request.lastCheck };
  if (
    !request.manual &&
    (request.channel !== request.installedChannel || request.now - request.lastCheck < CHECK_INTERVAL_MS)
  ) {
    return { run: false, lastCheck: request.lastCheck };
  }
  return {
    run: true,
    lastCheck: request.channel === request.installedChannel ? request.now : request.lastCheck,
  };
}

function checkOutcomePolicy(request: typeof checkOutcomeRequest.Type) {
  const update = request.update ?? null;
  const previous = request.previous ?? null;
  const otaFailure = request.otaFailure ?? null;
  const stagedBuild = request.stagedBuild ?? null;
  const auto =
    update !== null &&
    request.channel === request.installedChannel &&
    request.autoDownloadEnabled &&
    request.prefetchAllowed;
  const same =
    previous !== null && update !== null && update.version === previous.version && update.digest === previous.digest;
  if (update === null && request.apkFailed) return { action: 'fail' as const };
  if (update === null && request.ready) return { action: 'keep' as const };
  if (same && request.ready) return { action: 'keep' as const };
  if (!request.manual && same && !auto) return { action: 'keep' as const };
  const apkStatus =
    update !== null ||
    !request.manual ||
    otaFailure !== null ||
    (request.channel === request.installedChannel && stagedBuild !== null)
      ? null
      : request.channel === request.installedChannel
        ? 'upToDate'
        : request.channel === 'beta'
          ? 'noBeta'
          : 'noStable';
  return {
    action: 'apply' as const,
    installAutomatic: auto,
    update,
    ready: false,
    prompt: update !== null && request.channel === request.installedChannel && (!same || request.prompt),
    retry: false,
    apkStatus,
  } as const;
}

function channelSelectPolicy(request: typeof channelSelectRequest.Type) {
  const requested = request.requested === 'beta' ? 'beta' : 'stable';
  const installed = request.installed;
  if (request.updating || (request.downloadingBuild ?? null) !== null || request.current === request.requested) {
    return { run: false, channel: request.current, lastCheck: request.lastCheck, reset: null } as const;
  }
  return {
    run: true,
    channel: requested,
    lastCheck: request.requested === installed ? request.lastCheck : 0,
    reset: {
      update: null,
      prompt: false,
      ready: false,
      checking: false,
      retry: false,
      apkStatus: null,
    },
  } as const;
}

function installStartPolicy(request: typeof installStartRequest.Type) {
  return {
    updating: true,
    checking: false,
    progress: 0,
    retry: false,
    apkStatus: request.ready ? 'verifyingUpdate' : 'downloading',
  } as const;
}

function installOutcomePolicy(request: typeof installOutcomeRequest.Type) {
  const current = request.outcome === 'current';
  const failed = request.outcome === 'failed';
  const apkStatus = current
    ? null
    : request.outcome === 'prepared'
      ? 'prepared'
      : request.outcome === 'permission'
        ? 'permission'
        : request.outcome === 'downloaded'
          ? 'downloaded'
          : 'updateFailed';
  return {
    ready: !current && !failed,
    apkStatus,
    retry: failed ? !request.prepare : false,
    clearUpdate: current,
    clearPrompt: current,
    recheck: current,
    updating: false,
    clearProgress: true,
    restoreChannel: !request.pageIsUpdates && request.outcome !== 'permission',
  } as const;
}

function stagePlanPolicy(request: typeof stagePlanRequest.Type) {
  const permitted = request.manual || (request.autoDownloadEnabled && request.prefetchAllowed);
  const packageBuild = request.packageBuild ?? null;
  const stagedBuild = request.stagedBuild ?? 0;
  const stage =
    permitted &&
    packageBuild !== null &&
    packageBuild > Math.max(request.bundledBuild, request.runningBuild, stagedBuild);
  return { permitted, stage, build: stage ? packageBuild : null };
}

const updaterRequest = Effect.fnUntraced(function*(input: unknown) {
  const request = yield* Schema.decodeUnknownEffect(updaterRequestSchema)(input);
  switch (request.op) {
    case 'select':
      return yield* selectRelease(request);
    case 'prune':
      return prunePolicy(request);
    case 'channel':
      return channelPolicy(request);
    case 'source':
      return downloadSource(request);
    case 'job':
      return jobPolicy(request);
    case 'checkGate':
      return checkGatePolicy(request);
    case 'checkOutcome':
      return checkOutcomePolicy(request);
    case 'channelSelect':
      return channelSelectPolicy(request);
    case 'installStart':
      return installStartPolicy(request);
    case 'installOutcome':
      return installOutcomePolicy(request);
    case 'stagePlan':
      return stagePlanPolicy(request);
  }
});

type UpdaterRequest = typeof updaterRequestSchema.Type;

/** A decision per operation, so callers pass a typed request and get that operation's answer. */
type UpdaterDecision = {
  select: Effect.Success<ReturnType<typeof selectRelease>>;
  prune: ReturnType<typeof prunePolicy>;
  channel: ReturnType<typeof channelPolicy>;
  source: ReturnType<typeof downloadSource>;
  job: ReturnType<typeof jobPolicy>;
  checkGate: ReturnType<typeof checkGatePolicy>;
  checkOutcome: ReturnType<typeof checkOutcomePolicy>;
  channelSelect: ReturnType<typeof channelSelectPolicy>;
  installStart: ReturnType<typeof installStartPolicy>;
  installOutcome: ReturnType<typeof installOutcomePolicy>;
  stagePlan: ReturnType<typeof stagePlanPolicy>;
};

/** Any policy answer, for host bridges that forward a request without knowing its operation. */
type UpdaterAnswer = UpdaterDecision[UpdaterRequest['op']];

export function runUpdater<T extends UpdaterRequest>(input: T): UpdaterDecision[T['op']];
export function runUpdater(input: unknown): UpdaterAnswer;
export function runUpdater(input: unknown) {
  return Effect.runSync(updaterRequest(input));
}
