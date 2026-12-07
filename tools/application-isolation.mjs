import { closeSync, lstatSync, openSync, readFileSync, readdirSync, readSync } from 'node:fs';
import { join, posix, resolve } from 'node:path';
import { inspectAcceptance, inspectUnit } from './test-isolation.mjs';
import { inspectDeclarations, inspectWorkflow } from './declaration-isolation.mjs';
import { inspectAdapter } from './adapter-isolation.mjs';
import { inventoryPath, isSourcePath } from './step-scope.mjs';
import { inspectFile, isHandlerDeclaration, ts } from './step-boundaries.mjs';

const supportedSource = /^(?:[A-Za-z0-9_-][A-Za-z0-9_.-]*\/)*[A-Za-z0-9_-][A-Za-z0-9_.-]*\.(?:ts|mts|mjs|js)$/u;
const relativeSpecifier = /^\.\.?\/(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_-][A-Za-z0-9_.-]*\.(?:ts|mts|mjs|js)$/u;
const executableExtension = /\.(?:[cm]?[jt]sx?|jsonc|vue|svelte|coffee|sh|bash|zsh|fish|py|rb|pl|php|lua|wasm|node)$/iu;
const ignoredDirectories = new Set(['.git', 'node_modules', 'dist']);
const handlerPath = /(?:^|\/)steps\/([a-z][a-z0-9-]*)\/run\.ts$/u;
const externalSpecifier = /^(?:node:[a-z][a-z0-9_]*(?:\/[a-z0-9_]+)*|(?:@[a-z0-9_.-]+\/)?[a-z0-9_-][a-z0-9_.-]*(?:\/[a-z0-9_-][a-z0-9_.-]*)*)$/u;
const packagePrefix = '@typicalday/owenflow';
const inspectorFilesystem = '@typicalday/owenflow-inspect/filesystem';
const frameworkExports = new Map([
  [packagePrefix, new Set(['ArtifactDefinition', 'defineArtifact', 'StepDefinition', 'defineStep', 'compileWorkflow', 'runWorkflow', 'WorkflowRunError'])],
  [`${packagePrefix}/artifact`, new Set(['ArtifactDefinition', 'defineArtifact'])],
  [`${packagePrefix}/step-api`, new Set(['StepDefinition', 'defineStep'])],
  [`${packagePrefix}/verification`, new Set()],
]);
function requireInventory(condition, message) {
  if (!condition) throw new Error(`${inventoryPath}: ${message}`);
}

function regularFile(file) {
  return lstatSync(file, { throwIfNoEntry: false })?.isFile() === true;
}

export function readApplicationInventory(root) {
  const file = join(root, inventoryPath);
  requireInventory(regularFile(file), 'expected a regular owner inventory file.');
  return JSON.parse(readFileSync(file, 'utf8'));
}

function records(value, name) {
  requireInventory(Array.isArray(value), `${name} must be an array.`);
  return value;
}

function record(value, fields, name) {
  requireInventory(value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every((key) => fields.includes(key)), `invalid fields in ${name}.`);
}

function paths(value, name) {
  return records(value, name).map((path) => {
    requireInventory(typeof path === 'string' && path.trim() === path && supportedSource.test(path) && !/\.d\.[mt]s$/u.test(path) &&
      !path.split('/').some((part) => ignoredDirectories.has(part)), `unsupported source path in ${name}: ${JSON.stringify(path)}.`);
    return path;
  });
}

