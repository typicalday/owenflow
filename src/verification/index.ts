import { describeWorkflow } from '../core/index.ts';
import type { ArtifactMap, CompiledWorkflow, WorkflowDescription } from '../core/index.ts';

export type VerificationSubject =
  | { readonly kind: 'workflow' }
  | { readonly kind: 'contract' | 'instance'; readonly artifact: string }
  | { readonly kind: 'step'; readonly step: string }
  /** Existing integration claims cover the entire graph, including independent branches. */
  | { readonly kind: 'integration'; readonly step: string }
  | { readonly kind: 'binding'; readonly step: string; readonly artifact: string };

export interface VerificationSuite {
  readonly id: string;
  readonly subjects: readonly VerificationSubject[];
}

export type VerificationChange =
  | { readonly kind: 'contract' | 'instance'; readonly artifact: string }
  | { readonly kind: 'implementation'; readonly step: string }
  | { readonly kind: 'unknown'; readonly description: string };

export interface VerificationChanges {
  readonly baseline?: {
    readonly workflow: CompiledWorkflow<ArtifactMap, ArtifactMap>;
    readonly suites: readonly VerificationSuite[];
  };
  readonly complete: boolean;
  readonly changes: readonly VerificationChange[];
}

export interface VerificationSelection {
  readonly id: string;
  readonly reasons: readonly string[];
}

