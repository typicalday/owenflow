# Working on Owenflow

The workflow owner defines the graph, artifact roles, schemas, and acceptance cases. The runtime invokes each registered step as its inputs become available. Step work starts with the assigned module's contract and unit examples.

- Modify only the implementation paths authorized for the task. Changes to a graph, contract, fixture, test, ownership inventory, toolchain, or CI policy belong to their owners.
- A handler reads validated input artifacts and returns its declared outputs. Keep business logic and constants inside the owning step. Share a computed result by publishing an artifact. Compose reusable steps at their public entry points in a workflow.
- Before editing or reviewing a handler, compare its responsibility with its name, contract, and place in the graph. Raise any needed change to a step or artifact boundary with the workflow owner. [Step authoring and review](docs/charter.md#author-and-review-a-step)
- Keep external I/O in the adapter under the pure handler profile. The adapter decodes the transport and supplies validated inputs. It cannot decide eligibility, select a rate, or duplicate a workflow decision.
- Give a step unit test explicit artifact fixtures. Run the real graph to verify workflow behavior. The entire graph can determine success, including independent branches.
- Run the default selective check for normal edits. Run the full check explicitly for exhaustive verification. Keep ownership and lint checks active in both modes. A failing boundary check fails the task.
- For a policy change, demonstrate an accepted example and a rejected counterexample. For a runtime boundary, exercise the actual behavior. Deferred tests have no new result for this change.
- Keep artifact publication and execution order in the engine. Keep capture and projection in the portable recorder. Storage adapters implement `RecordingSink` against the finalized, versioned document. The Node filesystem sink and local UI belong to the optional inspector workspace. Keep its files and executable out of the core package. Transport hosts own correlation and response mapping. Preserve the import-boundary checks and the installed-package and Worker probes when editing these layers. [Recording architecture and checks](docs/recording.md#ownership-and-verification)

Before adding or moving a file, identify which example or package owns it and use the [repository filing rules](docs/charter.md#where-files-belong).

Keep optional review assistance in the active conversation and run deterministic verification in CI. Preserve protected review, packaging and permission controls. Keep sensitive data outside this repository.
