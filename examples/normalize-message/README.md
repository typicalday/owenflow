# Normalize an incoming message

The [workflow](workflow.ts) registers one step. Its [contract](steps/normalize-message/contract.ts) binds the named roles from [the artifact declarations](artifacts.ts). The [handler](steps/normalize-message/run.ts) receives validated input, collapses whitespace, and returns the normalized text and word count. The runtime validates the input and the published result.

From the Owenflow checkout, install dependencies and build the package. Run the CLI with a JSON argument.

```sh
npm ci --ignore-scripts
npm run build
npm run example -- '{"message":"  hello\n Owenflow\tworld  "}'
```

The result is `{"message":"hello Owenflow world","words":3}`. [Hono](http.ts) serves the same transformation at `POST /normalize`. The CLI and Hono call [`normalizeMessage`](normalize-message.ts) to seed and run the workflow. Invalid input receives HTTP 400 or CLI exit code 2.

The [unit suite](steps/normalize-message/run.test.ts) calls the handler with valid artifacts. The [acceptance suite](normalize-message.test.ts) exercises the graph through both adapters and verifies output validation. An implementation-only change to `steps/normalize-message/run.ts` selects both suites. See the [.owenflow-policy.json inventory](.owenflow-policy.json) for their enrollment.
