# Owenflow

Owenflow is a TypeScript framework for building backend workflows from named
steps and typed JSON artifacts. You define what each step reads and produces.
Owenflow validates the graph and its data, starts steps when their inputs are
ready, and records how artifacts move through each run.

## Start with create-order

The **create-order** example runs one order workflow through a Hono route and a
CLI. It uses Owenflow's public package exports and a sample catalog.

```mermaid
flowchart LR
  readOrder -->|items| priceOrder
  readOrder -->|items| allocateStock
  readOrder -->|shipping| quoteDelivery
  readOrder -->|purchase limit| decideOrder
  allocateStock -->|allocation| quoteDelivery
  allocateStock -->|allocation| decideOrder
  priceOrder -->|merchandise| totalOrder
  quoteDelivery -->|delivery| totalOrder
  totalOrder -->|total| decideOrder
```

`readOrder` gives pricing, shipping, and the final decision the pieces of the
request they need. Pricing and stock allocation then start independently.
Delivery uses the allocation and shipping preferences. `totalOrder` combines
merchandise and delivery costs, and `decideOrder` uses the total, allocation,
and purchase limit. Steps consume named artifacts without calling each other.

Run a two-notebook order from this checkout with Node.js 22.13 or later.

```sh
npm ci --ignore-scripts
npm run build
node --experimental-strip-types examples/create-order/cli.ts '{
  "orderId": "example-order", "sku": "sample-notebook", "quantity": 2,
  "destination": "metro", "service": "standard", "maxTotalCents": 1100
}'
```

The receipt includes the `central` warehouse and a total of 1,100 cents.
Change `service` to `express` with the same budget to get a `price-limit` refusal.

Open `workflow.ts` to see the composition, then follow any step's direct
imports to its module. For example, the delivery module keeps its contract,
handler, and unit tests together. The app guide shows the same order over
HTTP and explains how to verify a delegated step change.
[Workflow](examples/create-order/workflow.ts) · [Create-order guide](examples/create-order/README.md)

## Smaller examples

- **Normalize a message.** Run the one-step CLI from this checkout. It returns
  `{"message":"Hello Owenflow","words":2}`. The [normalization workflow](examples/normalize-message/workflow.ts)
  also serves the [Hono adapter](examples/normalize-message/http.ts).

  ```sh
  npm ci --ignore-scripts
  npm run example -- '{"message":"  Hello    Owenflow  "}'
  ```

- **Select verification checks.** Run the [image dimension walkthrough](examples/verification/run.ts)
  after installing the checkout dependencies. Reducing the maximum edge
  selects the resize and preview checks and defers the unrelated upload receipt
  check. A deliberately rotated result passes schema validation and fails the
  orientation check.

  ```sh
  node --experimental-strip-types examples/verification/run.ts
  ```

## Reference

- [Execution model and public API](docs/execution-model.md) covers artifact
  declarations, graph compilation, validated JSON, live traces, cancellation,
  and verification planning.
- [Delegate a step](docs/trusted-pr-scope.md#check-a-delegated-step-in-your-application)
  covers the optional `owenflow-policy` command and the owner-approved task
  boundary.
- [Contributing](CONTRIBUTING.md) explains the contributor agreements.
  [Apache License 2.0](LICENSE) covers redistribution.
- [Release artifacts](docs/release-artifact.md) covers the verified tarball and
  the authorized npm release procedure.

## Verify the checkout

Use Node.js 22.13 or later. Run `npm run check` for type, boundary, runtime, and
build checks, and `npm run check:package` to exercise the installed tarball in
separate applications. `npm run bench:request` measures in-process request
latency against a direct Hono handler, checks response equality, and reports
p50 and p95 in microseconds. It excludes network and startup time.
