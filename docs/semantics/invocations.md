# Invocation identity and inter-file bindings

## Identity model

| Concept | What it is | Graph representation | Shared? |
| --- | --- | --- | --- |
| Source-level **definition** | an action metadata file or a workflow file | `Action`, `Workflow`; `ExternalReference {kind: action, workflow, docker}` outside the repository | one per definition, shared by every caller |
| Source-level **declaration** | an input, secret, output, env variable, matrix variable or default of a definition | `Input`, `Output`, `EnvVar`, `MatrixVariable`, `DefaultValue` (`HAS_DEFAULT` from its `Input`); `ExternalReference {kind: input, output}` for an external definition | one per declaration, shared |
| **Invocation site** | the place a definition is used | the `Step` (action) or `Job` (reusable workflow) with `uses:` and its `CALLS_ACTION` / `CALLS_WORKFLOW` edge | one per site |
| **Invocation-specific binding** | what one site passes in and gets out | `Argument` and `CallOutput` nodes `DECLARES`d by the site; `BINDS_INPUT` / `BINDS_OUTPUT` edges whose `props.site` is the site id | one per site and name |
| **Abstract execution context** | where the callee's body runs for one invocation: the calling job, its runner, its matrix combination, its environment | the site's own ancestry (`HAS_STEP` / `HAS_JOB`); not a node. References inside a definition to caller-dependent contexts resolve as `dynamic` | – |

Two steps that invoke the same local composite action with different inputs share the `Action`, its `Input`s, `Output`s,
steps and expression ASTs, and differ in everything per-call: their `Argument` nodes, their `BINDS_INPUT` edges (each
tagged with its own site), their `CallOutput` nodes and `BINDS_OUTPUT` edges. A reference such as
`steps.g2.outputs.message` resolves to g2's `CallOutput`, never g1's.

### Why bindings, not copies

The native ASTs (YAML and expression) of a definition are **not duplicated per invocation**. A per-call copy of a
composite action would multiply nodes by the number of call sites (and by nesting depth), make node identity depend on
the call chain, and need an expansion limit for recursion. Instead, the binding edges carry the call site, which is the
information an inter-procedural analysis needs to match calls with returns: a flow entering a callee through `BINDS_INPUT {site: s}` may only leave it through
`BINDS_OUTPUT {site: s}`. Shell and JavaScript
functions work the same way.

Trade-off: inside a shared definition, references to caller-dependent values (`env` not declared by a composite step,
`matrix`) cannot resolve to one caller's declarations; they are `dynamic`, and per-site bindings carry the
values.

Data flow crosses invocations through call-entry and call-return `FLOWS_TO` edges
derived one-to-one from these bindings (`call: enter | exit`, `site`). Caller-dependent `env`/`matrix` in composite
actions and undeclared inherited secrets in reusable workflows become `ImplicitInput` nodes bound per site. The
traversal matches returns to calls over the whole call string ([Interprocedural data flow](interprocedural-flow.md), [Context-sensitive traversal](../architecture/traversal.md)).
The five levels map to the flow graph as follows:

| Level | Role in data flow |
| --- | --- |
| source-level definition (`Workflow`, `Action`) | one copy, shared; its nodes are values whose context is the traversal's call string |
| source-level declaration (`Input`, `Output`, `DefaultValue`, `ImplicitInput`) | value summary nodes inside the definition |
| invocation site (`Step`, `Job` with `uses:`) | the `site` on every crossing edge; an element of a call string |
| invocation-specific binding (`Argument`, `CallOutput`, `BINDS_*`) | the caller-side ends of call-entry / call-return edges |
| abstract execution context | the call string (`[site, site, …]`), outermost first, reported per path node |

## Local composite actions

For a step `uses: ./path` that resolves to an `Action`:

| Element | Graph |
| --- | --- |
| Caller `with:` entry `k: v` | `Step -[DECLARES k=k]-> Argument(k) {kind: with}`, `DERIVED_FROM` the `with` pair; expressions in `v` are `HAS_EXPRESSION` from the Argument |
| Callee input declaration | `Action -[DECLARES]-> Input(k)` |
| Argument → input | `Argument(k) -[BINDS_INPUT k=k {site}]-> Input(k)`; an argument the callee does not declare binds to an `UnresolvedReference {kind: input}` |
| Input default | `Input -[HAS_DEFAULT]-> DefaultValue`; when a site does not pass `k`: `DefaultValue -[BINDS_INPUT k=k {site, default: true}]-> Input(k)` |
| References to the input inside the callee | `inputs.k` → `REFERS_TO {exact}` → the callee's `Input(k)` |
| Declared action outputs | `Action -[DECLARES]-> Output(o)`; its `value:` expressions resolve inside the action (all composite steps visible) |
| Caller-visible step output | per site: `Step -[DECLARES]-> CallOutput(o)`, `Output(o) -[BINDS_OUTPUT k=o {site}]-> CallOutput(o)`; `steps.<id>.outputs.o` in the caller → `CallOutput(o)` |

## Local reusable workflows

For a job `uses: ./.github/workflows/x.yml` that resolves to a `Workflow`:

