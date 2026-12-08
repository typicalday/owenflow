# Trusted pull request scope

**Trusted PR scope decision** checks the proposed files against the policy on the target branch. It evaluates the pull request using trusted base code. The ordinary **Checks** workflow runs the build and tests, including the Worker smoke test when selected. CI runs deterministic checks. Review and merge decisions belong to the repository owner.

## Review a delegated implementation

- Keep the change to the one existing implementation file assigned to the configured publisher. Use the task brief, protected contract, and fixtures to establish the expected behavior. Changes to contracts, fixtures, dependencies, or CI need a separate pull request and owner review.
- Request review against the current head and target base. Optional review assistance takes place in the conversation where it was requested. After the repository owner authorizes the decision, the configured reviewer records it on GitHub. A changed head or target base needs fresh review.
- Before merging, the repository owner verifies the current GitHub review and required checks. Keep automatic merge off for this path.

The [target branch policy](../.dev/pr-scope-policy.json) defines the eligible paths and configured roles. [CODEOWNERS](../.github/CODEOWNERS) covers platform changes. The scope check protects the author and path of named assignments. A wider change requires a separate owner-reviewed pull request, and platform review requires an eligible reviewer independent of the PR author.

## Configure contributor applications

For your own application, assign a default owner in `.github/CODEOWNERS`. Add an exact-path exception for each implementation that can be delegated. Keep contracts, fixtures, lockfiles, capture settings, and CI under owner review. Require current CI results and applicable code owner reviews before merging. [GitHub protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)

## Verify an application

The application owner enrolls the production handlers, their private source files, declarations, workflows, adapters, unit suites, and acceptance suites in `.owenflow-policy.json`. Start from the [order application's complete inventory](../examples/create-order/.owenflow-policy.json). Each workflow names the handlers it registers. A reusable domain step is owned once and may be registered in more than one workflow.

Applications with transport hosts list each executable under `isolation.hosts`, inside the application's `hosts/` directory. Each entry names its allowed runtime and type-only imports. Steps cannot import a host. Enroll a CLI, HTTP, or recording test in its workflow's `integration` list so a change to a producer selects the host cases for that workflow. The [order inventory](../examples/create-order/.owenflow-policy.json) shows the exact file layout and grants.

Install the Owenflow package and TypeScript in the verification environment and run from the application root. Keep the CI installation and baseline under owner control.

```sh
owenflow-check --base "$approved_base_sha" --plan
owenflow-check --base "$approved_base_sha"
owenflow-check --full
```

The first command lints the application and explains the selection. The second runs it. The third lints and executes every suite. Use the installed binary through the application’s package scripts or its `node_modules/.bin` directory. A first checkout without a usable baseline needs full coverage. Keep pure units small by constructing input artifacts directly in the test. A suite that exercises a workflow belongs in its acceptance inventory.

Use `owenflow-policy lint <application-root>` to inspect just the file structure, imports, declarations and registered composition. The validator checks the admitted TypeScript source patterns. The domain owner supplies acceptance examples for business meanings such as whether a delivery quote includes tax. The runtime separately validates artifact values at ingress and publication.

### Understand a dependency upgrade

Run `owenflow-check --base "$approved_base_sha" --plan` on a change to `package-lock.json`. The CLI uses the application's npm v2 or v3 lockfile and the enrolled TypeScript sources on each side of the change. Step authors have no dependency file to maintain. The same report appears in ordinary verification and explicit full runs.

For example, suppose a shipping step imports a carrier SDK through a private helper. The SDK uses one copy of a decimal library, while a refund step reaches a different copy. Upgrading only the carrier SDK's copy gives the reviewer a path from the shipping step to the changed package. The refund step's unchanged copy does not appear among the reported changes. Use `import type` for declarations that should have no runtime dependency.

Read the confirmed paths alongside the coverage notes. For example, a helper can use a statically imported library and also load an optional module dynamically. The CLI can show an upgrade to the static dependency and flag the dynamic load as unknown in the same report. Workspace ownership or a bundler alias can change which package an import reaches. When the CLI detects a resolution setup it cannot establish, it reports that limitation.

The report describes npm's locked package graph. A package can declare dependencies it uses only on some targets. Build plugins, the test runner, and application-wide runtime behavior can also affect suites outside a step. Every lockfile change still requires the full suite. Existing step import rules also apply, including when reviewing a proposed external import. A reported path grants no permission to use a library.

## Check a delegated step in your application

The package includes `owenflow-policy`. Run its application lint on every check. Use its Git scope check as well when delegating a one-file task. Install the pinned package and TypeScript `5.9.3` in a separate trusted tooling directory as development dependencies. The runtime and its dependency graph do not load TypeScript.

The protected application inventory is `.owenflow-policy.json`. The following fragment shows the pair used by the Git scope check. The [order example](../examples/create-order/.owenflow-policy.json) contains the complete inventory for lint and verification.

```json
{
  "steps": [{ "path": "steps/normalize-message/run.ts", "contract": "steps/normalize-message/contract.ts" }]
}
```

The file-scope guard reads that inventory from the approved commit. Supply the full base SHA and the one exact path authorized for the task. Run the installed command from the trusted tools directory against a separate candidate checkout.

```sh
./node_modules/.bin/owenflow-policy "$candidate_checkout" "$approved_base_sha" steps/normalize-message/run.ts
```

The command compares committed, staged, unstaged, and untracked changes. It excludes untracked files in the checkout's root `node_modules/` and `dist/`. The handler may use named type-only imports from its declared contract and `@typicalday/owenflow/step-api`. Keep the graph, schema, fixtures, adapters, and policy inventory outside the delegated file. Run your app's trusted typecheck and acceptance tests separately. Use a reviewer-controlled checkout, Git setup, and tool installation, with the base and exact task path selected independently of the candidate. The command is a static check. Runtime isolation and hosted merge enforcement require their own controls.

Business fields such as `reason` may be defined in an output object or read from an explicit input path such as `inputs.request.reason`. Keep those reads rooted in the handler's validated inputs. A step uses `signal.aborted` for cancellation and does not read `signal.reason`.