export function applicationInventory(inventory) {
  const { isolation } = inventory ?? {};
  record(isolation, ['steps', 'workflows', 'declarations', 'adapters', 'hosts', 'verification'], 'isolation');
  const legacy = new Map();
  for (const entry of records(inventory.steps, 'steps')) {
    record(entry, ['path', 'contract'], 'steps entry');
    requireInventory(isSourcePath(entry.path) && isSourcePath(entry.contract) && !legacy.has(entry.path),
      'steps must have unique handler paths and an approved .ts contract.');
    legacy.set(entry.path, entry.contract);
  }

  const roles = new Map();
  const steps = new Map();
  const workflows = new Map();
  const acceptances = new Set();
  const integrations = new Set();
  const add = (path, role, owner) => {
    requireInventory(!roles.has(path), `${path} already has a source role.`);
    roles.set(path, { role, owner });
  };
  for (const entry of records(isolation.steps, 'isolation.steps')) {
    record(entry, ['path', 'private', 'unit', 'unitSupport'], 'isolation.steps entry');
    requireInventory(legacy.has(entry.path), `unregistered handler ${JSON.stringify(entry.path)}.`);
    const ownerId = handlerPath.exec(entry.path)?.[1];
    const folder = posix.dirname(entry.path);
    requireInventory(ownerId && legacy.get(entry.path) === `${folder}/contract.ts`,
      `use steps/<step-id>/run.ts and its sibling contract.ts for ${entry.path}.`);
    add(entry.path, 'handler', entry.path);
    steps.set(entry.path, { ...entry, contract: legacy.get(entry.path), ownerId });
    for (const path of paths(entry.private ?? [], `${entry.path} private files`)) {
      requireInventory(isSourcePath(path) && path.startsWith(`${folder}/`),
        `private production source must be .ts in ${folder}: ${path}.`);
      add(path, 'private', entry.path);
    }
    const units = paths(entry.unit, `${entry.path} unit suites`);
    requireInventory(units.includes(`${folder}/run.test.ts`) && units.every((path) => path.startsWith(`${folder}/`)),
      `enroll at least one isolated unit suite at ${folder}/run.test.ts and keep its suites in the step folder.`);
    for (const path of units) add(path, 'unit', entry.path);
    for (const path of paths(entry.unitSupport ?? [], `${entry.path} unit support`)) {
      requireInventory(path.startsWith(`${folder}/`), `unit support must stay in ${folder}: ${path}.`);
      add(path, 'unit support', entry.path);
    }
  }

  for (const entry of records(isolation.workflows, 'isolation.workflows')) {
    record(entry, ['path', 'steps', 'acceptance', 'integration'], 'isolation.workflows entry');
    paths([entry.path], 'workflow path');
    const handlers = paths(entry.steps, `${entry.path} steps`);
    requireInventory(isSourcePath(entry.path) && handlers.length > 0 &&
      new Set(handlers).size === handlers.length && handlers.every((path) => steps.has(path)),
    `${entry.path} must register distinct inventoried handlers.`);
    add(entry.path, 'workflow');
    const acceptance = paths(entry.acceptance, `${entry.path} acceptance suites`);
    requireInventory(acceptance.length > 0 && new Set(acceptance).size === acceptance.length,
      `enroll distinct acceptance suites for ${entry.path}.`);
    const integration = paths(entry.integration === undefined ? [] : entry.integration, `${entry.path} integration suites`);
    requireInventory(new Set(integration).size === integration.length,
      `enroll distinct integration suites for ${entry.path}.`);
    for (const path of acceptance) acceptances.add(path);
    for (const path of integration) integrations.add(path);
    workflows.set(entry.path, { handlers, acceptance, integration });
  }
  for (const path of acceptances) add(path, 'acceptance');
  for (const path of integrations) add(path, 'integration');
  for (const [key, role] of [['declarations', 'declaration'], ['adapters', 'adapter'], ['verification', 'verification']]) {
    for (const path of paths(isolation[key] ?? [], `isolation.${key}`)) {
      if (role === 'declaration' || role === 'adapter') {
        requireInventory(isSourcePath(path), `${role} source must be .ts: ${path}.`);
      }
      add(path, role);
    }
  }
  for (const entry of records(isolation.hosts ?? [], 'isolation.hosts')) {
    record(entry, ['path', 'imports', 'typeImports'], 'isolation.hosts entry');
    const [path] = paths([entry.path], 'host path');
    requireInventory(path.startsWith('hosts/'), `host source must be in hosts/: ${path}.`);
    const imports = records(entry.imports === undefined ? [] : entry.imports, `${path} imports`);
    const typeImports = records(entry.typeImports === undefined ? [] : entry.typeImports, `${path} type imports`);
    const dependencies = [...imports, ...typeImports];
    requireInventory(new Set(dependencies).size === dependencies.length &&
      dependencies.every((specifier) => typeof specifier === 'string' &&
        (relativeSpecifier.test(specifier) || externalSpecifier.test(specifier))),
    `register distinct module specifiers for ${path}.`);
    add(path, 'host');
    Object.assign(roles.get(path), { imports: new Set(imports), typeImports: new Set(typeImports) });
  }
  requireInventory(steps.size > 0 && steps.size === legacy.size && workflows.size > 0,
    'every owner-registered step must be enrolled, and at least one workflow is required.');
  for (const [path, { contract }] of steps) {
    paths([path, contract], 'step paths');
    requireInventory(roles.get(contract)?.role === 'declaration', `register ${contract} as the declaration for ${path}.`);
    requireInventory([...workflows.values()].some(({ handlers }) => handlers.includes(path)),
      `register ${path} in at least one workflow.`);
  }
  return { roles, steps, workflows };
}

