import { defineRule, type ESTree } from '@oxlint/plugins';
import {
  expressionPath,
  functionName,
  memberProperty,
  walkInNode,
  type FunctionNode,
} from '../ast.mts';

const VERSION_COMPONENTS = new Set(['major', 'minor', 'patch']);
const VERSION_MEMBERS = new Set(['version', 'tag']);
const ORDERING_OPERATORS = new Set(['<', '<=', '>', '>=']);
const SEMVER_CALL = /(?:^|\.)semver\.(?:order|compare|rcompare|satisfies|gt|gte|lt|lte|eq|neq)$/i;
const VERSION_LIKE_RECEIVER = /version|semver|release|tag/i;
const STRONG_VERSION_RECEIVER = /version|semver/i;
const COMPARATOR_NAME = /(?:compare|sort|order).*(?:version|semver|release)|(?:version|semver|release).*(?:compare|sort|order)/i;

interface BodyAnalysis {
  hasComponent: boolean;
  hasVersionMember: boolean;
  hasSplitDot: boolean;
  hasLocaleCompare: boolean;
  hasVersionOrdering: boolean;
  hasComponentComparison: boolean;
}

function isSemverCall(node: ESTree.CallExpression): boolean {
  const path = expressionPath(node.callee);
  return path !== undefined && SEMVER_CALL.test(path);
}

function containsSemverCall(body: ESTree.Node): boolean {
  let found = false;
  walkInNode(body, (node) => {
    if (node.type === 'CallExpression' && isSemverCall(node)) found = true;
  }, true);
  return found;
}

function propertyOf(node: ESTree.Node): string | undefined {
  return node.type === 'MemberExpression' ? memberProperty(node) : undefined;
}

function isDotLiteral(node: ESTree.Node | undefined): boolean {
  return node?.type === 'Literal'
    && 'value' in node
    && typeof node.value === 'string'
    && node.value === '.';
}

function sameComponentPair(left: ESTree.Node, right: ESTree.Node): boolean {
  const leftProperty = propertyOf(left);
  return leftProperty !== undefined
    && VERSION_COMPONENTS.has(leftProperty)
    && leftProperty === propertyOf(right);
}

function hasVersionMember(node: ESTree.Node): boolean {
  const property = propertyOf(node);
  return property !== undefined && VERSION_MEMBERS.has(property);
}

function analyzeBody(body: ESTree.Node): BodyAnalysis {
  const analysis: BodyAnalysis = {
    hasComponent: false,
    hasVersionMember: false,
    hasSplitDot: false,
    hasLocaleCompare: false,
    hasVersionOrdering: false,
    hasComponentComparison: false,
  };
  walkInNode(body, (node) => {
    if (node.type === 'MemberExpression') {
      const property = memberProperty(node);
      if (property !== undefined && VERSION_COMPONENTS.has(property)) analysis.hasComponent = true;
      if (property !== undefined && VERSION_MEMBERS.has(property)) analysis.hasVersionMember = true;
    }
    if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression') {
      const property = memberProperty(node.callee);
      if (property === 'split' && isDotLiteral(node.arguments[0])) analysis.hasSplitDot = true;
      if (property === 'localeCompare') analysis.hasLocaleCompare = true;
    }
    if (node.type === 'BinaryExpression') {
      if (
        (ORDERING_OPERATORS.has(node.operator) || node.operator === '-')
        && sameComponentPair(node.left, node.right)
      ) {
        analysis.hasComponentComparison = true;
      }
      if (ORDERING_OPERATORS.has(node.operator) && (hasVersionMember(node.left) || hasVersionMember(node.right))) {
        analysis.hasVersionOrdering = true;
      }
    }
  }, true);
  return analysis;
}

