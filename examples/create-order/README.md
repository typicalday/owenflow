# Create an order through Hono or the CLI

Both adapters call `createOrder`. The owner declares what enables each step in
[the workflow](workflow.ts), and the runtime can start pricing and allocation
as soon as the request and their respective fixture data are ready.

| Step | Reads | Produces |
| --- | --- | --- |
| Price order | Request and catalog offer | Merchandise price |
| Allocate stock | Request and warehouse stock | Allocated warehouse or unavailable |
| Quote delivery | Allocation and requested destination and service | Delivery quote or unavailable |
| Total order | Merchandise price and delivery quote | Total quote or unavailable |
| Decide order | Allocation, total quote, and buyer's budget | Accepted receipt or a typed refusal |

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
  --rewriteRelativeImportExtensions --outDir dist cli.ts http.ts
node dist/cli.js '{"orderId":"example-order","sku":"sample-notebook","quantity":2,"destination":"metro","service":"standard","maxTotalCents":1100}'
node --test order.test.mjs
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
| `workflow.ts` | Wire the five steps. Each step's contract and implementation has a direct import. |
| `interfaces.ts` | Define the TypeScript types that step implementations read and return. |
| `schemas.ts` | Define the runtime JSON Schemas, including numeric bounds and allowed values. |
| `artifacts.ts` | Bind a business role to its TypeScript type and schema. |
| `contracts/<step>.ts` | Declare one step's inputs, outputs, and handler type. |
| `steps/<step>.ts` | Implement a decision against its matching contract. |
| `create-order.ts` | Bind the request and sample fixtures for both adapters. |
| `cli.ts`, `http.ts` | Decode requests and translate receipts into transport responses. |

Read [`interfaces.ts`](interfaces.ts) for the data model and [`artifacts.ts`](artifacts.ts)
for the roles available to step contracts. The delivery and total roles share
the `Quote` type and use different cents bounds in [`schemas.ts`](schemas.ts).
TypeScript checks code against the interface. Owenflow checks incoming and
produced data against the schema and gives consumers an immutable value for the
current run. Keep the type and schema aligned when changing a contract and
exercise the accepted and rejected cases in the application tests.

The owner controls the artifacts, contracts, graph, fixtures, and acceptance tests.
A pricing-only task edits `steps/price-order.ts` and imports its handler type
from `contracts/price-order.ts`. Keep the matching entries in
`.owenflow-policy.json` on the approved base. Run the
[optional step policy](../../docs/trusted-pr-scope.md#check-a-delegated-step-in-your-application) from the trusted
tools directory with the app checkout, full approved base SHA, and exact step path.
From the Owenflow checkout, `npm run check:package` checks all five paths and runs
the example against the installed tarball.
