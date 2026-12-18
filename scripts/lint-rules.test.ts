import { RuleTester } from 'oxlint/plugins-dev';
import { noHandRolledJsonRule } from '../tools/oxlint/rules/no-hand-rolled-json.mts';
import { preferBunSemverRule } from '../tools/oxlint/rules/prefer-bun-semver.mts';
import { preferSchemaJsonRule } from '../tools/oxlint/rules/prefer-schema-json.mts';

const tester = new RuleTester({
  languageOptions: { parserOptions: { lang: 'ts' } },
});

tester.run('repo-policy/no-hand-rolled-json', noHandRolledJsonRule, {
  valid: [
    'function parseJson(text: string) { return JSON.parse(text); }',
    'function formatJson(value: unknown) { return JSON.stringify(value, null, 2); }',
    'function parseJson(text: string, schema: Schema.Schema<unknown>) { return Schema.decodeUnknownOption(Schema.fromJsonString(schema))(text); }',
    'async function readJson(url: string) { const response = await fetch(url); return response.json(); }',
    'function parseVersion(value: string) { return value.split(".").map(Number); }',
  ],
  invalid: [
    {
      code: 'function parseJson(text: string) { return text.trim().length > 0 ? { text } : undefined; }',
      errors: [{ messageId: 'manualJson', data: { name: 'parseJson' } }],
    },
    {
      code: 'const isJsonObject = (value: unknown) => typeof value === "object" && value !== null;',
      errors: [{ messageId: 'manualJson', data: { name: 'isJsonObject' } }],
    },
    {
      code: 'function stringifyJson(value: unknown) { return String(value); }',
      errors: [{ messageId: 'manualJson', data: { name: 'stringifyJson' } }],
    },
    {
      code: 'function decodeText(text: string) { let index = 0; while (index < text.length) { if (text.charCodeAt(index) === 34) break; index += 1; } return 0; }',
      errors: [{ messageId: 'manualJsonParser' }],
    },
    {
      code: 'function parseObject(text: string) { return text.charCodeAt(0) === 34 ? parseObject(text.slice(1)) : 0; }',
      errors: [{ messageId: 'manualJsonParser' }],
    },
  ],
});

tester.run('repo-policy/prefer-schema-json', preferSchemaJsonRule, {
  valid: [
    'const decoded = Schema.decodeUnknownOption(Schema.fromJsonString(schema))(text);',
    'const encoded = JSON.stringify(value);',
    'const decoded = Schema.decodeUnknownOption(Schema.fromJsonString(schema))(responseText);',
  ],
  invalid: [
    {
      code: 'const value = JSON.parse(text);',
      errors: [{ messageId: 'schemaJson' }],
    },
    {
      code: 'const value = globalThis.JSON.parse(text);',
      errors: [{ messageId: 'schemaJson' }],
    },
    {
      code: 'const value = JSON["parse"](text);',
      errors: [{ messageId: 'schemaJson' }],
    },
  ],
});

tester.run('repo-policy/prefer-bun-semver', preferBunSemverRule, {
  valid: [
    'const sorted = versions.sort(Bun.semver.order);',
    'const sorted = versions.sort((left, right) => Bun.semver.order(left, right));',
    'function compareVersions(left: ReleaseVersion, right: ReleaseVersion) { return Bun.semver.order(left.version, right.version); }',
    'const sorted = values.filter((n) => n > 0).sort((a, b) => a - b);',
    'const sorted = releases.sort((a, b) => a.createdAt - b.createdAt);',
    'const sameBase = release.major === latest.major && release.minor === latest.minor;',
    'const code = parsed.major * 10000 + parsed.minor * 100 + parsed.patch;',
    'if (parsed.minor >= 100 || parsed.patch >= 100) throw new Error("too large");',
  ],
  invalid: [
    {
      code: 'function compareVersions(left: ReleaseVersion, right: ReleaseVersion) { if (left.major > right.major) return 1; return -1; }',
      errors: [{ messageId: 'manualSemverComparison' }],
    },
    {
      code: 'function compareVersions(left: ReleaseVersion, right: ReleaseVersion) { return left.major - right.major; }',
      errors: [{ messageId: 'manualSemverComparison' }],
    },
    {
      code: 'function compareVersions(left: ReleaseVersion, right: ReleaseVersion) { return left.version.localeCompare(right.version); }',
      errors: [{ messageId: 'manualSemverLocaleCompare' }],
    },
    {
      code: 'const isNewer = (left: ReleaseVersion, right: ReleaseVersion) => left.minor > right.minor;',
      errors: [{ messageId: 'manualSemverComparison' }],
    },
    {
      code: 'function compareReleases(left: ReleaseVersion, right: ReleaseVersion) { const a = left.version.split("."); const b = right.version.split("."); return a[0] === b[0] ? 0 : 1; }',
      errors: [{ messageId: 'manualSemverCompare', data: { name: 'compareReleases' } }],
    },
    {
      code: 'versions.sort((a, b) => a.localeCompare(b));',
      errors: [{ messageId: 'manualSemverSort' }],
    },
    {
      code: 'tags.sort();',
      errors: [{ messageId: 'manualSemverSort' }],
    },
    {
      code: 'versions.sort((a, b) => a - b);',
      errors: [{ messageId: 'manualSemverSort' }],
    },
    {
      code: 'releases.sort((a, b) => a.version.localeCompare(b.version));',
      errors: [{ messageId: 'manualSemverLocaleCompare' }],
    },
    {
      code: 'versions.sort((a, b) => a.split(".")[0] === b.split(".")[0] ? 0 : 1);',
      errors: [{ messageId: 'manualSemverSort' }],
    },
  ],
});
