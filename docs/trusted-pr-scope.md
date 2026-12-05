# Trusted pull request scope

The **Trusted PR scope decision** job classifies an open PR to `main` using the exact base checkout, the GitHub changed-file list, and Git tree metadata. Its `pull_request_target` workflow runs base code with a read-only Actions token. It uses no repository secrets, dependency installs, cache, PR checkout, or PR code execution. This check governs file scope. The ordinary PR checks exercise the proposed code.

| PR contents | Scope decision |
| --- | --- |
| PR named in a trusted `stepTasks` entry | The named author must modify exactly the assigned existing step, with the file remaining a regular, non-executable source file. Use a separate PR for platform changes. |
| Exactly one modified path in `delegatedPaths` | The path must be a regular, non-executable file on the PR merge base and head. |
| A wider change touching an existing `examples/**/steps/**/*.ts` file | Requires a fresh, explicit approval for the exact PR head from an independent trusted reviewer. Deletes, renames, and relocations use the original path when classifying scope. |
| No designated task and no existing step touched | Goes through standard branch review. This includes first step additions and a standalone update to the scope policy. |

Use a separate platform PR to introduce a new step and enroll its existing path for subsequent edits. Keep assignments and reviewer IDs in [the base policy](../.dev/pr-scope-policy.json). A task entry has the form `{ "pullRequest": 42, "authorId": 12345, "path": "examples/normalize-message/steps/normalize-message/run.ts" }`. Use the real PR number and immutable GitHub user ID. The decision starts applying when the policy is on the trusted base and the PR run uses that updated base. The normal one-file rule still applies to PRs without a task entry.

The `platformApproverIds` list starts empty. Populate it through protected owner review before using the platform exception. The reviewer must submit an **Approve** review containing exactly `Owenflow platform scope approved for <full PR head SHA>` and must be distinct from the author. After approval, rerun the trusted job for that head. A dismissed or superseded review and an approval on another commit fail when the gate reevaluates. Retain GitHub’s required reviews and stale-approval controls to govern reviews between gate runs. Labels, PR descriptions, author-supplied configuration, and reviews from outside the allowlist cannot authorize widening.

## Enable after bootstrap

1. Merge the base workflow and policy through standard owner review. Keep the workflow, its checker and tests, policy, and CODEOWNERS rules under required platform-owner review.
2. Run a new PR event after the gate is on `main`. Verify a one-file step edit passes and a step plus a protected file fails. Confirm the run evaluates the displayed PR head and that a candidate-defined job with the same name cannot satisfy the configured requirement.
3. Prefer the organization or enterprise **Require workflows to pass** rule for binding the intended workflow. If using repository required checks, verify GitHub associates this specific job to the current PR head and the expected check source, and use protected review for workflow changes. Until these settings and live checks are verified, use the decision as reviewer evidence. Retain the ordinary PR checks and branch review for code correctness and platform changes.

A base or head change during evaluation, an incomplete GitHub file inventory, or unsupported Git metadata fails closed. Update the PR against `main` and rerun for the latest head if its event is stale. Merge queue enforcement for this policy requires a separately verified merge-group design before activation.

Run the local decision fixtures with `node --test .dev/pr-scope.test.mjs`. The [local checkout guard](../.dev/check-step-scope.mjs) remains available to scope a developer or agent before opening a PR.

GitHub documents event behavior, check eligibility, and the organization or enterprise required-workflow rule. [Pull request target security](https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target) · [Required status check behavior](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks) · [Ruleset workflows](https://docs.github.com/en/enterprise-cloud@latest/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/troubleshooting-rules#troubleshooting-ruleset-workflows)

## Verify an application

The application owner enrolls the production handlers, their private source files, declarations, workflows, adapters, unit suites, and acceptance suites in `.owenflow-policy.json`. Start from the [order application's complete inventory](../examples/create-order/.owenflow-policy.json). Each workflow names the handlers it registers. A reusable domain step is owned once and may be registered in more than one workflow.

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
