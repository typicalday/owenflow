# Retrieve the tested package

The **Checks** workflow verifies the checkout SHA before it packs. The package check packs the core package once, uses that tarball for the isolated runtime, TypeScript, policy, and create-order checks, and retains the same bytes after those checks pass. The artifact contains the `.tgz` and its `SHA256SUMS` file.

Full verification packs the optional inspector separately, installs it alongside the core tarball in a disposable consumer, and exercises the installed CLI and filesystem adapter. The release artifact and npm promotion workflow cover the core package only. Use the workspace inspector from this checkout. Publishing the inspector requires a separate release decision and promotion of its verified bytes.

The artifact name includes the verification mode. A selective run demonstrates the suites listed for that change. Release promotion requires a full run on the intended merged commit on `main`. PR and merge-group artifacts are for review only.

1. Locate the full **Checks** run for the approved commit on `main`. If the ordinary push ran selectively, dispatch **Checks** on that commit's current `main` ref with the full option and confirm the run used the intended SHA. Check the package and Workerd jobs.
2. Retrieve `owenflow-tested-package-<event>-<full-commit-sha>-<run-attempt>-full`. Verify its event, ref, SHA and attempt against GitHub. Inspect the verification record alongside the tarball and `SHA256SUMS`.
3. In the extracted directory, run `sha256sum -c SHA256SUMS` on Linux or `shasum -a 256 -c SHA256SUMS` on macOS. Compare the reported digest with the package check log. Promote those exact bytes through the separately approved release process.

The npm promotion workflow accepts one earlier artifact without the verification record or the `-full` suffix. It matches Checks run `47564318983`, attempt `1`, the main commit `03129dc69a97d7ba711b26fe69be9105d8e81287`, version `0.1.0-rc.3`, and SHA-256 `7de205ef8e80a1cc681ddf947f0ab8c24d33c35cf2ee73c370d1649b3548b9e6`. The workflow still requires the successful package and Workerd jobs and verifies the original tarball.

The checksum covers the npm `.tgz` rather than the GitHub wrapper ZIP. Use the artifact from the verified run if a separate build has a different compressed hash. Node's gzip implementation can produce different compressed bytes for identical package contents.

During local verification, `npm run check:package` uses disposable files as usual. To retain its tested package, run `npm run check:package -- --retain /path/to/new-directory` from the checkout. The destination must not already exist. The check creates it only after the consumer gates pass. Artifact retention does not sign or publish a package to a registry.

## Promote an RC through GitHub Actions

Confirm the release contribution has genuine signature coverage under the [Owenflow CLA](../CONTRIBUTING.md) before merge. A skipped CLA check does not demonstrate coverage. Enable publication only after the release decision approves the exact version and tarball SHA-256.

1. In GitHub, protect the `npm-next` environment. Restrict deployments to the `main` branch.
2. On the npm package settings page, add a [GitHub Actions trusted publisher](https://docs.npmjs.com/trusted-publishers/) for organization `typicalday`, repository `owenflow`, workflow file `npm-publish.yml`, and environment `npm-next`. Enable direct `npm publish`. The package must already exist before this configuration can be added. Complete the first OIDC publish within npm’s configuration validation window.
3. In GitHub Actions, dispatch **Publish npm release candidate** from `main`. Enter the full Checks run ID, its exact attempt, the RC version, and the approved tarball SHA-256. The source Checks commit can be an ancestor of the current `main`. Leave **Publish the verified tarball to npm** disabled to validate the artifact without writing to npm.
4. Match the verification job’s Checks link, version, commit, and SHA-256 against the approved release before dispatching with publication enabled. The publisher verifies the same tarball bytes, publishes with OIDC to `next`, and checks the registry integrity, `next` version, and prior `latest` value. The Checks run in the verification summary records the commit that produced the tarball. npm provenance identifies the promotion workflow run.
5. If publication reports a failure, inspect the registry receipt before retrying. When a new attempt is needed, rerun all jobs so verification can transfer the tarball to the publisher for that attempt.

## Bootstrap RC.3 on npm

If the package does not yet exist, an authorized npm maintainer can use the following one-time bootstrap after the exact RC.3 release is approved. Confirm publish access to the `@typicalday` scope, verify the run and checksum above, and complete any npm authentication or multi-factor prompt.

Once those prerequisites are met, run this from the verified artifact directory. This command publishes the existing tarball without rebuilding it and selects `next` explicitly.

```sh
npm publish ./typicalday-owenflow-0.1.0-rc.3.tgz \
  --registry https://registry.npmjs.org --access public --tag next --ignore-scripts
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
