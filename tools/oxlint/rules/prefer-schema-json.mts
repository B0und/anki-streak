import { defineRule } from '@oxlint/plugins';
import { expressionPath } from '../ast.mts';

/** Require Effect Schema decoding instead of raw JSON.parse at app boundaries. */
export const preferSchemaJsonRule = defineRule({
  meta: {
    type: 'problem',
    docs: {
      description:
        'Prefer Schema.fromJsonString with a schema over raw JSON.parse so decoded values are validated at the boundary.',
    },
    messages: {
      schemaJson:
        '`JSON.parse` returns an unvalidated value. Fix: parse JSON with `Schema.fromJsonString(schema)` and `Schema.decodeUnknownOption`/`Schema.decodeUnknownSync` at the boundary. Use raw `JSON.parse` only in generated code, tests or the lightweight NSH runtime.',
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        const path = expressionPath(node.callee);
        if (path === 'JSON.parse' || path?.endsWith('.JSON.parse')) {
          context.report({ node, messageId: 'schemaJson' });
        }
      },
    };
  },
});
