import { execFileSync } from 'node:child_process';
import { existsSync, globSync, readFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const sourceRoots = new Set(['src', 'packages', 'examples', 'tools', 'test', '.dev', '.github']);

export function repositoryLayoutFindings(files) {
  return files.filter((file) => /\.[cm]?[jt]sx?$/iu.test(file) && !sourceRoots.has(file.split('/')[0]))
    .map((file) => `${file}: put this source with its owning example, package, or repository tool.`);
}

function repositoryFiles(root) {
  if (existsSync(join(root, '.git'))) {
    return execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
      cwd: root, encoding: 'utf8',
    }).split('\0');
  }
  return globSync('**/*.{js,ts,mjs,mts,cjs,cts,jsx,tsx}', {
    cwd: root, exclude: ['**/node_modules', '**/dist', '.owenloop'],
  });
}

// New capabilities require an explicit change to the layer that is allowed to use them.
function permits(file, specifier, typeOnly) {
  const target = specifier.startsWith('.') ? posix.join(dirname(file), specifier) : specifier;
  if (file.startsWith('src/core/')) {
    return target.startsWith('src/core/') || (typeOnly && target === 'src/recording/types.ts') ||
      (file === 'src/core/schema.ts' || typeOnly) && target === '@cfworker/json-schema';
  }
  if (file === 'src/recording/types.ts') return false;
  if (file === 'src/recording/byte-budget.ts') return typeOnly && target === 'src/recording/types.ts';
  if (file === 'src/recording/consistency.ts') {
    return target === 'src/recording/byte-budget.ts' || typeOnly && target === 'src/recording/types.ts';
  }
  if (file === 'src/recording/format.ts') return [
    '@cfworker/json-schema', 'src/core/json.ts', 'src/recording/consistency.ts',
    'src/recording/invocation-record.schema.json',
  ].includes(target) || typeOnly && target === 'src/recording/types.ts';
  if (file.startsWith('src/recording/')) return target.startsWith('src/recording/') || target.startsWith('src/core/');
  if (file.startsWith('src/adapters/r2/')) {
    return target.startsWith('src/adapters/r2/') || target === 'src/recording/format.ts' ||
      typeOnly && target === 'src/recording/types.ts';
  }
  if (file.startsWith('packages/inspect/filesystem/')) {
    return target.startsWith('packages/inspect/filesystem/') ||
      ['node:fs', 'node:fs/promises', 'node:crypto', 'node:path', '@typicalday/owenflow/recording/format'].includes(target) ||
      typeOnly && target === '@typicalday/owenflow/recording';
  }
  if (file === 'packages/inspect/server.mjs') return [
    'node:fs/promises', 'node:http', 'node:path', 'packages/inspect/filesystem/store.mjs',
  ].includes(target);
  if (file === 'packages/inspect/cli.mjs') return [
    'node:util', 'packages/inspect/server.mjs', 'packages/inspect/filesystem/store.mjs',
  ].includes(target);
  if (file.startsWith('packages/inspect/ui/')) {
    return ['packages/inspect/ui/dom.mjs', 'packages/inspect/ui/graph.mjs', 'packages/inspect/ui/record.mjs'].includes(target);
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
  if (file === 'src/recording/types.ts') {
    for (const statement of source.statements) {
      if (!ts.isInterfaceDeclaration(statement) && !ts.isTypeAliasDeclaration(statement)) {
        reject(statement, 'Use only interfaces and type aliases in the recording contracts.');
      }
    }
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
    'packages/inspect/**/*.{mjs,mts}'], { cwd: root, exclude: ['packages/inspect/test/**'] });
  const findings = [
    ...repositoryLayoutFindings(repositoryFiles(root)),
    ...files.flatMap((file) => runtimeBoundaryFindings(file, readFileSync(join(root, file), 'utf8'))),
  ];
  if (findings.length) {
    console.error(findings.join('\n'));
    process.exitCode = 1;
  }
}
