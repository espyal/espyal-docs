---
sidebar_position: 1
---

# Query architecture

Security queries are a separate, versioned layer on top of the graph: the engine (`espyal`) builds the graph and runs
queries, and a query pack such as `espyal-queries` supplies the rules. This page describes how they divide responsibilities and how a rule runs.
The format is in [Query authoring](authoring.md), the runtime API in [Query execution API](execution-api.md).

## Separation of responsibilities

| Concern | Owner |
| --- | --- |
| Parsing, graph generation, data flow, runner state, action summaries | `espyal` |
| Read-only Cypher and the context-sensitive traversal | `espyal` |
| Loading and validating packs, running rules, confidence, deduplication, output formats | `espyal` |
| Which values are untrusted, which operations are dangerous, what makes a value safe | the query pack |
| Rule metadata, rule sets and rule tests | the query pack |

The engine contains no security rule, and every graph command works without a pack
([Pack installation](packages.md#espyal-without-a-pack)).

## Neutral models, security-specific specifications

The graph records what the program does, never whether it is dangerous. Frontends, the schema and graph rows carry
no source, sink, taint or sanitizer property. Security meaning is assigned only by the pack's selectors:

| Neutral fact in the graph | Security specification in the pack |
| --- | --- |
| A `ContextProperty` node named `github.event.issue.title`, read by an expression | `lib/sources.esq` `FIELDS`: the event fields an attacker controls, and the events that supply each to a privileged run |
| `Expression -[FLOWS_TO {channel: "command-text"}]-> Script`: a `${{ }}` value becomes part of a `run:` script's text | `lib/sinks.esq` `runScriptText`: this edge is a code sink |
| `Workflow -[HAS_TRIGGER]-> Trigger {name}` | `lib/sources.esq` `privilegedEventGate`: drop a finding when no trigger supplies the field to a privileged run |
| An action input's `role` (`code`, `selector`, `destination`, `parameter`, `credential`, `data`) | a sink selector may treat `role: code` as a code sink |
| Flow-edge `certainty`, `source: "summary"`, `unknownCaller`, `workspace: "assumed-checkout"` | none: the engine turns these into confidence and status from a fixed table ([below](#confidence-and-status)) |

A rule therefore cannot change what the graph says; it can only choose nodes (Cypher), ask the traversal for paths
between them, and annotate the result.

## One database, any number of rule sets

Findings are computed and returned, never written to the database. The same graph serves any
number of packs and rule selections:

- `espyal graph findings <db>` opens an existing database read-only (`GraphDb.open`), which also
  refuses a database of another graph schema version.
- `espyal scan <repo>` builds the graph into an in-memory database (nothing is
  written to disk) or, with `--db <file>`, writes it to a file and reopens that file read-only. LadybugDB has no
  read-only in-memory mode, so the in-memory database is writable; pack Cypher is restricted to one read statement when
  the pack loads ([Security](security.md#cypher-restrictions)).
- The result is the same either way.

## Execution pipeline

`espyal scan` and `espyal graph findings` run these steps:

1. **Resolve the pack** (`resolvePack`): `--queries`, else `ESPYAL_QUERIES`, else the downloaded `espyal-queries`
   ([Installation](packages.md#pack-resolution)). A pack inside the scanned repository is refused.
2. **Check the manifest** (`readManifest`): query API and graph schema ([Compatibility](compatibility.md)).
3. **Evaluate the `.esq` modules** in a sandboxed child process and validate the exported rules
   (`loadQueryPack`, `validateRules`, `validateChains`). Any problem in the pack stops the command with exit code 2.
4. **Select rules** (`selectRules`, `--rules`): the selected rules are *reported*; the rules they name in `after` run too.
5. **Build or open the graph.**
6. **Compile every query** against the database (`checkCypher`); a query that does not compile is exit code 2.
7. **Run the rules** (`runRules`) in id order, each after the rules its `after` names.
8. **Format** the result as text, JSON or SARIF.

### Selectors

A selector is one or more read-only Cypher queries that return node ids ([Selectors](authoring.md#selectors)). Rows of
all queries of a selector, and of all selectors of a role, are merged by `id` (the first row wins) and sorted by id. Selectors are memoised by object identity, then by content: a selector that several rules
import from `lib/` arrives from the sandbox as one object (the transport preserves identity)
and runs once per run. A rule that binds `$flagged` gets its own memo, because the binding changes the rows.

### Graph rules

Every row of the union of the `match` selectors is a candidate finding located at the row's node (or its `anchor`).
A row's `certainty` column, when not `definite`, becomes an uncertainty of that kind.

### Flow rules

For a flow rule the engine evaluates `sources`, `sinks` and `barriers`, and does nothing when there is no source, or
no sink and no `unknowns`. Then, for each source (in selector order, each selector's rows in id order):

1. **Zero-hop.** A source that is itself a sink is a finding with a 0-edge path.
2. **Best path per (source, sink).** `FlowGraph.trace({from: [source], to: sinks, avoid: barriers, maxCertainty})`
   returns one shortest path to each sink reached ([Context-sensitive traversal](../architecture/traversal.md)). The
   first search accepts every edge up to the rule's `accept` level. While some kept path is weaker than a stricter
   level, the search is repeated with only edges of that level or stronger. Per sink the engine keeps the path with the
   strongest certainty, then the fewest hops. There is no enumeration of equivalent paths.
3. **Barriers are exact cuts.** Barrier nodes are passed as `avoid`: the traversal never enters them. A sink reached by any accepted path that avoids every barrier is an unsuppressed finding. Only a sink that
   is reached *only* through a barrier is reported, suppressed with that barrier's `reason`; its path is found by one
   more search without `avoid`. This decides "every path passes a barrier" over all
   paths within the bounds, not over one reconstructed path.
4. **Unknowns.** With `unknowns`, a forward trace without targets (still avoiding barriers) lists where the source's
   value stops; each path whose end kind the rule lists becomes an opaque unknown, never a finding.
5. **Incomplete searches.** Every node where a bound was hit or recursion was refused becomes a `truncated` unknown,
   and paths through such a node carry a `truncated` uncertainty.
6. A summary edge on the path whose action model applies by major tag or only possibly adds a `major-line` uncertainty.

### Exclusions and interceptors

Each candidate then passes the rule's annotation queries (`emit`), with the parameters
`$sink` (the sink or row node id), `$source` (flow rules) and `$path` (the path's node ids, source first; for a graph
rule the row id followed by its `evidence` ids):

- `exclusions` run first; any row drops the candidate.
- `interceptors` return `id, kind, text` and optionally `barrier`. Rows are deduplicated by node, kind and text (a row
  with a barrier wins). A row with a non-null `barrier` keeps the finding but marks it suppressed
  (`suppression: {by: "interceptor"}`), unless a traversal barrier already suppressed it. Every row is reported in
  `annotations`; a row without a barrier whose `kind` is `guard` also lowers confidence one level. Rows of any other
  kind (for example an explanation of quoting or a transform) only annotate.

Exclusions and interceptors judge one finding; barriers cut the traversal. A barrier interceptor row is decided on the
one reported path, so a check that must hold on every path belongs in `barriers`.

### Chaining with `after`

A rule with `after: [ids]` runs after those rules. The primary-location node ids of their unsuppressed findings are the
Cypher parameter `$flagged` in this rule's selectors (sorted, deduplicated, possibly empty).
If an `after` rule failed or is missing from the run, the chained rule fails with "'after' rule(s) … did not run".
Selecting a chained rule with `--rules` runs its `after` rules; their findings are reported only when they are selected
themselves.

### Chains

Capability and consequence rules run after all findings are final, so they cannot change one. The engine
(`src/query/chains.ts`) then:

1. takes every unsuppressed finding as a start, with the state `confirmed`, `unknown` (a `possible` finding) or `blocked` (by a setting);
2. runs the rules in the order of their `after`, each link with `$flagged` bound to what its own rules reached;
3. appends each returned transition to the path it continues, and keeps the best path from a finding to a node: the surest state,
   then the least interaction, then the fewest steps;
4. reports a path that ends at a sink of a consequence rule as a chain.

The rules decide whether a transition holds. The engine only joins, so a chain never says more than its steps. A rule that fails
is in `errors`, and the rules after it fail too: they do not count as "no chain". A consequence rule reports at most 1,000 chains
and says in `unknowns` when it reached that number.

### Bounds and truncation

| Bound (`bounds`) | Default | Scope | When reached |
| --- | --- | --- | --- |
| `maxDepth` | 100 | hops on one path | the path is cut at that node: `truncated` unknown, `truncated` uncertainty on paths through it |
| `maxCallDepth` | 8 | call-string length | the invocation is not entered: as above |
| `maxStates` | 2,000,000 | traversal states, summed over every search of the rule | the current search stops; remaining sources are not searched (`state budget … reached; sources from … on not searched`) |
| `maxFindings` | 1,000 | candidates that pass the exclusions, counted before deduplication | the rule stops: `truncated` unknown `finding bound N reached` |

Nothing is dropped silently: every bound reached is in `unknowns` with `reason: "truncated"`.

### Unknowns

`unknowns` is a separate list of opaque and truncated flows. Opaque: a source value reached an end kind the rule
lists (an unmodelled action input, a log, an unparsed script, …). Truncated: a bound. Neither is a finding, and SARIF
reports them as tool execution notifications ([SARIF](execution-api.md#sarif-210)).

## Execution context

Every finding records where it runs: the `Workflow`, `Job` and `Step` whose
source range contains the sink or the graph row's node (not its `anchor`) or, when the sink was reached inside an
invocation, the outermost site of its call string; and the workflow's trigger events. In an action file there is no
`Workflow`, so `workflow` is absent. A location inside a definition that local steps or jobs invoke
(a local composite action, a reusable workflow) runs for any of its callers: the triggers are the union over every
workflow that reaches the definition through local `CALLS_ACTION` / `CALLS_WORKFLOW` edges, transitively, and the
context says `entry: "any-caller"`.

## Confidence and status

Severity is a rule property and never changes. Confidence (`high | medium | low`, never numeric) and status
(`confirmed | possible`) are derived by the engine from the finding's uncertainties, with one table
(`CONFIDENCE`); rules cannot set them.

| Uncertainty | Cap | Status | Recorded when |
| --- | --- | --- | --- |
| `possible` | low | possible | the path's weakest edge (or a graph row's `certainty`) is `possible` |
| `truncated` | low | possible | a bound or refusal was hit on the path, or the rule's state budget ran out while searching from its source |
| `major-line` | medium | possible | an action summary on the path applies by major tag, or only possibly |
| `unknown-caller` | medium | possible | the path returns to a caller the traversal does not know |
| `assumed-checkout` | medium | possible | the path enters or leaves a repository file assumed to be checked out as in the snapshot |
| `any-caller` | medium | possible | the location runs in a local action or reusable workflow; its triggers are those of every local caller |
| `conditional` | – | confirmed | the path holds only under a condition (an `if:`) |
| `summary` | – | confirmed | an edge rests on an action summary, not on analysed code |
| `guard` | −1 level | unchanged | an interceptor row of kind `guard` without a barrier (a gate or check) |

Confidence is the lowest cap of the rows that apply (`high` when none applies), then one level lower per `guard`,
never below `low`. Status is `possible` when any row says so, else `confirmed`. Rows `conditional` and `summary` are
recorded but cap nothing: a path guarded by an `if:` is still a modelled flow, and a summary of a pinned action version
is modelled evidence (the finding's `provenance` says `summary`). Examples:

| Uncertainties | Confidence | Status |
| --- | --- | --- |
| none, `conditional`, or `summary` | high | confirmed |
| `summary` + `major-line` | medium | possible |
| `conditional` + `truncated` | low | possible |
| `guard` | medium | confirmed |
| `guard` + `major-line` | low | possible |
| `guard` × 3 | low | confirmed |

## Deduplication

A finding's `dedupKey` is `ruleId|primary location|source node id`, where the primary location is
`file:startLine:startCol-endLine:endCol` (or the node id for a node without a file), and its `id` is the first 16 hex
digits of the key's SHA-256. Findings with one key are one finding; the engine keeps the
unsuppressed one, then the more confident one, then the one with the shorter path, then the first in JSON order. One sink reached from two sources is two findings; two sink rows at the same location from one
source (for example the same sinks selected by two queries) are one.
