# Data-flow semantics

The graph records how values move: from platform values, inputs, secrets, variables and literals, through expressions,
declarations and invocations, to the places that consume them (commands, process environments, conditions, external
actions, configuration fields). Three relationships carry this: `READS`, `WRITES` and `FLOWS_TO`. The graph makes no
security judgement: sources, sinks and barriers belong to [query packs](../queries/data-flow-queries.md).

Every flow edge names the relationship it was derived from in `FLOWS_TO.props.via`.

## Relationships

| Relationship | Source → destination | Meaning |
| --- | --- | --- |
| `READS` | `Expression` → the declaration a reference in it resolves to | access: evaluating this expression consumes that value (`props.access` = the reference AST node) |
| `WRITES` | `Expression` → the declaration, condition or command its result is stored in; `Script` → an opaque command output | access: this operation produces or modifies that value |
| `FLOWS_TO` | value → value | the value of the source may become (part of) the value of the destination |

`REFERS_TO` stays a resolution relationship (what a name denotes, with its class), and `BINDS_INPUT`/`BINDS_OUTPUT`
stay invocation bindings (which argument meets which parameter at which site). `FLOWS_TO` is derived from them and
says something different: that a value moves. Some resolutions move no value (`invalid`, `unresolved`, runtime `env`,
a whole `steps`/`needs`/`env` object), and some flows have no resolution behind them (operand → operation inside an
expression). Full entries: [Relationships](../reference/relationships.md#data-flow).

### Certainty

Every `FLOWS_TO` has `props.certainty`:

| Value | Meaning | Where |
| --- | --- | --- |
| `definite` | whenever the destination is evaluated in that context, it derives from the source | direct references, transforms, interpolation, bindings at their site |
| `conditional` | it does when an element that produces the source runs; that element has an `if:` | outputs of a step or job with a condition, read elsewhere |
| `possible` | it may: the source is one of several alternatives, or one of several candidate declarations | `\|\|`/`&&` operands, `case()` values, matrix values, `multiple` and prefix-only (`dynamic`) resolutions, a top-level input's default |

A path's certainty is its weakest edge's. A flow that depends on the invocation context carries `call` and `site`
(`definite` at that site); the traversal reports it as context-dependent. Certainty is never about security: a
`definite` flow through `format()` is still a transformation.

### Kinds

`props.kind` says how the source relates to the destination's value ([Expression transfer models](../semantics/expression-transfer.md)):
`value`, `member`, `select`, `transform`, `interpolate`, `predicate`, `selector`, `unknown`. Every `FLOWS_TO` also has
`props.via` (the relationship it was derived from: `REFERS_TO`, `SON`, `CONTAINS`, `HAS_EXPRESSION`, `BINDS_INPUT`,
`BINDS_OUTPUT`, `HAS_DEFAULT`, `SCOPES`, `implicit`) and, where relevant, `call`/`site`, `channel`
(`command-text`, `environment`), `crosses` (`step`, `job`, `action`, `workflow`), `function`/`arg`, `member`,
`default`, `inherited`, `implicit`, `callerUnknown`.

## Value representations

An `EnvVar`, `Input`, `Output`, `Argument`, `DefaultValue`, `CallOutput` or `MatrixVariable` node is both the identity
of a declaration (what `REFERS_TO` and `DECLARES` point at) and its value (what `FLOWS_TO` goes into and out of). A
shared definition's `Input` has one node but a value per invocation: the traversal's call string says which
([Context-sensitive traversal](traversal.md)). Expression AST nodes are the values of sub-expressions; the `Expression`
node is the value of one `${{ }}`.

Three node types carry values that have no declaration of their own:

| Type | Layer | Represents |
| --- | --- | --- |
| `EnvironmentEntry` | semantic | one variable in the process environment of one command |
| `CallOutput {provider: command, opaque}` | semantic | an output of a `run:` step, which only its command can write (`GITHUB_OUTPUT`); created only when an expression references it |
| `ImplicitInput {context}` | semantic | a value a definition receives from its caller without a declared input: a composite action's caller `env.X` and `matrix.x`; a reusable workflow's inherited, undeclared `secrets.X` |

All three are `DERIVED_FROM` an AST node in their own file (the `run:` scalar, the definition's document), so every
value is traceable to source. Values without source are the synthetic identities (`ContextProperty`, `Context` of the
platform contexts, `Secret`, `Variable`) and `ExternalReference` identities; no value of any kind is invented, and a
`Secret` is the identity of a secret, never its content.

## Multi-file flow

A dispatch input can reach a command in another workflow through nested composite actions and a reusable workflow:

```text
 main.yml                                  wrap/action.yml                    leaf/action.yml
 ────────                                  ───────────────                    ───────────────
 Input(version) ─REFERS_TO─> inputs.version
   └> format('v{0}', ·) ─> Expression ─> EnvVar(RELEASE)
 env.RELEASE ─> Argument(text)@a ──enter a──> Input(text)
                                           inputs.text ─> Argument(text)@inner ──enter inner──> Input(text)
                                                                                inputs.text ─> Output(message)
                                           CallOutput(message)@inner <──exit inner──┘
                                           steps.inner.outputs.message ─> Output(message)
 CallOutput(message)@a <──exit a──┘
 steps.a.outputs.message ─> Output(rel) of job build           [conditional: build has `if:`]
 needs.build.outputs.rel ─> Argument(level)@deploy ──enter deploy──┐
                                                                  ▼  callee.yml
                                           Input(level) ─> inputs.level ─> Argument(text)@s ──enter s──> leaf Input(text) ...
                                           ... ──exit s──> CallOutput(message)@s ─> Output(out) of job work
                                           jobs.work.outputs.out ─> Output(result) (workflow_call)
 CallOutput(result)@deploy <──exit deploy──┘
 needs.deploy.outputs.result ─> Expression ─> Script (job after)   [command-text: the flow ends at an opaque command]
```

The returns pair with the calls: `exit inner` only after `enter inner`, and `exit a` only back to `a`. The same `wrap`
called at step `b` with a constant never returns `version`, and `callee.yml` called from `second.yml` never
returns it to `second.yml`. `espyal graph flow <db> --from <Input(version)> --to <Script>` prints this path
with each node's invocation context ([CLI](../reference/cli.md#espyal-graph-flow-db---from-ids---to-ids-options)).

## JavaScript

JavaScript uses the same three relationships, certainty values, kinds and traversal
([JavaScript data flow](../semantics/javascript-dataflow.md)):

| Aspect | JavaScript |
| --- | --- |
| access | `READS` / `WRITES` from the operation AST node (the reference's parent; the declarator, assignment, …) to the `Variable`, `Global` or `UnresolvedReference`, `access` = the `Identifier` |
| value nodes | Babel AST nodes are the values of sub-expressions; `Variable` nodes are hubs for captured and module variables; `Parameter`, `Export`, process nodes (`ProcessArgument`, `EnvironmentEntry`, `StandardStream`), `FileRead` / `FileWrite`, boundaries (`OpaqueCall`, `ChildProcess`) |
| kinds | the kinds above plus **`store`** (the source becomes a part of the result: object property, array element, spread, a named CommonJS export into `module.exports`, a yielded value into the iterator) |
| certainty | `definite` and `possible` (no `conditional` inside JavaScript) |
| invocations | `call: enter \| exit` with the call AST node as `site` for function calls, the `ShellCommand` or `Step` for process runs; `sites` for chains |
| across languages | YAML input → `Input` → `INPUT_X` entry (`INPUT`); a step's `env:` → process entries (`SCOPES`); shell words → `ProcessArgument` (`ARGUMENT`); exported variables → entries (`INHERITS`); stdout back (`STDOUT`); runner records and files (`RECORD`, `STATE`, `FILE`) |
| boundaries | an unknown call's arguments end at an `OpaqueCall`, its result has no inflow; child processes, `os`, `process.cwd()` are origins with their own end kinds |

## Action summaries

[Action summaries](../reference/external-actions.md) add flow with the same relationships, kinds, certainty and traversal; every
summary edge also carries `source: "summary"`, `model` and `rule`:

| Aspect | Summary flow |
| --- | --- |
| external action | input identity → output identity, `via: summary`, the transfer's kind (`transform` for checkout `ref`, download `download-path`, restore `cache-primary-key`), `possible` under a major tag of a once-verified model; definition level, invocations kept apart by the sited bindings |
| embedded JavaScript | `Expression` → `Interpolation` (`via: INTERPOLATES`, `channel: source-text`, entering at the step) → the literal or name it lands in (`SPLICES`); wrapper APIs → parameters (`WRAPPER`); top-level returns → the result record (`RESULT`); the rest is the JavaScript flow ([github-script](../frontends/github-script.md)) |
| resources | files → artifact / cache version and back to files (`FILE`, `channel: artifact` / `cache`, with `match` evidence); checkout version → the initial file versions under its destination (`channel: checkout`); `token` → `.git/config` (`channel: git-config`) ([artifacts and caches](../semantics/artifacts-and-caches.md), [checkout](../semantics/checkout.md)) |
| not inferred | no flow through an action without a summary, or at an unsupported version; no content for an artifact or cache entry no analysed step produces (explicit `artifact-external` / `cache-unknown` origins) |
