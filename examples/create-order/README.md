# Order and delivery workflows

The [order workflow](workflows/order/workflow.ts) validates a request, prices its items, checks stock, and produces a receipt. The [delivery-check workflow](workflows/delivery-check/workflow.ts) takes an existing allocation and shipping preferences and returns a delivery quote and budget assessment. Both register the same delivery steps with their original contracts.

| Scope | Owns |
| --- | --- |
| [Delivery domain](domains/delivery) | The shipping and base-rate roles and `calculate-base-rate`. The tariff lives in the step's private `rates.ts`. |
| [Application](application) | Allocation, purchase-limit, quote, and delivery-budget contracts, plus the `quote-delivery` and `review-delivery-budget` steps used by both workflows. |
| [Hosts](hosts) | HTTP and CLI entry points, capture profiles, and the local recording demo. |
| [Order workflow](workflows/order) | Its request, merchandise, stock, total, and receipt contracts and the steps specific to placing an order. |

Each scope keeps TypeScript interfaces, JSON Schemas, and named artifact declarations in `interfaces.ts`, `schemas.ts`, and `artifacts.ts`. Each step's `contract.ts` names its input and output roles. Its `run.ts` performs the transformation. The owner imports both directly in each graph. A binding names a business role as well as a schema. Both graphs use the canonical `delivery.shipping` role, supplied by `read-order` in the order graph and seeded at ingress in delivery check.

`calculate-base-rate` publishes one `delivery.base-rate` per run. `quote-delivery` combines it with the shipping preferences and allocation. `review-delivery-budget` checks whether the base rate alone fits within the purchase limit. Each consumer starts when its own inputs are ready and reads the same immutable occurrence. The acceptance tests check the producer count and occurrence IDs. The budget assessment is an independent output of the order graph. The receipt uses the actual quoted total, including merchandise and any delivery surcharges.

## Place an order

From the Owenflow checkout, install dependencies and build the package once.

```sh
npm ci --ignore-scripts
npm run build
node --experimental-strip-types examples/create-order/hosts/cli.ts \
  '{"orderId":"example-order","sku":"sample-notebook","quantity":2,"destination":"metro","service":"standard","maxTotalCents":1100}'
```

The CLI prints `{"accepted":true,"orderId":"example-order","warehouse":"central","totalCents":1100}`. The [HTTP host](hosts/http.ts) accepts the same JSON at `POST /orders` and returns HTTP 201. Both adapters call [`createOrder`](create-order.ts), which seeds the request and sample catalog and warehouse data, runs the order graph, and returns its receipt.

| Request outcome | HTTP | CLI exit code |
| --- | --- | --- |
| Accepted | 201 | 0 |
| `price-limit`, `item-unavailable`, or `delivery-unavailable` | 409 | 3 |
| Invalid input, such as an unknown shipping service | 400 | 2 |

The sample catalog prices notebooks at 450 cents. Central has four units and west has eight. Allocation chooses the first warehouse with the full quantity. Standard metro delivery from central costs 200 cents. Regional delivery has a higher base rate, express service and west fulfillment add surcharges, and west cannot serve regional express orders. The example returns an in-memory receipt. Pass `{ onTrace(event) { console.log(event.stepId, event.status); } }` as the second argument to `createOrder` to see the execution order.

## Inspect a recorded order

The host assigns an invocation ID before decoding JSON. A valid order becomes the `order.request` artifact consumed by the `read-order` step. Headers, cookies and the raw body stay at the transport boundary.

From the Owenflow repository root, generate sample invocations into a new private directory and open the inspector. Use the loopback URL printed by the last command.

```sh
npm ci --ignore-scripts
npm run build
export OWENFLOW_RECORD_DIR="$(mktemp -d)"
OWENFLOW_CAPTURE=local-debug npm run --silent inspect:order -- seed
npm run --silent inspect -- "$OWENFLOW_RECORD_DIR"
```

Open the HTTP 409 invocation by the ID printed by `seed`. Inspect the receipt linked to the response body. The workflow completed successfully and the receipt records a business refusal. Select `decide-order` in the graph and open its `total` and `purchaseLimit` inputs. The committed total is 1,400 cents and the purchase limit is 1,100 cents. The same artifact occurrence has the same ID everywhere it appears.

Compare the two HTTP 400 invocations. Malformed JSON ends at decoding, before there is a run ID or a seeded request artifact. A schema-invalid order reaches the engine and its steps are skipped. The graph shows the planned wiring and the timeline shows which events actually occurred.

