---
sidebar_position: 2
---

# Query authoring

Reference for `.esq` query modules, query API version 1. New to queries? Start with
[Develop a query pack](develop-a-pack.md). For flow rules, see [Data-flow queries](data-flow-queries.md); for every
metadata field, [Rule metadata](metadata.md).

## The `.esq` format

An `.esq` ("Espyal Queries") file is a TypeScript ES module that builds **data**: Cypher text and flow options. No
query code runs against the graph. Graph matching is read-only Cypher run by the engine, and data flow is the engine's
context-sensitive traversal.

- **Loading.** Every `.esq` file under the pack's `rules/` directory (recursively, sorted, symlinks not followed) is
  imported in a sandboxed child process; files under `lib/` are evaluated only
  when a rule imports them. The source is passed through Node's `module.stripTypeScriptTypes`: type stripping, not `tsc`. Only erasable syntax works: no `enum`, `namespace` or
  parameter properties (the pack's `tsconfig.json` sets `erasableSyntaxOnly`).
- **Rules.** A file's `export default` is one rule or a list of rules. A file without a default export contributes no
  rules: it is a library.
- **Errors.** A file with any problem contributes no rules, and the CLI refuses a pack with any problem at all (exit 2).
  Rule ids must be unique across the pack ("rule id already used in …").
- **Editors.** `.vscode/settings.json` in the pack maps `*.esq` to TypeScript. `npm run typecheck` type-checks the
  files ([Installation and development](packages.md#type-checking-and-lint)).

```ts
import type { EsqFlowRule } from "@espyal/espyal/query";
import { issueText, noIssueEvent, scriptText } from "../../lib/workflow.esq";

export default {
    id: "injection/issue-text-in-script",
    kind: "flow",
    // … metadata …
    sources: issueText,
    sinks: scriptText,
    exclusions: [noIssueEvent],
    accept: "possible",
} satisfies EsqFlowRule;
```

### Imports

The import hook allows exactly one kind of import: a relative `file:` specifier ending in `.esq` whose **real path** is
inside the pack root. Everything else is refused when the module loads:

| Import | Result |
| --- | --- |
| `import type { EsqRule } from "@espyal/espyal/query"` | erased by type stripping; never resolved |
| `import { node } from "../lib/cypher.esq"` | allowed |
| `import { END_KINDS } from "@espyal/espyal/query"` (a value import) | refused: `esq: can't import "@espyal/espyal/query": a .esq file may only import other .esq files in <root> (use "import type" for espyal/query types)` |
| `node:fs`, `node:child_process`, any package, `.ts`, `.js`, `.json` | refused, same message |
| a relative `.esq` outside the pack, or a symlink in the pack that leads outside | refused, same message |

The runtime constants of `@espyal/espyal/query` (`END_KINDS`, `SEVERITIES`, …) are therefore for host code (tests, tools), not
for `.esq` files. Write the values; `satisfies` checks them against the types.

### Exports are data

The child process encodes each default export and refuses anything that is not data:

| Value | Result |
| --- | --- |
| plain objects (prototype `Object.prototype` or `null`), arrays, strings, booleans, `null` | kept |
| finite numbers | kept; `NaN` and `±Infinity` are refused (`<path>: NaN isn't data`) |
| `undefined` properties | dropped |
| functions, symbols, bigints | refused: `default.match.run: a function isn't data (rules must be plain objects, arrays, strings, numbers)` |
| class instances, `Map`, `Date`, arrays with another prototype | refused: `only plain objects and arrays are allowed` |

Only the default export is encoded. Module code, and a library's named exports, may be functions that build Cypher
text (`lib/cypher.esq` exports `str`, `strs`, `node` and `prop`). An object referenced several times stays one object
after the transport, so a selector a library exports and several rules use is evaluated once per run.

## Rule fields

Every rule has the fields of `EsqRuleBase` plus those of its kind. Metadata fields are
described in [Rule metadata](metadata.md); this table lists every field with its check.

| Field | Type | Required | Checked when the pack loads |
| --- | --- | --- | --- |
| `id` | string | yes | matches `^[A-Za-z0-9][\w.\-/]*$`; unique in the pack |
| `kind` | `"graph" \| "flow" \| "capability" \| "consequence"` | yes | one of the four |
| `name`, `message`, `description`, `invariant`, `remediation` | string | yes | non-empty |
| `severity` | `"info" \| "low" \| "medium" \| "high" \| "critical"` | yes | one of the five |
| `references` | string[] | yes | at least one non-empty string |
| `context` | string | no | a string |
| `requires` | `{nodeTypes?: NodeType[]; relationships?: Rel[]}` | no | lists of strings; every relationship must exist in the graph schema |
| `limitations`, `cwe`, `taxonomy`, `tags`, `ruleset` | string[] | no | lists of non-empty strings |
| `after` | string[] | no | a non-empty list; every id must exist in the pack; no cycle |
| `interceptors` | string[] (Cypher) | no | each returns `id, kind, text`; parameters from [the allowed list](#annotation-queries) |
| `exclusions` | string[] (Cypher) | no | each returns `id`; same parameters |
| `bounds` | `EsqBounds` | no | keys `maxDepth`, `maxCallDepth`, `maxStates`, `maxFindings`; positive integers |

Graph rules (`EsqGraphRule`):

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `match` | `EsqSelector \| EsqSelector[]` | yes | every row is a finding at the row's node (or its `anchor`) |

Flow rules (`EsqFlowRule`):

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `sources` | `EsqSelector \| EsqSelector[]` | required | where the values of interest start |
| `sinks` | `EsqSelector \| EsqSelector[]` | required | where such a value must not arrive; the sink is the finding's primary location |
| `barriers` | `EsqBarrier[]` | none | nodes a value may not pass: exact traversal cuts, each with a `reason` |
| `unknowns` | `EndKind[]` | none | forward end kinds reported as opaque flows (never findings) when a source value reaches them |
| `accept` | `"definite" \| "conditional" \| "possible"` | `possible` | the weakest path certainty still reported |
| `summaries` | boolean | `true` | whether flow edges an action summary contributed (`source: "summary"`) are followed |

`match` on a flow rule, or `sources`, `sinks`, `barriers`, `unknowns`, `accept` or `summaries` on a graph rule, is an
error ("applies to flow rules only"). Other top-level fields are not checked: a misspelt optional field is ignored
silently (it still shows in `espyal rules explain`, but not in results, which carry a fixed set of metadata fields).

### Capability and consequence rules

These two kinds of rule do not report findings. They say what findings lead to, and their results are
[chains](../guides/attack-chains.md). They have the metadata fields above, and not `after`, `interceptors`, `exclusions`,
`bounds` or `red`.

| Field | Kind | Type | Meaning |
| --- | --- | --- | --- |
| `links` | both | `EsqLink[]`, at least one | the ways in: a selector with its own `after`, a list of finding or capability rules |
| `target` | consequence | string | what is reached, in one word, such as `npm` |
| `sinks` | consequence | `EsqSelector \| EsqSelector[]` | where that happens. Each query returns `id` and `job`, the job it runs in |

Each query of a link gets `$flagged`: the nodes that the rules of its `after` reached. For a finding that is its primary
location, for a capability the node it returned. A link returns one row for each transition:

| Column | Required | Meaning |
| --- | --- | --- |
| `from` | yes | the node of `$flagged` it starts at |
| `id` | yes | the node it reaches. For a consequence, one of its `sinks` |
| `text` | yes | what happens, or what stops it, as a sentence |
| `state` | no | `confirmed` (default), `conditional`, `unknown` or `blocked` |
| `interaction` | no | `none` (default) or `maintainer` |
| `evidence` | no | ids of nodes that show it, such as the trigger or the control |

```ts title="rules/consequences/nightly.esq"
import type { EsqConsequenceRule, EsqSelector } from "espyal/query";

const sinks: EsqSelector = {
    cypher: `MATCH (j:Node {type: 'Job'}), (c:Node {type: 'ShellCommand', name: 'twine'})
WHERE c.file = j.file AND c.startOffset >= j.startOffset AND c.endOffset <= j.endOffset
RETURN c.id AS id, j.id AS job`,
};

export default {
    id: "consequences/nightly",
    kind: "consequence",
    target: "pypi",
    // name, message, description, severity, invariant, remediation, references
    sinks,
    links: [
        {
            after: ["capabilities/repository-write"],
            uses: { sinks },
            cypher: `MATCH (s:Node), (w:Node {type: 'Workflow'})-[:HAS_TRIGGER]->(t:Node {name: 'schedule'}), (x:Node)
WHERE s.id IN $sinks AND w.file = s.file AND x.id IN $flagged
RETURN x.id AS from, s.id AS id, 'The nightly run publishes the default branch' AS text, [t.id] AS evidence`,
        },
    ],
} satisfies EsqConsequenceRule;
```

- **Return a row also when a control stops the step**, with `state: 'blocked'` and the control in `text` and `evidence`.
  Without a row nobody can tell a stopped chain from one that was not looked for.
- **What could not be read is `unknown`**, never `blocked`, and never left out.
- **Say only what the step itself adds.** The engine takes the weakest state and the most interaction of the path.
- A suppressed finding starts no chain. A finding that a setting blocks starts one that is `blocked`; one with the status
  `possible` starts one that is `unknown`.
- A rule cannot follow a consequence, and a finding rule cannot follow a capability.

## Selectors

```ts
interface EsqSelector {
    cypher: string | string[]; // one query, or variants whose rows are merged
    uses?: Record<string, EsqSelector>; // $name = the ids selector uses[name] returns
}
interface EsqBarrier extends EsqSelector {
    reason: string; // why a value passing these nodes cannot violate the invariant here, with its citation
}
```

A selector chooses a set of nodes. Each query must be one read-only Cypher statement that
returns a column `id` ([Cypher restrictions](#cypher-over-the-graph)). Other selector fields are an error
("unknown selector field"), and a barrier without a non-empty `reason` is an error. Rows of every query are merged by
`id`, the first row winning.

### Columns

| Column | Type | Required | Used for |
| --- | --- | --- | --- |
| `id` | string, a node id | yes | the selected node. A row whose `id` is not a string fails the rule ("a selector query must RETURN id (a node id)"); an id that is no node fails it with "no node …" |
| `kind` | string | no | a short label. The sink row's (flow) or the row's (graph) `kind` becomes the finding's `evidence.kind`; a source row's `kind` is not carried into findings |
| `certainty` | `definite \| conditional \| possible` | no | graph rules: a fact that is itself uncertain; a non-`definite` value becomes an uncertainty of that kind (see [confidence](architecture.md#confidence-and-status)). Another value fails the rule. Flow findings use the path's certainty instead |
| `evidence` | list of node ids | no | graph rules: further nodes, reported in `evidence.nodes`, as related locations with role `evidence`, and after the row id in `$path`; sorted by id and deduplicated (`collect()` has no order), so the list's order carries no meaning |
| `anchor` | node id | no | the finding's primary location when it is not the row's node (for example the `${{ }}` `Expression` of a sink `Interpolation` that spans a multi-line command). The row's node becomes a related location (role `step`); `$sink`, the path and the execution context still use the row's node |

When a graph row has an `anchor`, its `evidence` nodes are still in `evidence.nodes` and `$path`, but not in `related`.

### `uses`: parameter binding

`uses` binds Cypher parameters to other selectors: `$name` in a query is the list of ids that `uses[name]` returns.

```ts
const workflows: EsqSelector = { cypher: "MATCH (w:Node {type: 'Workflow'}) RETURN w.id AS id" };
export const issueTriggers: EsqSelector = {
    cypher: "MATCH (w:Node)-[:HAS_TRIGGER]->(t:Node {type: 'Trigger'}) WHERE w.id IN $wf AND t.name STARTS WITH 'issue' RETURN t.id AS id, [w.id] AS evidence, 'trigger' AS kind",
    uses: { wf: workflows },
};
```

- Every `$name` a selector query uses must be bound by its `uses`, except `$flagged` in a rule with `after`
  ("$x is not bound by 'uses'"). `$name` inside a string literal, a backtick name or a comment is not a parameter.
- Selectors must not form a `uses` cycle ("selector 'uses' cycle").
- If a bound selector returns no rows, the selector is empty and its queries do not run.
- Each query receives only the parameters it names (LadybugDB rejects unused parameters).

### `$flagged`: rule chaining

In a rule with `after: [ids]`, every selector may use `$flagged`: the sorted, deduplicated primary-location node ids of
the unsuppressed findings of the rules `after` names (possibly an empty list). Without `after`, `$flagged` is an
error ("$flagged needs 'after'"). See [chaining](architecture.md#chaining-with-after).

## Annotation queries

`interceptors` and `exclusions` are lists of Cypher strings run once per candidate finding. They take fixed parameters (`ANNOTATION_PARAMS`); any other
parameter is an error ("$source is not a parameter here ($sink $path)"):

| Rule kind | `$sink` | `$source` | `$path` |
| --- | --- | --- | --- |
| flow | the sink row's node id | the source node id | the path's node ids, source first, sink last |
| graph | the row's node id | – | the row's id, then its `evidence` ids |

`$path` holds node ids only. An annotation that needs the edges matches `FLOWS_TO` between consecutive ids itself.

| Query | Must `RETURN` | Effect of a row |
| --- | --- | --- |
| `exclusions` | `id` | drops the finding; exclusions run before interceptors |
| `interceptors` | `id, kind, text`, optional `barrier` | an annotation located at `id`. With a non-null `barrier` (why the value is fully restricted at this sink) the finding is reported but suppressed with that reason; without one it annotates, and a row whose `kind` is `guard` also lowers confidence one level |

An interceptor whose row lacks `kind` or `text` fails the rule ("an interceptor query must RETURN id, kind and text").

## Bounds

`bounds` (`EsqBounds`) limit one rule's work. Defaults: `maxDepth` 100 hops,
`maxCallDepth` 8 invocations, `maxStates` 2,000,000 traversal states summed over the rule's searches, `maxFindings`
1,000. Reaching any of them is recorded as a `truncated` unknown ([bounds](architecture.md#bounds-and-truncation)).

## Typed vocabulary

`@espyal/espyal/query` is the entry point for authors. Its types are erased from `.esq` files; its constants exist at run time
for host code only.

| Export | Kind | Content |
| --- | --- | --- |
| `EsqRule`, `EsqGraphRule`, `EsqFlowRule`, `EsqRuleBase` | types | rules |
| `EsqSelector`, `EsqBarrier`, `EsqBounds` | types | rule parts |
| `Severity`, `Certainty`, `Confidence`, `Status`, `UncertaintyKind` | types | scales of rules and findings |
| `NodeType` | type | the node types of graph schema 9 ([Node types](../reference/node-types.md)), plus any string: native AST types (`Pair`, `CallExpr`, `MemberExpression`, …) are node types too |
| `Rel` | type | the relationship types of the schema ([Relationships](../reference/relationships.md)) |
| `EndKind` | type | forward end kinds of `FlowGraph.boundary`, the values `unknowns` accepts ([Ends](../architecture/traversal.md#ends)) |
| `InputRole` | type | an action input's role in an action model: `code`, `selector`, `destination`, `parameter`, `credential`, `data` |
| `EsqLink`, `EsqCapabilityRule`, `EsqConsequenceRule` | types | [rules for chains](#capability-and-consequence-rules) |
| `EsqChain`, `EsqChainStep`, `EsqChainSink`, `EsqCapability`, `ChainState`, `Interaction` | types | their results |
| `EsqFinding`, `EsqLocation`, `EsqEvidence`, `EsqPathNode`, `EsqPathEdge`, `EsqContext`, `EsqModel`, `EsqAnnotation`, `EsqUnknown`, `EsqResult`, `EsqRuleMeta` | types | results ([Query execution API](execution-api.md#result-schema)) |
| `QUERY_API` (1), `GRAPH_SCHEMAS` (`[9]`) | constants | [Compatibility](compatibility.md) |
| `SEVERITIES`, `CERTAINTIES`, `END_KINDS`, `ANNOTATION_PARAMS`, `CHAIN_STATES`, `INTERACTIONS` | constants | the lists the validator checks against |

`requires.relationships` is checked against the schema's relationship list when the pack loads;
`requires.nodeTypes` is documentation, because native AST types are open-ended.

## Cypher over the graph

Queries run on LadybugDB 0.21.2 over Espyal's storage layout ([Graph schema](../reference/graph-schema.md)):

- **One node table, `Node`**, with columns `id, layer, language, type, file, startOffset, endOffset, line, col, endLine,
  endCol, name, value, props`. Select by column, not by label: `(n:Node {type: 'Step'})`. Two more tables hold the
  sources (`Source {path, code}`) and run metadata (`Meta {key, value}`).
- **Relationship tables** are `FROM Node TO Node` with `key, idx, props`. Every table exists in every database, so a
  query never fails on a missing label.
- **`props` is a JSON string.** Test it with `CONTAINS` on the exact pair text: nodes and edges are written with
  `JSON.stringify` (no spaces), so `r.props CONTAINS '"channel":"command-text"'` is exact. The pack's
  `lib/cypher.esq` `prop(v, k, val)` builds that test; it can also match the same key inside a nested object.
- **Positions.** In the database `line` is 1-based and `col` 0-based; findings report 1-based columns.
- **Data flow is not a Cypher path.** A `FLOWS_TO*` pattern ignores call strings and returns into any caller
  ([Why not Cypher](../architecture/traversal.md#why-not-cypher)). Use a flow rule, whose paths come from the
  context-sensitive traversal.

### Pitfalls

| Pitfall | Do instead |
| --- | --- |
| `CONTAINS` binds tighter than `+`: `x CONTAINS 'a' + y` is `(x CONTAINS 'a') + y`, a binder error (`Cannot match a built-in function for given function +(BOOL,STRING)`) | `x CONTAINS concat('a', y)` |
| one statement only: `;` is refused, so is `CALL` (no table functions, no settings) | split the logic over selectors bound with `uses` |
| the read-only check is textual and case-insensitive: `CREATE MERGE SET DELETE DETACH REMOVE DROP ALTER COPY LOAD EXPORT IMPORT ATTACH USE INSTALL CALL BEGIN COMMIT ROLLBACK CHECKPOINT PROJECT` as a bare word anywhere outside strings and comments is refused, so `RETURN n.name AS set` fails | quote such a name in backticks (`` AS `set` ``); property access (`n.load`) is fine |
| a query must start with `MATCH`, `OPTIONAL MATCH`, `WITH`, `UNWIND` or `RETURN` | – |
| the `RETURN id` check only looks for the word `id` in the last `RETURN` clause | return `… AS id`; the engine checks every row's `id` when the rule runs |
| a named path inside `EXISTS { … }` (`EXISTS { MATCH p = (a)-[:R*1..3]->(b) WHERE ALL(r IN rels(p) WHERE …) }`) silently matches nothing in LadybugDB 0.21.2, so the subquery is always false; the loader refuses it | filter the relationships in the pattern: `EXISTS { MATCH (a)-[:R*1..3 (r, n \| WHERE …)]->(b) }` |
| a subquery in a `WITH` or `RETURN` column can fail with `Cannot evaluate expression with type PROPERTY` when the same `WITH` drops a node it reads, or when one `CASE` holds many subqueries | compute each condition as a column first, and keep the nodes they read in that `WITH` |
| a query that compiles can still fail at run time, for example by returning an id that is no node | the rule is reported in `errors` and the CLI exits 3 |

`=~` regular-expression matching and `EXISTS { MATCH … }` subqueries without named paths work (the pack's `lib/sources.esq`
`privilegedEventGate` uses `NOT EXISTS { … }`).

## Shared `lib/` modules

Definitions that two rules share belong in `lib/`. A library module has no default export.

The modules of `espyal-queries` 0.7.0 are useful as patterns. A pack cannot import files from another pack, so copy what
you need; the pack is MIT-licensed. These modules are not a stable API and can change between pack versions.

| Module | Role | Main exports |
| --- | --- | --- |
| `lib/cypher.esq` | Cypher text helpers | `str`, `strs` (string and list literals), `node(v, type)`, `prop(v, k, val)` (the `props CONTAINS` test), `onPath`, `pathEdge` (matching `$path` and the edges between its nodes) |
| `lib/sources.esq` | untrusted inputs | `UP` / `UU` (events by trust class), `FIELDS` (attacker-controlled event fields and the events that supply them), `WHOLE` (objects containing them), `REF_NAMES`, `SINGLE_LINE`, the selectors `untrustedEventFields`, `untrustedEventObjects`, `headRefEnvironment`, `pullRequestCommandOutput`, `untrustedInputs`, `lowTrustInputs`, and the gates `eventGate`, `privilegedEventGate`, `unprivilegedOnlyGate` |
| `lib/sinks.esq` | code and data sinks | `runScriptText`, `githubScriptText`, `shellEval`, `sourcedFile`, `javascriptCode`, `envFile`, `outputFile`, `stdoutLog`, `commandArgument`, `agentInputs`, `codeSinks`, `outputFed`, `INJECTION_UNKNOWNS` |
| `lib/barriers.esq` | traversal cuts with their reasons | `textBarriers` (predicates, sizes, JavaScript number conversion), `envFileBarriers`, `stopCommands`, `dashDash`, `literalPrefix`, and the record barriers |
| `lib/exclusions.esq` | findings dropped by rule semantics | `xEventGate`, `xUnprivilegedOnly`, `xOutputHop` / `xNoOutputHop`, `xBenignMember`, `xRefNameLine`, `xMidLine`, `xNotCodeArgument`, `xNotArgumentForm`, `xNoPrivilege` |
| `lib/interceptors.esq` | annotations | `iGuard`, `iGate`, `guards` (rows of kind `guard`, which lower confidence), `iQuoting`, `iTransform`, `iOutputsUsed` (explanations only) |
| `lib/contexts.esq` | execution context facts | `PRIVILEGED`, `UNTRUSTED_EXECUTION` (the rules whose findings mean a job runs untrusted code, for `after:`), `triggeredBy`, `untrustedIn`, `flaggedIn`, `privilegedJob`, `onlyUnprivileged`, `effectivePermission`, `grantsWrite`, `unknownDefault`, `approvalGates` |
| `lib/checkout.esq` | untrusted checkouts and what runs them | `SEL` / `untrustedSelectors` (refs that select pull request code), `executedCheckouts`, `gatedExecutedCheckouts`, `unexecutedCheckouts`, `checkoutGuard` |
| `lib/resources.esq` | artifacts and caches | `uploadedOrCached`, `UNTRUSTED_DOWNLOAD` (cross-run links, and same-run links whose producer job runs untrusted code), `untrustedArtifactFiles`, `untrustedArtifactExecs` |
| `lib/secrets.esq` | secrets and tokens | `isSecret`, `isGithubToken`, `credentialSources`, `persistedTokens` |
| `lib/policy.esq` | structural policy helpers | `keyValue`, `unpinnedUse`, `secretEnv`, `usesSecret`, `hasWrite`, `unneededTrigger`, `calledOnly`, `inTransitiveFile` |
| `lib/catalogs.esq` | fixed catalogs with their citations | `FULL_SHA`, `FIRSTPARTY`, `HOSTED_LABEL`, actor and association fields, program catalogs (`WSEXEC`, `FETCH`, `ENVDUMP`, `OPTPROG`, …), `AGENT`, the advisory snapshot (`ADVISORY_SNAPSHOT`, `ADVISORIES`) |
| `lib/javascript.esq` | JavaScript sources, sinks and cuts | `apiResponses`, `apiBenignFields`, `javascriptCuts`, `javascriptLog`, `javascriptArgv`, `javascriptModuleLoad`, `jsAllowlist` |

Each export has a doc comment in its module.
