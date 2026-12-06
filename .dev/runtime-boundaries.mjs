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
  if (file.startsWith('src/recording/')) {
    return target.startsWith('src/recording/') || target.startsWith('src/core/') ||
      file === 'src/recording/format.ts' && target === '@cfworker/json-schema';
  }
  if (file.startsWith('src/adapters/r2/')) {
    return target.startsWith('src/adapters/r2/') || target === 'src/recording/format.ts' ||
      typeOnly && target === 'src/recording/model.ts';
  }
  if (file.startsWith('adapters/filesystem/')) {
    return target.startsWith('adapters/filesystem/') ||
      ['node:fs', 'node:fs/promises', 'node:crypto', 'node:path', '@typicalday/owenflow/recording/format'].includes(target) ||
      typeOnly && target === '@typicalday/owenflow/recording';
  }
  if (file.startsWith('hosts/create-order/')) {
    if (file === 'hosts/create-order/invocation.mjs') return [
      '@typicalday/owenflow', '@typicalday/owenflow/recording',
      'examples/create-order/create-order.ts', 'examples/create-order/workflows/order/workflow.ts',
    ].includes(target);
    if (file === 'hosts/create-order/http.mjs') return target === 'hono' || target === 'hosts/create-order/invocation.mjs';
    if (file === 'hosts/create-order/cli.mjs') return target === 'hosts/create-order/invocation.mjs';
    if (file === 'hosts/create-order/main.mjs') return [
      'node:events', 'node:http', 'node:os', 'node:path', 'node:stream', '@typicalday/owenflow/adapters/filesystem',
      'hosts/create-order/http.mjs', 'hosts/create-order/cli.mjs', 'hosts/create-order/capture.mjs',
    ].includes(target);
  }
  if (file.startsWith('tools/inspector/')) {
    if (file === 'tools/inspector/server.mjs') return [
      'node:fs/promises', 'node:http', 'node:path', 'adapters/filesystem/store.mjs',
    ].includes(target);
    if (file === 'tools/inspector/cli.mjs') return [
      'node:util', 'tools/inspector/server.mjs', 'adapters/filesystem/store.mjs',
    ].includes(target);
    return ['tools/inspector/ui.mjs', 'tools/inspector/graph.mjs', 'tools/inspector/record.mjs'].includes(target);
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
    } else if (ts.isImportEqualsDeclaration(node) || ts.isCallExpression(node) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword || ts.isIdentifier(node.expression) &&
          ['require', 'eval', 'Function'].includes(node.expression.text))) {
      reject(node, 'Use a statically declared layer dependency.');
    } else if (file.startsWith('tools/inspector/') && ts.isIdentifier(node) &&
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
    'adapters/**/*.{mjs,mts}', 'hosts/create-order/**/*.mjs', 'tools/inspector/**/*.mjs'], { cwd: root });
  const findings = files.flatMap((file) => runtimeBoundaryFindings(file, readFileSync(join(root, file), 'utf8')));
  if (findings.length) {
    console.error(findings.join('\n'));
    process.exitCode = 1;
  }
}
