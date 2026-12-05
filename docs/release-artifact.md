# Retrieve the tested package

The **Checks** workflow verifies the checkout SHA before it packs. The package check runs `npm pack` once, uses that tarball for the isolated runtime, TypeScript, policy, and create-order checks, and retains the same bytes after those checks pass. The artifact contains the `.tgz` and its `SHA256SUMS` file.

Artifacts from `pull_request` and `merge_group` events are candidate test outputs. The SHA identifies the tested merge or merge-group checkout. Reviewers can download them to verify the package handoff, but they are ineligible for promotion. No workflow consumes them with release credentials.

1. Open the **Checks** run triggered by the `push` of the approved, merged full commit SHA on `main`. Confirm all required checks passed, including the package and Workerd jobs, and select the intended run attempt.
2. Download `owenflow-tested-package-push-<full-commit-sha>-<run-attempt>` from that run's **Artifacts** section. Extract the downloaded wrapper ZIP. Check that it contains the expected versioned `.tgz` and `SHA256SUMS`.
3. In the extracted directory, run `sha256sum -c SHA256SUMS` on Linux or `shasum -a 256 -c SHA256SUMS` on macOS. Compare the reported hash with the **Test the packed package** job log. Promote those exact `.tgz` bytes through the separately approved release process.

The checksum covers the npm `.tgz` rather than the GitHub wrapper ZIP. Use the artifact from the verified run if a separate build has a different compressed hash. Node's gzip implementation can produce different compressed bytes for identical package contents.

During local verification, `npm run check:package` uses disposable files as usual. To retain its tested package, run `npm run check:package -- --retain /path/to/new-directory` from the checkout. The destination must not already exist. The check creates it only after the consumer gates pass. Artifact retention does not sign or publish a package to a registry.

## Promote RC.3 to npm

Confirm the release contribution has genuine signature coverage under the [Owenflow CLA](../CONTRIBUTING.md) before merge. A skipped CLA check does not demonstrate coverage. The authorized publisher verifies the exact version and checksum from the green `main` push, confirms publish access to the `@typicalday` scope, and completes any npm authentication or multi-factor prompt. A successful package check or npm dry run does not authorize a registry write.

Once those prerequisites are met, run this from the verified artifact directory. This command publishes the existing tarball without rebuilding it and selects `next` explicitly.

```sh
npm publish ./typicalday-owenflow-0.1.0-rc.3.tgz \
  --registry https://registry.npmjs.org --access public --tag next
```

After publication, verify the registry receipt against the same approved tarball. If the package already exists, record its `latest` value before publication and confirm it remains unchanged. This release updates only `next`.

```sh
archive=./typicalday-owenflow-0.1.0-rc.3.tgz
expected=$(node -e 'const fs = require("node:fs"); const { createHash } = require("node:crypto"); console.log("sha512-" + createHash("sha512").update(fs.readFileSync(process.argv[1])).digest("base64"));' "$archive")
published=$(npm view @typicalday/owenflow@0.1.0-rc.3 dist.integrity --registry https://registry.npmjs.org)
next=$(npm view @typicalday/owenflow@next version --registry https://registry.npmjs.org)
test "$published" = "$expected" && test "$next" = '0.1.0-rc.3'
```

## Release candidate notes

### 0.1.0-rc.3

The candidate is configured for public npm distribution on the `next` channel.

### 0.1.0-rc.2

- Added `owenflow-policy` for checking one delegated step in a separate application against its owner-approved Git baseline.
- Added a three-step order example that joins independent quote and stock results and exposes the same operation through Hono and a CLI.
- Corrected empty and duplicate `enum` handling and added a pinned audit of the supported JSON Schema profile.
- Added an optional per-run live trace observer and kept private host error causes out of sibling step signals. The observer delivers events in process and has no hosted console exporter.