| Element | Graph |
| --- | --- |
| Caller `with:` | `Argument {kind: with}` → `BINDS_INPUT` → the callee's `workflow_call` `Input {kind: input}` |
| Explicit `secrets:` | `Argument {kind: secret}` → `BINDS_INPUT` → the callee's `Input {kind: secret}` |
| `secrets: inherit` | one `Argument(inherit) {kind: inherit}` (an abstract set: every secret of the caller), with `BINDS_INPUT {site, inherited: true}` to each declared `workflow_call` secret. Undeclared secrets read by the callee resolve to `Secret(N)` (`external`) as in any workflow |
| Defaults | `DefaultValue -[BINDS_INPUT {site, default: true}]-> Input` for each `workflow_call` input the site does not pass |
| Callee job outputs | `Job -[DECLARES]-> Output`, from `jobs.<id>.outputs` |
| Callee workflow outputs | `Trigger(workflow_call) -[DECLARES]-> Output`; `value: ${{ jobs.j.outputs.o }}` → the job's `Output` |
| Caller-visible job outputs | per site: `Job -[DECLARES]-> CallOutput(o)`, `Output -[BINDS_OUTPUT {site}]-> CallOutput`; `needs.<job>.outputs.o` downstream → that `CallOutput` |

A callee without `on.workflow_call` binds every argument to an `UnresolvedReference` ("the workflow has no
workflow_call trigger").

## External, missing and dynamic callees

- **External** (`owner/repo@ref`, `docker://`): arguments are kept as `Argument` nodes and bound to an **identity** of
  the external input: `ExternalReference {kind: input, of: <uses>}` named by the input, `DECLARES`d by the callee's
  `ExternalReference` and shared by every site of that callee. A referenced output (`steps.x.outputs.o`,
  `needs.j.outputs.o`) gets a per-site `CallOutput {provider: external}` bound from
  `ExternalReference {kind: output}`. Nothing is downloaded; whether the input or output exists is unknown.
- **Missing** (`./path` with no definition) and **dynamic** (`uses: ${{ … }}`): arguments are kept, no binding is
  generated (the callee is an `UnresolvedReference`); a reference to an output is `unresolved` or `dynamic`.

## Nested and recursive invocations

A local action used inside another local action is an invocation site inside the outer definition, bound like any
other with that inner step as `site`. Nothing is expanded, so nesting costs one set of bindings per site, whatever the
depth.

Recursion (an action that uses itself, or a cycle `ping → pong → ping`, or the same with reusable workflows) is
detected on the definition-level call graph with Tarjan's strongly connected components: every `CALLS_ACTION` /
`CALLS_WORKFLOW` edge between two definitions of one component (or a self-loop) gets `props: {cyclic: true}` and a
`CYCLIC_INVOCATION` warning at the site. GitHub rejects such workflows at run time; the graph stays finite. The
traversal refuses to enter a site already on its call string and reports it (`end.kind: bound`).

## JavaScript invocations

The same scheme covers JavaScript: one copy of each module and function, bindings with the site on the edge
([Invocation context sensitivity](javascript-context.md)).

| Level | JavaScript |
| --- | --- |
| source-level definition | `Module`, `Function` (shared by every importer, caller and process) |
| source-level declaration | `Parameter`, `Export`, `Variable`; the process's `ProcessArgument` / `EnvironmentEntry` / `StandardStream` |
| invocation site | the call AST node (a function call), the `ShellCommand` (`node f.js`, a shebang run), the `Step` (a JavaScript action) |
| invocation-specific binding | `FLOWS_TO {call: enter \| exit, site}` edges: argument → `Parameter`, return → call; shell word → `argv[i]`, exported variable → `EnvironmentEntry`, stdout → the command; `Argument` / `EnvVar` → `INPUT_` / env entries |
| abstract execution context | the call string, e.g. `[Step(wrap), Step(inner), CallExpression(helper(v))]` |

A JavaScript action's declared `Input` binds into its `INPUT_X` entry without a site (the `Argument` → `Input` edge
already carries the step); undeclared `with:` keys, the step's environment and the outputs are bound per
calling step ([JavaScript actions](javascript-actions.md)). Recursive JavaScript calls are refused by the traversal at a
repeated site, as recursive invocations are.

## Example

`main.yml` step `g1` invokes `.github/actions/greet` with only `name`; step `g2` passes `name` and `greeting`:

```text
Step(g1) -[CALLS_ACTION k=./.github/actions/greet]-> Action(Greet)
Step(g1) -[DECLARES k=name]-> Argument(name)
Argument(name)  -[BINDS_INPUT k=name {site: g1}]-> Input(name)                       (greet/action.yml)
DefaultValue("Hello ${{ github.actor }}") -[BINDS_INPUT k=greeting {site: g1, default: true}]-> Input(greeting)
Step(g1) -[DECLARES k=message]-> CallOutput(message)
Output(message) -[BINDS_OUTPUT k=message {site: g1}]-> CallOutput(message)            (owned by g1)
Output(greeting) -[HAS_EXPRESSION]-> Expression(steps.g1.outputs.message)             (job build outputs)
  … -[REFERS_TO {exact}]-> CallOutput(message) of g1

Step(g2) -[DECLARES]-> Argument(name), Argument(greeting)
Argument(greeting) -[BINDS_INPUT {site: g2}]-> Input(greeting)                         (no default binding for g2)
Output(message) -[BINDS_OUTPUT {site: g2}]-> CallOutput(message) of g2                 (a different node)

Inside greet: Script -[HAS_EXPRESSION]-> Expression(inputs.name) … -[REFERS_TO {exact}]-> Input(name) of Greet
              Step(nested) -[CALLS_ACTION]-> Action(Inner); Argument(text) -[BINDS_INPUT {site: nested}]-> Input(text)
```