export interface VerificationPlan {
  readonly mode: 'selective' | 'full';
  readonly selected: readonly VerificationSelection[];
  readonly deferred: readonly string[];
  readonly fallbackReasons: readonly string[];
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
    return `{${entries.map(([key, child]) => `${JSON.stringify(key)}:${canonicalJson(child)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function wiring(graph: WorkflowDescription): string {
  function bindings(ports: WorkflowDescription['inputBindings']): string[] {
    return ports.map(canonicalJson).sort();
  }
  return canonicalJson({
    inputs: bindings(graph.inputBindings),
    outputs: bindings(graph.outputBindings),
    steps: graph.steps.map((step) => canonicalJson({
      id: step.id,
      inputs: bindings(step.inputBindings),
      outputs: bindings(step.outputBindings),
    })).sort(),
  });
}

function suiteSignature(suites: readonly VerificationSuite[]): string {
  return canonicalJson(suites.map(({ id, subjects }) => canonicalJson({
    id,
    subjects: [...new Set(subjects.map(canonicalJson))].sort(),
  })).sort());
}

function validateSuites(
  suites: readonly VerificationSuite[],
  graph: WorkflowDescription,
  previous?: WorkflowDescription,
): void {
  const artifacts = new Set([...graph.artifacts, ...previous?.artifacts ?? []]);
  const steps = [...graph.steps, ...previous?.steps ?? []];
  const ids = new Set<string>();
  for (const { id, subjects } of suites) {
    if (typeof id !== 'string' || !id.trim()) throw new TypeError('Verification suite ID must be nonblank');
    if (ids.has(id)) throw new TypeError(`Duplicate verification suite ID ${id}`);
    ids.add(id);
    if (subjects.length === 0) throw new TypeError(`Verification suite ${id} must declare a subject`);
    for (const subject of subjects) {
      switch (subject.kind) {
        case 'workflow':
          break;
        case 'contract':
        case 'instance':
          if (!artifacts.has(subject.artifact)) {
            throw new TypeError(`Unknown artifact ${subject.artifact} in verification suite ${id}`);
          }
          break;
        case 'step':
        case 'integration':
          if (!steps.some((step) => step.id === subject.step)) {
            throw new TypeError(`Unknown step ${subject.step} in verification suite ${id}`);
          }
          break;
        case 'binding':
          if (!steps.some((step) => step.id === subject.step && step.inputs.includes(subject.artifact))) {
            throw new TypeError(`Unknown input binding ${subject.step} <- ${subject.artifact} in verification suite ${id}`);
          }
          break;
        default:
          throw new TypeError(`Unknown subject kind in verification suite ${id}`);
      }
    }
  }
}

export function planVerification<Inputs extends ArtifactMap, Outputs extends ArtifactMap>(
  workflow: CompiledWorkflow<Inputs, Outputs>,
  suites: readonly VerificationSuite[],
  manifest: VerificationChanges,
): VerificationPlan {
  const graph = describeWorkflow(workflow);
  const baseline = manifest?.baseline;
  const fullReasons = new Set<string>();
  let previous: WorkflowDescription | undefined;
  if (baseline) {
    try {
      previous = describeWorkflow(baseline.workflow);
    } catch {
      fullReasons.add('The baseline workflow was not admitted by Owenflow');
    }
  }
  validateSuites(suites, graph, previous);
  const changes: VerificationChange[] = Array.isArray(manifest?.changes) ? [...manifest.changes] : [];
  if (manifest?.complete !== true || !Array.isArray(manifest.changes)) {
    fullReasons.add('The change inventory is incomplete');
  }
  if (!baseline) {
    fullReasons.add('No baseline workflow and suite inventory were supplied');
  } else if (previous) {
    validateSuites(baseline.suites, previous);
    if (wiring(previous) !== wiring(graph)) fullReasons.add('Workflow wiring changed');
    if (suiteSignature(baseline.suites) !== suiteSignature(suites)) fullReasons.add('Verification suite declarations changed');
    const oldSchemas = new Map(previous.contracts.map(({ artifact, schema }) => [artifact, canonicalJson(schema)]));
    for (const { artifact, schema } of graph.contracts) {
      if (oldSchemas.has(artifact) && oldSchemas.get(artifact) !== canonicalJson(schema)) {
        changes.push({ kind: 'contract', artifact });
      }
    }
  }
  function fullPlan(): VerificationPlan {
    const fallbackReasons = [...fullReasons];
    return { mode: 'full', selected: suites.map(({ id }) => ({ id, reasons: fallbackReasons })), deferred: [], fallbackReasons };
  }

  const artifacts = new Set(graph.artifacts);
  const steps = new Map(graph.steps.map((step) => [step.id, step]));
  const producer = new Map(graph.steps.flatMap(
    ({ id, outputs }) => outputs.map((artifact) => [artifact, id] as const),
  ));
  function incident(stepId: string, artifact: string): boolean {
    const step = steps.get(stepId)!;
    return step.inputs.includes(artifact) || step.outputs.includes(artifact);
  }

  function match(change: VerificationChange, subject: VerificationSubject): string | undefined {
    switch (change.kind) {
      case 'instance':
        if (subject.kind === 'instance' && subject.artifact === change.artifact) {
          return `New instance of ${change.artifact} affects its instance-specific claim`;
        }
        return;
      case 'contract':
        switch (subject.kind) {
          case 'contract':
          case 'instance':
            if (subject.artifact === change.artifact) {
              return `Contract ${change.artifact} changed the declared ${subject.kind} claim`;
            }
            return;
          case 'binding':
            if (subject.artifact === change.artifact) {
              return `Contract ${change.artifact} changed the input binding of ${subject.step}`;
            }
            return;
          case 'step':
            if (incident(subject.step, change.artifact)) {
              return `Contract ${change.artifact} changed an input or output of ${subject.step}`;
            }
            return;
          case 'workflow':
          case 'integration':
            return `Workflow validates the changed contract ${change.artifact}`;
        }
        return;
      case 'implementation':
        switch (subject.kind) {
          case 'step':
            if (subject.step === change.step) return `Implementation of ${change.step} changed`;
            return;
          case 'binding':
            if (subject.step === change.step || producer.get(subject.artifact) === change.step) {
              return `Implementation of ${change.step} changed an endpoint of the ${subject.step} <- ${subject.artifact} binding`;
            }
            return;
          case 'workflow':
          case 'integration':
            return `Workflow runs the changed step ${change.step}`;
          default:
            return;
        }
      default:
        return;
    }
  }

  for (const change of changes) {
    if (change === null || typeof change !== 'object') {
      fullReasons.add('Unrecognized change kind');
      continue;
    }
    switch (change.kind) {
      case 'contract':
      case 'instance':
        if (!artifacts.has(change.artifact)) fullReasons.add(`Unknown artifact ${change.artifact}`);
        break;
      case 'implementation':
        if (!steps.has(change.step)) fullReasons.add(`Unknown step ${change.step}`);
        break;
      case 'unknown':
        fullReasons.add(`Unclassified change: ${change.description}`);
        break;
      default:
        fullReasons.add('Unrecognized change kind');
    }
  }
  if (fullReasons.size > 0) return fullPlan();

  const matches = new Map<string, Set<string>>();
  for (const change of changes) {
    let hasMatch = false;
    for (const suite of suites) {
      for (const subject of suite.subjects) {
        const reason = match(change, subject);
        if (!reason) continue;
        hasMatch = true;
        let reasons = matches.get(suite.id);
        if (!reasons) {
          reasons = new Set<string>();
          matches.set(suite.id, reasons);
        }
        reasons.add(reason);
      }
    }
    if (!hasMatch && change.kind === 'implementation') {
      fullReasons.add(`No verification claim covers implementation ${change.step}`);
    }
    if (!hasMatch && change.kind === 'contract') {
      fullReasons.add(`No verification claim covers contract ${change.artifact}`);
    }
  }
  if (fullReasons.size > 0) return fullPlan();

  const selected: VerificationSelection[] = [];
  const deferred: string[] = [];
  for (const { id } of suites) {
    const reasons = matches.get(id);
    if (reasons) selected.push({ id, reasons: [...reasons] });
    else deferred.push(id);
  }
  return { mode: 'selective', selected, deferred, fallbackReasons: [] };
}
