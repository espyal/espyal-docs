---
title: Graph generation and access
description: Build a graph from a checkout or in-memory sources, query it, and export it from Node.js.
---

Run these examples from a Node.js project that resolves the pinned `espyal` package. Use [installation](../getting-started/installation.mdx) for engine requirements.

## Read and query a checkout

```ts
import { exportGraph, openRepository, type QueryTarget } from "@espyal/espyal";

const target: QueryTarget = await openRepository(process.argv[2] ?? ".");
try {
    const workflows = await target.db.query(
        "MATCH (w:Node {type: $type}) RETURN w.file AS file, w.line AS line ORDER BY file, line",
        { type: "Workflow" },
    );
    const { nodes, edges } = await exportGraph(target.db);
    console.log(JSON.stringify({ workflows, nodeCount: nodes.length, edgeCount: edges.length }));
} finally {
    await target.db.close();
}
```

`openRepository(dir)` builds an in-memory database and a flow graph. Use named parameters for values in trusted Cypher. `GraphDb.query` has the permissions of its database connection. To execute a third-party rule pack, use [the query runtime](../queries/execution-api.md) and its read-only selector checks.

## Build a graph from supplied source text

```ts
import { buildGraph, FlowGraph, type Source } from "@espyal/espyal";

const sources: Source[] = [
    { path: ".github/workflows/check.yml", text: "on: push\njobs:\n  check:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo ready\n" },
];
const { graph, summary } = buildGraph(sources, "example");
const flow = FlowGraph.fromGraph(graph);
console.log(summary.files, graph.nodes.size, flow.nodes.size);
```

| Operation | Contract in Espyal 0.6.0 |
| --- | --- |
| `generate(root, limits?)` | Synchronously discovers and parses a checkout. Returns `graph`, `summary`, and `sources` for storage or inspection. |
| `buildGraph(sources, name, paths?, packages?, commands?)` | Uses repository-relative POSIX paths and supplied text. Optionally pass the full file inventory and a read-only map of package manifest paths to contents for JavaScript resolution, and `commands.read(path)`, which returns the text of a tool's configuration file (`isCommandConfig` tells which names can be asked for) or null, with `commands.limits`. |
| `discover(root, paths?)` | Returns sorted repository-relative source paths eligible for parsing. |
| `repositoryFiles(root)` | Returns sorted paths to regular files, excluding symlinks, `.git`, and `node_modules`. |
| `GraphDb.write(path, graph, sources, meta, force?)` | Persists a new database. Set `force` when you intend to replace an existing database. |
| `GraphDb.open(path)` | Opens an existing compatible database read-only. |
| `GraphDb.memory(graph, sources, meta)` | Loads a graph into an in-memory database. Its connection permits writes. |
| `db.check(cypher)` | Compiles a statement and returns a diagnostic string or `null`. |
| `db.query(cypher, params?)` | Runs one statement and returns rows as objects. |
| `db.close()` | Releases database resources. Use `finally` around work that can fail. |
| `FlowGraph.fromGraph(graph)`, `FlowGraph.fromDb(db)` | Construct a traversal view from a generated graph or database. The database form is asynchronous. |
| `flow.trace(options)` | Traces from or to graph node IDs. Read `paths`, `incomplete`, and `truncated` together. See [traversal](../architecture/traversal.md). |
| `exportGraph(db)`, `toDot(exported)` | Read nodes and edges as JSON-compatible objects and optionally format them as DOT. |
| `inspect(db, id?)`, `stats(db, dbPath)` | Inspect graph contents or summarize a persisted database. |

Parsing problems can appear as graph diagnostics even when graph generation succeeds. Database operations can reject for I/O, schema incompatibility, and invalid queries. Treat the graph and its exports as repository data. See the [schema](../reference/graph-schema.md) for node locations, properties, and edge direction.
