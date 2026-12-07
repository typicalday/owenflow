import { globSync, readFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

// New capabilities require an explicit change to the layer that is allowed to use them.
function permits(file, specifier, typeOnly) {
  const target = specifier.startsWith('.') ? posix.join(dirname(file), specifier) : specifier;
  if (file.startsWith('src/core/')) {
    return target.startsWith('src/core/') || (typeOnly && target === 'src/recording/model.ts') ||
      (file === 'src/core/schema.ts' || typeOnly) && target === '@cfworker/json-schema';
  }
  if (file === 'src/recording/model.ts') return false;
  if (file === 'src/recording/byte-budget.ts') return typeOnly && target === 'src/recording/model.ts';
  if (file === 'src/recording/consistency.ts') {
    return target === 'src/recording/byte-budget.ts' || typeOnly && target === 'src/recording/model.ts';
  }
  if (file === 'src/recording/format.ts') return [
    '@cfworker/json-schema', 'src/core/json.ts', 'src/recording/consistency.ts',
    'src/recording/invocation-record.schema.json',
  ].includes(target) || typeOnly && target === 'src/recording/model.ts';
  if (file.startsWith('src/recording/')) return target.startsWith('src/recording/') || target.startsWith('src/core/');
  if (file.startsWith('src/adapters/r2/')) {
    return target.startsWith('src/adapters/r2/') || target === 'src/recording/format.ts' ||
      typeOnly && target === 'src/recording/model.ts';
  }
  if (file.startsWith('packages/inspect/filesystem/')) {
    return target.startsWith('packages/inspect/filesystem/') ||
      ['node:fs', 'node:fs/promises', 'node:crypto', 'node:path', '@typicalday/owenflow/recording/format'].includes(target) ||
      typeOnly && target === '@typicalday/owenflow/recording';
  }
  if (file.startsWith('hosts/create-order/')) {
    if (file === 'hosts/create-order/invocation.ts') return [
      '@typicalday/owenflow/recording',
      'examples/create-order/create-order.ts', 'examples/create-order/workflows/order/workflow.ts',
    ].includes(target);
    if (typeOnly && ['hosts/create-order/http.ts', 'hosts/create-order/cli.ts'].includes(file) &&
        target === '@typicalday/owenflow/recording') return true;
    if (file === 'hosts/create-order/http.ts') return ['hono', '@typicalday/owenflow', 'hosts/create-order/invocation.ts'].includes(target);
    if (file === 'hosts/create-order/cli.ts') return ['node:fs', 'node:url', '@typicalday/owenflow', 'hosts/create-order/invocation.ts'].includes(target);
    if (file === 'hosts/create-order/main.mjs') return [
      'node:events', 'node:http', 'node:os', 'node:path', 'node:stream', '@typicalday/owenflow-inspect/filesystem',
      'hosts/create-order/http.ts', 'hosts/create-order/cli.ts', 'hosts/create-order/capture.mjs',
    ].includes(target);
  }
  if (file.startsWith('packages/inspect/ui/')) {
    if (file === 'packages/inspect/ui/server.mjs') return [
      'node:fs/promises', 'node:http', 'node:path', 'packages/inspect/filesystem/store.mjs',
    ].includes(target);
    if (file === 'packages/inspect/ui/cli.mjs') return [
      'node:util', 'packages/inspect/ui/server.mjs', 'packages/inspect/filesystem/store.mjs',
    ].includes(target);
    return ['packages/inspect/ui/ui.mjs', 'packages/inspect/ui/graph.mjs', 'packages/inspect/ui/record.mjs'].includes(target);
  }
  return false;
}

export function runtimeBoundaryFindings(file, text) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const findings = [];
  function reject(node, message) {
    const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
    findings.push(`${file}:${line + 1}: ${message}`);
  }
  function visit(node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const module = node.moduleSpecifier;
      const typeOnly = ts.isImportDeclaration(node) ? node.importClause?.isTypeOnly : node.isTypeOnly;
      if (module && (!ts.isStringLiteral(module) || !permits(file, module.text, typeOnly))) {
        reject(node, `Import outside the approved layer: ${module.getText(source)}`);
      }
    } else if (ts.isImportTypeNode(node)) {
      const module = ts.isLiteralTypeNode(node.argument) && node.argument.literal;
      if (!module || !ts.isStringLiteral(module) || !permits(file, module.text, true)) {
        reject(node, `Import outside the approved layer: ${node.argument.getText(source)}`);
      }
    } else if (ts.isImportEqualsDeclaration(node) || ts.isCallExpression(node) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword || ts.isIdentifier(node.expression) &&
          ['require', 'eval', 'Function'].includes(node.expression.text))) {
      reject(node, 'Use a statically declared layer dependency.');
    } else if (file.startsWith('packages/inspect/ui/') && ts.isIdentifier(node) &&
        ['innerHTML', 'outerHTML', 'insertAdjacentHTML'].includes(node.text)) {
      reject(node, 'Render recorded values as text.');
    } else if (file.startsWith('src/') && ts.isIdentifier(node) &&
        ['fetch', 'XMLHttpRequest', 'WebSocket', 'process', 'console', 'setTimeout', 'setInterval'].includes(node.text)) {
      reject(node, 'Keep transport, logging, and background tasks in the host.');
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return findings;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const files = globSync(['src/core/**/*.ts', 'src/recording/**/*.ts', 'src/adapters/**/*.ts',
    'packages/inspect/**/*.{mjs,mts}', 'hosts/create-order/**/*.{mjs,ts}'], { cwd: root });
  const findings = files.flatMap((file) => runtimeBoundaryFindings(file, readFileSync(join(root, file), 'utf8')));
  if (findings.length) {
    console.error(findings.join('\n'));
    process.exitCode = 1;
  }
}
