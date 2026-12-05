import { ts } from './step-boundaries.mjs';

const ambient = new Set(['JSON', 'console', 'process', 'undefined']);
const forbidden = new Set(['__proto__', 'constructor', 'prototype', 'apply', 'bind', 'call', 'caller', 'arguments']);
const transports = new Set(['post', 'get', 'put', 'patch', 'delete']);

function stripped(node) {
  while (node && (ts.isParenthesizedExpression(node) || ts.isAwaitExpression(node) || ts.isSatisfiesExpression(node) ||
      ts.isAsExpression(node) && ts.isTypeReferenceNode(node.type) && node.type.typeName.getText() === 'const')) {
    node = node.expression;
  }
  return node;
}

function literal(node) {
  return ts.isStringLiteral(node) || ts.isNumericLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) ||
    [ts.SyntaxKind.TrueKeyword, ts.SyntaxKind.FalseKeyword, ts.SyntaxKind.NullKeyword].includes(node.kind);
}

function simpleProperty(name) {
  return (ts.isIdentifier(name) || ts.isStringLiteral(name)) && !forbidden.has(name.text);
}

function staticData(node) {
  node = stripped(node);
  if (!node) return false;
  if (literal(node)) return true;
  if (ts.isArrayLiteralExpression(node)) return node.elements.every(staticData);
  return ts.isObjectLiteralExpression(node) &&
    node.properties.every((property) => ts.isPropertyAssignment(property) && simpleProperty(property.name) &&
      staticData(property.initializer));
}

