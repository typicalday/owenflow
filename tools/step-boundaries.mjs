import { relative } from 'node:path';

const { default: ts } = await import('typescript').catch((error) => {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
  throw new Error('Install TypeScript in the trusted policy tool installation to run the Owenflow step checker.', { cause: error });
});

export { ts };

const globalConstants = new Set(['Infinity', 'NaN', 'undefined']);
const primitiveConversions = new Set(['Boolean', 'Number', 'String']);
const globalTypes = new Set([
  'AbortSignal', 'Array', 'Awaited', 'Error', 'Exclude', 'Extract', 'NonNullable', 'Omit',
  'Parameters', 'Partial', 'Pick', 'Readonly', 'ReadonlyArray', 'Record', 'Required', 'ReturnType',
]);
const staticOperations = new Map([
  ['Array', new Set(['from', 'isArray', 'of'])],
  ['Math', new Set(['abs', 'ceil', 'floor', 'max', 'min', 'round', 'trunc'])],
  ['Number', new Set(['isFinite', 'isInteger', 'isNaN', 'isSafeInteger'])],
]);
const restrictedMembers = new Set([
  '__proto__', 'addEventListener', 'apply', 'arguments', 'bind', 'call', 'callee', 'caller',
  'constructor', 'dispatchEvent', 'onabort', 'prototype', 'reason', 'removeEventListener', 'throwIfAborted',
]);

function createProgram(file) {
  return ts.createProgram([file], { noResolve: true, noLib: true, types: [] });
}

export function memberName(node) {
  if (ts.isPropertyAccessExpression(node)) return node.name;
  if (ts.isBindingElement(node)) return node.propertyName ?? node.name;
  if (ts.isPropertyAssignment(node) || ts.isMethodDeclaration(node) ||
      ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node)) return node.name;
  return undefined;
}

export function isNonReferenceIdentifier(node) {
  const parent = node.parent;
  return (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
    (ts.isQualifiedName(parent) && parent.right === node) ||
    (ts.isBindingElement(parent) && parent.propertyName === node) ||
    ((ts.isPropertyAssignment(parent) || ts.isMethodDeclaration(parent) ||
      ts.isGetAccessorDeclaration(parent) || ts.isSetAccessorDeclaration(parent) ||
      ts.isPropertySignature(parent) || ts.isMethodSignature(parent)) && parent.name === node) ||
    ts.isLabeledStatement(parent) || ts.isBreakOrContinueStatement(parent) ||
    ts.isExportSpecifier(parent);
}

function referenceSymbol(checker, node) {
  return ts.isShorthandPropertyAssignment(node.parent)
    ? checker.getShorthandAssignmentValueSymbol(node.parent)
    : checker.getSymbolAtLocation(node);
}

export function isLocalIdentifier(checker, source, node) {
  return ts.isIdentifier(node) && referenceSymbol(checker, node)?.declarations?.some(
    (declaration) => declaration.getSourceFile() === source,
  );
}

function isModuleBinding(checker, node) {
  return referenceSymbol(checker, node)?.declarations?.some((declaration) =>
    ts.isFunctionDeclaration(declaration) && ts.isSourceFile(declaration.parent) ||
    ts.isVariableDeclaration(declaration) && ts.isVariableStatement(declaration.parent.parent) &&
    ts.isSourceFile(declaration.parent.parent.parent));
}

function isApprovedGlobalUse(node) {
  const { parent, text } = node;
  if (globalConstants.has(text)) return true;
  if (ts.isTypeReferenceNode(parent) && globalTypes.has(text)) return true;
  if (ts.isNewExpression(parent) && parent.expression === node && text === 'Error') return true;
  if (ts.isCallExpression(parent) && parent.expression === node && primitiveConversions.has(text)) return true;
  return ts.isPropertyAccessExpression(parent) && parent.expression === node &&
    staticOperations.get(text)?.has(parent.name.text) && ts.isCallExpression(parent.parent) &&
    parent.parent.expression === parent;
}

function writeTarget(node) {
  if (ts.isBinaryExpression(node) &&
      node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      node.operatorToken.kind <= ts.SyntaxKind.LastAssignment) return node.left;
  if ((ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
      (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken)) {
    return node.operand;
  }
  if ((ts.isForOfStatement(node) || ts.isForInStatement(node)) &&
      !ts.isVariableDeclarationList(node.initializer)) return node.initializer;
  return undefined;
}

export function isHandlerDeclaration(statement) {
  if (!ts.isVariableStatement(statement) ||
      !(statement.declarationList.flags & ts.NodeFlags.Const) ||
      !statement.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)) return false;
  const [declaration] = statement.declarationList.declarations;
  return statement.declarationList.declarations.length === 1 &&
    ts.isIdentifier(declaration.name) && declaration.initializer !== undefined &&
    (ts.isArrowFunction(declaration.initializer) || ts.isFunctionExpression(declaration.initializer));
}

function isPrivateDeclaration(statement) {
  if (ts.isFunctionDeclaration(statement)) return statement.body !== undefined &&
    !statement.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword);
  if (!ts.isVariableStatement(statement) || !(statement.declarationList.flags & ts.NodeFlags.Const)) return false;
  return statement.declarationList.declarations.every(({ name, initializer }) => {
    if (!ts.isIdentifier(name) || !initializer) return false;
    return ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer) ||
      ts.isStringLiteral(initializer) || ts.isNumericLiteral(initializer) ||
      [ts.SyntaxKind.TrueKeyword, ts.SyntaxKind.FalseKeyword, ts.SyntaxKind.NullKeyword].includes(initializer.kind);
  });
}

