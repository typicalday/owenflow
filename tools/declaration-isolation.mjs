import { ts } from './step-boundaries.mjs';

function unwrap(node) {
  if (node && (ts.isParenthesizedExpression(node) || ts.isSatisfiesExpression(node) ||
      ts.isAsExpression(node) && ts.isTypeReferenceNode(node.type) &&
      ts.isIdentifier(node.type.typeName) && node.type.typeName.text === 'const')) return unwrap(node.expression);
  return node;
}

function namedProperties(node, expected) {
  node = unwrap(node);
  if (!node || !ts.isObjectLiteralExpression(node)) return undefined;
  const values = new Map();
  for (const property of node.properties) {
    if (!ts.isPropertyAssignment(property) && !ts.isShorthandPropertyAssignment(property)) return undefined;
    const { name } = property;
    if ((!ts.isIdentifier(name) && !ts.isStringLiteral(name)) || values.has(name.text)) return undefined;
    values.set(name.text, ts.isPropertyAssignment(property) ? property.initializer : name);
  }
  if (expected && (values.size !== expected.length || !expected.every((key) => values.has(key)))) return undefined;
  return values;
}

function isExported(statement) {
  return statement.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);
}

function declaredConstants(module, allow) {
  const constants = new Map();
  for (const statement of module.source.statements) {
    if (ts.isImportDeclaration(statement) || ts.isTypeAliasDeclaration(statement) || ts.isInterfaceDeclaration(statement)) continue;
    if (!ts.isVariableStatement(statement) || !(statement.declarationList.flags & ts.NodeFlags.Const) ||
        !allow(statement)) {
      module.report(statement, `Unsupported executable statement in a ${module.role} module.`);
      continue;
    }
    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || !declaration.initializer ||
          constants.has(declaration.name.text) || module.bindings.has(declaration.name.text)) {
        module.report(declaration, 'Use one distinct named binding for each declaration.');
        continue;
      }
      constants.set(declaration.name.text, { initializer: unwrap(declaration.initializer), exported: isExported(statement) });
    }
  }
  return constants;
}

function trusted(module, node, name) {
  if (!node || !ts.isIdentifier(node)) return false;
  const entry = module.bindings.get(node.text);
  return entry?.name === name && !entry.typeOnly && entry.external?.startsWith('@typicalday/owenflow');
}

function namedValue(module, modules, node) {
  node = unwrap(node);
  if (!node || !ts.isIdentifier(node)) return undefined;
  const binding = module.bindings.get(node.text);
  if (!binding) return { module, name: node.text, imported: false };
  if (!binding.file || binding.typeOnly) return undefined;
  return { module: modules.get(binding.file), name: binding.name, imported: true };
}

function artifactMap(module, modules, node) {
  const values = namedProperties(node);
  return values && [...values.values()].every((value) => declarationKind(module, modules, value) === 'artifact');
}

const numericSchemaKeys = new Set([
  'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf',
  'minLength', 'maxLength', 'minItems', 'maxItems', 'minProperties', 'maxProperties', 'minContains', 'maxContains',
]);
const textSchemaKeys = new Set(['$id', '$schema', '$ref', '$comment', 'description', 'title', 'format', 'pattern', 'contentEncoding', 'contentMediaType']);
const subSchemaKeys = new Set(['additionalProperties', 'items', 'contains', 'not', 'if', 'then', 'else', 'propertyNames', 'unevaluatedProperties', 'unevaluatedItems']);
const schemaMapKeys = new Set(['properties', 'patternProperties', '$defs', 'definitions', 'dependentSchemas']);
const schemaListKeys = new Set(['allOf', 'anyOf', 'oneOf', 'prefixItems']);
const schemaTypes = new Set(['array', 'boolean', 'integer', 'null', 'number', 'object', 'string']);

function booleanLiteral(node) {
  return node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword;
}

function numericLiteral(node) {
  return ts.isNumericLiteral(node) || ts.isPrefixUnaryExpression(node) &&
    node.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(node.operand);
}