export function inspectAdapter(module, modules) {
  const { source, bindings, report } = module;
  const program = ts.createProgram([source.fileName], { noResolve: true, noLib: true, types: [] });
  const parsed = program.getSourceFile(source.fileName);
  if (!parsed) {
    report(0, 'Could not parse adapter source.');
    return;
  }
  const checker = program.getTypeChecker();
  const finding = (node, message) => report(node.getStart(parsed), message);
  const decorators = new Set();
  const appBindings = new Set();
  const wrappers = new Set();
  const mains = new Set();
  const contexts = new Set();
  const mainParameters = new Set();
  const declared = (node) => node && ts.isIdentifier(node) ? checker.getSymbolAtLocation(node)?.declarations?.[0] : undefined;
  const imported = (node) => {
    const declaration = declared(node);
    return declaration && (ts.isImportSpecifier(declaration) || ts.isImportClause(declaration)) ? bindings.get(node.text) : undefined;
  };
  const framework = (node, name) => {
    const binding = imported(node);
    return Boolean(binding?.external?.startsWith('@typicalday/owenflow') && !binding.typeOnly && binding.name === name);
  };
  const globalName = (node, name) => ts.isIdentifier(node) && node.text === name && !declared(node);
  const cliArgs = (node) => ts.isPropertyAccessExpression(node) && globalName(node.expression, 'process') && node.name.text === 'argv';
  const catchVariable = (node) => {
    const entry = declared(node);
    return entry && ts.isVariableDeclaration(entry) && ts.isCatchClause(entry.parent);
  };

  function declarationsOf(node) {
    if (ts.isVariableStatement(node)) return node.declarationList.declarations;
    return [];
  }

  for (const statement of parsed.statements) {
    if (ts.isFunctionDeclaration(statement)) {
      const exported = statement.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);
      if (exported) wrappers.add(statement);
      else mains.add(statement);
    }
    for (const declaration of declarationsOf(statement)) {
      const { initializer } = declaration;
      const binding = initializer && ts.isNewExpression(initializer) && imported(initializer.expression);
      if (binding?.external === 'hono' && binding.name === 'Hono' && !binding.typeOnly && !initializer.arguments?.length) {
        appBindings.add(declaration);
      }
    }
  }

  function transport(node) {
    if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return false;
    const { expression, name } = node.expression;
    const [route, handler] = node.arguments;
    return appBindings.has(declared(expression)) && transports.has(name.text) &&
      node.arguments.length === 2 && ts.isStringLiteral(route) && ts.isArrowFunction(handler) &&
      handler.parameters.length === 1 && ts.isIdentifier(handler.parameters[0].name);
  }

  function cliEntry(node) {
    if (!ts.isBinaryExpression(node) || node.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
        !ts.isPropertyAccessExpression(node.left) || !globalName(node.left.expression, 'process') ||
        node.left.name.text !== 'exitCode') return false;
    const call = stripped(node.right);
    if (!call || !ts.isCallExpression(call) || call.arguments.length !== 1 || !mains.has(declared(call.expression))) return false;
    const slice = call.arguments[0];
    if (!ts.isCallExpression(slice) || !ts.isPropertyAccessExpression(slice.expression) ||
        !cliArgs(slice.expression.expression) || slice.expression.name.text !== 'slice' ||
        slice.arguments.length !== 1 || !ts.isNumericLiteral(slice.arguments[0]) || slice.arguments[0].text !== '2') return false;
    const main = declared(call.expression);
    if (main.parameters.length !== 1 || !ts.isIdentifier(main.parameters[0].name)) return false;
    mainParameters.add(main.parameters[0]);
    return true;
  }

  for (const statement of parsed.statements) {
    if (!ts.isExpressionStatement(statement)) continue;
    if (transport(statement.expression)) {
      decorators.add(statement.expression.arguments[1]);
      contexts.add(statement.expression.arguments[1].parameters[0]);
    } else if (cliEntry(statement.expression)) {
      if (module.cliEntry) finding(statement, 'Use one CLI entry point per adapter.');
      module.cliEntry = true;
    } else {
      finding(statement, 'Use an explicit HTTP route or CLI entry point at adapter module scope.');
    }
  }

  function bodyOfRequest(node) {
    return ts.isPropertyAccessExpression(node) && node.name.text === 'req' && contexts.has(declared(node.expression));
  }

  function workflowCall(node) {
    if (!ts.isCallExpression(node)) return false;
    if (framework(node.expression, 'runWorkflow')) {
      const [graph, options] = node.arguments;
      const binding = graph && imported(graph);
      return node.arguments.length === 2 && modules.get(binding?.file)?.role === 'workflow' &&
        !binding.typeOnly && ts.isObjectLiteralExpression(options) && values(options);
    }
    const binding = imported(node.expression);
    if (binding && !binding.typeOnly && modules.get(binding.file)?.role === 'adapter' ||
        wrappers.has(declared(node.expression))) return node.arguments.every(values);
    return false;
  }

  function output(node, seen = new Set()) {
    node = stripped(node);
    if (!node || seen.has(node)) return false;
    seen.add(node);
    if (workflowCall(node)) return true;
    if (ts.isPropertyAccessExpression(node)) return simpleProperty(node.name) && output(node.expression, seen);
    const declaration = declared(node);
    if (!declaration) return false;
    if (ts.isVariableDeclaration(declaration) && declaration.initializer) return output(declaration.initializer, seen);
    if (ts.isBindingElement(declaration) && ts.isVariableDeclaration(declaration.parent.parent)) {
      return output(declaration.parent.parent.initializer, seen);
    }
    return false;
  }

  function ingressArgument(node) {
    if (mainParameters.has(declared(node))) return true;
    const entry = declared(node);
    return Boolean(entry && ts.isBindingElement(entry) && ts.isArrayBindingPattern(entry.parent) &&
      ts.isVariableDeclaration(entry.parent.parent) && mainParameters.has(declared(entry.parent.parent.initializer)));
  }

  function condition(node) {
    node = stripped(node);
    if (!node) return false;
    if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken) return condition(node.operand);
    if (!ts.isBinaryExpression(node)) return false;
    const { left, right, operatorToken } = node;
    if (operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken || operatorToken.kind === ts.SyntaxKind.BarBarToken) {
      return condition(left) && condition(right);
    }
    if (operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword) {
      return catchVariable(left) && framework(right, 'WorkflowRunError');
    }
    if (![ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken].includes(operatorToken.kind)) return false;
    if (ts.isPropertyAccessExpression(left) && left.name.text === 'length' && mainParameters.has(declared(left.expression))) {
      return ts.isNumericLiteral(right);
    }
    if (ts.isPropertyAccessExpression(left) && left.name.text === 'phase' && catchVariable(left.expression)) {
      return ts.isStringLiteral(right) && right.text === 'input';
    }
    return ingressArgument(left) && globalName(right, 'undefined');
  }

  function optionalSignal(node) {
    node = stripped(node);
    if (!node || !ts.isConditionalExpression(node) || !ts.isBinaryExpression(node.condition) ||
        node.condition.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken ||
        !globalName(node.condition.right, 'undefined')) return false;
    const parameter = declared(node.condition.left);
    if (!parameter || !ts.isParameter(parameter) || !parameter.questionToken || !parameter.type ||
        !ts.isTypeReferenceNode(parameter.type) || !ts.isIdentifier(parameter.type.typeName) ||
        parameter.type.typeName.text !== 'AbortSignal') return false;
    const whenTrue = stripped(node.whenTrue);
    const whenFalse = stripped(node.whenFalse);
    if (!ts.isObjectLiteralExpression(whenTrue) || whenTrue.properties.length !== 0 ||
        !ts.isObjectLiteralExpression(whenFalse) || whenFalse.properties.length !== 1) return false;
    const [property] = whenFalse.properties;
    return ts.isShorthandPropertyAssignment(property) && property.name.text === 'signal' &&
      checker.getShorthandAssignmentValueSymbol(property)?.declarations?.includes(parameter);
  }

  function status(node) {
    node = stripped(node);
    return ts.isNumericLiteral(node) || ts.isConditionalExpression(node) && output(node.condition) &&
      ts.isNumericLiteral(stripped(node.whenTrue)) && ts.isNumericLiteral(stripped(node.whenFalse));
  }

  function transportCall(node) {
    if (!ts.isPropertyAccessExpression(node.expression)) return false;
    const { expression, name } = node.expression;
    if (globalName(expression, 'JSON') && ['parse', 'stringify'].includes(name.text)) {
      return node.arguments.length === 1 && values(node.arguments[0]);
    }
    if (globalName(expression, 'console') && ['log', 'error'].includes(name.text)) {
      return node.arguments.length === 1 && values(node.arguments[0]);
    }
    if (name.text === 'json' && bodyOfRequest(expression)) return node.arguments.length === 0;
    if (name.text === 'json' && contexts.has(declared(expression))) {
      const [body, responseStatus] = node.arguments;
      return node.arguments.length >= 1 && node.arguments.length <= 2 &&
        values(body) && (!responseStatus || status(responseStatus));
    }
    return false;
  }

  function values(node) {
    node = stripped(node);
    if (!node) return false;
    if (literal(node)) return true;
    if (ts.isIdentifier(node)) {
      const binding = imported(node);
      if (binding) return false;
      return globalName(node, 'undefined') || Boolean(declared(node));
    }
    if (ts.isPropertyAccessExpression(node)) return simpleProperty(node.name) && values(node.expression);
    if (ts.isObjectLiteralExpression(node)) {
      return node.properties.every((property) =>
        ts.isPropertyAssignment(property) && simpleProperty(property.name) && values(property.initializer) ||
        ts.isShorthandPropertyAssignment(property) && simpleProperty(property.name) && !property.objectAssignmentInitializer ||
        ts.isSpreadAssignment(property) && (ts.isIdentifier(property.expression) && values(property.expression) || optionalSignal(property.expression)));
    }
    if (ts.isArrayLiteralExpression(node)) return node.elements.every(values);
    if (ts.isCallExpression(node)) return workflowCall(node) || transportCall(node);
    return false;
  }

  function statementInBody(node, wrapper) {
    if (ts.isBlock(node)) return node.statements.every((statement) => statementInBody(statement, wrapper));
    if (ts.isVariableStatement(node)) {
      return node.declarationList.declarations.every((declaration) => !declaration.initializer || values(declaration.initializer));
    }
    if (ts.isReturnStatement(node)) {
      return Boolean(node.expression && (wrapper ? output(node.expression) : values(node.expression) || status(node.expression)));
    }
    if (ts.isThrowStatement(node)) return Boolean(catchVariable(node.expression));
    if (ts.isIfStatement(node)) return condition(node.expression) && statementInBody(node.thenStatement, wrapper) &&
      (!node.elseStatement || statementInBody(node.elseStatement, wrapper));
    if (ts.isTryStatement(node)) return statementInBody(node.tryBlock, wrapper) &&
      (!node.catchClause || statementInBody(node.catchClause.block, wrapper)) && !node.finallyBlock;
    if (!ts.isExpressionStatement(node)) return false;
    const expression = stripped(node.expression);
    if (ts.isBinaryExpression(expression) && expression.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isIdentifier(expression.left)) {
      const target = declared(expression.left);
      const value = stripped(expression.right);
      return Boolean(target && ts.isVariableDeclaration(target) && !target.initializer &&
        ts.isCallExpression(value) && transportCall(value));
    }
    return ts.isCallExpression(expression) && transportCall(expression);
  }

  for (const statement of parsed.statements) {
    if (ts.isImportDeclaration(statement) || ts.isExpressionStatement(statement) ||
        ts.isTypeAliasDeclaration(statement) || ts.isInterfaceDeclaration(statement)) continue;
    if (ts.isVariableStatement(statement) && statement.declarationList.flags & ts.NodeFlags.Const &&
        statement.declarationList.declarations.every((declaration) =>
          ts.isIdentifier(declaration.name) && (appBindings.has(declaration) || staticData(declaration.initializer)) &&
          (appBindings.has(declaration) || !statement.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)))) continue;
    if (ts.isExportAssignment(statement) && !statement.isExportEquals && appBindings.has(declared(statement.expression))) continue;
    if (ts.isFunctionDeclaration(statement) && statement.body && statement.name && !statement.asteriskToken &&
        (wrappers.has(statement) || statement.parameters.length === 1 && mainParameters.has(statement.parameters[0]))) {
      for (const child of statement.body.statements) {
        if (!statementInBody(child, wrappers.has(statement))) finding(child, 'Use transport operations and forward workflow inputs and outputs in an adapter.');
      }
      continue;
    }
    finding(statement, 'Use a workflow adapter, explicit transport entry point, or static ingress data.');
  }

  for (const handler of decorators) {
    if (!ts.isBlock(handler.body)) finding(handler, 'Use an explicit transport route body.');
    else for (const statement of handler.body.statements) {
      if (!statementInBody(statement, false)) finding(statement, 'Use transport operations and forward workflow inputs and outputs in a route.');
    }
  }

  function visit(node) {
    if (ts.isIdentifier(node) && ambient.has(node.text) &&
        (ts.isVariableDeclaration(node.parent) && node.parent.name === node ||
          ts.isParameter(node.parent) && node.parent.name === node ||
          ts.isBindingElement(node.parent) && node.parent.name === node ||
          ts.isFunctionDeclaration(node.parent) && node.parent.name === node)) {
      finding(node, 'Do not shadow the transport intrinsics in an adapter.');
    }
    if (ts.isParameter(node) && (node.initializer || !ts.isIdentifier(node.name))) {
      finding(node, 'Use named adapter parameters without executable defaults.');
    }
    if (ts.isBindingElement(node) && node.initializer || ts.isComputedPropertyName(node)) {
      finding(node, 'Use explicit adapter bindings without executable defaults or computed keys.');
    }
    ts.forEachChild(node, visit);
  }
  visit(parsed);
}
