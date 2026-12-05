import { isLocalIdentifier, isNonReferenceIdentifier, memberName, ts } from './step-boundaries.mjs';

const nodeFlags = new Set(['--disable-warning=ExperimentalWarning', '--experimental-strip-types']);
const forbiddenNames = new Set([
  'Buffer', 'Function', 'Proxy', 'Reflect', 'WebAssembly', '__dirname', '__filename', 'eval',
  'global', 'globalThis', 'module', 'require',
]);
const forbiddenMembers = new Set([
  '__proto__', 'constructor', 'prototype', 'getPrototypeOf', 'setPrototypeOf', 'getOwnPropertyDescriptor',
  'getOwnPropertyDescriptors', 'loadEnvFile', 'mock',
]);

const unitGlobals = new Set([
  'AbortController', 'AbortSignal', 'Array', 'Boolean', 'Error', 'Infinity', 'JSON', 'Math',
  'NaN', 'Number', 'Object', 'Promise', 'Readonly', 'ReadonlyArray', 'RegExp', 'Set', 'String',
  'undefined', 'unknown',
]);
const unitForbiddenMembers = new Set([
  '__proto__', 'bind', 'call', 'apply', 'arguments', 'caller', 'constructor', 'prototype',
  'getPrototypeOf', 'setPrototypeOf', 'getOwnPropertyDescriptor', 'getOwnPropertyDescriptors', 'mock', 'module',
]);

function imports(checker, module, node, entry, name) {
  if (!ts.isIdentifier(node)) return false;
  const binding = module.bindings.get(node.text);
  return binding?.external === entry && binding.name === name && !binding.typeOnly &&
    checker.getSymbolAtLocation(node)?.declarations?.some((declaration) =>
      ts.isImportSpecifier(declaration) || ts.isImportClause(declaration));
}

function isSpawnOptions(argument) {
  if (!argument) return true;
  if (!ts.isObjectLiteralExpression(argument) || argument.properties.length !== 1) return false;
  const [entry] = argument.properties;
  return ts.isPropertyAssignment(entry) && ts.isIdentifier(entry.name) && entry.name.text === 'encoding' &&
    ts.isStringLiteral(entry.initializer) && entry.initializer.text === 'utf8';
}