function hasShebang(file) {
  const descriptor = openSync(file, 'r');
  try {
    const bytes = Buffer.alloc(2);
    return readSync(descriptor, bytes) === bytes.length && bytes.toString() === '#!';
  } finally {
    closeSync(descriptor);
  }
}

function sourceInventory(root, roles, findings) {
  const found = new Set();
  function walk(directory, prefix) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = prefix + entry.name;
      if (!prefix && ignoredDirectories.has(entry.name)) continue;
      if (entry.isDirectory()) {
        walk(join(directory, entry.name), `${path}/`);
      } else if (entry.isSymbolicLink()) {
        findings.push(`${path}: symbolic links are unsupported in the application inventory.`);
      } else if (entry.isFile()) {
        const file = join(directory, entry.name);
        if (roles.has(path)) found.add(path);
        else if (executableExtension.test(path) || lstatSync(file).mode & 0o111 || hasShebang(file)) {
          findings.push(`${path}: unclassified executable source. Register a supported source role in ${inventoryPath}.`);
        }
      } else {
        findings.push(`${path}: expected a regular application file or directory.`);
      }
    }
  }
  walk(root, '');
  for (const path of roles.keys()) {
    if (!found.has(path)) findings.push(`${path}: inventoried sources must be regular files.`);
  }
  return found;
}

function applicationModule(path, specifier, modules) {
  if (!relativeSpecifier.test(specifier)) return undefined;
  const canonical = posix.normalize(posix.join(posix.dirname(path), specifier));
  const expected = posix.relative(posix.dirname(path), canonical);
  if (specifier !== (expected.startsWith('../') ? expected : `./${expected}`)) return undefined;
  if (modules.has(canonical)) return canonical;
  if (canonical.endsWith('.js')) {
    const tsPath = canonical.slice(0, -3) + '.ts';
    if (modules.has(tsPath)) return tsPath;
  }
  if (canonical.endsWith('.mjs')) {
    const tsPath = canonical.slice(0, -4) + '.mts';
    if (modules.has(tsPath)) return tsPath;
  }
  return undefined;
}

function importPermitted(module, target, typeOnly) {
  const { role, owner } = module;
  if (role === 'handler' || role === 'private') {
    return target.role === 'private' && owner === target.owner || typeOnly && target.role === 'declaration';
  }
  if (role === 'declaration') return target.role === 'declaration';
  if (role === 'workflow') return target.role === 'declaration' || !typeOnly && target.role === 'handler';
  if (role === 'adapter') return ['workflow', 'adapter'].includes(target.role) || typeOnly && target.role === 'declaration';
  if (role === 'host') return ['workflow', 'adapter', 'host'].includes(target.role) || typeOnly && target.role === 'declaration';
  if (role === 'unit' || role === 'unit support') {
    return owner === target.owner && ['handler', 'unit support'].includes(target.role) ||
      typeOnly && target.role === 'declaration';
  }
  if (role === 'acceptance') return ['workflow', 'declaration', 'adapter'].includes(target.role);
  if (role === 'integration') return ['workflow', 'declaration', 'adapter', 'host', 'verification'].includes(target.role);
  return true;
}

