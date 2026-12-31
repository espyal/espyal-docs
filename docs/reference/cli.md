# CLI reference

```text
espyal graph <command>        generate, inspect, stats, flow, resources, export, findings
espyal scan <repository>      build a graph and run a query pack's rules
espyal rules <command>        list, explain: inspect a query pack
```

Messages start with `[i]` for information and `[!]` for errors. Argument-parser errors (a
missing argument or required option, an unknown command or option, an invalid option value) print `error: …` instead.
Errors exit with code 1, except for the query commands' codes 2 and 3 ([Exit codes](#exit-codes)).

## `espyal graph generate <repository> --output <file> [--force]`

Parses every `*.yml`/`*.yaml`, `*.sh`/`*.bash`, `*.js`/`*.mjs`/`*.cjs` and extensionless shell- or node-shebang file
(at most 1 MiB) under `<repository>` (skipping `.git`, `node_modules` and symlinks) into a new database: YAML and
GitHub Actions semantics, inline `run:` scripts and repository shell files parsed with sh-syntax, JavaScript
files parsed with `@babel/parser` (the snapshot's `package.json` files decide `.js` module systems), the
configuration files that [development tools](../semantics/command-semantics.md) in these scripts use, data flow
across all of them.

| Option | |
| --- | --- |
| `-o, --output <file>` | Database to create (required) |
| `-f, --force` | Replace an existing database (and its `.wal`). Without it, an existing file is an error |
| `--max-command-depth <n>` | Most nested [commands defined by configuration files](../semantics/command-semantics.md#limits) (default 16) |
| `--max-command-targets <n>` | Most commands defined by configuration files to analyse (default 2000) |
| `--github [owner/name]` | Read the repository's [settings](../guides/repository-settings.md) from GitHub (default: the repository of the `origin` remote). Without this option nothing is asked |
| `--settings <file>` | Use settings that `espyal github settings` wrote; nothing is asked |
| `--token-file <file>` | File with a GitHub token (default: `$GITHUB_TOKEN`, `$GH_TOKEN`, else no token) |

```text
$ espyal graph generate test/fixtures/repo -o graph.db
[i] 7 file(s), 8 document(s), 516 nodes, 934 relationships, 4 diagnostic(s)
[i] graph built in 131 ms, written in 2001 ms to graph.db (4804608 bytes)
```

YAML errors and JavaScript syntax errors do not fail the command; they become `Diagnostic` nodes. Nothing in the
repository is executed, no dependency is installed and no module is fetched.

## `espyal graph stats <db> [--json]`

| Section | Content |
| --- | --- |
| files, documents, nodes | counts (`File`, YAML `Document`, all nodes) |
| generation, database | `Meta.durationMs` (parse and graph build, excluding file reading and the database write); file size in bytes |
| nodes by layer / language / type | counts |
| relationships | count per relationship type |
| references | resolved / external / unresolved, for YAML-alias `REFERS_TO`, `CALLS_ACTION`, `CALLS_WORKFLOW`, `DEPENDS_ON` (by the target's type) |
| expressions | `Expression` count, expression AST nodes, expression reference nodes, and reference nodes per `resolution` (`exact`, `multiple`, `dynamic`, `external`, `runtime`, `unresolved`, `invalid`; [Resolution](../semantics/resolution.md#resolution-classes)) |
| bindings | `BINDS_INPUT` and `BINDS_OUTPUT` edge counts, and the number of distinct invocation sites they belong to |
| external actions | external `CALLS_ACTION` sites summarised / opaque, opaque ones at an unsupported version of a modelled action, and summarised sites per `ActionModel` |
| shell | inline scripts parsed / unsupported / ambiguous / with syntax errors; shell files parsed / unsupported / with syntax errors; bash AST nodes; interpolations |
| commands | (`--json`) commands whose work a configuration file defines: `configured`, `targets`, `byResolution`, `unresolved` by reason, `byModel`, `limited` |
| javascript | JavaScript files; parsed (a `Program` contained by the `File`); not parsed (`File.props.notParsed`: over 1 MiB or nested too deeply); files with `JS_SYNTAX` diagnostics; JavaScript AST nodes |
| data flow | `FLOWS_TO` count, `READS` and `WRITES` counts; `FLOWS_TO` by `kind`, `certainty`, `call` and `channel` (`--json`: also by `via`, `crosses` and `source`: native `-` or `summary`) |
| diagnostics | count per language and code |

`--json` prints the same data (`expressions` holds `expressions`, `astNodes`, `diagnostics`, `references`,
`byResolution`, `bindings`; `flows` holds `flows`, `byKind`, `byCertainty`, `byCall`, `byChannel`, `byVia`,
`byCrosses`, `bySource`; `actions` holds `summary`, `opaque`, `unsupported`, `byModel`), plus the raw `Meta` rows. `Meta.schema` records the GitHub schema package and version
the context rules came from (`@actions/workflow-parser 0.3.62`).

`Meta` also records `shellParser` (`sh-syntax 0.8.7`), `jsParser` (`@babel/parser 8.0.4`) and `actionModels`.

Inspection commands (`inspect`, `stats`, `flow`, `resources`, `export`) load neither the shell parser nor the
JavaScript parser.

## `espyal graph inspect <db> [nodeId]`

Without an id: the repository node and its files (ids and paths), in order. With an id: JSON with

- `node`: every column, `props` parsed;
- `outgoing`, `incoming`: `{rel, node, type, name, key, idx, props}` for every relationship, sorted;
- `source`: the node's source text (`Source.code` sliced by offsets), or null.

```text
$ espyal graph inspect graph.db Step_68c15b24347ac69d
{ "node": { "type": "Step", "file": ".github/workflows/ci.yml", "line": 30, "col": 8, "name": "ver", ... },
  "outgoing": [ { "rel": "DECLARES", "type": "EnvVar", "name": "SHARED", "key": "SHARED", "idx": 0 }, ... ],
  "incoming": [ { "rel": "HAS_STEP", "type": "Job", "name": "build", "idx": 2 }, ... ],
  "source": "id: ver\n        if: github.event_name == 'push'\n ..." }
```

An unknown id is an error.

## `espyal graph flow <db> [--from <ids...>] [--to <ids...>] [options]`

Context-sensitive data-flow paths ([Context-sensitive traversal](../architecture/traversal.md)). At least one of
`--from` / `--to`.

| Option | |
| --- | --- |
| `--from <ids...>` | forward from these nodes: one shortest path to every node where the value stops, with why |
| `--to <ids...>` | backward to these nodes: one shortest path from every origin, with what it is. With `--from`: paths from `--from` to `--to` |
| `--context <sites>` | comma-separated site ids, outermost first: start inside these invocations (default: none, so a return may go to any caller and is marked "unknown caller"). The help text names `Step`/`Job` ids; the ids are passed to the trace unchanged, so any site of a call string (a `ShellCommand`, a JavaScript call node) is accepted |
| `--max-depth <n>` | most hops per path (default 100). For the three limits, a value that is not a non-negative integer is a usage error (exit 1): `error: option '--max-depth <n>' argument 'abc' is invalid. expected a non-negative integer` |
| `--max-call-depth <n>` | most nested invocations (default 8); deeper calls and recursion are refused and listed under `incomplete` |
| `--max-paths <n>` | most paths printed (default 200) |
| `--format text\|json` | `json`: the `TraceResult` (paths with nodes, edges and every edge property, `incomplete`, `truncated`) |

Each path lists its nodes with locations and, for references, their resolution; each hop's kind, certainty, provenance,
call/return site and channel; the invocation context whenever it changes; and the end (`ends: kind (reason)`).

```text
$ espyal graph flow graph.db --to Script_264f7dd3ce439588
backward to Script .github/workflows/main.yml:39:13
2 path(s), 5 state(s) visited, starting context (none)

path 1: 3 hop(s), definite; ends: caller (input version (workflow_dispatch), supplied by whoever triggers or invokes it)
    context: (none)
  Input "version" .github/workflows/main.yml:5:6
    | value definite via REFERS_TO
  IndexAccess .github/workflows/main.yml:39:23 [exact]
    | value definite via CONTAINS
  Expression "inputs.version" .github/workflows/main.yml:39:19
    | interpolate definite via HAS_EXPRESSION (command-text)
  Script .github/workflows/main.yml:39:13

path 2: 4 hop(s), possible; ends: constant (DefaultValue "1.0" has a literal value)
  ...
```

Across invocations the context line changes at each call and return, e.g.
`context: Step "a" .github/workflows/main.yml:28:8 > Step "inner" .github/actions/wrap/action.yml:13:6`.

## `espyal graph resources <db> [--json]`

Every runner resource with its kind, name, scope and versions in order: the step after which each holds,
its certainty and content, the operations that write it and the nodes that read it, with locations.

```text
$ espyal graph resources graph.db
4 resource(s)

artifact "dist" in Workflow ".github/workflows/build.yml"
  1. after the step at line 11: definite, content unknown
     written by Step .github/workflows/build.yml:11
     read by Step .github/workflows/build.yml:19

file (workspace) "version.txt" in Job "build"
  1. after step "meta": definite, content known
     written by FileWrite .github/workflows/build.yml:8
     read by FileRead .github/workflows/build.yml:10
```

`--json`: the same as objects (`id`, `kind`, `name`, `base`, `symbolic`, `scope`, `versions[]` with `step`,
`certainty`, `content`, `dropped`, `reason`, `writers`, `readers`).

## `espyal graph export <db> [--format json|dot] [-o file]`

- `json` (default): `{nodes, edges}`. Nodes are sorted by `id` (with `props` parsed), edges by
  `(rel, from, to, key, idx)`. Two databases generated from the same repository export byte-identical JSON.
- `dot`: Graphviz. AST nodes are plain boxes, semantic nodes filled, others dashed; edge labels are `REL key`.
  Render with `dot -Tsvg graph.dot`. Useful for small repositories; a typical workflow is several hundred nodes.

## Query commands

`scan`, `graph findings`, `rules list` and `rules explain` load a query pack ([Query architecture](../queries/architecture.md)).
They load the query runtime only when they run; the graph commands above never look for a pack. The pack comes from
`--queries <dir>`, else `ESPYAL_QUERIES`, else `~/.espyal/espyal-queries`, which is
downloaded on first use and kept up to date ([Pack resolution](../queries/packages.md#pack-resolution)).

### `espyal scan <repository> [options]`

Builds the repository's graph (as `graph generate`) into an in-memory database, runs the pack's rules over it and prints
the findings. Findings are never stored. A pack located inside `<repository>` is refused.

| Option | |
| --- | --- |
| `--queries <dir>` | query pack (default: `$ESPYAL_QUERIES`, else `~/.espyal/espyal-queries`, downloaded and kept up to date) |
| `--rules <selection>` | comma-separated rule set names and rule ids (default: every rule of the pack). Rules named in a selected rule's `after` run too; their findings are reported only if selected |
| `--format text\|json\|sarif` | output format (default `text`): [text](../queries/execution-api.md#text-format), deterministic JSON ([schema](../queries/execution-api.md#result-schema)), [SARIF 2.1.0](../queries/execution-api.md#sarif-210) |
| `-o, --output <file>` | write to a file instead of stdout |
| `--db <file>` | also write the graph database to `<file>` (reusable with `graph findings`), then run the rules on it opened read-only. An existing file is refused before any work: `[!] <file> exists: scan --db never overwrites a database` (there is no `--force`) |
| `--timings` | print phase timings, peak RSS and output size to stderr |
| `--max-command-depth <n>`, `--max-command-targets <n>`, `--github`, `--settings`, `--token-file` | as for `graph generate` |
| `--show-blocked` | also show findings that settings of the repository on GitHub keep from being reachable |

```text
$ espyal scan pos-issue-title --queries espyal-queries --rules injection/expression-in-run
espyal 0.7.0, query pack espyal-queries@0.7.0, 1 rule(s): 1 finding(s), 0 unknown flow(s), 0 bound(s) hit, 0 rule error(s)

HIGH injection/expression-in-run .github/workflows/triage.yml:14:17 [high confidence, confirmed]
  An attacker-controlled value is substituted into the script of this run: step before the shell parses it
  at Expression, from ContextProperty "github.event.issue.title" (2 hop(s), definite)
  in triage / label / Classify on issues
```

### `espyal graph findings <db> [options]`

Runs a pack's rules over an existing database, opened read-only; a database of another graph schema version is refused
([Database versions](#database-versions)). The flow graph is loaded from the database only if a flow rule runs. Options:
`--queries`, `--rules`, `--format`, `-o`, `--timings`, `--show-blocked`, as for `scan`. The same graph and pack give the same JSON as
`scan`.

### `espyal github settings <owner/name> [--token-file <file>]`

Reads the [settings](../guides/repository-settings.md) of a repository from GitHub and prints them as JSON, for
`--settings`.

### `espyal rules list [--queries <dir>] [--json]`

The pack's name, version, real path and declared compatibility, its rule sets, and every rule (id, kind, severity,
sets, name), in id order. `--json`: `{pack: {name, version, queryApi, graphSchema}, rules: [metadata…]}`.

```text
$ espyal rules list --queries espyal-queries
espyal-queries@0.7.0 (/…/espyal-queries): query API 1, graph schema [9]
rule sets: default, metadata, strict
48 rule(s):
  artifacts/untrusted-artifact-download  graph low [strict]  Privileged workflow downloads artifacts of another, possibly untrusted run
  artifacts/untrusted-artifact-to-code  flow high [default, strict] red  Artifact from an untrusted run used as code in a privileged workflow
  authorization/mutable-ref-after-approval  flow high [default, strict] red  Approved run checks out a mutable PR ref
  …
  injection/expression-in-run  flow high [default, strict] red  Untrusted input expanded into run: script text
  …
  untrusted-checkout/workflow-run  flow critical [default, strict] red  Triggering run's code checked out and executed in a workflow_run workflow
```

### `espyal rules explain <id> [--queries <dir>]`

The rule as loaded, as JSON: metadata and queries (selectors with their Cypher, barriers, interceptors, exclusions,
bounds). An unknown id exits 1 (`[!] no rule <id> in <pack>@<version>`).

### `--timings`

Printed to stderr after the output, in the order measured:

| Phase | Commands | Content |
| --- | --- | --- |
| `rule loading/initialization` | both | resolving, checking and evaluating the pack, compiling its queries; for `scan` also building the flow graph |
| `source parsing` | `scan` | reading and parsing the repository's files |
| `graph construction` | `scan` | semantic passes and data flow; without `--db` also loading the in-memory database |
| `DB persistence` | `scan --db` | writing the database file and reopening it |
| `graph loading` | `graph findings` | opening the database |
| `security analysis` | both | selectors, traversal and annotation queries (for `graph findings` also loading the flow graph from the database) |
| `finding normalization` | both | building, deduplicating and sorting findings, and writing the output (formatting it is counted only in `total`) |
| `total`, `peak RSS`, `output` | both | wall time, the process's peak resident set size, output size in bytes |

```text
$ espyal scan pos-issue-title --queries espyal-queries --db s.db --format sarif -o r.sarif --timings
[t] rule loading/initialization: 392 ms
[t] source parsing: 26 ms
[t] graph construction: 61 ms
[t] DB persistence: 1354 ms
[t] security analysis: 83 ms
[t] finding normalization: 71 ms
[t] total: 2257 ms
[t] peak RSS: 193 MB
[t] output: 11733 bytes

$ espyal graph findings s.db --queries espyal-queries --timings > /dev/null
[t] rule loading/initialization: 673 ms
[t] graph loading: 91 ms
[t] security analysis: 167 ms
[t] finding normalization: 59 ms
[t] total: 999 ms
[t] peak RSS: 156 MB
[t] output: 455 bytes
```

### Exit codes

| Code | When |
| --- | --- |
| 0 | the command ran; findings do not change the exit code |
| 1 | usage and input errors: unknown `--format`, `--rules` naming no rule or set, a repository that is not a directory, a missing or incompatible database, an existing `--db` file, `rules explain` with an unknown id, a `graph flow` limit that is not a non-negative integer, a file that is not a LadybugDB database |
| 2 | no usable query pack: none found, inside the scanned repository, incompatible manifest, any invalid module or rule, evaluation timed out, or a query that does not compile against the database |
| 3 | a rule failed while running; the output is still written, with the rule in `errors` |

```text
$ espyal scan test/fixtures/query-repos/flow --queries test/fixtures/query-packs/failing
espyal 0.7.0, query pack failing-pack@0.0.1, 1 rule(s): 0 finding(s), 0 unknown flow(s), 0 bound(s) hit, 1 rule error(s)
error failing/no-node: no node not-a-node
[!] rule failing/no-node failed: no node not-a-node
```

## Library

Every command is also available from Node.js: [Node.js API](../api/index.md).

## Database versions

Every database records `Meta.schemaVersion` (9 in Espyal 0.7.0). `inspect`, `stats`, `flow`, `resources`, `export` and `graph findings` refuse a
database of another version before running any query:

```text
[!] espyal: old.db has graph schema version 6; this espyal reads version 7. Regenerate it with `espyal graph generate`
```