export function inspectAcceptance(module, modules, applicationModule) {
  const program = ts.createProgram([module.source.fileName], { noResolve: true, noLib: true, allowJs: true, types: [] });
  const source = program.getSourceFile(module.source.fileName);
  if (!source) {
    module.report(0, 'Could not parse acceptance suite.');
    return;
  }
  const checker = program.getTypeChecker();
  const restrict = (node, message) => module.report(node.getStart(source), message);
  const checkedEntrypoints = new Set();
  const checkedMeta = new Set();
  const executions = module.executedAdapters = new Set();

  function cliEntry(node) {
    if (!ts.isCallExpression(node) || !imports(checker, module, node.expression, 'node:url', 'fileURLToPath') ||
        node.arguments.length !== 1) return undefined;
    const [url] = node.arguments;
    if (!ts.isNewExpression(url) || !ts.isIdentifier(url.expression) || url.expression.text !== 'URL' ||
        checker.getSymbolAtLocation(url.expression) || url.arguments?.length !== 2) return undefined;
    const [path, base] = url.arguments;
    if (!ts.isStringLiteral(path) || !ts.isPropertyAccessExpression(base) || base.name.text !== 'url' ||
        !ts.isMetaProperty(base.expression) || base.expression.keywordToken !== ts.SyntaxKind.ImportKeyword) return undefined;
    const adapter = applicationModule(module.path, path.text, modules);
    if (!modules.get(adapter)?.cliEntry) return undefined;
    return { adapter, meta: base.expression };
  }

  function spawn(call) {
    const [binary, argv, options] = call.arguments;
    if (call.arguments.length < 2 || call.arguments.length > 3 || !ts.isPropertyAccessExpression(binary) ||
        binary.name.text !== 'execPath' || !ts.isIdentifier(binary.expression) || binary.expression.text !== 'process' ||
        checker.getSymbolAtLocation(binary.expression) || !isSpawnOptions(options)) return false;
    if (!ts.isArrayLiteralExpression(argv) || argv.elements.some(ts.isSpreadElement)) return false;
    const cli = argv.elements.find((argument) => !ts.isStringLiteral(argument) || !nodeFlags.has(argument.text));
    const entry = cli && cliEntry(cli);
    if (!entry) return false;
    checkedEntrypoints.add(binary.expression);
    checkedMeta.add(entry.meta);
    executions.add(entry.adapter);
    return true;
  }

  let registersTest = false;
  function findEntrypoints(node) {
    if (ts.isCallExpression(node)) {
      if (imports(checker, module, node.expression, 'node:child_process', 'spawnSync') && !spawn(node)) {
        restrict(node, 'Launch only a literal registered CLI adapter with the approved Node options.');
      }
      if (['default', 'test', 'it'].some((name) =>
        imports(checker, module, node.expression, 'node:test', name))) registersTest = true;
    }
    ts.forEachChild(node, findEntrypoints);
  }
  findEntrypoints(source);
  if (!registersTest) module.report(0, 'Register an acceptance test with node:test.');

  function inspect(node) {
    if (ts.isImportDeclaration(node)) return;
    if (ts.isMetaProperty(node) && !checkedMeta.has(node)) {
      restrict(node, 'Use import.meta.url only to locate an enrolled CLI adapter.');
    }
    if (ts.isIdentifier(node) && !isNonReferenceIdentifier(node)) {
      if (forbiddenNames.has(node.text) || node.text === 'process' && !checkedEntrypoints.has(node)) {
        restrict(node, `Use explicit acceptance dependencies instead of ambient capability ${node.text}.`);
      }
      if (imports(checker, module, node, 'node:child_process', 'spawnSync') &&
          (!ts.isCallExpression(node.parent) || node.parent.expression !== node)) {
        restrict(node, 'Call spawnSync only to launch a registered CLI adapter.');
      }
    }
    const member = memberName(node);
    if (member && (ts.isIdentifier(member) || ts.isStringLiteral(member)) && forbiddenMembers.has(member.text) ||
        ts.isElementAccessExpression(node) && ts.isStringLiteral(node.argumentExpression) &&
        forbiddenMembers.has(node.argumentExpression.text)) {
      restrict(node, 'Use explicit acceptance dependencies without reflective loading.');
    }
    ts.forEachChild(node, inspect);
  }
  inspect(source);
}

export function inspectUnit(module, modules) {
  const program = ts.createProgram([module.source.fileName], { noResolve: true, noLib: true, allowJs: true, types: [] });
  const source = program.getSourceFile(module.source.fileName);
  if (!source) {
    module.report(0, 'Could not parse unit source.');
    return;
  }
  const checker = program.getTypeChecker();
  module.callsHandler = false;
  module.registersTest = false;
  function visit(node) {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const declarations = checker.getSymbolAtLocation(node.expression)?.declarations;
      if (declarations?.some((entry) => ts.isImportSpecifier(entry) || ts.isImportClause(entry))) {
        const binding = module.bindings.get(node.expression.text);
        if (binding && !binding.typeOnly) {
          if (binding.file === module.owner && binding.name === modules.get(module.owner)?.handler) module.callsHandler = true;
          if (binding.external === 'node:test' && ['default', 'test', 'it'].includes(binding.name)) {
            module.registersTest = true;
          }
        }
      }
    }
    if (ts.isImportDeclaration(node)) return;
    if (ts.isComputedPropertyName(node) || ts.isElementAccessExpression(node) &&
        !ts.isNumericLiteral(node.argumentExpression)) {
      module.report(node.getStart(source), 'Use named properties or literal numeric indices in an isolated unit suite.');
    }
    const member = memberName(node);
    if (member && (ts.isIdentifier(member) || ts.isStringLiteral(member)) && unitForbiddenMembers.has(member.text)) {
      module.report(member.getStart(source), `Member ${member.text} is unavailable in an isolated unit suite.`);
    }
    if (ts.isIdentifier(node) && !isNonReferenceIdentifier(node)) {
      const local = isLocalIdentifier(checker, source, node);
      const approvedGlobal = unitGlobals.has(node.text) ||
        ts.isTypeReferenceNode(node.parent) && [ 'const', 'ReturnType', 'Awaited', 'Parameters', 'Record' ].includes(node.text);
      if ((!local && !approvedGlobal) || ['eval', 'arguments', 'require'].includes(node.text)) {
        module.report(node.getStart(source), `Use a local test binding instead of ambient name ${node.text}.`);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);

}
