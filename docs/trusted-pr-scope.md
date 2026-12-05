# Trusted pull request scope

The **Trusted PR scope decision** job classifies an open PR to `main` using the exact base checkout, the GitHub changed-file list, and Git tree metadata. Its `pull_request_target` workflow runs base code with a read-only Actions token. It uses no repository secrets, dependency installs, cache, PR checkout, or PR code execution. This check governs file scope. The ordinary PR checks exercise the proposed code.

| PR contents | Scope decision |
| --- | --- |
| PR named in a trusted `stepTasks` entry | The named author must modify exactly the assigned existing step, with the file remaining a regular, non-executable source file. Use a separate PR for platform changes. |
| Exactly one modified path in `delegatedPaths` | The path must be a regular, non-executable file on the PR merge base and head. |
| A wider change touching an existing `examples/<project>/steps/**/*.ts` file | Requires a fresh, explicit approval for the exact PR head from an independent trusted reviewer. Deletes, renames, and relocations use the original path when classifying scope. |
| No designated task and no existing step touched | Goes through standard branch review. This includes first step additions and a standalone update to the scope policy. |

Use a separate platform PR to introduce a new step and enroll its existing path for subsequent edits. Keep assignments and reviewer IDs in [the base policy](../.dev/pr-scope-policy.json). A task entry has the form `{ "pullRequest": 42, "authorId": 12345, "path": "examples/normalize-message/steps/normalize.ts" }`. Use the real PR number and immutable GitHub user ID. The decision starts applying when the policy is on the trusted base and the PR run uses that updated base. The normal one-file rule still applies to PRs without a task entry.

The `platformApproverIds` list starts empty. Populate it through protected owner review before using the platform exception. The reviewer must submit an **Approve** review containing exactly `Owenflow platform scope approved for <full PR head SHA>` and must be distinct from the author. After approval, rerun the trusted job for that head. A dismissed or superseded review and an approval on another commit fail when the gate reevaluates. Retain GitHub’s required reviews and stale-approval controls to govern reviews between gate runs. Labels, PR descriptions, author-supplied configuration, and reviews from outside the allowlist cannot authorize widening.

## Enable after bootstrap

1. Merge the base workflow and policy through standard owner review. Keep the workflow, its checker and tests, policy, and CODEOWNERS rules under required platform-owner review.
2. Run a new PR event after the gate is on `main`. Verify a one-file step edit passes and a step plus a protected file fails. Confirm the run evaluates the displayed PR head and that a candidate-defined job with the same name cannot satisfy the configured requirement.
3. Prefer the organization or enterprise **Require workflows to pass** rule for binding the intended workflow. If using repository required checks, verify GitHub associates this specific job to the current PR head and the expected check source, and use protected review for workflow changes. Until these settings and live checks are verified, use the decision as reviewer evidence. Retain the ordinary PR checks and branch review for code correctness and platform changes.

A base or head change during evaluation, an incomplete GitHub file inventory, or unsupported Git metadata fails closed. Update the PR against `main` and rerun for the latest head if its event is stale. Merge queue enforcement for this policy requires a separately verified merge-group design before activation.

Run the local decision fixtures with `node --test .dev/pr-scope.test.mjs`. The [local checkout guard](../.dev/check-step-scope.mjs) remains available to scope a developer or agent before opening a PR.

GitHub documents event behavior, check eligibility, and the organization or enterprise required-workflow rule. [Pull request target security](https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target) · [Required status check behavior](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks) · [Ruleset workflows](https://docs.github.com/en/enterprise-cloud@latest/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/troubleshooting-rules#troubleshooting-ruleset-workflows)

## Check a delegated step in your application

The package includes the optional `owenflow-policy` command. Install the pinned package and TypeScript `5.9.3` in a separate trusted tooling directory as development dependencies. The runtime and its dependency graph do not load TypeScript.

At the root of the approved app commit, add `.owenflow-policy.json`. List each delegable implementation and its owner-controlled contract by repository-relative `.ts` path.

```json
{
  "steps": [{ "path": "steps/normalize.ts", "contract": "contracts.ts" }]
}
```

The file-scope guard reads that inventory from the approved commit. Supply the full base SHA and the one exact path authorized for the task. Run the installed command from the trusted tools directory against a separate candidate checkout.

```sh
./node_modules/.bin/owenflow-policy "$candidate_checkout" "$approved_base_sha" steps/normalize.ts
```

The command compares committed, staged, unstaged, and untracked changes. It excludes untracked files in the checkout's root `node_modules/` and `dist/`. The handler may use named type-only imports from its declared contract and `@typicalday/owenflow/step-api`. Keep the graph, schema, fixtures, adapters, and policy inventory outside the delegated file. Run your app's trusted typecheck and acceptance tests separately. Use a reviewer-controlled checkout, Git setup, and tool installation, with the base and exact task path selected independently of the candidate. The command is a static check. Runtime isolation and hosted merge enforcement require their own controls.

Business fields such as `reason` may be defined in an output object or read from an explicit input path such as `inputs.request.reason`. Keep those reads rooted in the handler's validated inputs. A step uses `signal.aborted` for cancellation and does not read `signal.reason`.