/** Reject manual semver comparison and sorting instead of Bun.semver.order. */
export const preferBunSemverRule = defineRule({
  meta: {
    type: 'problem',
    docs: {
      description:
        'Reject hand-written semver comparison and sorting helpers; use Bun.semver.order.',
    },
    messages: {
      manualSemverComparison:
        'This manual version comparison reimplements semver ordering and can sort prereleases or multi-digit parts incorrectly. Fix: use `Bun.semver.order(left.version, right.version)` or `.sort(Bun.semver.order)`.',
      manualSemverCompare:
        'Version comparator `{{name}}` reimplements semver ordering. Fix: delegate to `Bun.semver.order` instead of comparing version fields or splitting version strings.',
      manualSemverLocaleCompare:
        'Comparing `version` or `tag` strings with localeCompare uses non-semver order. Fix: use `Bun.semver.order(left.version, right.version)`.',
      manualSemverSort:
        'This sorts version-like values without `Bun.semver.order`, so JavaScript uses lexical or custom ordering instead of semver ordering. Fix: pass `Bun.semver.order` or a comparator that delegates to `Bun.semver.order`.',
    },
  },
  createOnce(context) {
    const checkComparatorFunction = (node: FunctionNode) => {
      const name = functionName(node);
      const body = node.body;
      if (name === undefined || !body || !COMPARATOR_NAME.test(name)) return;
      if (containsSemverCall(body)) return;
      const analysis = analyzeBody(body);
      if (analysis.hasComponentComparison || analysis.hasVersionOrdering) return;
      if (analysis.hasLocaleCompare && analysis.hasVersionMember) return;
      if (analysis.hasComponent || analysis.hasSplitDot || analysis.hasLocaleCompare) {
        context.report({ node, messageId: 'manualSemverCompare', data: { name } });
      }
    };

    return {
      ArrowFunctionExpression: checkComparatorFunction,
      FunctionDeclaration: checkComparatorFunction,
      FunctionExpression: checkComparatorFunction,
      BinaryExpression(node) {
        const isComponentComparison = (ORDERING_OPERATORS.has(node.operator) || node.operator === '-')
          && sameComponentPair(node.left, node.right);
        const isVersionOrdering = ORDERING_OPERATORS.has(node.operator)
          && (hasVersionMember(node.left) || hasVersionMember(node.right));
        if (isComponentComparison || isVersionOrdering) {
          context.report({ node, messageId: 'manualSemverComparison' });
        }
      },
      CallExpression(node) {
        if (node.callee.type !== 'MemberExpression') return;
        const method = memberProperty(node.callee);
        if (method === 'localeCompare') {
          const argument = node.arguments[0];
          if (hasVersionMember(node.callee.object) || (argument !== undefined && hasVersionMember(argument))) {
            context.report({ node, messageId: 'manualSemverLocaleCompare' });
          }
          return;
        }
        if (method !== 'sort' && method !== 'toSorted') return;
        const receiverText = context.sourceCode.getText(node.callee.object);
        const versionLike = VERSION_LIKE_RECEIVER.test(receiverText);
        if (node.arguments.length === 0) {
          if (versionLike) context.report({ node, messageId: 'manualSemverSort' });
          return;
        }
        const comparator = node.arguments[0];
        if (
          comparator === undefined
          || (comparator.type !== 'ArrowFunctionExpression' && comparator.type !== 'FunctionExpression')
        ) {
          return;
        }
        const comparatorBody = comparator.body;
        if (!comparatorBody) return;
        if (containsSemverCall(comparatorBody)) return;
        const analysis = analyzeBody(comparatorBody);
        if (analysis.hasComponentComparison || analysis.hasVersionOrdering) return;
        if (analysis.hasLocaleCompare && analysis.hasVersionMember) return;
        const strongVersionReceiver = STRONG_VERSION_RECEIVER.test(receiverText);
        if (
          analysis.hasComponent
          || analysis.hasSplitDot
          || (versionLike && (analysis.hasLocaleCompare || strongVersionReceiver))
        ) {
          context.report({ node, messageId: 'manualSemverSort' });
        }
      },
    };
  },
});
