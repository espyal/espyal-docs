---
title: How Espyal works
description: Overview of GitHub Actions analysis, supported source languages, limitations, and releases.
---

Espyal parses a repository snapshot into a graph. The graph links workflow declarations, expression references, calls, and modeled data transfers. A separately versioned security pack queries that graph. A flow finding can carry a source, a sink, and intermediate steps with locations and uncertainty.

| Input | Modeled behavior |
| --- | --- |
| GitHub Actions workflows and local actions | Triggers, jobs, steps, token permissions, expressions, and per-invocation input and output bindings. |
| Bash | Inline Bash and supported repository shell scripts, including variables, command channels, and script calls. |
| JavaScript | Supported repository JavaScript, local Node.js actions, and JavaScript embedded in covered `actions/github-script` versions. |
| Runner state | Modeled environment and output records, workspace files, artifacts, and caches, subject to the available evidence. |
| External actions | Source-cited summaries at supported revisions. Calls outside those models remain opaque. |

Analysis reads the checkout without executing its workflows or scripts. Repository settings, runtime values, remote state, other CI platforms, and unsupported script languages can limit coverage. Check [known limitations](support.md), [graph references](../reference/graph-schema.md), and the [evaluation](../evaluation/summary.mdx) before relying on scan results in a new setting.

The [release and contribution page](../contributing.mdx) describes source availability and project entry points. For managed GitHub scanning and finding history, [compare Espyal OSS and Cloud](../oss-vs-cloud.mdx).
