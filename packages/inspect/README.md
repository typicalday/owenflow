# Owenflow Run Inspector

From the Owenflow checkout, run `npm ci --ignore-scripts` and `npm run build`.
Open a private recording directory with `npm run inspect -- <recordings-dir>`.
Use `--run <invocation-uuid>` to open a specific invocation or `--port <port>`
to select the loopback port.

For a separate Node.js project, install the inspector and core tarballs built
from the same checkout. Import `fileRecordingSink(directory)` from
`@typicalday/owenflow-inspect/filesystem` to write a finalized invocation.
The inspector package provides the installed `owenflow-inspect` executable.
