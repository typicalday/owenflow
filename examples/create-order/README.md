# Order and delivery workflows

The [order workflow](workflows/order/workflow.ts) validates a request, prices its items, checks stock, and produces a receipt. The [delivery-check workflow](workflows/delivery-check/workflow.ts) takes an existing allocation and shipping preferences and returns a delivery quote and budget assessment. Both register the same delivery steps with their original contracts.

| Scope | Owns |
| --- | --- |
| [Delivery domain](domains/delivery) | The shipping and base-rate roles and `calculate-base-rate`. The tariff lives in the step's private `rates.ts`. |
| [Application](application) | Allocation, purchase-limit, quote, and delivery-budget contracts, plus the `quote-delivery` and `review-delivery-budget` steps used by both workflows. |
| [Order workflow](workflows/order) | Its request, merchandise, stock, total, and receipt contracts and the steps specific to placing an order. |

Each scope keeps TypeScript interfaces, JSON Schemas, and named artifact declarations in `interfaces.ts`, `schemas.ts`, and `artifacts.ts`. Each step's `contract.ts` names its input and output roles. Its `run.ts` performs the transformation. The owner imports both directly in each graph. A binding names a business role as well as a schema. Both graphs use the canonical `delivery.shipping` role, supplied by `read-order` in the order graph and seeded at ingress in delivery check.

`calculate-base-rate` publishes one `delivery.base-rate` per run. `quote-delivery` combines it with the shipping preferences and allocation. `review-delivery-budget` checks whether the base rate alone fits within the purchase limit. Each consumer starts when its own inputs are ready and reads the same immutable occurrence. The acceptance tests check the producer count and occurrence IDs. The budget assessment is an independent output of the order graph. The receipt uses the actual quoted total, including merchandise and any delivery surcharges.

## Place an order

From the Owenflow checkout, install dependencies and build the package once.

```sh
npm ci --ignore-scripts
npm run build
node --experimental-strip-types hosts/create-order/cli.ts \
  '{"orderId":"example-order","sku":"sample-notebook","quantity":2,"destination":"metro","service":"standard","maxTotalCents":1100}'
```

The CLI prints `{"accepted":true,"orderId":"example-order","warehouse":"central","totalCents":1100}`. The [HTTP host](../../hosts/create-order/http.ts) accepts the same JSON at `POST /orders` and returns HTTP 201. Both adapters call [`createOrder`](create-order.ts), which seeds the request and sample catalog and warehouse data, runs the order graph, and returns its receipt.

| Request outcome | HTTP | CLI exit code |
| --- | --- | --- |
| Accepted | 201 | 0 |
| `price-limit`, `item-unavailable`, or `delivery-unavailable` | 409 | 3 |
| Invalid input, such as an unknown shipping service | 400 | 2 |

The sample catalog prices notebooks at 450 cents. Central has four units and west has eight. Allocation chooses the first warehouse with the full quantity. Standard metro delivery from central costs 200 cents. Regional delivery has a higher base rate, express service and west fulfillment add surcharges, and west cannot serve regional express orders. The example returns an in-memory receipt. Pass `{ onTrace(event) { console.log(event.stepId, event.status); } }` as the second argument to `createOrder` to see the execution order.

## Run as a separate application

The example application owns the workflow and steps. Its HTTP and CLI hosts live under `hosts/create-order`. To run the CLI in a separate project, copy the application and its two CLI host files, keeping their relative paths:

```sh
order_demo=$(mktemp -d)
npm pack --pack-destination "$order_demo"
mkdir -p "$order_demo/examples" "$order_demo/hosts/create-order"
cp -R examples/create-order "$order_demo/examples/"
cp hosts/create-order/{cli,invocation}.ts "$order_demo/hosts/create-order/"
cd "$order_demo"
npm init -y
npm pkg set type=module
npm install ./typicalday-owenflow-*.tgz
npm install --save-dev typescript@5.9.3
(cd examples/create-order && ../../node_modules/.bin/owenflow-check --full)
```

Run `node --experimental-strip-types hosts/create-order/cli.ts` with the order JSON from above. The CLI needs only the core package. For HTTP, also copy `hosts/create-order/http.ts` to the same location and install Hono. The [delivery-check acceptance suite](workflows/delivery-check/delivery-check.test.ts) shows how to call the second graph directly.

## Verify a delegated change

The [inventory](.owenflow-policy.json) records the step implementations, their allowed private files, their isolated unit suites, and each graph's whole-workflow acceptance tests. Each unit suite calls a single handler with artifact fixtures. An edit to `calculate-base-rate/run.ts` or its `rates.ts` selects that step's unit suite and both workflows' acceptance suites.

From the candidate application checkout, use the [reviewer-installed policy and check commands](../../docs/trusted-pr-scope.md) with an approved base commit. Give the scope command the exact file delegated for the edit. This example delegates the private rate module.

```sh
node "$trusted_tools/node_modules/.bin/owenflow-policy" \
  "$PWD" "$approved_base_sha" domains/delivery/steps/calculate-base-rate/rates.ts
node "$trusted_tools/node_modules/.bin/owenflow-check" --base "$approved_base_sha"
```

The scope command verifies the authorized edit set. The check command reports changed paths, why it selected each suite, and which suites it deferred. Pass `--plan` to see that report before executing tests, or `--full` to run every suite. Follow the application's normal candidate execution controls when running proposed code.
