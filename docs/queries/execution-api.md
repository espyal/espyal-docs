---
sidebar_position: 3
---

# Query execution API

The runtime that loads query packs and runs their rules, and the schema of what it returns. Everything here is
exported from the package root, `@espyal/espyal` (`build/index.js`). The `@espyal/espyal/query` entry
(`build/query/api.js`) holds the types for query authors and the constants of the API; it contains no runtime
([Typed vocabulary](authoring.md#typed-vocabulary)).

```js
import { checkCypher, loadQueryPack, openRepository, resolvePack, runRules, selectRules, toSarif } from "@espyal/espyal";

const pack = await loadQueryPack(resolvePack("../espyal-queries", "./repo"));
if (pack.errors.length) throw new Error(pack.errors.join("\n"));
const { rules, report } = selectRules(pack.rules, "default");
const target = await openRepository("./repo");
try {
    const bad = await checkCypher(target.db, rules);
    if (bad.length) throw new Error(bad.join("\n"));
    const { name, version } = pack.manifest;
    const result = await runRules(target, rules, { pack: { name, version }, report });
    console.log(JSON.stringify(toSarif(result), null, 2));
} finally {
    await target.db.close();
}
```

This is what the CLI does, and what the pack's test runner does per test repository.

## Loading a pack

### `resolvePack(explicit?, scanned?, env?)`

`resolvePack(explicit?: string, scanned?: string, env = process.env): string` returns the
**real path** of the pack root to use: `explicit` (the CLI's `--queries`), else `env.ESPYAL_QUERIES`, else
`~/.espyal/espyal-queries`. It downloads nothing: the CLI does that before it calls `resolvePack`, so pass a directory if
the CLI has not run on the machine. With `scanned`, a pack whose real path is that repository or inside it is refused, also through a
symlink. Throws `QueryPackError`:

```text
<dir>: not a directory. Pass a query pack with --queries <dir> or ESPYAL_QUERIES
refusing query pack <dir>: it is inside the scanned repository <repo> (query modules never come from analysed content)
```

### `readManifest(root)`

`readManifest(root: string): PackManifest` reads `<root>/package.json` as JSON (never executed) and checks the
`espyal` declaration against this engine; returns `{name, version, queryApi, graphSchema}` or throws `QueryPackError`
([Compatibility](compatibility.md#the-load-time-check) has the messages).

### `loadQueryPack(root, options?)`

`loadQueryPack(root: string, {timeoutMs = 30_000} = {}): Promise<QueryPack>`:

1. `readManifest(root)`;
2. lists `rules/**/*.esq` (sorted; symlinks not followed); none is an error;
3. evaluates them in a sandboxed child Node process ([Security](security.md#the-sandbox)), at most `timeoutMs`;
4. validates each file's rules (`validateRules`) and rule-id uniqueness across files, then the pack's `after` chains.

```ts
type QueryPack = {
    root: string;         // real path of the pack root
    manifest: PackManifest; // { name, version, queryApi, graphSchema }
    rules: EsqRule[];     // rules of the files without errors, in file order
    errors: string[];     // problems as "file: message"; a file with any problem contributes no rules
};
```

`loadQueryPack` throws `QueryPackError` when the pack cannot be used at all (manifest, no rules, the child failed or was
killed after `timeoutMs`, no result line). Problems in individual files are returned in `errors`; **the caller decides**
what to do with a partly valid pack. The CLI refuses it (exit 2); the pack's test runner counts each error as a
failure. It does not resolve the root and does not check the scanned repository; use `resolvePack` for that.

### `selectRules(rules, selection?)`

`selectRules(rules: EsqRule[], selection?: string): {rules: EsqRule[]; report: string[]}`.
`selection` is the `--rules` value: comma-separated rule set names and rule ids. `report` is the ids of the selected
rules; `rules` is those plus every rule their `after` names, transitively, in pack order. Without a selection both are
every rule. A name that matches no id and no set throws `Error("--rules: no rule or rule set named …")`.

### Validation helpers

| Export | Signature | Use |
| --- | --- | --- |
| `validateRules` | `(input: unknown) => string[]` | structural problems of one rule or a list; empty means valid |
| `cypherProblem` | `(query: string, columns = ["id"]) => string \| null` | why a query is not one read-only statement returning `columns` |
| `cypherParams` | `(query: string) => string[]` | the `$name` parameters a query uses, outside strings and comments |
| `QueryPackError` | `class extends Error { exitCode = 2 }` | an unusable pack |

The check of `after` chains across a pack (`validateChains`) runs inside `loadQueryPack` and is not exported.

## Running rules

### `openRepository(dir, limits?)`

`openRepository(dir: string, limits?: {maxCommandDepth?, maxCommandTargets?}): Promise<{db: GraphDb; flow: FlowGraph}>` builds the graph of
the repository at `dir` in memory, loads it into an in-memory LadybugDB database and builds the flow graph from the
in-memory graph. Nothing is written to disk. Close `db` when done. The database is **writable** (LadybugDB has no
read-only in-memory mode), so run only rules that passed `loadQueryPack`'s validation on it.

For a database written by `espyal graph generate` (or `scan --db`), use `GraphDb.open(path)`, which opens it read-only
and refuses another graph schema version.

### `checkCypher(db, rules)`

`checkCypher(db: GraphDb, rules: EsqRule[]): Promise<string[]>` compiles (prepares, without
reading rows) every selector query (with its `uses`), interceptor and exclusion of `rules`, each distinct text once.
Problems are `"<rule>: selector <i>[.uses.<name>…]: <message>"`, `"<rule>: interceptors[<i>]: …"` or
`"<rule>: exclusions[<i>]: …"`. Selector indexes count the sinks, then the sources, then the barriers of a flow rule.
The pack's test runner compiles against an empty repository's database; the CLI against the scanned one.

### `runRules(target, rules, options?)`

`runRules(target: QueryTarget | GraphDb, rules: EsqRule[], options?: RunOptions): Promise<EsqResult>` runs `rules` over one graph ([Execution pipeline](architecture.md#execution-pipeline)).

| Argument | |
| --- | --- |
| `target` | `{db: GraphDb, flow?: FlowGraph}`, or a `GraphDb`. Without `flow`, the flow graph is loaded from the database (`FlowGraph.fromDb`) the first time a flow rule runs |
| `rules` | the rules to run, typically `selectRules(...).rules`. Every rule named in an `after` must be among them, or the chained rule fails |
| `options.pack` | `{name, version}` recorded in the result; default `{name: "(none)", version: "(none)"}` |
| `options.report` | ids whose rules, findings and unknowns are reported (default: all of `rules`) |
| `options.timings` | an object filled with `analysisMs` (selectors, traversal, annotations) and `normalizationMs` (building, deduplicating and sorting findings) |

`runRules` neither validates rules nor checks their Cypher: those are `loadQueryPack`'s and `checkCypher`'s jobs. It
does not throw for a failing rule: the rule's error is recorded in `errors` and the other rules still run.

### `confidence(uncertainties)` and `CONFIDENCE`

`confidence(u: {kind: UncertaintyKind}[]): {confidence, status}` applies the confidence table; `CONFIDENCE` is the table
itself, `Record<UncertaintyKind, {cap: Confidence | null; possible: boolean}>` ([Confidence and status](architecture.md#confidence-and-status)).

### Formatting

| Export | Signature | Output |
| --- | --- | --- |
| `toJson` | `(r: EsqResult) => string` | `JSON.stringify(r, null, 2)` plus a newline |
| `toSarif` | `(r: EsqResult) => object` | a SARIF 2.1.0 log ([below](#sarif-210)) |
| `formatText` | `(r: EsqResult) => string` | the CLI's text summary ([below](#text-format)) |

## Result schema

All types are exported from `@espyal/espyal/query`.

### `EsqResult`

| Field | Type | Content |
| --- | --- | --- |
| `tool` | `{name: "espyal", version, queryApi}` | engine version (from espyal's `package.json`) and `QUERY_API` |
| `pack` | `{name, version}` | from `options.pack` |
| `graphSchema` | number | the database's `Meta.schemaVersion` |
| `rules` | `EsqRuleMeta[]` | the reported rules' metadata, in id order ([Rule metadata](metadata.md)) |
| `findings` | `EsqFinding[]` | suppressed ones included; sorted by file (findings without a file last), line, column, rule id, finding id |
| `capabilities`, `sinks`, `chains` | `EsqCapability[]`, `EsqChainSink[]`, `EsqChain[]`, optional | set when capability or consequence rules ran ([below](#esqchain)). `hideBlocked` also removes those of hidden findings |
| `unknowns` | `EsqUnknown[]` | opaque and truncated flows; sorted by rule id, reason, end file, line, column, then content |
| `errors` | `{ruleId, message}[]` | rules that failed, in execution order |

### `EsqFinding`

| Field | Type | Content |
| --- | --- | --- |
| `id` | string | 16 hex digits of SHA-256 of `dedupKey`; stable across runs |
| `ruleId`, `ruleKind` | string, `graph \| flow` | the rule |
| `severity` | `Severity` | the rule's severity |
| `confidence` | `high \| medium \| low` | from the confidence table |
| `status` | `confirmed \| possible` | from the confidence table |
| `message` | string | the rule's message |
| `location` | `EsqLocation` | primary location: the sink (flow) or the row's node (graph), or the row's `anchor` |
| `source` | `EsqLocation`, optional | flow rules: the source node (a context property has no file) |
| `related` | `(EsqLocation & {role})[]` | further places, roles below |
| `context` | `EsqContext` | where it runs |
| `evidence` | `EsqEvidence` | path or evidence nodes |
| `provenance` | `{kind: "native" \| "summary"; models: EsqModel[]}` | `summary` when some path edge came from an action summary, with the models, sorted by id |
| `uncertainty` | `{kind: UncertaintyKind; detail; node?}[]` | the confidence-table rows that applied, with why and where |
| `annotations` | `EsqAnnotation[]` | interceptor rows, sorted by file, line, column, kind and text |
| `explanation` | string | the rule's invariant |
| `remediation` | string | the rule's remediation |
| `blockedBy` | `{event, location, source: "api" \| "observed", detail, checkedAt}[]`, optional | set when known [settings](../guides/repository-settings.md) of the repository keep every workflow of the finding from starting. `runRules` returns these findings marked; `hideBlocked(result)` removes them and sets `hiddenFindings`, as the CLI does without `--show-blocked` |
| `suppression` | `{by: "barrier" \| "interceptor"; reason}`, optional | set when a barrier or an interceptor row fully restricts the value; the finding is still reported |
| `dedupKey` | string | `ruleId\|file:startLine:startCol-endLine:endCol\|sourceId` ([Deduplication](architecture.md#deduplication)) |

`related` roles, in order:

| Role | Entries |
| --- | --- |
| `source` | the flow's source |
| `step` | flow rules: the path's intermediate nodes, each once; with an `anchor`, also the row's own node (the flow's end) |
| `evidence` | graph rules only: the row's `evidence` nodes |
| `annotation` | the location of each interceptor row |

### `EsqChain`

| Field | Type | Content |
| --- | --- | --- |
| `id` | string | 16 hex digits: from the rule, the finding and the place of the sink |
| `ruleId`, `target`, `severity`, `message` | | from the consequence rule |
| `findingId` | string | the `id` of the finding it starts from. That finding is not in `findings` when its rule was not selected |
| `state` | `confirmed \| conditional \| unknown \| blocked` | the weakest one of the steps |
| `interaction` | `none \| maintainer` | whether a step needs a person of the project |
| `sink` | `EsqChainSink` | `ruleId`, `target`, `location`, and the `job` it runs in |
| `steps` | `EsqChainStep[]` | in order, the finding first: `ruleId`, `location`, `state`, `interaction`, `text`, `evidence?` |

`EsqCapability` has `ruleId`, `findingId`, `location`, `state`, `interaction` and `steps`. `sinks` lists every sink, also those that no
finding reaches. Chains are sorted by state, interaction, rule and place.

### `EsqLocation`

| Field | Type | Content |
| --- | --- | --- |
| `node` | string | node id |
| `type` | string | node type |
| `name` | string \| null | node name |
| `file` | string \| null | repository-relative POSIX path; null for synthetic nodes (contexts, secrets, action models) |
| `startLine`, `startCol`, `endLine`, `endCol` | number \| null | 1-based lines and columns (SARIF's convention; the database's columns are 0-based); columns count UTF-16 units; `endCol` is the column after the last character |

### `EsqEvidence`

| Field | Type | Content |
| --- | --- | --- |
| `kind` | string, optional | the `kind` column of the sink row (flow) or the row (graph) |
| `certainty` | `Certainty` | flow: the path's weakest edge; graph: the row's `certainty` column, else `definite` |
| `path` | `{nodes: EsqPathNode[]; edges: EsqPathEdge[]}`, flow only | the ordered path, source first; each node with its call string (`context`) |
| `landing` | `{kind, detail}`, flow only | `FlowGraph.boundary(sink, "forward")`: how the value ends at the sink |
| `nodes` | `EsqLocation[]`, graph only | the row's `evidence` nodes |
| `resources` | `{node, resource, kind, name, certainty}[]`, flow only | runner resource versions (`ResourceVersion` nodes) on the path |

`EsqPathEdge`: `from`, `to`, `kind` (flow kind), `via`, `certainty`, and when present
`call` (`enter` / `exit`), `site`, `source` (`summary`), `model` (the `ActionModel` id), `rule` (the summary's rule ids),
`unknownCaller: true`, `workspace` (`assumed-checkout`).

### `EsqContext`

| Field | Content |
| --- | --- |
| `workflow`, `job`, `step` | `EsqLocation`s of the `Workflow`, `Job` and `Step` around the sink or graph row's node (not its `anchor`), or around the outermost site of its call string when the sink was reached inside an invocation; `workflow` is absent in an action file |
| `triggers` | the workflow's trigger events, sorted; for a definition analysed for any caller, the union over every workflow that reaches it through local `CALLS_ACTION` / `CALLS_WORKFLOW` |
| `entry` | `any-caller` in the latter case |
| `callString` | the sink's call string (invocation site ids, outermost first) |

### `EsqModel`, `EsqAnnotation`, `EsqUnknown`

| Type | Fields |
| --- | --- |
| `EsqModel` | `id` (ActionModel node id), `action` (`owner/repo`), `version`, `provenance` (`official` / `third-party`) |
| `EsqAnnotation` | `kind`, `text`, `location`, `barrier?` |
| `EsqUnknown` | `ruleId`; `reason`: `opaque` (a source value reached an end kind the rule lists in `unknowns`) or `truncated` (a bound); `source?`; `end?` (where the value ended, or the node where the bound was hit); `boundary: {kind, detail}` (the end kind, or `bound` and the bound reached) |

## Determinism

The same graph and rules give byte-identical JSON (`EsqFinding` JSDoc): selector rows are sorted
by id, sources are searched in id order, rules run in id order (after their `after` rules), the flow graph's adjacency is
sorted, findings and unknowns are sorted as above, finding ids are hashes of their keys, and no time enters the
result. The engine test compares the JSON from an in-memory database, from a database
written to disk and opened read-only, and from both combined ("is deterministic"). The CLI's
`--timings` go to stderr, never into the output.

## SARIF 2.1.0

`toSarif` writes one run:

| SARIF | From |
| --- | --- |
| `$schema`, `version` | `https://json.schemastore.org/sarif-2.1.0.json`, `2.1.0` |
| `runs[0].tool.driver` | `name: "espyal"`, `version`, `properties: {queryApi, graphSchema, sinks?}` |
| `runs[0].tool.extensions[0]` | the pack: `name`, `version`, `rules` (metadata mapping in [Rule metadata](metadata.md#where-metadata-appears)) |
| `results[].ruleId`, `rule` | the rule id, its index in the extension's rules, `toolComponent: {index: 0}` |
| `results[].level` | from severity: `info`/`low` → `note`, `medium` → `warning`, `high`/`critical` → `error` |
| `results[].message.text` | the rule's message, `(from <source>)` for a flow finding, `[suppressed: <reason>]` when suppressed |
| `results[].locations[0]` | the primary location: `physicalLocation` (`artifactLocation.uri`, `region` with 1-based `startLine`, `startColumn`, `endLine`, `endColumn`) and `logicalLocations` (`name`: type and name, `fullyQualifiedName`: node id, `kind: "object"`); a node without a file has only the logical location |
| `results[].relatedLocations` | the `related` entries that have a file, numbered from 1, message `<role>: <type> "<name>"` |
| `results[].codeFlows[0].threadFlows[0].locations` | flow findings: one location per path node, message `<node>; <kind> via <via> (<certainty>)` (plus the summary model and its rules), the last with the landing detail; `nestingLevel` = call-string length; `kinds: ["call"]` / `["return"]` after an `enter` / `exit` edge |
| `results[].partialFingerprints` | `{"espyal/v1": <finding id>}` |
| `results[].suppressions` | for a suppressed finding: `[{kind: "external", status: "accepted", justification: <reason>}]` |
| `results[].properties` | `severity`, `confidence`, `status`, `explanation`, `uncertainty`, `context`, `provenance`, `annotations`, `dedupKey`, `chains` |
| `invocations[0].executionSuccessful` | `true` when no rule failed |
| `invocations[0].toolExecutionNotifications` | rule errors (`error`, descriptor `espyal.rule-error`), opaque flows (`note`, `espyal.unknown-flow`), bounds (`warning`, `espyal.truncated`), each with `associatedRule` and the end location |

Unknowns are notifications, never results. No numeric score is written (`rank`, `security-severity`). Suppressed
findings stay results with a `suppressions` entry, so viewers that honour SARIF suppressions hide them.

## Text format

`formatText`:

```text
espyal <version>, query pack <name>@<version>, <n> rule(s): <n> finding(s) (<n> suppressed), <n> unknown flow(s), <n> bound(s) hit, <n> rule error(s)

<SEVERITY> <rule> <file>:<line>:<col> [<confidence> confidence, <status>] suppressed: <reason>
  <message>
  at <type> "<name>", from <source type> "<name>" <file:line:col> (<hops> hop(s), <certainty>)
  in <workflow> / <job> / <step> on <triggers> (any-caller)
  ? <uncertainty kind>: <detail>
  leads to <target> <file:line:col> [<state>, needs a person of the project]
    <state>: <step>
unknown <rule>: <end> <file:line:col>: <end kind>: <detail>
bound <rule>: <end>: bound: <detail>
error <rule>: <message>
```

Parts in the template appear only when they apply (`(n suppressed)`, `suppressed: …`, the source, the context line,
`(any-caller)`). A workflow without a `name:` is shown by its file, a step without a name as `step at line <n>`. See
[Walkthroughs](walkthroughs.md) for real output.