function scalar(node) {
  node = unwrap(node);
  return node && (ts.isStringLiteral(node) || numericLiteral(node) || booleanLiteral(node) || node.kind === ts.SyntaxKind.NullKeyword);
}

function schemaNumber(module, modules, node) {
  node = unwrap(node);
  if (numericLiteral(node)) return true;
  if (ts.isPropertyAccessExpression(node)) {
    return numericSchemaKeys.has(node.name.text) && declarationKind(module, modules, node.expression) === 'schema';
  }
  return ts.isBinaryExpression(node) &&
    [ts.SyntaxKind.PlusToken, ts.SyntaxKind.MinusToken, ts.SyntaxKind.AsteriskToken].includes(node.operatorToken.kind) &&
    schemaNumber(module, modules, node.left) && schemaNumber(module, modules, node.right);
}

function schemaLiteral(module, modules, node) {
  node = unwrap(node);
  const nested = (value) => schemaLiteral(module, modules, value);
  const array = (value, check) => ts.isArrayLiteralExpression(value) && value.elements.every(check);
  const type = (value) => ts.isStringLiteral(value) && schemaTypes.has(value.text);
  if (ts.isIdentifier(node)) return declarationKind(module, modules, node) === 'schema';
  if (booleanLiteral(node)) return true;
  if (!ts.isObjectLiteralExpression(node)) return false;
  const seen = new Set();
  for (const property of node.properties) {
    if (ts.isSpreadAssignment(property) && declarationKind(module, modules, property.expression) === 'schema') continue;
    if (!ts.isPropertyAssignment(property) ||
        !ts.isIdentifier(property.name) && !ts.isStringLiteral(property.name) || seen.has(property.name.text)) return false;
    const key = property.name.text;
    seen.add(key);
    const value = unwrap(property.initializer);
    if (numericSchemaKeys.has(key) && schemaNumber(module, modules, value) ||
        textSchemaKeys.has(key) && ts.isStringLiteral(value) ||
        ['readOnly', 'writeOnly', 'deprecated', 'uniqueItems'].includes(key) && booleanLiteral(value) ||
        subSchemaKeys.has(key) && nested(value) ||
        schemaListKeys.has(key) && array(value, nested) ||
        key === 'type' && (type(value) || array(value, type)) ||
        key === 'const' && scalar(value) || key === 'enum' && array(value, scalar) ||
        key === 'required' && array(value, ts.isStringLiteral)) continue;
    if (schemaMapKeys.has(key)) {
      const children = namedProperties(value);
      if (children && [...children.values()].every(nested)) continue;
    }
    return false;
  }
  return true;
}

function declarationKind(module, modules, node) {
  const reference = namedValue(module, modules, node);
  if (!reference || reference.module.role !== 'declaration') return undefined;
  const entry = reference.module.constants.get(reference.name);
  if (!entry || reference.imported && !entry.exported) return undefined;
  if (entry.kind === undefined) {
    // Mark before following references. Cycles are unsupported and terminate here.
    entry.kind = 'unclassified';
    const declaration = entry.initializer;
    const isArtifact = ts.isNewExpression(declaration) && trusted(reference.module, declaration.expression, 'ArtifactDefinition') ||
      ts.isCallExpression(declaration) && trusted(reference.module, declaration.expression, 'defineArtifact');
    if (isArtifact) {
      const args = declaration.arguments;
      if (args?.length === 2 && ts.isStringLiteral(args[0]) && schemaLiteral(reference.module, modules, args[1])) {
        entry.kind = 'artifact';
      }
    } else {
      const contract = namedProperties(declaration, ['id', 'inputs', 'outputs']);
      if (contract && ts.isStringLiteral(unwrap(contract.get('id'))) &&
          artifactMap(reference.module, modules, contract.get('inputs')) &&
          artifactMap(reference.module, modules, contract.get('outputs'))) {
        entry.kind = 'contract';
        entry.stepId = unwrap(contract.get('id')).text;
      }
      else if (schemaLiteral(reference.module, modules, declaration)) entry.kind = 'schema';
    }
  }
  return entry.kind;
}

