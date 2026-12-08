# Trusted pull request scope

The **Trusted PR scope decision** job classifies an open PR to `main` using the exact base checkout, the GitHub changed-file list, and Git tree metadata. Its `pull_request_target` workflow runs base code with a read-only Actions token. It uses no repository secrets, dependency installs, cache, PR checkout, or PR code execution. This check governs file scope. The ordinary PR checks exercise the proposed code.

| Proposed change | Required decision |
| --- | --- |
| Delegated publisher edits one existing implementation file on the approved delegation list | The gate verifies the exact path and regular file mode on the merge base and head. The separate delegated reviewer must approve that head, target base, and path. If the PR has a named assignment, the author and path must also match. |
| Widen a named agent assignment | The gate rejects the change. Open a separate platform PR for the owner. |
| Any other change | An independent platform owner must approve the exact commit. This includes a new step, a contract or fixture, capture permissions, CI, dependency or ownership changes, and edits to this guide. |

Assignments, delegable paths and reviewer IDs come from the [policy on the target branch](../.dev/pr-scope-policy.json). Each assignment names the PR number, configured publisher bot ID, and implementation path. A task brief includes the protected contract, the fixtures that demonstrate the decision, and the verification command. Only the implementation path is editable.

### Review a delegated implementation

1. Publish the implementation PR under `owenflow-publisher[bot]` (GitHub user ID `366716410`). Record the repository, PR number, full head SHA, full target base SHA, and authorized implementation path in the delivery system.
2. Run Sol as an independent reviewer in the trusted delivery system. Resolve the current PR and review its exact head against the recorded target base. Review the proposed change against the owner-approved brief, protected contract, fixture expectations, and diff. Independently run the applicable verification against that head with the existing candidate execution controls. Keep publication credentials outside candidate execution.
3. After a passing review, the trusted delivery system can submit a GitHub **Approve** review as `owenflow-reviewer[bot]` (GitHub user ID `366716693`). Use `POST /repos/{owner}/{repo}/pulls/{pull_number}/reviews` with `event` set to `APPROVE`, `commit_id` set to the reviewed full head SHA, and `body` set to `Owenflow delegated step approved for <full PR head SHA> against <full target base SHA> at <exact repository-relative path>`. Give the reviewer installation `Pull requests: write` for this operation. Keep its installation credentials in the trusted delivery system, isolated from the publisher, candidate execution, and PR jobs. Recheck the current head and base before posting and review each new head or base separately. [GitHub review API](https://docs.github.com/en/rest/pulls/reviews#create-a-review-for-a-pull-request)
4. A repository maintainer with write access reruns **Trusted PR scope decision** for the current PR event after approval. The rerun retains the original event's base and head and reads the current review list. If the event is stale, use a run from a current PR event. Editing the PR description triggers a new run while keeping the head intact. Check that the result corresponds to the exact head and base and records the path, reviewer ID, and review ID. Apply the same reevaluation after the reviewer requests changes or a review is dismissed. Keep automatic merge off for this path and have the authorized merger verify the latest decisive review, head, and current base before merging. [GitHub workflow reruns](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs)

### Approve a platform change

The configured platform reviewer is `@alexattd` (GitHub user ID `131183872`). Submit an **Approve** review with the body `Owenflow platform scope approved for <full PR head SHA>`. Rerun the trusted scope job for that commit after the review is submitted. A new push needs a fresh approval. A dismissed or superseded approval fails when reevaluated. A named assignment cannot be widened by approval.

Use a separate contributor account or a GitHub App to author agent platform PRs. Keep the reviewer's credentials with the human owner. GitHub cannot distinguish a person from an agent using that person's credentials. With one configured reviewer, a platform PR authored by that reviewer needs a second authorized human reviewer already enrolled on the base. Author separation applies independently of CLA exemptions.

### Activate on GitHub

Install the private `owenflow-publisher` and `owenflow-reviewer` GitHub Apps on the Owenflow repository (ID `1483911816`) only and enroll them with their respective trusted services. Verify each bot login and numeric GitHub user ID, then set `delegatedReview.publisherId` and `delegatedReview.reviewerId` in the policy to those user IDs. When `delegatedReview` is `null`, the gate requires human platform approval for every PR. Each service should issue a short-lived token restricted to this repository and its own role. Give neither app branch-protection bypass. Keep the reviewer independent of candidate code and publisher credentials. Test the two identities on an Owenflow PR before using delegated review for production changes.

Bootstrap this policy with a platform PR authored under the publisher App and approved by the configured human owner under the current base policy. The new policy starts applying after it lands on the base branch and a PR uses that updated base. Keep **Trusted PR scope decision** required, along with the ordinary checks. The [CODEOWNERS file](../.github/CODEOWNERS) assigns new paths to the owner by default. Its single-file exception mirrors the delegated implementation. Keep native required Code Owner reviews and stale approval dismissal enabled. Verify on GitHub whether the reviewer App's approval satisfies the repository's native approving-review requirement and keep the hosted requirement in force. A historical green check does not by itself prove a review is still approved. [GitHub protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)

For a consuming application, put its own human or team in `.github/CODEOWNERS`, starting with `* @your-org/workflow-owners`. Add an ownerless exact-path line only for each implementation you intend to delegate. Keep contracts, test fixtures, lockfiles, capture settings, CI and the ownership file itself covered by the default. Enable required Code Owner reviews on the target branch, then use the installed scope check below to restrict an individual assignment to its approved path. Ownership is configured in each application repository.

Verify the hosted rules with a publisher-authored single-file step PR. Confirm that the gate fails until the reviewer App approves and the gate is rerun. Push a new head and verify that the previous approval cannot pass the gate. Advance the target base while keeping the same head and verify that a current run requires a fresh approval. Dismiss an approval and rerun to verify that the gate rejects it. Verify with a separate PR changing a protected fixture that only the configured human owner can provide the platform approval. Prefer the organization's **Require workflows to pass** rule where available. With a repository required check, require branches to be up to date before merging, verify that the intended workflow supplies the check for the current head, and protect workflow files with native owner review. The scope gate evaluates ordinary PRs to `main`. A merge queue requires separate verification. [GitHub Code Owners](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners) · [Required workflows](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets)

Run the local decision fixtures with `node --test .dev/pr-scope.test.mjs`.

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
