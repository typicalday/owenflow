# Engineering charter

A developer should be able to explain a request from its workflow, a single decision from its step, and a particular execution from its trace. The graph and its contracts are owned by the application designer. A coding agent receives a step's typed inputs, published outputs, refusal semantics, protected examples and an exact edit scope.

## How a change crosses a boundary

| Decision | Owner | Observable evidence |
| --- | --- | --- |
| Which value represents a business concept? | The domain or workflow that defines the artifact role, its meaning and portable JSON representation | Named contract, TypeScript vocabulary, JSON Schema, valid and invalid examples |
| How is the value calculated? | One step | Private implementation, artifact fixtures, unit suite |
| Who needs the value? | Each consuming workflow | Explicit producer and consumer bindings. One producer may supply several consumers. |
| When can the work start? | The engine | Validated input occurrences, readiness, trace timings and output provenance |
| Which checks run after an edit? | The protected verification inventory and changed files | Selected suites, reasons and deferred suites. Unknown impact requires broader verification. |

Register the same domain or application step in every workflow that needs it. Each graph imports the same contract and handler and uses the canonical artifact roles declared by the contract. The order and delivery-check graphs both register `calculate-base-rate`. The order graph gets `delivery.shipping` from `read-order`, and delivery check accepts the same role as a workflow input. Each run computes its own base rate and shares it with the delivery quote and budget review. A handler keeps its private calculations local. A rate change can affect both consumers’ outcomes while their contracts stay the same. [Order graph](../examples/create-order/workflows/order/workflow.ts) · [Delivery-check graph](../examples/create-order/workflows/delivery-check/workflow.ts) · [Base-rate contract](../examples/create-order/domains/delivery/steps/calculate-base-rate/contract.ts) · [Base-rate handler](../examples/create-order/domains/delivery/steps/calculate-base-rate/run.ts)

## Author and review a step

Start with the step's name, contract, unit examples, and neighbors in the graph. In `run.ts`, implement the operation named by the step using the declared inputs. Keep calculations and branches together when they serve that operation and their intermediate results are private. Publish a named artifact when another step or caller needs the result. The existing step can publish it if it belongs to the same operation. Split out a decision when it has a purpose you can name and test independently.

Review the handler alongside the graph. Ask “What happens here that I would miss by reading the workflow?” A step named `decide-order` that also charges a card would hide a payment from the graph and make a receipt decision harder to test. An artifact fixture should be enough to test the decision without mocking a payment provider. If the change calls for a new step, artifact, or binding beyond the delegated edit, tell the workflow owner which result needs to cross the boundary and who will consume it. The workflow owner approves changes to the contract, graph, and tests.

Under the pure handler profile, keep external I/O in the host. Seed the facts the workflow needs as input artifacts, return business outcomes as output artifacts, and let the host map the outcomes to responses or perform external actions. Unit-test the decision by supplying declared input fixtures and asserting the output, including relevant refusal and boundary cases. Run the actual graph to verify the wiring and the resulting behavior. [Order workflow examples](../examples/create-order/README.md#follow-a-step-decision)

## Where files belong

Keep a runnable example together under `examples/<application>/`, including its entry points, workflows, sample inputs, tests and walkthrough. Put package-specific source and tests with the package that ships the capability. Repository verification owns the probes that install packages or run the same example in another environment. Repository lint flags JavaScript and TypeScript outside the approved source directories.

Name an implementation for the operation or contract a reader is looking for. A public package export can point directly at a named implementation file. Inside a step directory the directory already names the decision, so its three standard files are `contract.ts`, `run.ts`, and `run.test.ts`. During review, trace one ordinary change from the README to the file that owns it and check that its test can be found from there.

## Engineering requirements

- Reject missing producers, duplicate producers and cycles at graph admission. Validate inputs and the complete set of a step's outputs before publication.
- Make the assigned edit scope and source boundaries executable checks. Keep reviewer-controlled fixtures, lint policy and suite inventory outside a step task.
- Run selective tests by default. A private edit selects the owner's unit and the applicable whole-workflow acceptance suites. Preserve an explicit full mode and report when changes demand all suites.
- Enforce isolated unit tests. Fixtures represent declared artifacts. A workflow acceptance case can execute all its steps without invoking each step's unit suite.
- Keep request state in memory and scoped to its invocation. HTTP and CLI adapters call the same workflow. Trace producer and consumer occurrences without recording payloads by default.
- Separate source-policy checks from a runtime security boundary. Current handlers run inside the host process. Executing code from an untrusted publisher requires separate isolation.

JSON Schema, worker-compatible validation and standard TypeScript interfaces supply the contract vocabulary. Owenloop supplies the artifact-driven scheduling model. Pstack supplies the protected ownership, negative controls and independent verification practices. [Execution model](execution-model.md) · [Step isolation audit](step-isolation-audit.md) · [Pstack guide](https://github.com/typicalday/pstack-project-playbook/blob/fa05ccd8d3ccb803cd8cf6d4774fcda8efc3b597/docs/pstack-react-typescript-project-guide.md)
