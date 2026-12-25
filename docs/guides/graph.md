---
title: Generate and inspect a graph
description: Create a queryable Espyal graph, inspect its nodes, and export JSON or Graphviz DOT.
---

Run these commands from the parent directory used in [installation](../getting-started/installation.mdx). The graph commands work with the engine alone. Substitute your checkout path and use a new file for the database.

```bash
node espyal/build/cli.js graph generate /path/to/repository --output graph.db
node espyal/build/cli.js graph stats graph.db
node espyal/build/cli.js graph inspect graph.db
node espyal/build/cli.js graph export graph.db --format json -o graph.json
node espyal/build/cli.js graph export graph.db --format dot -o graph.dot
```

The inspection output lists files and their node IDs. Use node IDs from a graph export or from a finding recorded against the same snapshot to explore incoming and outgoing edges.

```bash
node espyal/build/cli.js graph inspect graph.db NODE_ID
node espyal/build/cli.js graph flow graph.db --to NODE_ID --format json
node espyal/build/cli.js graph findings graph.db --queries ./espyal-queries --rules default
```

Replace `NODE_ID` with a value from your graph. A backward trace describes origins the engine could reach and can include incomplete paths or traversal bounds. DOT export contains the whole graph and is easiest to render on small examples. See the [CLI reference](../reference/cli.md) and [graph schema](../reference/graph-schema.md).

The database and exports can include source text. Keep them within the same access boundary as the repository.