function externalPermitted(role, target, names, typeOnly) {
  if (role === 'handler' || role === 'private') return typeOnly && target === `${packagePrefix}/step-api`;
  if (role === 'unit' || role === 'unit support') {
    return target === 'node:assert/strict' ||
      target === 'node:test' && names.every((name) => ['default', 'test', 'it', 'describe', 'suite', 'before', 'after', 'beforeEach', 'afterEach'].includes(name)) ||
      typeOnly && target === `${packagePrefix}/step-api`;
  }
  if (role === 'acceptance') {
    return target === 'node:assert/strict' ||
      target === 'node:test' && names.every((name) => ['default', 'test', 'it', 'describe', 'suite', 'before', 'after', 'beforeEach', 'afterEach'].includes(name)) ||
      target === 'node:url' && names.every((name) => name === 'fileURLToPath') ||
      target === 'node:child_process' && names.every((name) => name === 'spawnSync') ||
      frameworkExports.has(target);
  }
  if (role === 'verification') return target.startsWith('node:') || frameworkExports.has(target);
  if (role === 'integration') {
    return target.startsWith('node:') || frameworkExports.has(target) || target === inspectorFilesystem;
  }
  if (role === 'adapter' && target === 'hono') return !typeOnly && names.every((name) => name === 'Hono');
  const allowed = {
    declaration: ['ArtifactDefinition', 'defineArtifact'],
    workflow: ['StepDefinition', 'defineStep', 'compileWorkflow'],
    adapter: ['runWorkflow', 'WorkflowRunError'],
  }[role];
  const exported = frameworkExports.get(target);
  return !!exported && (typeOnly || names.every((name) => exported.has(name) && allowed.includes(name)));
}

function imports(module, modules) {
  for (const statement of module.source.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    const { moduleSpecifier: specifier, importClause: clause } = statement;
    const isTest = ['unit', 'unit support', 'acceptance', 'integration', 'verification'].includes(module.role);
    if (!ts.isStringLiteral(specifier) || !clause || statement.attributes ||
        clause.namedBindings && !ts.isNamedImports(clause.namedBindings) ||
        clause.name && !isTest) {
      module.report(statement, 'Use named static imports without import attributes.');
      continue;
    }
    const bindings = [
      ...(clause.name ? [{ local: clause.name.text, name: 'default', typeOnly: clause.isTypeOnly }] : []),
      ...(clause.namedBindings?.elements.map((entry) => ({
        local: entry.name.text, name: (entry.propertyName ?? entry.name).text, typeOnly: clause.isTypeOnly || entry.isTypeOnly,
      })) ?? []),
    ];
    const file = applicationModule(module.path, specifier.text, modules);
    const external = externalSpecifier.test(specifier.text) ? specifier.text : undefined;
    function permitted({ name, typeOnly }) {
      if (module.role === 'host') {
        return (module.imports.has(specifier.text) || typeOnly && module.typeImports.has(specifier.text)) &&
          (file ? importPermitted(module, modules.get(file), typeOnly) : external !== undefined);
      }
      return file ? importPermitted(module, modules.get(file), typeOnly)
        : external !== undefined && externalPermitted(module.role, external, [name], typeOnly);
    }
    if (bindings.length === 0 || !bindings.every(permitted)) {
      module.report(statement, `Import only approved modules for ${module.role}: ${specifier.text}.`);
      continue;
    }
    for (const binding of bindings) {
      if (module.bindings.has(binding.local)) module.report(statement, `Duplicate imported binding ${binding.local}.`);
      module.bindings.set(binding.local, { ...binding, file, external });
    }
    module.allowedImports.add(specifier.text);
    if (file && modules.get(file).role === 'private' && !clause.isTypeOnly) module.runtimeImports.add(specifier.text);
  }
}

function unrestrictedVerification(module) {
  return module.role === 'verification';
}

