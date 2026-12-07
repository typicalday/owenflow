# Owenflow

Owenflow builds in-process TypeScript workflows from isolated steps. A workflow imports the steps it needs. Each step declares its input and output artifacts. The engine starts a step when its inputs are ready, validates what it publishes, and records which other steps received that value.

## Follow an order

Two notebooks cost 900 cents. Standard delivery costs 200 cents. With a purchase limit of 1,100 cents, the order is accepted. Choosing express delivery with the same limit produces a business refusal. HTTP and CLI both call the same operation.

```sh
npm ci --ignore-scripts
npm run build
node --experimental-strip-types hosts/create-order/cli.ts '{
  "orderId": "example-order", "sku": "sample-notebook", "quantity": 2,
  "destination": "metro", "service": "standard", "maxTotalCents": 1100
}'
```

The delivery domain owns the base-rate calculation. The order workflow registers that step once. The quote and budget-review steps consume the same published rate. A second workflow uses the same delivery steps to check a quote without creating an order. Each workflow names its producers. Adding a step to the domain directory has no effect on an existing graph.

```mermaid
flowchart LR
    read[Read order] -->|items| price[Price merchandise]
    read -->|items| allocate[Allocate stock]
    read -->|shipping| rate[Calculate base rate]
    rate -->|base rate| quote[Quote delivery]
    read -->|shipping| quote
    rate -->|base rate| review[Review delivery budget]
    read -->|purchase limit| review
    allocate -->|allocation| quote
    price -->|merchandise| total[Total order]
    quote -->|delivery| total
    total -->|total| decide[Decide order]
    allocate -->|allocation| decide
    read -->|purchase limit| decide
```

Compare the [order graph](examples/create-order/workflows/order/workflow.ts) with the [delivery-check graph](examples/create-order/workflows/delivery-check/workflow.ts) to see the same domain step in two compositions. See the [order application](examples/create-order/README.md) for the complete bindings, sample receipt, and Hono route. Use Node.js 22.13 or later.

## Inspect a run

Open an order that returned HTTP 409 and follow its receipt back to the calculated total and the customer's purchase limit. The optional inspector runs locally and reads the same v1 document a Cloudflare Worker can write to R2. [Inspect a local order](docs/recording.md)

## Change one decision

A step has a protected contract, a private implementation, and unit tests that supply input artifacts. Business logic and constants stay with that step. If several steps need a result, their workflows register the producer and bind its artifact. Workflow code assembles steps. Handler code cannot import another handler or a parent workflow's logic.

Verification starts with the files that changed. A base-rate edit selects the producer's unit tests and acceptance tests for both workflows that register it. The stock-allocation unit suite can stay deferred. Changing a side branch still selects whole-workflow acceptance because an error in that branch can fail the request. Both selective and full runs enforce the source boundaries.

```sh
npm test
npm run lint:isolation
npm run check:full
```

In an application using the installed package, run `owenflow-check` from its root. Pass `--plan` to see which suites the diff selects, or `--full` to run every enrolled suite. [Application verification guide](docs/trusted-pr-scope.md#verify-an-application)

On an npm lockfile change, the CLI also shows which steps reach changed package versions through their runtime imports. Lockfile changes still select the full suite. [Read a dependency report](docs/trusted-pr-scope.md#understand-a-dependency-upgrade)

## Where a change belongs

| If you are changing… | Start here |
| --- | --- |
| Which artifacts a step can read or publish | The application's protected [step contract and workflow bindings](examples/create-order/workflows/order/) |
| When a step runs or an artifact becomes available | The [in-memory engine](src/core/) |
| What a trace contains and how a saved v1 record is read | The [portable recorder and format](src/recording/) |
| How an HTTP request or CLI invocation maps to a workflow result | The [order hosts](hosts/create-order/) |
| Where records are stored or how they appear locally | The [R2 adapter](src/adapters/r2/) or the optional [filesystem and inspector package](packages/inspect/) |

## Examples and references

- [Create order](examples/create-order/README.md) shows domain ownership, fork and join, two transports, and reuse across workflows.
- [Normalize a message](examples/normalize-message) is the smallest HTTP and CLI application. Run `npm run example -- '{"message":"  Hello    Owenflow  "}'` to get a message and word count.
- [Image verification](examples/verification) shows how a shape-valid result can fail the step's behavioral tests and how a private change selects suites.
- [Engineering charter](docs/charter.md) explains ownership and enforcement. [Execution model](docs/execution-model.md) describes graph admission, validation, cancellation and traces.
- [Application and delegated-step checks](docs/trusted-pr-scope.md) explains the protected tooling boundary. [Release verification](docs/release-artifact.md) covers the packed artifact.
- [Contributing](CONTRIBUTING.md) · [Apache License 2.0](LICENSE)
