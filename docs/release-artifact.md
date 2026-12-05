# Retrieve the tested package

The **Checks** workflow verifies the checkout SHA before it packs. The package check runs `npm pack` once, uses that tarball for the isolated runtime, TypeScript, policy, and create-order checks, and retains the same bytes after those checks pass. The artifact contains the `.tgz` and its `SHA256SUMS` file.

The artifact name includes the verification mode. A selective run demonstrates the suites listed for that change. Release promotion requires a full run on the intended merged commit on `main`. PR and merge-group artifacts are for review only.

1. Locate the full **Checks** run for the approved commit on `main`. If the ordinary push ran selectively, dispatch **Checks** on that commit's current `main` ref with the full option and confirm the run used the intended SHA. Check the package and Workerd jobs.
2. Retrieve `owenflow-tested-package-<event>-<full-commit-sha>-<run-attempt>-full`. Verify its event, ref, SHA and attempt against GitHub. Inspect the verification record alongside the tarball and `SHA256SUMS`.
3. In the extracted directory, run `sha256sum -c SHA256SUMS` on Linux or `shasum -a 256 -c SHA256SUMS` on macOS. Compare the reported digest with the package check log. Promote those exact bytes through the separately approved release process.

For RC artifacts generated before the verification-mode change, use the original run's full package and Workerd evidence and its original artifact name.

The checksum covers the npm `.tgz` rather than the GitHub wrapper ZIP. Use the artifact from the verified run if a separate build has a different compressed hash. Node's gzip implementation can produce different compressed bytes for identical package contents.

During local verification, `npm run check:package` uses disposable files as usual. To retain its tested package, run `npm run check:package -- --retain /path/to/new-directory` from the checkout. The destination must not already exist. The check creates it only after the consumer gates pass. Artifact retention does not sign or publish a package to a registry.

## Promote RC.3 to npm

Confirm the release contribution has genuine signature coverage under the [Owenflow CLA](../CONTRIBUTING.md) before merge. A skipped CLA check does not demonstrate coverage. The authorized publisher verifies the exact version and checksum from the green full run on `main`, confirms publish access to the `@typicalday` scope, and completes any npm authentication or multi-factor prompt. A successful package check or npm dry run does not authorize a registry write.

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