function inspectSyntax(module) {
  const { source, report } = module;
  for (const diagnostic of source.parseDiagnostics) {
    report(diagnostic.start ?? 0, ts.flattenDiagnosticMessageText(diagnostic.messageText, ' '));
  }
  for (const directive of [...source.referencedFiles, ...source.typeReferenceDirectives, ...source.libReferenceDirectives]) {
    report(directive.pos, 'Remove the triple-slash reference.');
  }
  for (const match of source.text.matchAll(/(?:\/\/|\/\*)\s*@ts-(?:ignore|expect-error|nocheck)\b/gu)) {
    report(match.index, 'Remove the TypeScript suppression directive.');
  }
  function visit(node) {
    if (ts.isExportDeclaration(node) || ts.isImportEqualsDeclaration(node) || ts.isImportTypeNode(node) ||
        ts.isModuleDeclaration(node) || node.kind === ts.SyntaxKind.DeclareKeyword ||
        (!unrestrictedVerification(module) && node.kind === ts.SyntaxKind.ImportKeyword) ||
        (!unrestrictedVerification(module) && !['acceptance', 'integration', 'host'].includes(module.role) && ts.isMetaProperty(node)) ||
        (module.role === 'host' && ts.isCallExpression(node) && ts.isIdentifier(node.expression) &&
          ['require', 'eval', 'Function'].includes(node.expression.text))) {
      report(node, 'Use approved static imports and named declarations without import aliases, re-exports, or ambient declarations.');
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
}

function reachable(module, modules) {
  const seen = new Set();
  function visit(current) {
    if (seen.has(current.path)) return;
    seen.add(current.path);
    for (const adapter of current.executedAdapters ?? []) visit(modules.get(adapter));
    for (const { file, typeOnly } of current.bindings.values()) {
      if (file && !typeOnly) visit(modules.get(file));
    }
  }
  visit(module);
  return seen;
}

export function lintApplication(root, { inventory } = {}) {
  root = resolve(root);
  try {
    if (!lstatSync(root, { throwIfNoEntry: false })?.isDirectory()) return ['Expected a regular application root directory.'];
    const { roles, steps, workflows } = applicationInventory(inventory ?? readApplicationInventory(root));
    const findings = [];
    const files = sourceInventory(root, roles, findings);
    const modules = new Map();
    for (const path of [...files].sort()) {
      const file = join(root, path);
      const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
      const report = (node, text) => {
        const { line, character } = source.getLineAndCharacterOfPosition(typeof node === 'number' ? node : node.getStart(source));
        findings.push(`${path}:${line + 1}:${character + 1}: ${text}`);
      };
      modules.set(path, {
        ...roles.get(path), path, file, source, report, bindings: new Map(), allowedImports: new Set(), runtimeImports: new Set(),
      });
    }
    for (const module of modules.values()) {
      inspectSyntax(module);
      imports(module, modules);
      if (module.role === 'handler' || module.role === 'private') {
        findings.push(...inspectFile(module.file, root, {
          allowedImports: module.allowedImports, runtimeImports: module.runtimeImports,
          step: module.role === 'handler', privateModule: module.role === 'private',
        }));
        if (module.role === 'handler') {
          const handler = module.source.statements.find(isHandlerDeclaration);
          module.handler = handler?.declarationList.declarations[0].name.text;
        }
      }
    }
    inspectDeclarations(modules, steps);
    for (const module of modules.values()) {
      if (module.role === 'adapter') inspectAdapter(module, modules);
      else if (module.role === 'workflow') inspectWorkflow(module, modules, workflows.get(module.path), steps);
      else if (module.role === 'unit' || module.role === 'unit support') inspectUnit(module, modules);
    }
    for (const module of modules.values()) {
      if (module.role !== 'unit') continue;
      const closure = [...reachable(module, modules)].map((path) => modules.get(path));
      if (!closure.some((dependency) => dependency.callsHandler) || !closure.some((dependency) => dependency.registersTest)) {
        module.report(0, `Unit suite must register a test and directly call its approved handler ${module.owner}, or do so through its own test support.`);
      }
    }
    for (const module of modules.values()) {
      if (module.role !== 'acceptance' && module.role !== 'integration') continue;
      if (module.role === 'acceptance') inspectAcceptance(module, modules, applicationModule);
      const closure = reachable(module, modules);
      const label = module.role === 'acceptance' ? 'Acceptance' : 'Integration';
      for (const [path, workflow] of workflows) {
        const suites = workflow[module.role];
        if (suites.includes(module.path) && !closure.has(path)) {
          module.report(0, `${label} suite must have a static dependency on its registered workflow ${path}.`);
        } else if (closure.has(path) && !suites.includes(module.path)) {
          module.report(0, `${label} suite must enroll under every reachable workflow: ${path}.`);
        }
      }
    }
    return findings;
  } catch (error) {
    return [error.message];
  }
}
