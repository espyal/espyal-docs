---
sidebar_position: 7
---

# Query version compatibility

The engine and the pack are versioned independently. What ties them together is one declaration in the pack's
`package.json`, checked before any query module is evaluated.

## Versions involved

| Version | Where | Current |
| --- | --- | --- |
| Query API | `QUERY_API`; changes only for breaking changes | `1` |
| Graph schemas the query API describes | `GRAPH_SCHEMAS` | `[7]` |
| Graph schema the engine writes and reads | `SCHEMA_VERSION`; recorded in every database as `Meta.schemaVersion` ([Database versions](../reference/cli.md#database-versions)) | `7` |
| Engine | `espyal/package.json` `version`; `tool.version` in results | `0.3.0` |
| Pack | `espyal-queries/version.txt` and `package.json` `version`; `pack.version` in results, SARIF `tool.extensions[0].version` | `0.4.1` |

## The pack manifest

```json
{
    "name": "espyal-queries",
    "version": "0.4.1",
    "espyal": { "queryApi": 1, "graphSchema": [7] }
}
```

- `queryApi`: the query API version the pack's `.esq` files are written for.
- `graphSchema`: the graph schema versions its Cypher was written for. A list, so a pack that works on two schemas can
  say so.

## The load-time check

`readManifest` reads `package.json` as JSON, never executing anything, and requires
`espyal.queryApi` to be exactly `QUERY_API` and `espyal.graphSchema` to be an array containing the engine's
`SCHEMA_VERSION`. Otherwise it throws `QueryPackError` (exit 2), naming both sides:

```text
query pack <name>@<version> declares queryApi <queryApi> and graphSchema <graphSchema>; this espyal provides queryApi 1 and graph schema 7. Use a pack release for query API 1 / graph schema 7 (package.json "espyal": {"queryApi": 1, "graphSchema": [7]})
```

The declared values are printed as JSON, `null` when absent. For example:

```text
$ espyal rules list --queries ./future-pack
[!] query pack future-pack@9.0.0 declares queryApi 2 and graphSchema [8]; this espyal provides queryApi 1 and graph schema 7. Use a pack release for query API 1 / graph schema 7 (package.json "espyal": {"queryApi": 1, "graphSchema": [7]})
```

Other manifest errors (all exit 2):

| Problem | Message |
| --- | --- |
| no `package.json` | `<root> has no package.json: not a query pack. Pass a query pack with --queries <dir> or ESPYAL_QUERIES` |
| invalid JSON | `<root>/package.json: <JSON parse error>` |
| no `espyal` key | the incompatibility message above, with `queryApi null and graphSchema null` |
| no `name` / `version` | not an error; shown as `(unnamed)` / `(no version)` |

**What the check does not cover.** Only the query API and the graph schema are checked. A pack can rely on graph facts an
engine release adds without a schema change: espyal-queries 0.4.0 and later need espyal 0.2.0 (unresolved script paths that READ
their file, variable-held paths, encoder transforms, among others), yet espyal 0.1.0 loads it without an error and
silently misses those detections. No engine version range is enforced; the pack's `CHANGELOG.md` and README name the
engine it needs, and both versions appear in every result (`tool.version`, `pack.version`).

### The graph's own version

The manifest check compares the pack with the engine. The graph is checked separately:

- `espyal scan` builds the graph with the running engine, so its version is the engine's.
- `espyal graph findings <db>` opens the database with `GraphDb.open`, which refuses a database of another
  `Meta.schemaVersion` before any query runs (exit 1):

  ```text
  [!] espyal: old.db has graph schema version 6; this espyal reads version 7. Regenerate it with `espyal graph generate`
  ```

The result records the graph's version as `graphSchema` (SARIF: `tool.driver.properties.graphSchema`).

## Breaking and additive changes

`QUERY_API` changes only for breaking changes. A change is breaking when a pack written for the current API could load and mean something else, or stop
loading:

| Breaking (new `QUERY_API`) | Additive (same `QUERY_API`) |
| --- | --- |
| removing or renaming a rule, selector or result field | a new optional rule field |
| changing what a field means (selector columns, annotation parameters, `accept`, `summaries`, bounds) | a new optional selector column or result field |
| a new required rule field | a new end kind in `END_KINDS`, a new node type in `NodeType` |
| changing the confidence table's semantics for existing rows | new trace options used only when a rule asks for them |

A graph schema change (a new `SCHEMA_VERSION`) does not by itself change the query API. A pack declares the schema
versions its Cypher was checked against, and a pack release that lists the new version is needed before an engine with
that schema runs it.

What an older engine does with a pack that uses a newer additive feature: it rejects an unknown selector field, an
unknown end kind and an unknown relationship in `requires` when the pack loads, with a message naming it; it ignores
unknown top-level rule fields (they are not validated). A pack that relies on a new
rule field should therefore require the engine release that has it, through its `devDependency` and its release notes.

## Independent versioning

- The engine's version and the pack's version move independently. Neither appears in the other's code; compatibility
  is only the manifest declaration above.
- The pack records user-visible changes in `CHANGELOG.md` and keeps rule ids stable ([Ids](metadata.md#ids)).
- Every result names both: `tool: {name, version, queryApi}`, `pack: {name, version}`, `graphSchema`. SARIF carries the
  engine as `tool.driver` and the pack as `tool.extensions[0]`.