To send your own orders, set the same directory in a second terminal and run `OWENFLOW_CAPTURE=local-debug npm run --silent inspect:order -- serve`. Post the order to the loopback address printed by the host. The response header `x-owenflow-invocation-id` opens that invocation in the viewer. The CLI accepts the same order with `npm run --silent inspect:order -- cli '<order JSON>'`. It prints the invocation ID to stderr and the receipt to stdout. The host's [capture profiles](hosts/capture-profiles.mjs) list the precise artifacts and fields each profile permits.

## Run as a separate application

Copy the example directory once. The CLI runs with just the packed core library. From the Owenflow checkout:

```sh
order_demo=$(mktemp -d)
npm pack --pack-destination "$order_demo"
npm pack --workspace @typicalday/owenflow-inspect --pack-destination "$order_demo"
cp -R examples/create-order "$order_demo/app"
cd "$order_demo/app"
npm init -y
npm pkg set type=module
npm install ../typicalday-owenflow-[0-9]*.tgz
node --experimental-strip-types hosts/cli.ts '{"orderId":"example-order","sku":"sample-notebook","quantity":2,"destination":"metro","service":"standard","maxTotalCents":1100}'
```

For HTTP, add Hono. To exercise the full example, also install its verification tools and local recording adapter:

```sh
npm install hono@4.13.23
npm install --save-dev typescript@5.9.3 ../typicalday-owenflow-inspect-*.tgz
./node_modules/.bin/owenflow-check --full
```

## Follow a step decision

The order graph uses `total-order` to add merchandise and delivery charges, then `decide-order` to determine the receipt. The decision handler reads allocation, total, and purchase limit. Its branches for unavailable stock, unavailable delivery, and an over-budget total belong together because they determine one receipt, including which refusal takes precedence. Recalculating delivery charges there would duplicate work owned upstream. The base rate has its own step because the delivery quote and the budget review both consume it. [Order graph](workflows/order/workflow.ts) · [Decision handler](workflows/order/steps/decide-order/run.ts)

The decision unit test supplies allocation, total, and purchase-limit artifacts directly. It checks acceptance at the exact limit, refusal at one cent over, and the stock refusal taking precedence when delivery is also unavailable. The order acceptance suite runs the graph and verifies the receipt, the independent budget assessment, and the shared base-rate occurrence. [Decision unit test](workflows/order/steps/decide-order/run.test.ts) · [Order acceptance suite](workflows/order/order.test.mjs)

The receipt makes the business decision visible to callers. The HTTP host decodes the request, maps the receipt to HTTP 201 or 409, and saves a recording when configured. [HTTP host](hosts/http.ts)

## Add a step

Use `calculate-base-rate` as the pattern when adding another delivery decision.

1. Put shared delivery data in the domain's [interfaces, schemas and artifact roles](domains/delivery/). Create the step's `contract.ts`, `run.ts` and `run.test.ts` together, following the [base-rate step](domains/delivery/steps/calculate-base-rate/).
2. In each [workflow](workflows/) that needs the result, import the step and bind its output artifact to the consumer. A workflow that does not use it needs no edit.
3. Enroll it once per applicable section of the [owner inventory](.owenflow-policy.json). The top-level `steps` entry pairs the handler with its contract for delegated edits. The `isolation.steps` entry records its unit suite and private files. List the contract in `declarations` and the handler in the `steps` of each consuming workflow. Run `owenflow-check --full` after this ownership change.

For an implementation-only edit to an existing step, the registrations already exist.

## Verify a delegated change

The [inventory](.owenflow-policy.json) records the step implementations, their allowed private files, their isolated unit suites, and each graph's whole-workflow acceptance tests. Each unit suite calls a single handler with artifact fixtures. An edit to `calculate-base-rate/run.ts` or its `rates.ts` selects that step's unit suite and both workflows' acceptance suites.

From the candidate application checkout, use the [reviewer-installed policy and check commands](https://github.com/typicalday/owenflow/blob/main/docs/trusted-pr-scope.md) with an approved base commit. Give the scope command the exact file delegated for the edit. This example delegates the private rate module.

```sh
node "$trusted_tools/node_modules/.bin/owenflow-policy" \
  "$PWD" "$approved_base_sha" domains/delivery/steps/calculate-base-rate/rates.ts
node "$trusted_tools/node_modules/.bin/owenflow-check" --base "$approved_base_sha"
```

The scope command verifies the authorized edit set. The check command reports changed paths, why it selected each suite, and which suites it deferred. Pass `--plan` to see that report before executing tests, or `--full` to run every suite. Follow the application's normal candidate execution controls when running proposed code.
