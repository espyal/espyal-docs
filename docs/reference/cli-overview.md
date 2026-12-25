---
title: Command line reference
description: Find Espyal scan, graph, and rule commands, output formats, and exit codes.
---

The [installation guide](../getting-started/installation.mdx) uses the source entry point `node espyal/build/cli.js`. An installation that puts the executable on your PATH can use `espyal` directly.

| Task | Commands and options |
| --- | --- |
| Scan a checkout | [`scan`](cli.md#espyal-scan-repository-options) accepts a repository, query pack, rule selection, and report format. |
| Scan an existing graph | [`graph findings`](cli.md#espyal-graph-findings-db-options) evaluates the same rules without rebuilding the graph. |
| Create a graph | [`graph generate`](cli.md#espyal-graph-generate-repository---output-file---force) stores analysis of a repository snapshot. |
| Inspect or export a graph | [`graph inspect`](cli.md#espyal-graph-inspect-db-nodeid), [`graph flow`](cli.md#espyal-graph-flow-db---from-ids---to-ids-options), and [`graph export`](cli.md#espyal-graph-export-db---format-jsondot--o-file). |
| Inspect rules | [`rules list` and `rules explain`](cli.md#espyal-rules-list---queries-dir---json) show metadata and rule definitions. |
| Choose formats | Scans produce text, JSON, or SARIF 2.1.0. Graph exports produce JSON or DOT. |
| Configure the scanner | [Choose packs and rule sets](../guides/configuration.mdx). Use `--timings` to print scan timings to stderr. |
| Handle failures | [Exit codes](cli.md#exit-codes). A completed scan can exit zero with findings. Implement your own policy in CI. |

Use `--help` on any command for the options supported by your installed version.
