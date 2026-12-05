import { execFileSync } from 'node:child_process';
import { compileWorkflow, defineArtifact, runWorkflow, WorkflowRunError } from '../src/core/index.ts';

const revision = 'e2a68a15cd490750fd6b95e604e4054d7d978d1f';
const testDirectory = 'validation/tests';
const omittedKeywords = [
  '$dynamicAnchor', '$dynamicRef', '$recursiveAnchor', '$recursiveRef',
  '$vocabulary', 'unevaluatedItems', 'unevaluatedProperties',
];
const omittedFiles = /^(?:dynamicRef|recursiveRef|unevaluatedItems|unevaluatedProperties|vocabulary)\.json$/;

function appliesToDraft2020(compatibility) {
  const target = 2020;
  let applies = true;
  // Keep upstream's ordered-constraint semantics, including gaps between ranges.
  for (const term of compatibility?.split(',') ?? []) {
    const [, operator = '>=', release] = term.match(/^(<=|>=|=)?(\d+)$/);
    const version = Number(release);
    applies = operator === '<=' ? target <= version : operator === '=' ? target === version : target >= version;
    if (target <= version) break;
  }
  return applies;
}

function usesOmittedKeyword(schema) {
  if (schema === null || typeof schema !== 'object') return false;
  if (omittedKeywords.some((key) => Object.hasOwn(schema, key))) return true;
  const singles = ['additionalProperties', 'propertyNames', 'items', 'contains', 'not', 'if', 'then', 'else', 'contentSchema'];
  const arrays = ['allOf', 'anyOf', 'oneOf', 'prefixItems'];
  const maps = ['$defs', 'definitions', 'properties', 'patternProperties', 'dependentSchemas'];
  return singles.some((key) => usesOmittedKeyword(schema[key])) ||
    arrays.some((key) => schema[key]?.some(usesOmittedKeyword)) ||
    maps.some((key) => Object.values(schema[key] ?? {}).some(usesOmittedKeyword));
}

function exclusion(group, path) {
  if (!appliesToDraft2020(group.compatibility)) return 'different draft';
  if (group.tags?.length) return 'tagged format profiles';
  if (group.externalSchemas) return 'external schema fixtures';
  if (path.startsWith(`${testDirectory}/infinite-loop-detection`)) return 'non-progressing recursion fixtures';
  if (omittedFiles.test(path.split('/').at(-1)) || usesOmittedKeyword(group.schema)) return 'excluded keywords';
}

async function checkInstance(workflow, fixture) {
  try {
    await runWorkflow(workflow, { inputs: { artifact: fixture.data } });
    return fixture.valid ? undefined : 'expected invalid, received valid';
  } catch (error) {
    if (!(error instanceof WorkflowRunError) || error.phase !== 'input') return `execution failed: ${error.message}`;
    if (fixture.valid) return `expected valid, received invalid: ${error.cause?.message ?? error.message}`;
  }
}

async function checkGroup(path, group) {
  let workflow;
  try {
    const artifact = defineArtifact('schema-check', group.schema);
    workflow = compileWorkflow({ inputs: { artifact }, outputs: { artifact }, steps: [] });
  } catch (error) {
    return {
      matched: 0, mismatched: 0, rejectedAtCompile: group.tests.length,
      discrepancies: [`${path} / ${group.description}: compilation rejected ${group.tests.length} instances: ${error.message}`],
    };
  }
  const discrepancies = [];
  for (const fixture of group.tests) {
    const discrepancy = await checkInstance(workflow, fixture);
    if (discrepancy !== undefined) discrepancies.push(`${path} / ${group.description} / ${fixture.description}: ${discrepancy}`);
  }
  return { matched: group.tests.length - discrepancies.length, mismatched: discrepancies.length, rejectedAtCompile: 0, discrepancies };
}

async function main(checkout) {
  if (!checkout) throw new Error('Usage: npm run check:schema-conformance -- <local JSON-Schema-Test-Suite checkout>');
  const git = (...args) => execFileSync('git', ['-C', checkout, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  let paths;
  try {
    // Read the pinned Git tree without relying on the caller's current HEAD or working files.
    paths = git('ls-tree', '-r', '--name-only', revision, '--', testDirectory).trim().split('\n');
  } catch {
    throw new Error(`The caller-supplied checkout must contain upstream commit ${revision}`);
  }
  const skipped = new Map();
  const discrepancies = [];
  let groups = 0;
  let matched = 0;
  let rejectedAtCompile = 0;
  let mismatched = 0;
  const fixtures = paths.filter((path) => /^validation\/tests\/[^/]+\.json$/.test(path))
    .flatMap((path) => JSON.parse(git('show', `${revision}:${path}`)).tests.map((group) => ({ path, group })));
  for (const { path, group } of fixtures) {
    const omitted = exclusion(group, path);
    if (omitted) {
      skipped.set(omitted, (skipped.get(omitted) ?? 0) + group.tests.length);
      continue;
    }
    groups++;
    const result = await checkGroup(path, group);
    matched += result.matched;
    mismatched += result.mismatched;
    rejectedAtCompile += result.rejectedAtCompile;
    discrepancies.push(...result.discrepancies);
  }

  console.log(`JSON Schema Test Suite ${revision}, Draft 2020-12 ordinary profile`);
  console.log(`${groups} schema groups, ${matched} matched, ${mismatched} mismatched, ${rejectedAtCompile} refused at compilation`);
  for (const [reason, count] of skipped) console.log(`Excluded ${count} instances: ${reason}`);
  for (const discrepancy of discrepancies) console.error(discrepancy);
  if (groups !== 275 || matched + mismatched + rejectedAtCompile !== 1013) {
    throw new Error('The pinned profile must select exactly 275 schema groups and 1,013 instances');
  }
  if (discrepancies.length > 0) process.exitCode = 1;
}

try {
  await main(process.argv[2]);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
