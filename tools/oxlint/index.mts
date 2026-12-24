import { effectWorkflowsRule } from './rules/effect-workflows.mts';
import { eslintCompatPlugin } from '@oxlint/plugins';
import { noHandRolledJsonRule } from './rules/no-hand-rolled-json.mts';
import { preferBunSemverRule } from './rules/prefer-bun-semver.mts';
import { preferSchemaJsonRule } from './rules/prefer-schema-json.mts';

/** Local lint rules that keep release tooling on built-in JSON and semver APIs. */
const repoPolicyPlugin = eslintCompatPlugin({
  meta: { name: 'repo-policy' },
  rules: {
    'effect-workflows': effectWorkflowsRule,
    'no-hand-rolled-json': noHandRolledJsonRule,
    'prefer-bun-semver': preferBunSemverRule,
    'prefer-schema-json': preferSchemaJsonRule,
  },
});

export default repoPolicyPlugin;