function isInputValue(node, checker, context) {
  if (!node || !context) return false;
  if (ts.isIdentifier(node)) {
    return referenceSymbol(checker, node)?.declarations?.some((declaration) => {
      if (!ts.isBindingElement(declaration) || declaration.parent !== context.name) return false;
      const name = declaration.propertyName ?? declaration.name;
      return (ts.isIdentifier(name) || ts.isStringLiteral(name)) && name.text === 'inputs';
    });
  }
  if (ts.isPropertyAccessExpression(node)) {
    if (node.name.text === 'inputs' && ts.isIdentifier(node.expression) &&
        referenceSymbol(checker, node.expression)?.declarations?.includes(context)) return true;
    return isInputValue(node.expression, checker, context);
  }
  return ts.isElementAccessExpression(node) && isInputValue(node.expression, checker, context);
}

function isDataReason(node, checker, context) {
  if (ts.isPropertyAssignment(node)) return true;
  if (ts.isPropertyAccessExpression(node)) return isInputValue(node.expression, checker, context);
  if (!ts.isBindingElement(node)) return false;
  const declaration = node.parent.parent;
  return ts.isVariableDeclaration(declaration) && isInputValue(declaration.initializer, checker, context);
}

export function inspectFile(file, root, { allowedImports, step, privateModule = false, runtimeImports = new Set() }) {
  const findings = [];
  const program = createProgram(file);
  const source = program.getSourceFile(file);
  if (!source) return [`${relative(root, file)}: could not read TypeScript source`];
  const checker = program.getTypeChecker();
  const report = (position, message) => {
    const { line, character } = source.getLineAndCharacterOfPosition(position);
    findings.push(`${relative(root, file)}:${line + 1}:${character + 1}: ${message}`);
  };

  for (const diagnostic of program.getSyntacticDiagnostics(source)) {
    report(diagnostic.start ?? 0, ts.flattenDiagnosticMessageText(diagnostic.messageText, ' '));
  }
  const directives = /^\s*\/\/\s*@ts-(?:ignore|expect-error|nocheck)\b/gmu;
  for (const match of source.text.matchAll(directives)) {
    const comment = match[0].indexOf('//');
    report(match.index + comment, 'Remove the TypeScript suppression directive.');
  }
  for (const directive of [
    ...source.referencedFiles, ...source.typeReferenceDirectives, ...source.libReferenceDirectives,
  ]) {
    report(directive.pos, 'Remove the triple-slash reference.');
  }
  let context;
  if (step || privateModule) {
    let handlers = 0;
    for (const statement of source.statements) {
      if (step && isHandlerDeclaration(statement)) {
        handlers += 1;
        context = statement.declarationList.declarations[0].initializer.parameters[0];
      } else if (!(privateModule && isPrivateDeclaration(statement)) && !ts.isImportDeclaration(statement) &&
               !ts.isTypeAliasDeclaration(statement) && !ts.isInterfaceDeclaration(statement)) {
        report(statement.getStart(source), 'Put helpers and state inside the exported handler. Only type declarations, type imports, and the handler belong at module scope.');
      }
    }
    if (step && handlers !== 1) report(0, 'Export exactly one handler as a const arrow or function expression.');
  }

  function visit(node) {
    const reject = (message) => report(node.getStart(source), message);
    if (ts.isImportDeclaration(node)) {
      const specifier = node.moduleSpecifier;
      if (!ts.isStringLiteral(specifier) || !allowedImports.has(specifier.text)) {
        reject('Import only approved modules. Use the step API and own contracts in steps, or an inventoried step in the workflow.');
      } else if ((step || privateModule) && !node.importClause?.isTypeOnly && !runtimeImports.has(specifier.text)) {
        reject('Use import type for declarative dependencies. Steps can only import runtime values from their own private modules.');
      } else if (!node.importClause?.namedBindings || !ts.isNamedImports(node.importClause.namedBindings) || node.importClause.name) {
        reject('Use named imports so the dependency is explicit.');
      }
      return;
    }
    if (ts.isImportEqualsDeclaration(node) || ts.isImportTypeNode(node) ||
        ts.isExportDeclaration(node) && (step || privateModule || node.moduleSpecifier) ||
        node.kind === ts.SyntaxKind.ImportKeyword) {
      reject('Use approved static imports instead of dynamic imports, import aliases, or re-exports.');
      return;
    }
    if (step || privateModule) {
      const target = writeTarget(node);
      if (ts.isDeleteExpression(node) || target && !isLocalIdentifier(checker, source, target)) {
        reject('Write only to local variables. Writes to members, globals, and destructuring targets are unavailable in a step.');
      } else if (target && isModuleBinding(checker, target)) {
        reject('Keep module bindings unchanged. Write to a variable local to an invocation.');
      } else if (target && context && (isInputValue(target, checker, context) ||
          referenceSymbol(checker, target)?.declarations?.includes(context))) {
        reject('Keep the handler context and its input binding unchanged. Write to a local variable instead.');
      }
      if (ts.isTypeAssertionExpression(node) || ts.isNonNullExpression(node) ||
          ts.isAsExpression(node) && !(ts.isTypeReferenceNode(node.type) &&
            ts.isIdentifier(node.type.typeName) && node.type.typeName.text === 'const')) {
        reject('Remove the assertion. Validate or narrow the value through its declared types.');
      } else if (node.kind === ts.SyntaxKind.AnyKeyword) {
        reject('Replace any with a declared type or narrow an unknown value.');
      } else if (node.kind === ts.SyntaxKind.DeclareKeyword || ts.isModuleDeclaration(node)) {
        reject('Ambient declarations and namespaces are unavailable in a step.');
      } else if (node.kind === ts.SyntaxKind.ThisKeyword || node.kind === ts.SyntaxKind.SuperKeyword) {
        reject('Use explicit local values in place of this or super.');
      } else if (ts.isComputedPropertyName(node) || ts.isElementAccessExpression(node) &&
          !ts.isNumericLiteral(node.argumentExpression)) {
        reject('Use a named property or a literal numeric index. Computed member access is unavailable in a step.');
      } else if (ts.isIdentifier(node) && !isNonReferenceIdentifier(node) &&
          !(ts.isTypeReferenceNode(node.parent) && node.parent.parent &&
            ts.isAsExpression(node.parent.parent) && node.text === 'const') &&
          (!isLocalIdentifier(checker, source, node) && !isApprovedGlobalUse(node) ||
            node.text === 'eval' || node.text === 'arguments')) {
        reject(`Use declared inputs or a local value in place of the ambient name ${node.text}.`);
      }
      const member = memberName(node);
      if (member && (ts.isIdentifier(member) || ts.isStringLiteral(member)) && restrictedMembers.has(member.text) &&
          !(member.text === 'reason' && isDataReason(node, checker, context))) {
        reject(`Member ${member.text} is unavailable in a step.`);
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(source);
  return findings;
}