export function inspectDeclarations(modules, steps) {
  for (const module of modules.values()) {
    if (module.role === 'declaration') module.constants = declaredConstants(module, () => true);
  }
  for (const module of modules.values()) {
    if (module.role !== 'declaration') continue;
    for (const [name, entry] of module.constants) {
      const value = ts.factory.createIdentifier(name);
      if (declarationKind(module, modules, value) === 'unclassified') {
        module.report(entry.initializer, 'Use declarative JSON Schema, artifact constructors, or step contracts containing only id, inputs, and outputs.');
      }
    }
  }
  for (const [handler, step] of steps) {
    const contract = modules.get(step.contract);
    if (!contract) continue;
    const declarations = [...contract.constants].filter(([, entry]) => entry.exported && entry.kind === 'contract');
    if (declarations.length === 1 && declarations[0][1].stepId === step.ownerId) {
      step.contractExport = declarations[0][0];
    } else {
      contract.report(0, `Export exactly one declarative contract with id ${step.ownerId} for ${handler}.`);
    }
  }
}

export function inspectWorkflow(module, modules, approval, steps) {
  const graph = declaredConstants(module, isExported);
  if (graph.size !== 1) module.report(0, 'Export exactly one direct compileWorkflow declaration.');
  const registered = [];
  for (const { initializer } of graph.values()) {
    if (!ts.isCallExpression(initializer) || !trusted(module, initializer.expression, 'compileWorkflow') ||
        initializer.arguments.length !== 1) {
      module.report(initializer, 'Export the result of calling the Owenflow compileWorkflow entry directly.');
      continue;
    }
    const specification = namedProperties(initializer.arguments[0], ['inputs', 'steps', 'outputs']);
    const registrations = unwrap(specification?.get('steps'));
    if (!specification || !registrations || !ts.isArrayLiteralExpression(registrations) ||
        !artifactMap(module, modules, specification.get('inputs')) || !artifactMap(module, modules, specification.get('outputs'))) {
      module.report(initializer, 'Use explicit imports of artifacts and a literal array of registered steps in the workflow.');
      continue;
    }
    for (const element of registrations.elements) {
      const registration = unwrap(element);
      const isDefinition = ts.isNewExpression(registration) && trusted(module, registration.expression, 'StepDefinition') ||
        ts.isCallExpression(registration) && trusted(module, registration.expression, 'defineStep');
      const definition = isDefinition && registration.arguments?.length === 1 && unwrap(registration.arguments[0]);
      const [contract, handler, ...extra] = definition && ts.isObjectLiteralExpression(definition) ? definition.properties : [];
      if (!contract || !ts.isSpreadAssignment(contract) || !handler || extra.length > 0 ||
          !ts.isPropertyAssignment(handler) || !ts.isIdentifier(handler.name) || handler.name.text !== 'run') {
        module.report(element, 'Register each step with its imported contract spread and direct run binding.');
        continue;
      }
      const entry = namedValue(module, modules, handler.initializer);
      const declaration = namedValue(module, modules, contract.expression);
      const step = entry?.imported && steps.get(entry.module.path);
      if (!step || !approval.handlers.includes(entry.module.path) || entry.name !== entry.module.handler ||
          declaration?.module.path !== step.contract || declaration.name !== step.contractExport) {
        module.report(element, 'Register the exact inventoried handler with its own approved contract.');
        continue;
      }
      registered.push(entry.module.path);
    }
  }
  if (new Set(registered).size !== registered.length || approval.handlers.some((path) => !registered.includes(path))) {
    module.report(0, 'Workflow registrations must match its owner inventory and each handler must be registered once.');
  }
  for (const binding of module.bindings.values()) {
    if (modules.get(binding.file)?.role === 'handler' && !registered.includes(binding.file)) {
      module.report(0, `Handler ${binding.file} must only be imported for direct registration.`);
    }
  }
}
