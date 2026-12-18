import type { ESTree } from '@oxlint/plugins';

export type FunctionNode = ESTree.Function | ESTree.ArrowFunctionExpression;

export function isNode(value: unknown): value is ESTree.Node {
  return typeof value === 'object' && value !== null
    && typeof (value as { type?: unknown }).type === 'string';
}

export function isFunctionNode(node: ESTree.Node): node is FunctionNode {
  return node.type === 'FunctionDeclaration'
    || node.type === 'FunctionExpression'
    || node.type === 'ArrowFunctionExpression';
}

export function functionName(node: FunctionNode): string | undefined {
  if (node.type !== 'ArrowFunctionExpression' && node.id !== null) return node.id.name;
  const parent = node.parent;
  if (parent.type === 'VariableDeclarator' && parent.init === node && parent.id.type === 'Identifier') {
    return parent.id.name;
  }
  if (parent.type === 'Property' && parent.value === node) {
    if (parent.key.type === 'Identifier') return parent.key.name;
    if (parent.key.type === 'Literal' && typeof parent.key.value === 'string') return parent.key.value;
  }
  if (parent.type === 'MethodDefinition' && parent.value === node) {
    if (parent.key.type === 'Identifier') return parent.key.name;
    if (parent.key.type === 'Literal' && typeof parent.key.value === 'string') return parent.key.value;
  }
  return undefined;
}

export function memberProperty(node: ESTree.MemberExpression): string | undefined {
  if (!node.computed && node.property.type === 'Identifier') return node.property.name;
  if (
    node.computed
    && node.property.type === 'Literal'
    && 'value' in node.property
    && typeof node.property.value === 'string'
  ) {
    return node.property.value;
  }
  return undefined;
}

export function expressionPath(node: ESTree.Node): string | undefined {
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'MemberExpression') {
    const object = expressionPath(node.object);
    const property = memberProperty(node);
    return object !== undefined && property !== undefined ? `${object}.${property}` : undefined;
  }
  return undefined;
}

export function walkInNode(
  root: ESTree.Node,
  visit: (node: ESTree.Node) => void,
  skipNestedFunctions = false,
): void {
  const walk = (node: ESTree.Node) => {
    visit(node);
    const parent = node.parent;
    const values: readonly unknown[] = Object.values(node);
    for (const value of values) {
      if (value === parent) continue;
      if (Array.isArray(value)) {
        const items: readonly unknown[] = value;
        for (const item of items) {
          if (!isNode(item)) continue;
          if (skipNestedFunctions && isFunctionNode(item)) continue;
          walk(item);
        }
      } else if (isNode(value)) {
        if (skipNestedFunctions && isFunctionNode(value)) continue;
        walk(value);
      }
    }
  };
  walk(root);
}
