# Create an order through Hono or the CLI

This example installs Owenflow's packed release candidate as an application
dependency. Both adapters call `createOrder` on the same compiled graph.

```text
order.request + catalog.offer ── quote-order ── order.quote ─┐
order.request + catalog.offer ── check-stock ── order.stock ─┼─ create-receipt ── order.receipt
order.request ────────────────────────────────────────────────┘
```

The quote and stock handlers can start independently. The receipt handler
declares the quote and stock artifacts in addition to the original request.
The graph starts the receipt step after both producers publish their outputs.
The host seeds a
read-only sample offer of eight notebooks at 450 cents each. A receipt is an
in-memory result. The example performs no writes, reservations, or payments.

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
node dist/cli.js '{"orderId":"example-order","sku":"sample-notebook","quantity":2,"maxTotalCents":900}'
node --test order.test.mjs
```

The CLI prints `{"accepted":true,"orderId":"example-order","totalCents":900}`.
The test calls Hono in process, compares its response with the CLI and checks
that the receipt consumes the same run-local quote and stock occurrences its
producers committed. It also checks that two concurrent requests have separate
results and lineage, and that the trace omits order IDs and SKU values.

| Request | Expected result | HTTP | CLI exit |
| --- | --- | --- | --- |
| Two notebooks with a 900-cent limit | Accepted receipt for 900 cents | 201 | 0 |
| Two notebooks with an 899-cent limit | `price-limit` | 409 | 3 |
| Nine notebooks with a 5,000-cent limit | `item-unavailable` | 409 | 3 |
| Quantity zero | Invalid request | 400 | 2 |

## Delegate one handler

The owner controls `contract.ts`, `workflow.ts`, the sample offer and the
acceptance test. A quote-only task edits `steps/quote-order.ts`. Its handler
imports only the approved type and multiplies the requested quantity by the
offer's price in cents. Preserve the artifact IDs, schemas and approval
behavior. The example's `.owenflow-policy.json` records which contract governs
each of the three steps. Commit that inventory with the approved app baseline.
Run the [optional step policy](../../README.md#use-the-step-policy-in-your-app)
from the trusted tools directory with the app checkout, full approved base SHA,
and exact task path such as `steps/quote-order.ts`. From the Owenflow checkout,
`npm run check:package` checks all three step assignments and runs this example
against the installed tarball.
