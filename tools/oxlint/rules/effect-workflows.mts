import { defineRule } from '@oxlint/plugins';
import { expressionPath, memberProperty, type FunctionNode } from '../ast.mts';

export const effectWorkflowsRule = defineRule({
  meta: {
    type: 'problem',
    messages: {
      detached: 'Use Effect.forkScoped or a scoped FiberSet so the owner can interrupt background work.',
      validation: 'Return a typed ReleaseError from the release workflow so callers can handle invalid input.',
      workflow: 'Compose work with Effect.fn or Effect.gen. Adapt SDK promises with Effect.tryPromise and run the effect at the platform boundary.',
      concurrency: 'Use Effect.all with explicit concurrency, Effect.race, or a scoped fiber instead of unmanaged promises.',
    },
  },
  createOnce(context) {
    function workflow(node: FunctionNode) {
      if (node.async && (node.type === 'FunctionDeclaration' || node.parent.type === 'VariableDeclarator'
        || node.parent.type === 'ExportDefaultDeclaration')) {
        context.report({ node, messageId: 'workflow' });
      }
    }
    return {
      FunctionDeclaration: workflow,
      FunctionExpression: workflow,
      ArrowFunctionExpression: workflow,
      ThrowStatement(node) {
        if (/(?:^|\/)release\/[^/]+\.ts$/.test(context.filename)) context.report({ node, messageId: 'validation' });
      },
      NewExpression(node) {
        if (expressionPath(node.callee) === 'Promise') context.report({ node, messageId: 'concurrency' });
      },
      CallExpression(node) {
        const path = expressionPath(node.callee);
        if (path === 'Effect.forkDetach' || path === 'Effect.forkDaemon') {
          context.report({ node, messageId: 'detached' });
        } else if (path && /^Promise\.(all|allSettled|race|any)$/.test(path)) {
          context.report({ node, messageId: 'concurrency' });
        } else if (node.callee.type === 'MemberExpression' && memberProperty(node.callee) === 'then') {
          context.report({ node, messageId: 'workflow' });
        }
      },
    };
  },
});
