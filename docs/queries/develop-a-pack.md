---
title: Create and distribute a query pack
description: Write a data-only Espyal rule, validate its selectors, test a fixed control, and package the result.
---

A query pack is a directory with a manifest and one or more `.esq` rules. These examples use Espyal 0.2.0, query API 1, and graph schema 7. Work from the directory above your engine checkout, pack, and test checkouts.

## Define the pack

Create `my-pack/package.json` with these fields.

```json
{
  "name": "example-workflow-policy",
  "version": "0.1.0",
  "type": "module",
  "files": ["rules", "lib"],
  "espyal": { "queryApi": 1, "graphSchema": [7] }
}
```

Save the following as `my-pack/rules/policy/no-write-all.esq`. This graph rule reports an explicit workflow or job policy that grants all write scopes.

```ts
import type { EsqGraphRule } from "espyal/query";

export default {
    id: "policy/no-write-all",
    kind: "graph",
    name: "All write scopes granted",
    description: "Reports an explicit permissions: write-all declaration.",
    message: "Grant only the write scopes the workflow actually needs.",
    severity: "medium",
    invariant: "Token permissions are limited to the scopes the job needs.",
    remediation: "Replace write-all with explicit, minimal scopes.",
    references: ["https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#permissions"],
    requires: { nodeTypes: ["Permission"] },
    ruleset: ["default"],
    match: { cypher: "MATCH (p:Node {type: 'Permission', value: 'write-all'}) RETURN p.id AS id" },
} satisfies EsqGraphRule;
```

Each selector returns the graph node ID in a column named `id`. An optional `anchor` can place a finding on a more useful source location. For selector aliases, arguments, annotations, and rule dependencies, see the [format reference](authoring.md).

## Test positive and fixed cases

Create a scratch directory named `positive` with `.github/workflows/check.yml`. Copy it to `fixed` and replace `permissions: write-all` with `permissions: { contents: read }`. Keep both fixtures local.

```yaml
on: push
permissions: write-all
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - run: echo ready
```

```bash
node espyal/build/cli.js rules explain policy/no-write-all --queries ./my-pack
node espyal/build/cli.js scan ./positive --queries ./my-pack --rules default --format json -o positive.json
node espyal/build/cli.js scan ./fixed --queries ./my-pack --rules default --format json -o fixed.json
```

Assert that the positive case has one unsuppressed finding with the rule ID and the location of the permission declaration, and that the fixed case has zero. Check `errors` in both results. A match itself does not change the scan's exit code. Add a negative control for adjacent behavior that should remain allowed, and test declaration placement at both workflow and job scope.

## Write data-flow rules

Use a flow rule when the question depends on a value reaching an operation. Select a source and sink by their graph roles. For a barrier, show that the modeled transformation prevents the violation in that specific sink context. Record a guard or other partial protection with an annotation and document the uncertainty. Group reusable selectors in `lib/*.esq` and import them by a relative path.

- [Flow rules, exclusions, unknowns, and confidence](architecture.md#flow-rules).
- [Source, sink, barrier, and annotation walkthroughs](walkthroughs.md).
- [Evidence and uncertainty fields](execution-api.md#esqevidence).
- [Graph boundaries](../semantics/flow-boundaries.md).

## Debug and distribute

1. Use `rules explain` to confirm that the pack loads and emits the selector you expect.
2. Generate a database from one fixture. Run the selector against it via [the graph API](../api/graph.md), then inspect its result IDs and evidence paths. Use `graph findings` to rerun rules on the same snapshot.
3. Examine unknown paths, applicability conditions, suppression reasons, and rule errors before changing a selector. Keep small regression fixtures for each change.
4. Run `npm pack --dry-run` from the pack directory to inspect the distributable files. Distribute the source tree or package artifact with its manifest, rule files, shared libraries, and compatibility information. Extract tarballs before using `--queries`. The loader accepts a directory.
5. Keep the pack outside the target checkout. Pin and test supported engine versions. See the [security model](security.md) and [versioning rules](compatibility.md).

Espyal loads `.esq` files directly. TypeScript development checks are optional for users of the pack. To type-check a rule in a tools project, use a test copy with a `.ts` extension and resolve the pinned engine types from that project. Keep the distributable rule as `.esq`.
