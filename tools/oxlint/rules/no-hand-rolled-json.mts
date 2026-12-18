import { defineRule, type ESTree } from '@oxlint/plugins';
import {
  expressionPath,
  functionName,
  memberProperty,
  walkInNode,
  type FunctionNode,
} from '../ast.mts';

const JSON_NAME = /json/i;
const CHAR_ACCESSORS = new Set(['charAt', 'charCodeAt', 'codePointAt', 'fromCharCode', 'fromCodePoint']);
const JSON_CHAR_CODES = new Set([34, 91, 92, 93, 123, 125]);
const JSON_SYNTAX_LITERALS = new Set(['"', '\\', '{', '}', '[', ']']);

function isBuiltinCodecCall(node: ESTree.CallExpression): boolean {
  const path = expressionPath(node.callee);
  if (path === 'JSON.parse' || path === 'JSON.stringify') return true;
  if (path !== undefined && path.startsWith('Schema.')) {
    const method = path.slice('Schema.'.length);
    if (/(?:fromJsonString|decode|encode|parseJson)/.test(method)) return true;
  }
  if (node.callee.type === 'MemberExpression' && memberProperty(node.callee) === 'json') {
    return node.arguments.length === 0;
  }
  return false;
}

function delegatesToBuiltin(body: ESTree.Node): boolean {
  let found = false;
  walkInNode(body, (node) => {
    if (node.type === 'CallExpression' && isBuiltinCodecCall(node)) found = true;
  }, true);
  return found;
}

function looksLikeCharacterParser(body: ESTree.Node, name: string | undefined): boolean {
  let hasCharAccess = false;
  let hasLoopOrRecursion = false;
  let hasJsonSyntax = false;
  walkInNode(body, (node) => {
    if (node.type === 'CallExpression') {
      if (node.callee.type === 'MemberExpression') {
        const property = memberProperty(node.callee);
        if (property !== undefined && CHAR_ACCESSORS.has(property)) hasCharAccess = true;
      }
      if (name !== undefined && node.callee.type === 'Identifier' && node.callee.name === name) {
        hasLoopOrRecursion = true;
      }
    }
    if (
      node.type === 'WhileStatement'
      || node.type === 'DoWhileStatement'
      || node.type === 'ForStatement'
      || node.type === 'ForInStatement'
      || node.type === 'ForOfStatement'
    ) {
      hasLoopOrRecursion = true;
    }
    if (node.type === 'Literal' && 'value' in node) {
      if (typeof node.value === 'string' && JSON_SYNTAX_LITERALS.has(node.value)) hasJsonSyntax = true;
      if (typeof node.value === 'number' && JSON_CHAR_CODES.has(node.value)) hasJsonSyntax = true;
    }
  }, true);
  return hasCharAccess && hasLoopOrRecursion && hasJsonSyntax;
}

/** Reject hand-written JSON parsing, serialization or validation helpers. */
export const noHandRolledJsonRule = defineRule({
  meta: {
    type: 'problem',
    docs: {
      description:
        'Reject hand-written JSON parsers, serializers and validators that duplicate JSON.parse/JSON.stringify or Effect Schema.',
    },
    messages: {
      manualJson:
        'Hand-written JSON helper `{{name}}` duplicates `JSON.parse`/`JSON.stringify` or Effect Schema. Fix: decode text with `Schema.fromJsonString(schema)` and `Schema.decodeUnknown*` at the boundary, or call `JSON.parse`/`JSON.stringify` directly.',
      manualJsonParser:
        'This character loop or recursive string parser reimplements JSON parsing. Fix: decode text with `Schema.fromJsonString(schema)` and `Schema.decodeUnknown*` at the boundary, or call `JSON.parse` directly.',
    },
  },
  createOnce(context) {
    const check = (node: FunctionNode) => {
      const body = node.body;
      if (!body) return;
      const name = functionName(node);
      const delegates = delegatesToBuiltin(body);
      if (name !== undefined && JSON_NAME.test(name) && !delegates) {
        context.report({ node, messageId: 'manualJson', data: { name } });
        return;
      }
      if (!delegates && looksLikeCharacterParser(body, name)) {
        context.report({ node, messageId: 'manualJsonParser' });
      }
    };
    return {
      ArrowFunctionExpression: check,
      FunctionDeclaration: check,
      FunctionExpression: check,
    };
  },
});
