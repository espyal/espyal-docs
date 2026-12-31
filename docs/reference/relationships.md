# Relationships

Every relationship is a `Node → Node` table with `key`, `idx` and `props` columns
([Graph schema](graph-schema.md#relationship-columns)). `props` (JSON) is null except where an entry lists it
(expression `REFERS_TO`, `BINDS_INPUT`, `BINDS_OUTPUT`, cyclic `CALLS_*`, `READS`, `WRITES`, `FLOWS_TO`). Each entry uses the same fields: source,
destination, direction, semantics, generation conditions, properties, classification, known limitations, example.

Structural relationships describe the parsed syntax; semantic relationships describe what a GitHub Actions file
declares, not what a runner does.

Examples use `Type(name)` for nodes; `[k=…, i=…]` shows `key` and `idx`.

---

## Structural

### CONTAINS

| Field | |
| --- | --- |
| Source | `Repository`; `File`; `Expression` |
| Destination | `File` (from `Repository`); `Document`, `Diagnostic` (from `File`); the expression AST root (from `Expression`) |
| Direction | container → contained |
| Semantics | Ownership: a repository contains its YAML files, a file its documents and diagnostics, an `Expression` the root of its parsed AST |
| Generated when | Always: one per ingested file, per parsed document, per diagnostic; one per successfully parsed expression |
| Properties | `idx`: file position in sorted path order; document index in the file; YAML diagnostic ordinal (null for GitHub Actions diagnostics) |
| Classification | structural |
| Limitations | No directory nodes; a file with no documents (empty or comment-only) has no `Document` children. Semantic nodes are not reached by `CONTAINS`: use `file` or `DERIVED_FROM` |
| Example | `Repository(repo) -[CONTAINS i=0]-> File(.github/workflows/ci.yml) -[CONTAINS i=0]-> Document` |

### SON

| Field | |
| --- | --- |
| Source | `Document`, `YAMLMap`, `YAMLSeq`, `Pair`; `Scalar` (embedded expression); expression AST nodes |
| Destination | `YAMLMap`, `YAMLSeq`, `Pair`, `Scalar`, `Alias`; expression AST nodes |
| Direction | AST parent → child |
| Semantics | The native AST tree, in source order. A YAML `Scalar` that contains expressions continues into each expression's AST, so the AST of a file is one tree across both languages |
| Generated when | For every child node in the parser's tree; for every parsed expression (`Scalar` → its root); for every child in the expression parser's tree |
| Properties | YAML: `key` is the parent's field: `contents` (Document → root), `items` (map → pair, sequence → item), `key` / `value` (pair → key / value node); `idx`: position in `items`, `-1` for the other fields. Scalar → expression root: `key: expression`, `idx`: the expression's position in the scalar. Expression AST: `key` is the parser class's field (`expr`, `index`, `left`, `right`, `args`, `group`), `idx` the argument position, `-1` otherwise |
| Classification | structural |
| Limitations | An alias is a leaf: the anchored subtree is not repeated under it (follow `REFERS_TO`). Comments, directives and anchor/tag tokens are not nodes. A pair with no key or value node (`? a` with no value) has no edge for it |
| Example | `YAMLMap -[SON k=items i=0]-> Pair(on) -[SON k=value i=-1]-> Scalar("push")`; `Scalar("echo ${{ github.ref }}") -[SON k=expression i=0]-> IndexAccess -[SON k=expr i=-1]-> ContextAccess(github)` |

### HAS_KEY

| Field | |
| --- | --- |
| Source | `Pair` |
| Destination | `Scalar`, `YAMLMap`, `YAMLSeq`, `Alias` |
| Direction | pair → its key |
| Semantics | Names a pair's key directly, so queries need not filter `SON` on `key = 'key'` |
| Generated when | The pair has a key node (always, except explicit-key edge cases) |
| Properties | none |
| Classification | structural (YAML-specific view of `SON`) |
| Limitations | Duplicates `SON {key: 'key'}` by design; complex (non-scalar) keys are kept but `Pair.name` is null for them |
| Example | `Pair(runs-on) -[HAS_KEY]-> Scalar("runs-on")` |

### HAS_VALUE

| Field | |
| --- | --- |
| Source | `Pair` |
| Destination | `Scalar`, `YAMLMap`, `YAMLSeq`, `Alias` |
| Direction | pair → its value |
| Semantics | A pair's value. An empty value (`key:`) is a null `Scalar` with a zero-width range, not a missing edge |
| Generated when | The pair has a value node |
| Properties | none |
| Classification | structural |
| Limitations | When the value is an alias the edge points at the `Alias`; dereference with `REFERS_TO` |
| Example | `Pair(runs-on) -[HAS_VALUE]-> Scalar("ubuntu-latest")` |

### REFERS_TO

| Field | |
| --- | --- |
| Source | `Alias`; an expression reference node (the outermost `IndexAccess` of a context access chain, or a bare `ContextAccess`) |
| Destination | alias: the anchored `Scalar`, `YAMLMap` or `YAMLSeq`, or a `yaml` `UnresolvedReference`. Expression: a declaration (`EnvVar`, `Input`, `Output`, `MatrixVariable`, `Step`, `Job`, `CallOutput`), a synthetic node (`Context`, `ContextProperty`, `Secret`, `Variable`) or a `github-actions` `UnresolvedReference` |
| Direction | use → definition |
| Semantics | YAML alias resolution: `*name` denotes the most recent node anchored `&name` before it in the same document. Expression references: what the context access denotes in its evaluation scope under GitHub's availability rules ([Resolution](../semantics/resolution.md)) |
| Generated when | For every alias. If no anchor precedes it: an edge to an `UnresolvedReference {kind: alias}` and an `UNRESOLVED_ALIAS` diagnostic. For every expression reference: at least one edge, always, whatever the outcome |
| Properties | alias: none. Expression: `key` = rendered path; `idx` = candidate position; `props` = `{resolution, context, member?, unresolved?, reason?}` with `resolution` one of `exact`, `multiple`, `dynamic`, `external`, `runtime`, `unresolved`, `invalid` |
| Classification | alias: structural (name resolution within one document). Expression: semantic (reference resolution) |
| Limitations | Merge keys (`<<: *base`) are not applied: `<<` stays an ordinary pair whose value is an alias. Aliases never cross documents or files. Expression references inside a shared definition are context-insensitive (caller-dependent values are `dynamic`); `GITHUB_ENV` / `GITHUB_OUTPUT` writes are not modelled (`runtime`). Intermediate prefixes of a chain (`steps.build` inside `steps.build.outputs.x`) have no edge of their own |
| Example | `Alias(steps) -[REFERS_TO]-> YAMLSeq` (the `&steps` sequence); `IndexAccess -[REFERS_TO k=needs.build.outputs.v {resolution: exact, context: needs}]-> Output(v)` |

---

## Provenance

### DERIVED_FROM

| Field | |
| --- | --- |
| Source | every `semantic` node; GitHub Actions `UnresolvedReference` |
| Destination | `Document`, `Pair`, `Scalar`, `YAMLMap`; an expression AST node (for an expression `UnresolvedReference`) |
| Direction | meaning → syntax it was read from |
| Semantics | Connects each semantic node to its underlying source representation (spec requirement: "every semantic node must retain a connection"). The semantic node also copies the AST node's location |
| Generated when | Exactly once per semantic node |
| Properties | none |
| Classification | semantic (provenance) |
| Limitations | Through an alias, several semantic nodes derive from one AST node (the anchor's), so they share its location, not the alias site's. `synthetic` and external `ExternalReference` nodes have no source and no `DERIVED_FROM`. `EnvironmentEntry` and command `CallOutput` derive from the `run:` scalar, `ImplicitInput` from its definition's `Document` |
| Example | `Job(build) -[DERIVED_FROM]-> Pair(build)`; `Script -[DERIVED_FROM]-> Scalar("make")` |

---

## GitHub Actions

### HAS_TRIGGER

| Field | |
| --- | --- |
| Source | `Workflow` |
| Destination | `Trigger` |
| Direction | workflow → event |
| Semantics | The workflow declares it runs on this event |
| Generated when | Per event in `on:` as a scalar (`on: push`), a sequence (`on: [push, pull_request]`) or mapping keys |
| Properties | `idx`: order in `on:` |
| Classification | semantic |
| Limitations | Event filters (`branches`, `types`, `paths`) stay in the AST under the trigger's pair; `schedule` cron entries are not separate nodes; event names are not validated |
| Example | `Workflow(CI) -[HAS_TRIGGER i=1]-> Trigger(pull_request_target)` |

### LIVE_TRIGGER

`Workflow` → each `Trigger` that no known [setting](../guides/repository-settings.md) of the repository blocks. Without settings
it equals `HAS_TRIGGER`. `idx`: as in `HAS_TRIGGER`.

### USES_ENVIRONMENT

`Job` → the `DeploymentEnvironment` that its `environment:` names. No properties. Whether it needs an approval is the
value of the environment, `unknown` without settings.

### HAS_JOB

| Field | |
| --- | --- |
| Source | `Workflow` |
| Destination | `Job` |
| Direction | workflow → member job |
| Semantics | Workflow membership |
| Generated when | Per entry of `jobs:` |
| Properties | `idx`: source order |
| Classification | semantic |
| Limitations | `strategy.matrix` is not expanded: one `Job` per job id |
| Example | `Workflow(CI) -[HAS_JOB i=0]-> Job(build)` |

### HAS_STEP

| Field | |
| --- | --- |
| Source | `Job`; `Action` (composite) |
| Destination | `Step` |
| Direction | owner → step |
| Semantics | Step membership of a job, or of a composite action's `runs.steps` |
| Generated when | Per item of `steps:` (through aliases) |
| Properties | `idx`: position |
| Classification | semantic |
| Limitations | Composite steps belong to the `Action` definition, shared by all callers |
| Example | `Job(build) -[HAS_STEP i=0]-> Step` |

### DEPENDS_ON

| Field | |
| --- | --- |
| Source | `Job` |
| Destination | `Job`; `UnresolvedReference {kind: job}` |
| Direction | dependent → dependency (the job that must finish first) |
| Semantics | Declared `needs:` |
| Generated when | Per name in `needs:` (string or list). A name with no job in the same workflow → `UnresolvedReference` |
| Properties | `key`: the needed job id; `idx`: position in `needs` |
| Classification | semantic |
| Limitations | Declared ordering only; `if: always()` and failure semantics are not modelled. No cycle detection |
| Example | `Job(call) -[DEPENDS_ON k=build i=0]-> Job(build)`; `Job(call) -[DEPENDS_ON k=nope i=2]-> UnresolvedReference(nope)` |

### PRECEDES

| Field | |
| --- | --- |
| Source | `Step` |
| Destination | `Step` |
| Direction | step → the immediately following step of the same owner |
| Semantics | Declared step order (a step runs after the previous one, unless skipped) |
| Generated when | Between consecutive steps of one job or composite action |
| Properties | none (position is `HAS_STEP.idx`) |
| Classification | semantic |
| Limitations | Immediate successor only; use `PRECEDES*` for transitive order. Says nothing about whether a step runs (`if:`, `continue-on-error`) |
| Example | `Step(checkout) -[PRECEDES]-> Step(Setup)` |

### DECLARES

| Field | |
| --- | --- |
| Source | `Workflow`, `Job`, `Step` (env); `Trigger` (`workflow_call`/`workflow_dispatch` inputs, secrets, outputs); `Job` (outputs, matrix variables); `Action` (inputs, outputs); invocation sites `Step`, `Job` (arguments, call outputs); `Context` (synthetic members); external `ExternalReference` (input and output identities). `Workflow`/`Action` (implicit inputs, `key` = `context.name`), `Script` (process-environment entries), a `run:` `Step` (its referenced command outputs) |
| Destination | `EnvVar`, `Input`, `Output`, `MatrixVariable`, `Argument`, `CallOutput`, `ContextProperty`, `Secret`, `Variable`, `ExternalReference {kind: input, output}`; `ImplicitInput`, `EnvironmentEntry`, `CallOutput {provider: command}` |
| Direction | declaring element → declaration |
| Semantics | A name is introduced at, and owned by, this element: a variable, input or output of a definition; an argument or output of one invocation; a member of a context |
| Generated when | Per entry of `env:`, `inputs:`, `secrets:` (as `Input {kind: secret}`), `outputs:` when the block is a mapping; per `strategy.matrix` key and new `include` key; per `with:` / reusable-workflow `secrets:` entry (and one for `secrets: inherit`); per callee output at a local site, and per referenced output at an external site; per synthetic node and external member identity, when first created |
| Properties | `key`: declared name; `idx`: position in the block (null for matrix variables, call outputs, synthetic and external members) |
| Classification | semantic (declaration ownership, context membership) |
| Limitations | `env:` given as an expression (not a mapping) declares nothing. Not modelled: step outputs and env written via `$GITHUB_OUTPUT`/`$GITHUB_ENV`, `container.env`, `services.*.env`, `defaults`. A duplicate key is a YAML error, so such a file gets no semantics at all (`SEMANTIC_SKIPPED`) |
| Example | `Trigger(workflow_call) -[DECLARES k=token i=0]-> Input(token)`; `Step(ver) -[DECLARES k=TITLE i=1]-> EnvVar(TITLE)`; `Step(g1) -[DECLARES k=name i=0]-> Argument(name)`; `Context(github) -[DECLARES k=github.actor]-> ContextProperty(github.actor)` |

### SCOPES

| Field | |
| --- | --- |
| Source | `EnvVar`; workflow-level `Permission` |
| Destination | `Job`, `Step` |
| Direction | declaration → element where it applies |
| Semantics | Applicable declaration scope. An `EnvVar` scopes every job and step where it is the effective declaration of its name, after GitHub's shadowing (step env > job env > workflow env). A workflow `Permission` scopes every job without its own `permissions:` |
| Generated when | Computed after all declarations of a workflow or composite action are known |
| Properties | none |
| Classification | semantic; an Espyal relationship |
| Limitations | A job's own permissions are linked by `HAS_PERMISSION` only (no `SCOPES` to itself). Env from composite-action callers is not scoped to the action's steps (it is passed per site through `ImplicitInput`). Default `GITHUB_TOKEN` permissions (no `permissions:` anywhere) are not represented |
| Example | `EnvVar(GLOBAL) -[SCOPES]-> Step(ver)`; `Permission(contents) -[SCOPES]-> Job(test)` |

### CALLS_ACTION

| Field | |
| --- | --- |
| Source | `Step` (the invocation site) |
| Destination | `Action` (local, resolved); `ExternalReference {kind: action \| docker}`; `UnresolvedReference {kind: action}` |
| Direction | invocation site → definition |
| Semantics | The step declares it runs this action |
| Generated when | The step has `uses:`. `./path` resolves to `path/action.yml` or `path/action.yaml` in the repository; `owner/repo[/path]@ref` and `docker://…` are external; an expression, an empty value, a path leaving the repository, a missing file or any other text is unresolved, with `reason` |
| Properties | `key`: the `uses:` text; `props: {cyclic: true}` when the call closes a cycle of local invocations |
| Classification | semantic |
| Limitations | External actions are not fetched. The site is the `Step` itself; definition nodes carry no per-call state: arguments and outputs are bound per site by `BINDS_INPUT` / `BINDS_OUTPUT` |
| Example | `Step(Setup) -[CALLS_ACTION k=./.github/actions/setup]-> Action(Setup)` |

### CALLS_WORKFLOW

| Field | |
| --- | --- |
| Source | `Job` with `uses:` (`Job.props.kind = reusable-workflow`) |
| Destination | `Workflow` (local, resolved); `ExternalReference {kind: workflow}`; `UnresolvedReference {kind: workflow}` |
| Direction | calling job → called workflow |
| Semantics | The job declares it runs a reusable workflow |
| Generated when | Job-level `uses:`. `./.github/workflows/x.yml` resolves to that file's `Workflow`; `owner/repo/path@ref` is external |
| Properties | `key`: the `uses:` text; `props: {cyclic: true}` when the call closes a cycle of local invocations |
| Classification | semantic |
| Limitations | A target without `workflow_call` still resolves (its arguments then bind to `UnresolvedReference`s). A reference to a workflow file skipped for YAML errors is unresolved ("no workflow at …") |
| Example | `Job(call) -[CALLS_WORKFLOW k=./.github/workflows/reusable.yml]-> Workflow(.github/workflows/reusable.yml)` |

### EXECUTES

| Field | |
| --- | --- |
| Source | `Step`; `Script` |
| Destination | `Script`; the script's bash `ShellProcess` |
| Direction | element → what it runs |
| Semantics | Command invocation: the step runs this inline script; the script runs as this shell process |
| Generated when | The step has a scalar `run:`; the script's effective shell is bash or POSIX sh and it parsed |
| Properties | none |
| Classification | semantic (execution context) |
| Limitations | Unsupported or ambiguous shells and unparsable scripts have no process (the `Script` stays `opaque: true`). The shell is the step's `shell:`, else `defaults.run.shell` |
| Example | `Step(ver) -[EXECUTES]-> Script {shell: null, support: bash}`; `Script -[EXECUTES]-> ShellProcess {kind: script}` |

### HAS_PERMISSION

| Field | |
| --- | --- |
| Source | `Workflow`, `Job` |
| Destination | `Permission` |
| Direction | element → permission it declares |
| Semantics | Declared `GITHUB_TOKEN` permissions |
| Generated when | `permissions:` is a scalar (`read-all` → `Permission(*)=read-all`), an empty mapping (`Permission(*)=none`) or a mapping (one per scope) |
| Properties | `idx`: position |
| Classification | semantic |
| Limitations | Levels are not validated; no effective-permission computation beyond `SCOPES` for inheritance |
| Example | `Workflow(CI) -[HAS_PERMISSION i=0]-> Permission(contents)=read` |

### HAS_CONDITION

| Field | |
| --- | --- |
| Source | `Job`, `Step` |
| Destination | `Condition` |
| Direction | guarded element → its condition |
| Semantics | The element declares an `if:` guard |
| Generated when | The job or step has `if:` |
| Properties | none |
| Classification | semantic; an Espyal addition (the spec asks to recognise conditions but names no relationship) |
| Limitations | Not evaluated; `value` is the text as written. Its parsed expression hangs off the `Condition` through `HAS_EXPRESSION` |
| Example | `Step(ver) -[HAS_CONDITION]-> Condition("github.event_name == 'push'")` |

---

## Expressions and invocation bindings

### HAS_EXPRESSION

| Field | |
| --- | --- |
| Source | the most specific semantic node at the expression's YAML path: `Condition`, `Script`, `EnvVar`, `Input`, `Output`, `Argument`, `DefaultValue`, `MatrixVariable`, else `Step`, `Job`, `Trigger`, `Workflow`, `Action` |
| Destination | `Expression` |
| Direction | evaluating element → expression |
| Semantics | The expression is part of this element's value and is evaluated in its scope (its job, step or definition), under the field's context availability |
| Generated when | For every expression found in a workflow or action document (explicit `${{ }}`, implicit `if:`), including invalid ones |
| Properties | `key`: the schema definition of the field (`step-env`, `string-steps-context`, `job-if`, …); `idx`: the expression's position in its scalar |
| Classification | semantic (expression containment); an Espyal addition |
| Limitations | Fields without a semantic node of their own (`runs-on`, `concurrency`, `name`, `container`, …) attach to the enclosing `Step`, `Job` or `Workflow`; the precise field is in the `key` and in `Expression.props.path` |
| Example | `Script -[HAS_EXPRESSION k=string-steps-context i=0]-> Expression("github.event.issue.title")`; `Condition -[HAS_EXPRESSION k=step-if i=0]-> Expression("github.ref == 'x'")` |

### HAS_DEFAULT

| Field | |
| --- | --- |
| Source | `Input` (workflow_dispatch, workflow_call or action input) |
| Destination | `DefaultValue` |
| Direction | declaration → its default |
| Semantics | The input declares a default used when an invocation does not pass it |
| Generated when | The input's mapping has `default:` |
| Properties | none |
| Classification | semantic (default-value association); an Espyal addition |
| Limitations | Implicit type defaults (`false`, `0`, `""` for workflow_call inputs without `default`) are not represented. Expressions in a default are resolved in the definition's scope; an action default's `github`/`matrix`/`job` are those of the caller |
| Example | `Input(greeting) -[HAS_DEFAULT]-> DefaultValue("Hello ${{ github.actor }}")` |

### BINDS_INPUT

| Field | |
| --- | --- |
| Source | `Argument` (a `with:` / `secrets:` entry, or `secrets: inherit`); `DefaultValue` |
| Destination | the callee's `Input` (local definition); `ExternalReference {kind: input}` (external definition); `UnresolvedReference {kind: input, secret}` (the callee declares no such input) |
| Direction | caller value → callee parameter |
| Semantics | At invocation site `props.site`, this value is what the callee's input receives |
| Generated when | Per argument of a site whose callee is local or external (not for missing or dynamic callees); per callee input with a default that the site does not pass (`default: true`); per declared `workflow_call` secret for `secrets: inherit` (`inherited: true`) |
| Properties | `key`: input name; `props`: `{site, default?, inherited?}`, `site` = id of the invoking `Step` or `Job` |
| Classification | semantic (argument-to-parameter binding, invocation-specific) |
| Limitations | Bindings are declared, not evaluated: a `with:` value's expressions are not substituted into the callee. Required inputs that are neither passed nor defaulted get no edge. Secrets passed by `inherit` but not declared by the callee are not enumerated (they are unknown) |
| Example | `Argument(name) -[BINDS_INPUT k=name {site: Step_…(g1)}]-> Input(name)`; `DefaultValue("fast") -[BINDS_INPUT k=mode {site: Job_…(call), default: true}]-> Input(mode)` |

### BINDS_OUTPUT

| Field | |
| --- | --- |
| Source | the callee's `Output` (action outputs, `workflow_call` outputs); `ExternalReference {kind: output}` |
| Destination | `CallOutput`, owned (`DECLARES`) by the invoking site |
| Direction | callee result → caller-visible value |
| Semantics | At invocation site `props.site`, the callee's output becomes this site's output, read by `steps.<id>.outputs.*` or `needs.<job>.outputs.*` |
| Generated when | Per declared output of a local callee, at every site; per output of an external callee that some expression references |
| Properties | `key`: output name; `props`: `{site}` |
| Classification | semantic (output binding, invocation-specific); the counterpart of `BINDS_INPUT` |
| Limitations | Outputs of external callees exist only when referenced; outputs of `run:` steps (written to `GITHUB_OUTPUT`) have no declaration and no binding (`runtime` references) |
| Example | `Output(message) -[BINDS_OUTPUT k=message {site: Step_…(g1)}]-> CallOutput(message)` |

---

## Data flow

Derivation, value representations, certainty and kinds: [Data-flow architecture](../architecture/data-flow.md).
Traversal: [Context-sensitive traversal](../architecture/traversal.md). Access runs from the operation to the binding,
flow from value to value.

### READS

| Field | |
| --- | --- |
| Source | `Expression` (the evaluation of one `${{ }}` or implicit `if:`); `ShellCommand` (or `ShellProcess` when no command encloses the access) |
| Destination | a value-bearing declaration: `EnvVar`, `Input`, `Output`, `CallOutput`, `MatrixVariable`, `ImplicitInput`, `Secret`, `Variable`, `ContextProperty`, a platform `Context` |
| Direction | operation → the value it consumes |
| Semantics | Evaluating the expression consumes this declaration's value, through the reference node `props.access` |
| Generated when | With every `FLOWS_TO` declaration → reference: per reference and per source its resolution gives a value from (none for `invalid`, `unresolved`, runtime `env`, aggregates, status members) |
| Properties | `key`: the reference's rendered path; `props`: `{access, resolution}`: the reference AST node's id and its resolution class |
| Provenance | the reference's `REFERS_TO` (same resolution), or, for `ImplicitInput`, the caller-dependent resolution (`dynamic` env/matrix in an action; `external` undeclared secret in a reusable workflow) |
| Limitations | Expression-level, not field-level: one edge per reference even if a scalar has several expressions (each has its own `Expression`). No READS for status (`outcome`, `result`) or whole objects |
| Example | `Expression("format('v{0}', inputs.version)") -[READS k=inputs.version {access: IndexAccess_…, resolution: exact}]-> Input(version)` |

### WRITES

| Field | |
| --- | --- |
| Source | `Expression`; `Script`; `ShellCommand` / `ShellProcess` → `ShellVariable` (`props.access` = the `Assign`, `commandLocal`, `unset`) |
| Destination | `Expression`: the holder its result is stored in (`EnvVar`, `Output`, `Argument`, `DefaultValue`, `MatrixVariable`, `Condition`, `Script`). `Script`: a `CallOutput {provider: command}` of its step |
| Direction | operation → the value it produces or modifies |
| Semantics | Expression: its evaluated result is (part of) this value. Script: the command is the only element that may write this output (through `GITHUB_OUTPUT`); whether it does is unknown |
| Generated when | Expression: with the `FLOWS_TO Expression → holder` (parsed, no error, not a key, in the holder's value position). Script: when an expression references an output of its `run:` step |
| Properties | Expression: `props: {kind, channel?}` (`kind` = `value`, `interpolate`, `select`; `channel: command-text` into a `Script`). Script: `key` = output name, `props: {certainty: possible, channel: GITHUB_OUTPUT}` |
| Provenance | `HAS_EXPRESSION` (holder → Expression) and the expression's YAML path; for `Script`, the step's `EXECUTES` and the referencing expression's resolution |
| Limitations | A literal-only value has no writing operation (its value is the source text, reachable by `DERIVED_FROM`/`HAS_VALUE`). `Script → CallOutput` is not a flow: no `FLOWS_TO` from a command into its output |
| Example | `Expression -[WRITES {kind: value}]-> EnvVar(RELEASE)`; `Script(r) -[WRITES k=value {certainty: possible, channel: GITHUB_OUTPUT}]-> CallOutput(value)` |

### FLOWS_TO

| Field | |
| --- | --- |
| Source | a value: a declaration (`EnvVar`, `Input`, `Output`, `CallOutput`, `Argument`, `DefaultValue`, `MatrixVariable`, `ImplicitInput`), a synthetic identity (`ContextProperty`, platform `Context`, `Secret`, `Variable`), an external output identity, an expression AST node, an `Expression` |
| Destination | a value: an expression AST node (an operation or a reference), an `Expression`, a holder (`EnvVar`, `Output`, `Argument`, `DefaultValue`, `MatrixVariable`, `Condition`, `Script`), a callee `Input`/`ImplicitInput`/external input identity, a site's `CallOutput`, an `EnvironmentEntry` |
| Direction | source value → value it may become (part of) |
| Semantics | The source's value may propagate into the destination's, as `props.kind` describes and with `props.certainty` (`definite`, `conditional`, `possible`). Edges with `call` are valid only in the invocation context of `site` |
| Generated when | (1) declaration → reference, per resolution ([Resolution](../semantics/resolution.md), [Unknown flow](../semantics/flow-boundaries.md#resolution-classes-in-the-flow-graph)); (2) operand → operation and root → `Expression`, per [transfer model](../semantics/expression-transfer.md); (3) `Expression` → holder; (4) one call edge per `BINDS_INPUT`/`BINDS_OUTPUT` (except `secrets: inherit`'s set argument and unresolved targets), per implicit-input binding and per inherited secret ([Interprocedural flow](../semantics/interprocedural-flow.md)); (5) input default → input without a site: `possible`; for callee inputs marked `callerUnknown` (taken only without a caller); (6) scoped `EnvVar`/`ImplicitInput` → each command's `EnvironmentEntry` ([Environment flow](../semantics/environment-flow.md)) |
| Properties | `key`: name for bindings and environment entries, else null; `props`: `kind`, `certainty`, `via`, and as relevant `call` (`enter`/`exit`), `site`, `crosses` (`step`, `job`, `action`, `workflow`), `channel` (`command-text`, `environment`), `function`/`arg`, `member`, `default`, `inherited`, `implicit` (`env`, `matrix`, `secrets`), `callerUnknown` |
| Provenance | `props.via`: `REFERS_TO`, `SON`, `CONTAINS`, `HAS_EXPRESSION`, `BINDS_INPUT`, `BINDS_OUTPUT`, `HAS_DEFAULT`, `SCOPES`, `implicit` (the caller scope at `site`); shell: `REACHES`, `ARGUMENT`, `STDOUT`, `STDIN`, `FILTER`, `REDIRECT`, `CONDITION`, `ENVIRONMENT`, `BINDS`, `RETURNS`, `INHERITS`, `RUNNER`, `INTERPOLATES`, `SPLICES` ([Shell data flow](../semantics/shell-dataflow.md#edges)); `RECORD`, `STATE`, `FILE`; JavaScript: [JavaScript data flow](../semantics/javascript-dataflow.md#edges) |
| Limitations | Never out of a `Script`, `Condition`, `Context` of env/inputs/steps/needs/jobs/matrix, or external input identity; out of a YAML `EnvironmentEntry` only into bash reads of its own command and into the `EnvironmentEntry` of a JavaScript process that command runs; never from AST adjacency or shared names alone. Not flow-sensitive beyond GitHub's own visibility rules. No flow through opaque commands, external actions, `GITHUB_ENV`/`GITHUB_OUTPUT`, files, artifacts or caches. Literal text around an expression is not a node |
| Example | `Input(version) -[FLOWS_TO {kind: value, certainty: definite, via: REFERS_TO}]-> IndexAccess`; `IndexAccess -[FLOWS_TO {kind: transform, via: SON, function: format, arg: 1}]-> FunctionCall(format)`; `Argument(text) -[FLOWS_TO k=text {kind: value, via: BINDS_INPUT, call: enter, site: Step_…(a), crosses: action}]-> Input(text)`; `EnvVar(VERSION) -[FLOWS_TO k=VERSION {via: SCOPES, channel: environment}]-> EnvironmentEntry(VERSION)` |

---

## Shell

Shell code uses: `SON` (bash AST children, and `Scalar -[SON {key:
script}]->` the bash root of an inline script), `CONTAINS` (repository `File` / `Script` → bash root; process →
child process and command; function → command), `DERIVED_FROM` (every shell semantic node and `Interpolation` → its
bash AST node), `DECLARES` (process / function / command → variables, parameters, streams, files, implicit inputs,
call outputs, environment entries), `READS` / `WRITES` (`ShellCommand` or `ShellProcess` → `ShellVariable`, `access` =
the bash AST node), `FLOWS_TO` (new `via` values in [Shell data flow](../semantics/shell-dataflow.md#edges)),
`EXECUTES` (extended above). One relationship is new:

### CALLS_SCRIPT

| Field | |
| --- | --- |
| Source | `ShellCommand` of kind `script`, `source` or `interpreter` with a file operand (not `bash -c`, not `python -c/-m`) |
| Destination | a repository `File` (language `bash` for `execute`/`source`; the interpreter's language, e.g. `python`, with no AST, for `interpreter`), or a per-site `UnresolvedReference {kind: script \| source \| interpreter, reason}` (language bash) |
| Direction | invoking command → the program file it runs |
| Semantics | The command runs (`execute`: a child process), sources (`source`: in the caller's process) or hands to an interpreter (`interpreter`) the repository file at the resolved path |
| Generated when | Per such command, after [resolution](../semantics/script-resolution.md#resolution) (static path, working directory, static `cd`, repository boundary, no symlinks); one edge per possible target, or one to an `UnresolvedReference` |
| Properties | `key`: the path text; `props`: `{mode: execute \| source \| interpreter, interpreter: "shebang" \| "bash" \| "sh" \| <program> \| null, language?, workspace: "assumed-checkout"}` (`workspace` only when resolved) |
| Provenance | the command's static argument words and `cwd`, the `Script`'s `workingDirectory`, the repository file list |
| Classification | semantic (invocation of a program file); the shell counterpart of `CALLS_ACTION` / `CALLS_WORKFLOW` |
| Limitations | Existence in the runner's workspace is assumed from the repository snapshot (`assumed-checkout`); dynamic paths, `PATH` lookups, absolute paths, function-internal relative calls and `$GITHUB_ACTION_PATH` in shell files stay unresolved; `source` does not search `PATH` |
| Example | `ShellCommand(./scripts/x.sh) -[CALLS_SCRIPT k=./scripts/x.sh {mode: execute, interpreter: shebang, workspace: assumed-checkout}]-> File(scripts/x.sh)`; `ShellCommand(python3) -[CALLS_SCRIPT {mode: interpreter, language: python}]-> File(tools/gen.py)`; `ShellCommand(source) -[CALLS_SCRIPT]-> UnresolvedReference {reason: dynamic path}` |

### RESOLVES_TO

| Field | |
| --- | --- |
| Source | `ShellCommand` of a tool with a [command model](../semantics/command-semantics.md) |
| Destination | a `BuildTarget` or `Hook`, or an `UnresolvedReference {kind: command, reason, config?}` |
| Direction | command → what the repository's configuration makes it run |
| Properties | `props`: `{order, dir?, resolution: definite \| conditional \| possible, reason?, model, isolated?, install?, cyclic?, workspace: "assumed-checkout"}` |
| Classification | semantic (invocation of configured code). The target `EXECUTES` a `ShellProcess` when its code is analysed |
| Limitations | Existence in the runner's workspace is assumed from the repository snapshot |
| Example | `ShellCommand(npm) -[RESOLVES_TO {order: 1, dir: ".", resolution: definite, model: npm}]-> BuildTarget(build)` |

### CONFIGURED_BY

`ShellCommand` → the configuration `File` that decides what the command runs. No properties.

Between `BuildTarget`s, `DEPENDS_ON` is a make prerequisite.

Flows across a resolved `RESOLVES_TO` are call edges as below, except into an image build (`isolated`).

### Flows into scripts

Flows across a resolved `CALLS_SCRIPT` are call edges with `site` = the command (arguments → `ShellParameter`,
exported variables → `EnvironmentEntry`, stdout back; for `source`: free reads → `ImplicitInput`, assignments →
`CallOutput`).

## Runner state

No new relationship type: the [runner state](../semantics/runner-lifecycle.md) reuses existing ones.

| Relationship | Use | Properties |
| --- | --- | --- |
| `DECLARES` | `RunnerResource → ResourceVersion` (ownership; `key` = name) | – |
| `PRECEDES` | `ResourceVersion → ResourceVersion`: the next version of the same resource (a state transition; never followed for values) | – |
| `WRITES` | the operation (bash `FileWrite`, an artifact/cache `Step`) → `ResourceVersion` or the step's `CallOutput` | `kind`, `channel` |
| `READS` | the reader (`ShellCommand`, `ShellProcess`, `Expression`, `FileRead`, a download/restore `Step`) → `ResourceVersion` | `access`, `channel`, `certainty`, `reason`, `site` |
| `FLOWS_TO` | written value → version (`via: RECORD`, channel = runner file; `via: FILE`), version → reader (`via: STATE`, channel `environment`; `via: FILE`), earlier version → appended version (`FILE`, `interpolate`); call/site props for composite actions and shell files | Vocabulary |

Generation conditions, provenance and limitations: [lifecycle](../semantics/runner-lifecycle.md),
[files](../semantics/runner-files.md). New `via` values: `RECORD`, `STATE`, `FILE`.

## JavaScript

JavaScript code uses the relationships below, including `CALLS` and `IMPORTS`. Semantics: [JavaScript semantic model](../semantics/javascript-semantics.md),
[data flow](../semantics/javascript-dataflow.md), [modules](../semantics/javascript-modules.md),
[actions](../semantics/javascript-actions.md).

| Relationship | Use | Properties |
| --- | --- | --- |
| `CONTAINS` | repository `File {javascript}` → `Program` (the AST root), → `CommentLine` / `CommentBlock` (`key: comment`, `idx`), → `Diagnostic`; `Module` → its root `Scope`; `Scope` → child `Scope` (scope nesting) | `key`, `idx` for comments |
| `SON` | Babel parent → child (`key` = the Babel field, `idx` = array index or -1) | as for YAML and bash |
| `DERIVED_FROM` | every JavaScript semantic node → its Babel node (process nodes → the `Program`); JavaScript `UnresolvedReference` → the reference / import site / call; GitHub Actions entry `UnresolvedReference` → the entry scalar | – |
| `DECLARES` | `Scope` → `Variable` (`key` = name); `Function` → `Parameter` (`key` = name, `idx` = position); `Module` → `Export` (`key` = exported name, `*` for `module.exports`) | `key`, `idx` |
| `REFERS_TO` | every reference `Identifier` → `Variable` (`exact`), `Global` (`global`), `UnresolvedReference` (`unresolved`), or the static candidate (`dynamic`: inside `with`, in reach of a direct `eval`) | `resolution`, `reason` (dynamic) |
| `READS` | the reference's parent AST node (the operation) → the reference's target; a `FileRead` / a post entry's `EnvironmentEntry(STATE_x)` → `ResourceVersion` | `access` (the `Identifier`; for runner reads the reading node), `key` |
| `WRITES` | `VariableDeclarator`, `AssignmentExpression`, `UpdateExpression`, `for-in/of`, `ImportDeclaration`, `CatchClause`, function (parameters), `FunctionDeclaration` / `ClassDeclaration` → the target; a JavaScript `FileWrite` → `ResourceVersion` or a step's `CallOutput` (runner layer) | `access`; runner: `key`, `kind`, `channel` |
| `FLOWS_TO` | new `via` values `DECLARE`, `ASSIGN`, `OPERAND`, `TEMPLATE`, `AWAIT`, `PROPERTY`, `ELEMENT`, `SPREAD`, `SELECTOR`, `RECEIVER`, `DEFAULT`, `THROW`, `YIELD`, `IMPORT`, `EXPORT`, `LIMIT`, `ENV`, `ARGV`, `STDIN`, `STDOUT`, `MODEL`, `INPUT`; reused `REACHES`, `ARGUMENT`, `RETURNS`, `INHERITS`, `SCOPES`, `RUNNER`, `RECORD`, `STATE`, `FILE`; the new kind `store` | `call`/`site`/`sites` with the call AST node, `ShellCommand` or `Step` as site; `hub: true` on module-variable hub edges; `channel` (`argument`, `receiver`, `path`, `file`, `environment`) ([edges](../semantics/javascript-dataflow.md#edges)) |
| `EXECUTES` | `Action` (`runs.using: node*`) → its entry `Module`, `File` (not parsed) or `UnresolvedReference {kind: entry}` | `key`: `pre`, `main`, `post`; `props {run: false, reason}` on `pre` (not run for local actions, J1) |
| `CALLS_SCRIPT` | `node f.js` → `File {javascript}` (`mode: interpreter, interpreter: node \| nodejs, language: javascript`); a node-shebang file run directly (`mode: execute, interpreter: shebang, language: javascript`) | as for shell scripts |

### CALLS

| Field | |
| --- | --- |
| Source | a JavaScript call AST node: `CallExpression`, `OptionalCallExpression`, `NewExpression`, `TaggedTemplateExpression` |
| Destination | a `Function` (the callee's statically known functions; the constructor for `new`; a callback a modelled API or builtin method invokes); an `ExternalReference {of: global \| module \| method}` (a global's or module's API, `require`, a builtin method by name); a per-call `UnresolvedReference {kind: callee, reason}` |
| Direction | call site → what it calls |
| Semantics | The call may invoke this function or API. Argument, return, callback and yield flows of the call carry the call node as `site` ([calls](../semantics/javascript-dataflow.md#calls-and-returns)) |
| Generated when | For every call, at least one edge, whatever the outcome: one per candidate function; one to the API's `ExternalReference` when the callee is a global / imported member (also when no model handles it, then with an `OpaqueCall`); one per callback bound by a model or builtin row; otherwise one to an `UnresolvedReference` with the reason |
| Properties | `props`: `certainty` (`definite`; `possible` with several candidates, a callee through a parameter, a variable another body reassigns, a by-name builtin method on a receiver of unknown type, a `require` an eval may shadow), `model: true` (a model or builtin row handled the call), `callback: true` (the function is called back by the API or builtin) |
| Provenance | the callee's reaching definitions and their shapes (functions, object-literal methods, module exports, closure variables), merged over function summaries recomputed until stable; the model registry for APIs |
| Classification | semantic (call resolution, same language); `CALLS_ACTION`/`CALLS_WORKFLOW`/`CALLS_SCRIPT` cross from YAML or Bash into another definition |
| Limitations | No `candidates` count property (the edges are the candidates). Class instance and static methods, `super`, `bind`, getters and setters are not resolved; computed callees and parameters not bound to known functions by every analysed call are unresolved ([unsupported](javascript-unsupported.md#objects-and-functions)) |
| Example | `CallExpression(get()) -[CALLS {certainty: definite}]-> Function(get)`; `CallExpression(fs.readFileSync(p, "utf8")) -[CALLS {certainty: definite, model: true}]-> ExternalReference(fs.readFileSync)`; `CallExpression(a.map(f)) -[CALLS {certainty: definite, callback: true}]-> Function(f)`; `CallExpression(o.run(x)) -[CALLS {certainty: definite}]-> UnresolvedReference(o.run) {kind: callee, reason: "o.run: a method of a value whose type is not tracked"}` |

### IMPORTS

| Field | |
| --- | --- |
| Source | a JavaScript import site AST node: `ImportDeclaration`, `ExportNamedDeclaration` / `ExportAllDeclaration` with a source, a `require("…")` `CallExpression` (the unshadowed CommonJS global), an `ImportExpression` |
| Destination | the target `Module`; a repository `File` that is not a parsed module (JSON data `{language: json}`, a native addon, a JavaScript file not parsed); an `ExternalReference {of: module, specifier}` (a package or Node.js builtin, one per repository and specifier); a per-site `UnresolvedReference {kind: module, reason}` |
| Direction | importing site → imported module |
| Semantics | Loading this site gives the target's value: a CommonJS module's `module.exports`, an ES module's exports, a file's content, an external module ([value flows](../semantics/javascript-modules.md#es-module-imports-and-exports)) |
| Generated when | For every import site, exactly one edge, after [Node.js resolution over the repository snapshot](../semantics/javascript-modules.md#resolution-rules): `node:` / builtin names and bare packages external, relative specifiers probed (`require`) or exact (ESM), self-references through `package.json` `exports`; computed specifiers, missing files, absolute paths and paths leaving the repository unresolved |
| Properties | `props`: `kind` (`esm`, `require`, `dynamic-import`, `reexport`), `specifier` (the literal text), `resolvedFrom` (`exact`, `extension`, `index`, `package-main`, `package-exports`), `candidate` (repository directories with a package of that name, for an external package: noted, not bound), `reason` (a `File` target), `certainty: possible` + `reason` (a `require` a direct eval may shadow) |
| Provenance | the specifier literal, the importing file's path, the repository's file list and `package.json` files |
| Classification | semantic (module loading) |
| Limitations | `node_modules` is never read (packages are external even when present in the repository); `package.json` `imports`, `--conditions`, `require.resolve` and computed specifiers are not resolved; JSON content is not analysed ([modules](../semantics/javascript-modules.md)) |
| Example | `CallExpression(require("./lib")) -[IMPORTS {kind: require, specifier: "./lib", resolvedFrom: index}]-> Module(lib/index.js)`; `ImportDeclaration -[IMPORTS {kind: esm, specifier: "@actions/core"}]-> ExternalReference(@actions/core)`; `ImportDeclaration -[IMPORTS {kind: esm, specifier: "./util"}]-> UnresolvedReference {reason: "ESM requires the full path (no extension or index lookup; require() would load util.js)"}` |

The traversal loads `CALLS`, `IMPORTS`, `EXECUTES` and `CONTAINS` to explain ends (a call's result, the writers a
step runs); values never move along them, only along `FLOWS_TO`.

## Action summaries

Every row an
[action summary](external-actions.md) contributes carries `source: "summary"`, `model` (the
`ActionModel` id) and `rule`; other rows never do.

| Relationship | Use | Properties |
| --- | --- | --- |
| `CALLS_ACTION` | unchanged endpoints; an external action's edge records its resolution | `resolution` (`summary`, `opaque`); summary: `model`, `version`, `match` (`revision`, `tag`, `major`); opaque of a modelled action: `reason` ("unsupported version: …; verified: …") |
| `REFERS_TO` | external `ExternalReference` (the `uses:` text) → `ActionModel`; a github-script placeholder reference `Identifier` → its `Interpolation` | `resolution: summary`, `match`, `certainty`, `mutable`, provenance (`rule: RV1`, `NV1` for tags); placeholder: `resolution: interpolation` |
| `EXECUTES` | `Step` → the github-script `Module` it runs | `key: script`, provenance (GS1, GS12), `match`, `certainty` |
| `CONTAINS` | github-script `Argument script` → its `Program` | – |
| `SON` | YAML `Scalar` → the embedded `Program` | `key: script`, `idx: -1` |
| `DERIVED_FROM` | embedded JavaScript semantic nodes → their Babel nodes; a JavaScript `Interpolation` → the AST node it lands in; the result `FileWrite` → the `Program` | – |
| `DECLARES` | the script scope → the ten wrapper parameter `Variable`s; `RunnerResource {checkout}` → its versions | no props for resources |
| `WRITES` | a checkout `Step` → its checkout version (`channel: checkout`); an upload `Step` → the artifact version and a cache-saving `Step` → the cache version (`channel: artifact` / `cache`, with provenance); the summary's file writes (downloaded files, restored files, `.git/config`) as runner operations | `kind`, `channel`, provenance |
| `READS` | a download `Step` → artifact versions (`match`, `run`); a restore `Step` → cache versions (`match`, `reason`); an upload's / save's reads of the files under `path`; a script or local action run from under a checkout destination → the checkout version (`path`, `snapshot`, `reason`); embedded `FileRead`s → file versions | `access`, `channel`, `certainty`, `reason`, `site`, `match`, provenance. Same-run downloads and exact cache keys keep the props (the version carries the provenance) |
| `FLOWS_TO` | input identity → output identity (`via: summary`, a transfer); file versions → artifact / cache version (`channel: artifact` / `cache`, `via: FILE`); artifact / cache version → downloaded / restored file versions (`match`, `run`, `layout`); checkout version → initial file versions under its destination (`channel: checkout`); `token` `Argument` → `.git/config` version (`channel: git-config`, `kind: transform`); `Expression` → JavaScript `Interpolation` (`via: INTERPOLATES`, `channel: source-text`, `call: enter`, `site`: the step) → the literal or name it lands in (`via: SPLICES`); wrapper API → wrapper parameter (`via: WRAPPER`); top-level returns → the result `FileWrite` (`via: RESULT`, `kind: transform`, `encoding`); step `env:` and runner variables → the script's `EnvironmentEntry`s (`via: SCOPES` / `RUNNER`, `call: enter`, `site`) | Vocabulary plus `source`, `model`, `rule`; new `via` values `summary`, `WRAPPER`, `RESULT`; new channels `artifact`, `cache`, `checkout`, `git-config`, `source-text` |

## Not generated

Control dependence has no relationship of its own: `HAS_CONDITION` links an element to its guard, and no `FLOWS_TO` leaves
a `Condition`. Calls and returns are `FLOWS_TO` edges with `call: enter | exit` and the call's `site`.
