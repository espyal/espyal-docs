# Context-sensitive traversal

`FlowGraph.trace` is the data-flow search behind `espyal graph flow`, the [Node.js API](../api/graph.md) and every flow
rule. It keeps invocations apart: a value that enters a shared action from one step never returns to another.

## Why not Cypher

A `FLOWS_TO*` pattern in Cypher is context-insensitive: a value that enters a definition from one call site may leave it
at another. Matching each return with its call cannot be expressed as a path pattern, so use a flow rule or `trace` for
questions about where a value goes, and Cypher for questions about structure.

## Model

- **Stored graph:** one copy of every definition; crossing edges carry `call: enter | exit` and `site` (the invoking
  `Step` or `Job`). Nothing is duplicated per call ([Invocations](../semantics/invocations.md)).
- **State:** `(node, call string)`, the call string being the sites entered so far, outermost first. The visited
  set is keyed on both.
- **Forward step over an edge:**
  - no `call`: same call string;
  - `enter` at site `S`: push `S`;
  - `exit` at site `S`: if the call string is empty, continue with it empty and mark the edge `unknownCaller` (the
    value was reached inside the definition, so any caller may receive it). If its last site is `S`, pop. Otherwise
    the edge belongs to another invocation and is not taken.
  - `callerUnknown` (a callee input's default with no site): taken only with an empty call string, marked
    `unknownCaller`. A default reaches its input for a caller outside the repository, or a definition with no local
    caller; in a known invocation only that site's default edge counts, so a default never leaks to a site that passes
    the input.
- **Backward:** the same with roles swapped (an `exit` edge traversed backwards enters the callee; an `enter` edge
  returns to the caller and must match).
- **Precision guarantee:** a reported path never returns a value into an invocation other than the one it entered
  from, at any nesting depth. This is call-string matching on the whole string, not immediate-site matching, so `A·C` and
  `B·C` stay apart. Paths that start inside a definition (empty or partial call string) may return to any caller and
  say so (`unknownCaller`).
- **Termination:** finite: states are bounded by nodes × call strings of length ≤ `maxCallDepth`; in addition:
  - entering a site already on the call string is refused (recursion) and reported;
  - a path longer than `maxDepth` hops is cut and reported;
  - entering past `maxCallDepth` (default 8) is refused and reported.
  
  Every refusal appears in `incomplete` and as the end (`kind: bound`) of the path that stopped there.
- **Search:** breadth-first with sorted adjacency, so the first path found to a node is a shortest one and the result
  is deterministic. One path per end node (no enumeration of equivalent paths); `maxPaths` (default 200) caps the
  output and sets `truncated`.

## Queries

| Options | Direction | Paths returned |
| --- | --- | --- |
| `from` | forward | one per node where the value stops (no outgoing flow in its context), with the reason (`end`) |
| `to` | backward | one per origin: a node with no incoming flow, or an `Input` reached with an empty call string, which is an origin even when defaults or known callers also flow in (a dispatcher or a caller outside the repository may supply it) |
| `from` + `to` | forward | one per `to` node reached |
| `context` | either | start inside these invocations (outermost first): "this input, as invoked at step `a`, then `inner`" |

Each path has `nodes` (in value order, each with `file`, `line`, `col`, its `context` and, for a reference, its
`resolution`), `edges` (every `FLOWS_TO` property, plus `unknownCaller`), `hops`, `certainty` (the weakest edge),
`contextDependent` (crosses an invocation) and `end`.

## Ends

Every path end is classified ([Unknown and incomplete flow](../semantics/flow-boundaries.md)):

| Direction | `end.kind` |
| --- | --- |
| backward (origins) | `constant`, `platform`, `external`, `caller`, `opaque-command`, `action-program`, `runtime`, `dynamic`, `unresolved`, `invalid`, `status`, `aggregate`, `unmodelled`, `bound`; `command-output`, `file-content`, `stdin`, `unbound`, `unknown-variable`; `unknown-call`, `no-return`, `new-object`, `global`, `working-directory`, `child-process`, `no-arguments`, `undefined`, `this`, `unbound-export`, `unresolved-import`, `exception`, `generator-input`, `function`, `declared-output`, `possible-writer`; `action-output`, `action-default`, `checkout`, `not-snapshot`, `artifact-external`, `cache-unknown`, `unmodelled-api` |
| forward (where values stop) | `command-text`, `process-environment`, `condition`, `external-input`, `action-program`, `action-environment`, `unresolved-callee`, `field`, `unused`, `context`, `bound`; `external-command`, `unsupported-language`, `eval`, `dynamic-command`, `builtin`, `file-write`, `runner-file`, `log`, `discarded`, `unread-variable`, `unread-argument`, `uncalled`, `unresolved-script`, `unsupported-dialect`, `unparsed-script`, `ineffective-env`, `unmodelled`; `unknown-call`, `file-path`, `child-process`, `unimported-export`, `unread-parameter`, `unread-definition`, `unanalysed-reader`, `unanalysed-preload`; `action-input`, `source-text` |

The absence of a path is not a proof that no value moves: the ends say where the modelled flow stops and why.

## Across languages

Workflow, shell and JavaScript nodes share one graph and one search. A `site` may be a `ShellCommand` (a shell function call, `source`, or execution of a repository script) as well as a
`Step` or `Job`, so a call string such as `[Step(a), ShellCommand(./scripts/x.sh), ShellCommand(./y.sh)]` records a
composite-action invocation, then a script run from it, then a nested script; returns (`stdout` back to the caller,
`CallOutput` after `source`, function returns) match exactly as YAML returns do. A path edge across a resolved
`CALLS_SCRIPT` carries `workspace: "assumed-checkout"`.

## Runner state

`FLOWS_TO` through `ResourceVersion` nodes (`via: RECORD`, `STATE`, `FILE`) is followed like any other flow, with
call/site matching for composite actions and shell files. An edge that crosses several invocations at once (a record
written by a shell file run from a composite action step) carries `sites` (outermost first, ending with `site`); the
traversal pushes or pops the whole chain, and a partial suffix match counts as an unknown caller. Composite writes
that outlive their invocation are re-exported as job-level versions (`exported: true`) on the `exit` edge, so later
steps and later invocations read them like any job version. One shortest path per end node is kept: when several
versions of a resource reach one end, the paths are merged at that end and only the shortest is listed; the other
versions are not lost from the graph (inspect them with `espyal graph resources`, or trace backward from each
version). Ends: `runner-state`, `file-state`, `initial-file`, `dropped-record`, `unknown-record`, `job-summary`,
`path-entry`, `unreferenced-output`, `artifact`, `cache`.

## JavaScript

Three further rules apply to JavaScript ([context sensitivity](../semantics/javascript-context.md)):

- **JavaScript frames.** A `site` may be a JavaScript call AST node (a function invocation), as well as a `Step`,
  `Job` or `ShellCommand`; a node process's sites are the `ShellCommand` running it or the `Step` calling the action.
  A call string such as `[Step(build), ShellCommand(node scripts/x.js), CallExpression(helper(v))]` records a step, a
  process started by a command, and a function call inside it.
- **Hubs.** An edge with `hub: true` into a module-level `Variable` (one per process) drops the JavaScript frames from
  the top of the call string on arrival; the frames of the process's own invocation stay. Values stored by one function
  and read by another connect, and still return only to the invocation of the process they came from.
- **Leaving a process.** An invocation edge whose sites are a step or a command (not JavaScript call nodes), such as a
  runner record written inside a JavaScript function or a program's stdout returning to its shell command, first drops
  the JavaScript frames above it: the process ends there, with whatever JavaScript calls were active. Backward, the
  same applies on entering.
- **Lost JavaScript callers.** A JavaScript return (an `exit` whose sites are all JavaScript call nodes) with no
  JavaScript frame on top of the call string is taken with an unknown caller (`unknownCaller`), as with an empty call
  string, instead of being refused against a step or command frame.

Backward, two JavaScript nodes are origins even though values flow in: a `FileRead` whose inflows are all `selector`
(its path: the content is the file's), and the environment `EnvironmentEntry @` read by computed name (action
inputs are bound into it, but it holds every other variable too). The trace reports them as ends and continues
through the selectors and inputs. See [JavaScript ends](../semantics/flow-boundaries.md#javascript).

## Action summaries

Summaries add edges and ends ([external actions](../reference/external-actions.md)):

- **Through modelled boundaries.** An external input reaches an output only along a summary's transfer (`FLOWS_TO
  {via: summary}` between the shared identities); the sited `BINDS_INPUT` / `BINDS_OUTPUT` edges keep two invocations
  of the action apart, as for local actions. Files → artifact → files and files → cache → files are ordinary `FILE`
  flows through resource versions, across jobs and workflows, with the `match` evidence on the edges.
- **Embedded scripts.** A github-script script is entered at its step (`call: enter, site: step`) by its `${{ }}`
  sites, its environment and `INPUT_` entries, and left by its records, so steps sharing one script scalar and
  composite invocations stay apart.
- **Origins with inflow.** Backward, three summary nodes are origins even though values flow in, and the trace also
  follows the inflows: an external output a summary fills from an input only possibly (checkout `ref`: the platform's
  alternative), a github-script `result` that may be the no-return constant, and (forward) a `${{ }}` site, whose text
  is also an end of its own (`source-text`).
- **Explanations.** Summarised members end with the model's description and rule ids; checkout, artifact and cache
  versions with their revision, match or origin ([flow boundaries](../semantics/flow-boundaries.md#action-summaries)).
- **`possible-writer`** ends come from the [effect model](../semantics/effects.md).
