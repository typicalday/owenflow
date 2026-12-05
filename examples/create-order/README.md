# Create an order through Hono or the CLI

Both adapters call `createOrder`. The owner declares what enables each step in
[the workflow](workflow.ts). Once `read-order` publishes the items, pricing and
allocation can start independently with their respective fixture data.

| Step | Reads | Produces |
| --- | --- | --- |
| Read order | Validated request | Items, shipping preferences, and purchase limit |
| Price order | Items and catalog offer | Merchandise price |
| Allocate stock | Items and warehouse stock | Allocated warehouse or unavailable |
| Quote delivery | Allocation and shipping preferences | Delivery quote or unavailable |
| Total order | Merchandise price and delivery quote | Total quote or unavailable |
| Decide order | Allocation, total quote, and purchase limit | Accepted receipt or a typed refusal |

The sample offer prices one notebook SKU at 450 cents. Central has four units
and west has eight. Allocation chooses the first warehouse with the whole
quantity. Standard metro delivery from central costs 200 cents. Regional and
express service add surcharges, west costs extra, and west cannot serve
regional express requests. A receipt is an in-memory decision with the chosen
warehouse and total. The example performs no writes, reservations, or payments.

## Run from a separate application

From the Owenflow checkout, install the locked development dependencies, then
pack and copy the example into a temporary application.

```sh
npm ci --ignore-scripts
order_demo=$(mktemp -d)
npm pack --pack-destination "$order_demo"
cp -R examples/create-order "$order_demo/app"
cd "$order_demo/app"
npm init -y
npm pkg set type=module
npm install ../typicalday-owenflow-0.1.0-rc.3.tgz hono@4.13.23
npm install --save-dev typescript@5.9.3 @types/node@22.19.19
./node_modules/.bin/tsc --module NodeNext --target ES2023 --strict --types node \
  --rewriteRelativeImportExtensions --outDir dist cli.ts http.ts steps/*/run.test.ts
node dist/cli.js '{"orderId":"example-order","sku":"sample-notebook","quantity":2,"destination":"metro","service":"standard","maxTotalCents":1100}'
node --experimental-strip-types verify.mjs
```

The CLI prints `{"accepted":true,"orderId":"example-order","warehouse":"central","totalCents":1100}`.
The same input returns HTTP 201 through Hono. Keeping that budget and switching
to express adds 300 cents and returns `price-limit`. Insufficient stock returns
`item-unavailable`, an unsupported delivery returns `delivery-unavailable`, and
an unknown service fails request validation. Business refusals return HTTP 409
or CLI exit code 3. Invalid requests return HTTP 400 or CLI exit code 2.

In an application, pass `{ onTrace(event) { console.log(event.stepId, event.status); } }`
as the second argument to `createOrder` to see step outcomes as they happen.
The acceptance tests check that both adapters agree and that each consumer
reads the same artifact occurrence its producer committed, across concurrent
requests with separate lineage.

## Where to make a change

| File | Change |
| --- | --- |
| `workflow.ts` | Wire the six steps with direct imports of each contract and implementation. |
| `interfaces.ts` | Define the TypeScript types that step implementations read and return. |
| `schemas.ts` | Define the runtime JSON Schemas, including numeric bounds and allowed values. |
| `artifacts.ts` | Bind a business role to its TypeScript type and schema. |
| `steps/<step>/contract.ts` | Declare one step's inputs, outputs, and handler type. |
| `steps/<step>/run.ts` | Implement the step against its matching contract. |
| `steps/<step>/run.test.ts` | Test one handler with just the artifacts that step reads. |
| `create-order.ts` | Bind the request and sample fixtures for both adapters. |
| `cli.ts`, `http.ts` | Decode requests and translate receipts into transport responses. |

Read [`interfaces.ts`](interfaces.ts) for the data model and [`artifacts.ts`](artifacts.ts)
for the roles available to step contracts. The delivery and total roles share
the `Quote` type and use different cents bounds in [`schemas.ts`](schemas.ts).
TypeScript checks code against the interface. Owenflow checks incoming and
produced data against the schema and gives consumers an immutable value for the
current run. Keep the type and schema aligned when changing a contract and
exercise the accepted and rejected cases in the application tests.

The owner controls the artifacts, contracts, graph, fixtures, and tests. A
pricing-only task edits `steps/price-order/run.ts` and imports its handler type
from `./contract.ts`. It receives item details and the catalog offer. Shipping
and purchase limits reach only the steps that use them.

## Verify a delegated change

The default verifier runs every module test and the separate `order.test.mjs`
acceptance suite. CI runs that full verification through `npm run check:package`
against the installed tarball.

From the app directory, run one module's tests directly.

```sh
node --experimental-strip-types --test steps/quote-delivery/run.test.ts
```

For a scoped pricing edit, use a reviewer-created candidate checkout and
dependencies installed by the reviewer. From a separate trusted location, use
the copies of `verify.mjs`, `verification-suites.mjs`, and `.owenflow-policy.json`
from the approved app revision, alongside the independently installed
[step policy tool](../../docs/trusted-pr-scope.md#check-a-delegated-step-in-your-application).

```sh
node --experimental-strip-types "$trusted_tools/verify.mjs" \
  --app "$candidate_checkout" --step price-order --base "$approved_base_sha" \
  --policy "$trusted_tools/node_modules/.bin/owenflow-policy"
```

The policy checks the one authorized implementation before the verifier loads
the app's workflow. The planner then selects the pricing unit suite and the
order acceptance suite because pricing feeds the final decision. The verifier
prints those reasons and the deferred suites. Changes to the graph, contracts,
fixtures, tests, or verifier fail the one-file scope check and belong in full
verification. The policy is static. The candidate step executes during the
tests, so use the same isolation you would use for any proposed code.
