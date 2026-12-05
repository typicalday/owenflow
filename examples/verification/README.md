# Verify an image workflow

The [workflow](workflow.ts) consumes source dimensions, a maximum edge, and an upload ID. The resize step publishes a resize plan, the preview step consumes it, and the independent receipt step uses the upload ID. The maximum edge is validated input to the resize step.

From the Owenflow checkout, install dependencies and build the package. Run the walkthrough to plan and execute checks for a resize implementation change.

```sh
npm ci --ignore-scripts
npm run build
node --experimental-strip-types examples/verification/run.ts
```

The planner selects the resize unit suite and whole-workflow acceptance. It defers the preview and receipt unit suites. Whole-workflow acceptance still runs the preview and receipt steps as part of the actual graph. Its [rotation case](image.test.ts) checks that a schema-valid change can still break the business requirement to preserve portrait orientation.

Add `--plan` to show the walkthrough's selection without executing tests. The walkthrough supplies a resize change to the planner. The repository check command derives actual changes and suite enrollment from an approved Git baseline and the [inventory](.owenflow-policy.json).
