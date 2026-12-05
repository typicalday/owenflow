# Step isolation and reusable composition proposal

The application owner defines the graph, artifact contracts, and acceptance cases. Each step owns the business logic that fulfills its contract. A workflow composes steps through named artifacts, and the runtime decides when their handlers execute.

The current [create-order example](../examples/create-order/README.md) already has owner-controlled declarations, per-step handlers and tests, direct workflow imports, and a scoped verification command. That command selects the changed step's unit suite and the applicable workflow acceptance suite. The default package gate still runs the full example verifier. The following rules propose how to extend this model to reusable steps and CI.

## Ownership and imports

- A production handler may use executable code and business constants owned by that step. Private implementation modules have the same ownership as the handler. A handler cannot import or call another step, a parent workflow, application or domain business logic, or shared executable business utilities or constants. Apply the rule transitively through private modules, including re-exports. Test harnesses may call a handler directly to exercise its public step contract.
- Share declarative vocabulary, such as type names, type definitions, schema enums, and artifact contracts. A domain concept such as `UserId` can have a shared type and schema. A business constant such as a base delivery rate belongs to the step making that decision, or arrives as validated artifact data when supplied by external policy. Keep runtime schema and artifact declarations in owner-controlled composition code. Handlers can consume validated values and use type-only imports under the current policy.
- A workflow explicitly imports each selected step's contract and entry point, whether the step belongs to the workflow, the application, or a reusable domain. The workflow binds port contracts to named artifact roles and registers the resulting nodes. The engine validates the graph, invokes registered handlers when their inputs are ready, and publishes their validated outputs. Adapters seed inputs and call the workflow; composition code registers handlers without invoking them.
- Start with explicit source imports and owner-controlled path declarations. Extend the trusted policy separately if a step owns multiple executable files. Scope approval still needs an exact approved edit set. A step's private source, protected contract, suites, and permitted declarative dependencies must be distinguishable for verification.

## Examples

**One base rate, two consumers.** A workflow binds the inputs for `calculate-base-rate` and registers `quote-delivery` and `review-delivery-budget` as consumers of its `delivery.base-rate` output. When the producer's inputs are ready, it calculates the base rate once per run. The consumers read the same immutable artifact occurrence and can run independently when their other inputs are ready. The trace shows one producer and the same occurrence ID on both consumer bindings. If the rate rule changes, the affected step suite is the producer's and the affected workflow tests exercise the two paths.

**One user resolver, multiple entry points.** A CLI or HTTP adapter decodes and seeds a validated `UserId` artifact. Any workflow that needs user resolution imports the same `resolve-user` step and binds its user ID port to the appropriate role. Under the current pure profile, if resolution requires a database or API lookup, the adapter performs that I/O and supplies the resulting lookup data as another input artifact. The step uses its inputs to produce a resolved-user artifact or the declared failure. Keep the lookup-data contract explicit, including the relation between the supplied record and the requested ID.

## Scope and identity

A step may start in one workflow and later move to application or domain scope. Preserve its definition identity when the promised behavior, port contracts, and refusal semantics are preserved. Update its source ownership and each importing workflow explicitly. A placement change still requires graph and integration verification. Keep definition identity separate from a graph node's binding identity and a run's artifact occurrence identity. Compatible implementation changes and moves need no mandatory per-step version bump. Evaluate compatibility and migration with the owner if the promised semantics change. Record the actual source revision and resolved build inputs for verification.

## CI and evidence

1. Use a trusted base inventory to classify changed paths by their owner. An authorized implementation-only change selects the changed owner's step suites and the integration suites whose declared subjects depend on it through a bound graph. A reusable step can select integration suites in multiple workflows. Report the changed paths, selected suites, dependency reasons, and deferred suites. Run global checks whose claims depend on the change, including trusted scope and static import checks.
2. Graph changes, including changes to imports and bindings, require recompiling each affected workflow and running its applicable integration suites. Artifact contract, fixture, or protected test changes require verification of the affected producers, consumers, and integration claims. Start with full registered verification for these changes until narrower coverage is proven. Policy, shared tooling, and dependency changes also take the full path. Missing baselines, incomplete ownership or coverage, and ambiguous classification take the full path.
3. A skipped suite has no new verdict on the candidate. If CI later carries forward a previous verdict, require trusted evidence for that particular claim and verify an unchanged fingerprint covering its implementation and resolved dependencies, bound contracts and graph inputs, tests and fixtures, runtime and build, and validation and scope policy. A missing or different fingerprint requires fresh execution before making that claim. Begin with suite selection and reporting.
4. Keep static policy and execution security separate. The import and scope checks enforce source and change rules under trusted review. Test execution still runs proposed code. Use the existing candidate execution controls and keep trusted scope decisions independent of loading candidate modules. The proposal adds no runtime process or privilege isolation.

## Acceptance criteria

- Owners can register a reusable step directly in two workflows and bind the step to different compatible artifact roles. Both graphs compile and the runtime executes the step only when the bound inputs are ready.
- The base-rate example traces one publication and both consumers reading its occurrence. Changing only the rate implementation selects its unit suite and both affected integration paths while omitting unrelated unit suites.
- The user example exercises equivalent resolution through CLI and HTTP inputs, including an invalid ID and the declared missing-user outcome. Any external lookup stays in the adapter.
- Static checks accept a step with private implementation code and shared declarative types. They reject sibling and parent business imports, shared business constants, and indirect imports through a private module. Trusted scope checks reject edits to protected files as part of a step-only task.
- A semantics-preserving promotion retains the definition identity. A graph, contract, policy, or ambiguous change takes the broader verification path. The report identifies deferred suites without assigning them fresh passes.

## Open questions

- What owner manifest should record a step's stable identity, private paths, declarative dependencies, and importing workflows as the same step moves across scopes?
- Which compatible binding rules should graph compilation enforce when a reusable port binds to a different artifact declaration?
- When the same reusable definition appears multiple times in one workflow, how should node IDs remain stable and distinct in verification and traces?
- What trusted runner and evidence format would support claim-level verdict reuse across commits?
