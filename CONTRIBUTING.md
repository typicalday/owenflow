# Contributing to Owenflow

Owenflow is released under the [Apache License 2.0](LICENSE). To contribute,
sign the Owenflow Contributor License Agreement before your pull request is
merged.

- [Individual agreement](.github/CLA.md). You assign copyright in your
  contributions to Typical Day LLC and receive a license back to use them. The
  agreement also includes a patent license.
- [Corporate agreement](.github/CORPORATE-CLA.md). When contributing on behalf
  of your employer, have an authorized representative complete and return the
  agreement as described in the form. Send the signed form and designated
  employee list directly to Typical Day. Keep them out of public issues and
  pull requests.

## Signing

Once the repository's CLA Assistant is enabled, it will ask unsigned
contributors to read the individual agreement and reply on the pull request
with the following text.

> I have read the CLA Document and I hereby sign the CLA

The comment and the signing record on the repository's `cla-signatures`
branch are public. The record is associated with your GitHub account and
reused for later Owenflow pull requests under this agreement version.
Owenloop's agreement covers contributions to Owenloop. Sign separately for
Owenflow.

## Making a change

1. Fork the repository and branch off `main`.
2. Make one focused change. Install with `npm ci --ignore-scripts` and run `npm run check`. The default selects tests by changed owner. Use `npm run check:full` for an exhaustive run. Both enforce the architecture lint.
3. Open a pull request against `main` and follow the CLA instructions.

## Maintainer setup

The workflow uses the same [pinned CLA Assistant action](https://github.com/contributor-assistant/github-action/tree/ca4a40a7d1004f18d9960b404b97e5f30a505a08) as Owenloop and the repository's GitHub Actions token. No separate GitHub App or personal token is needed for signature storage in the same repository.

1. Land the Owenflow agreements and the workflow on `main`. Create a dedicated
   `cla-signatures` branch that the workflow token can write to. The action
   creates the signature file.
2. Confirm repository and organization permissions allow the pinned action and
   the workflow's token permissions. Set the repository Actions variable
   `OWENFLOW_CLA_ENABLED` to `true` to enable collection.
3. Verify the check on an authorized pull request. Confirm it fails before
   contributors sign and succeeds after contributors sign for themselves.
   Add it to the `main` ruleset once GitHub reports a check that can block
   merging that pull request. Review signatures before merging while that
   check is unavailable.
4. If the agreement changes, preserve the versioned agreement and records and
   use a new signature file before asking contributors to agree to the new terms.

The pinned action checks author attribution for the first 100 commits. Before
merging, verify signatures for co-authors and any other contributors the action
missed. Verify employer authorization and corporate forms separately.
