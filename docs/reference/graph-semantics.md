---
title: Interpret the graph
description: Read graph nodes and edges, query workflow structure, and interpret value paths and uncertainty.
---

A graph represents one repository snapshot under a particular schema version. Use the [node vocabulary](node-types.md) and [relationship reference](relationships.md) together when writing graph queries. A single file can contribute source syntax, workflow semantics, and resource state. The [schema](graph-schema.md) defines columns, nullability, and properties.

## Query structure and values

Relationship direction depends on the relationship type. `HAS_JOB` runs from the workflow to the job. `FLOWS_TO` runs from a value origin or intermediate representation to its next modeled destination. For a lookup resolution such as `REFERS_TO`, follow the direction defined by that relationship instead of treating it as data flow.

```cypher
MATCH (w:Node {type: 'Workflow'})-[:HAS_JOB]->(j:Node {type: 'Job'})
RETURN w.file AS workflow, j.name AS job, j.line AS line
ORDER BY workflow, line
```

Source locations are repository-relative where present. Graph row columns are zero-based and lines are one-based. Finding locations in JSON and SARIF use one-based columns. Some synthetic nodes have no source location. Use explicit property names from the [node and edge schemas](graph-schema.md) when consuming a graph export.

## Follow one invocation at a time

A call site binds inputs to a definition and binds returned values back to the caller. The same definition can have multiple sites. Traversal tracks invocation context so that entering a known call and returning from it uses the appropriate site. Starting inside a definition can produce paths for more than one caller. Prefer [the trace API or CLI](../api/graph.md) when invocation context matters.

## Read the evidence boundary

An edge can be definite, conditional, or possible. A condition can describe a modeled path that exists only under a workflow guard. A possible edge can represent an alternative or incomplete interpretation. Distinguish path certainty from a rule's finding confidence and severity.

A traversal may end at a known literal, an unresolved value, an opaque action, or a search bound. Review the end classification and `incomplete` or `truncated` flags when deciding what a path establishes. Read [flow boundaries](../semantics/flow-boundaries.md), [traversal](../architecture/traversal.md), and the [finding schema](../queries/execution-api.md#esqfinding) for details.
