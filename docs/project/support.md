---
title: Supported technologies and limitations
description: See which GitHub Actions, Bash, JavaScript, and runner behaviors Espyal can analyze.
---

Espyal analyzes a local repository snapshot. A graph may contain unresolved references, diagnostics, and opaque boundaries. Coverage depends on the files in the snapshot, the supported syntax and action versions, and the rules selected.

| Area | Interpret the result |
| --- | --- |
| GitHub Actions | Local workflows, local reusable workflows, and local actions can share modeled bindings. An unresolved or remote call can end a path. Repository rulesets, environment protection settings, and organization-wide settings are outside the checkout. |
| Bash | Only supported shell commands and modeled effects carry values across process, file, and stream boundaries. Other interpreters can remain opaque. See [shell semantics](../semantics/shell-semantics.md). |
| Development tools | Package scripts, makefiles, task runners, hooks and image builds are resolved to the commands they run. Tools whose configuration is a program are linked to it, not analysed. See [command semantics](../semantics/command-semantics.md). |
| JavaScript | Supported Node.js files, local actions, and covered embedded scripts can participate in flow. Dynamic calls, unsupported language features, and unavailable packages can end analysis. See [JavaScript limitations](../reference/javascript-unsupported.md). |
| External actions | A summary can represent a supported action version without its source in the checkout. Check finding provenance and uncertainty for summary-based evidence. |
| Resources and platform state | Modeled files, outputs, artifacts, and cache operations have explicit scopes. Live runner, service, and remote repository state is outside the graph. |
| Diagnostics and search bounds | Unreadable or unsupported input and traversal limits can leave partial results. Review diagnostics, unknown paths, and rule errors as well as findings. |

The supported CI platform is GitHub Actions. Espyal does not analyze general Python, PowerShell, TypeScript or Terraform execution. A successful scan without findings indicates that the selected rules reported nothing on that snapshot. See [how to read findings](../guides/results.mdx) and the [detailed coverage reference](../limitations.md).
