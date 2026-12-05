"""Verify and copy the exact tarball from a successful main Checks attempt."""

import hashlib
import io
import json
import os
import re
import subprocess
import tarfile
import zipfile
from pathlib import Path

def require(condition, message):
    if not condition:
        raise SystemExit(message)

def api(endpoint, *options):
    return subprocess.check_output([
        "gh", "api", *options, "repos/" + os.environ["GITHUB_REPOSITORY"] + endpoint,
    ])

run_id = os.environ["CHECKS_RUN"]
attempt = os.environ["CHECKS_ATTEMPT"]
version = os.environ["VERSION"]
approved = os.environ["APPROVED_SHA256"]
require(re.fullmatch(r"[1-9][0-9]*", run_id), "Invalid Checks run ID")
require(re.fullmatch(r"[1-9][0-9]*", attempt), "Invalid Checks run attempt")
require(re.fullmatch(r"(0|[1-9][0-9]*)(\.(0|[1-9][0-9]*)){2}-rc\.(0|[1-9][0-9]*)", version),
        "Expected an X.Y.Z-rc.N release candidate")
require(re.fullmatch(r"[0-9a-f]{64}", approved), "Expected a lowercase SHA-256 digest")

run_path = f"/actions/runs/{run_id}"
attempt_path = f"{run_path}/attempts/{attempt}"
run = json.loads(api(attempt_path))
revision = run["head_sha"]
event = run["event"]
repository = os.environ["GITHUB_REPOSITORY"]
require(re.fullmatch(r"[0-9a-f]{40}", revision), "Invalid Checks revision")
require(
    run["id"] == int(run_id) and run["run_attempt"] == int(attempt)
    and run["name"] == "Checks" and run["path"] == ".github/workflows/checks.yml"
    and run["status"] == "completed" and run["conclusion"] == "success"
    and run["repository"]["full_name"] == repository
    and run["head_repository"]["full_name"] == repository
    and run["head_branch"] == "main" and event in {"push", "workflow_dispatch"}
    and run["pull_requests"] == [],
    "Expected a successful Checks attempt from this repository's main branch",
)

lineage = json.loads(api(f"/compare/{revision}...main?per_page=1"))
require(lineage["status"] in {"identical", "ahead"}
        and lineage["merge_base_commit"]["sha"] == revision,
        "The tested revision must be reachable from main")

legacy = (run_id, attempt, revision, event, version, approved) == (
    "47564318983", "1", "03129dc69a97d7ba711b26fe69be9105d8e81287", "push",
    "0.1.0-rc.3", "7de205ef8e80a1cc681ddf947f0ab8c24d33c35cf2ee73c370d1649b3548b9e6",
)
jobs = [job for page in json.loads(api(f"{attempt_path}/jobs", "--paginate", "--slurp"))
        for job in page["jobs"]]
for name in ("checks", "workerd-smoke"):
    matching = [job for job in jobs if job["name"] == name]
    require(len(matching) == 1 and matching[0]["conclusion"] == "success",
            f"Expected successful {name} job in the selected attempt")
    if name == "checks":
        steps = {step["name"]: step["conclusion"] for step in matching[0]["steps"]}
        test_step = ("Test the packed package" if legacy
                     else "Run verification and test the packed package")
        require(all(steps.get(step) == "success"
                    for step in (test_step, "Upload the tested package")),
                "Expected successful package verification and upload steps")

artifact_name = f"owenflow-tested-package-{event}-{revision}-{attempt}"
if not legacy:
    artifact_name += "-full"
pages = json.loads(api(f"{run_path}/artifacts", "--paginate", "--slurp"))
artifacts = [artifact for page in pages for artifact in page["artifacts"]
             if artifact["name"] == artifact_name and not artifact["expired"]]
require(len(artifacts) == 1, "Expected one unexpired artifact for this Checks attempt")
artifact = artifacts[0]
archive = api(f"/actions/artifacts/{int(artifact['id'])}/zip")
archive_sha256 = "sha256:" + hashlib.sha256(archive).hexdigest()
if not legacy or artifact.get("digest"):
    require(artifact.get("digest") == archive_sha256, "Artifact ZIP checksum mismatch")

filename = f"typicalday-owenflow-{version}.tgz"
expected_files = {filename, "SHA256SUMS"}
if not legacy:
    expected_files.add("VERIFICATION.txt")
with zipfile.ZipFile(io.BytesIO(archive)) as verified:
    require(sorted(verified.namelist()) == sorted(expected_files),
            "Unexpected package artifact contents")
    require(verified.read("SHA256SUMS") == f"{approved}  {filename}\n".encode(),
            "Artifact checksum record does not match the approved SHA-256")
    if not legacy:
        require(verified.read("VERIFICATION.txt") == (
            f"Verification mode: full\nGit revision: {revision}\n"
            "Installed package consumer: passed\nInstalled example suites: all\n"
        ).encode(), "Expected full package verification for the tested revision")
    tarball = verified.read(filename)
require(hashlib.sha256(tarball).hexdigest() == approved, "Tarball SHA-256 mismatch")

with tarfile.open(fileobj=io.BytesIO(tarball), mode="r:gz") as package:
    manifests = [member for member in package if member.name == "package/package.json"]
    require(len(manifests) == 1 and manifests[0].isfile(),
            "Expected one regular package manifest")
    manifest = json.load(package.extractfile(manifests[0]))

source = json.loads(api(f"/contents/package.json?ref={revision}",
                         "-H", "Accept: application/vnd.github.raw+json"))
for candidate in (manifest, source):
    require(
        candidate.get("name") == "@typicalday/owenflow"
        and candidate.get("version") == version
        and candidate.get("private", False) is False
        and candidate.get("repository", {}).get("url") == "git+https://github.com/typicalday/owenflow.git"
        and candidate.get("publishConfig") == {"access": "public", "tag": "next"},
        "Expected the approved public @typicalday/owenflow RC for next",
    )

Path("verified").mkdir()
Path("verified", filename).write_bytes(tarball)
with open(os.environ["GITHUB_OUTPUT"], "a") as outputs:
    print(f"filename={filename}\nsha256={approved}\nversion={version}", file=outputs)
with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as summary:
    print(f"Verified `@typicalday/owenflow@{version}` for `next`.\n", file=summary)
    print(f"- Checks run: [{run_id}, attempt {attempt}]"
          f"(https://github.com/{repository}/actions/runs/{run_id}/attempts/{attempt})", file=summary)
    print(f"- Tested commit: `{revision}`\n- Tarball SHA-256: `{approved}`", file=summary)
