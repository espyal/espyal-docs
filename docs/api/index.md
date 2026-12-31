---
title: Use Espyal from Node.js
description: Choose the versioned query contract or the Node.js library entry point for graph and scan tooling.
---

This reference describes **Espyal 0.5.0**, query API **1**, and graph schema **8**. Use the same engine and pack versions when comparing or reproducing results.

| Entry point | Use |
| --- | --- |
| `espyal` | Host code that builds graphs, opens databases, loads packs, runs rules, and formats results. |
| `@espyal/espyal/query` | Query declarations and types. Use `import type` inside `.esq` files. Host code can also import the constants as values. |
| `espyal/package.json` | Package metadata, including the engine version. |
| CLI `espyal` | Subprocess integrations, local scans, and graph commands. |

The query API number versions the pack contract. For Node.js host integrations, pin the engine version and test before upgrading. The [export inventory](exports.md) identifies lower-level construction and frontend exports that can change with the implementation. Import from the declared entry points.

- [Build, query, and export a graph](graph.md).
- [Load a pack, execute rules, and handle errors](../queries/execution-api.md).
- [Read the finding and result schemas](../queries/execution-api.md#result-schema).
- [Check compatibility before upgrading](../queries/compatibility.md).
