# Declaration and reference resolution

Every context reference found by the
[expression frontend](../frontends/github-actions-expressions.md#references) gets one or more `REFERS_TO` edges from its
reference node (the outermost access node of the chain) to what it denotes, with `props.resolution` saying how.
[Context model](contexts.md) defines providers, scopes and availability.

## Declarations

Resolution never depends on file or key order.

| Declaration | Declared by (`DECLARES`) | Source |
| --- | --- | --- |
| `EnvVar` | `Workflow`, `Job`, `Step` | `env:` entries |
| `Input {kind: input}` | `Trigger` (`workflow_dispatch`, `workflow_call`), `Action` | `inputs:` entries |
| `Input {kind: secret}` | `Trigger` (`workflow_call`) | `secrets:` entries |
| `Output` | `Trigger` (`workflow_call`), `Job`, `Action` | `outputs:` entries |
| `MatrixVariable` | `Job` | `strategy.matrix` keys (not `include`/`exclude`), and new keys of `include` entries |
| `Step`, `Job` | `HAS_STEP`, `HAS_JOB` | steps with `id:`, jobs |
| `CallOutput` | the invoking `Step` or `Job` | one per callee output, per invocation ([Invocations](invocations.md)) |
| `Context`, `ContextProperty`, `Secret`, `Variable` | `Context` (synthetic) | created on first reference |

Name matching is case-insensitive, as GitHub's context dictionaries are, except `env`, which is case-sensitive (Linux
and macOS runners).

## Algorithm

For a reference `c.s0.s1…` in field `F` of scope `S`:

1. If `c` is not in `F`'s context list: **invalid**, target `Context(c)`, reason names the field.
2. No segment (`toJSON(github)`): **exact**, target `Context(c)`. A dynamic first segment (`env[x]`): **dynamic**,
   target `Context(c)`, `unresolved` holds the rest.
3. Per context:
   - `github`, `runner`, `job`, `strategy`: **exact**, target `ContextProperty` for the static prefix of the path
     (`*` kept). A dynamic segment makes it **dynamic** with the rest in `unresolved`.
   - `vars.N`: **external**, `Variable(N)`. `secrets.N`: the `workflow_call` secret if declared (**exact**; **multiple**
     with `Secret(N)` when the workflow also has other triggers), else `Secret(N)`: **external**, or **exact** for
     `GITHUB_TOKEN`.
   - `inputs.N`: the scope definition's inputs named `N`: one **exact**, several **multiple**, none **unresolved**.
   - `env.N`: the scope's visible env (step > job > workflow; a step's own `env:` values see job > workflow): **exact**.
     Not found: in a composite action **dynamic** (the caller's env applies); after an earlier step of the job (or in
     job `outputs`) **runtime** (an opaque command may have written it to `GITHUB_ENV`); else **unresolved**.
   - `steps.id…`: the visible step with that id (earlier steps; all for job and action outputs). A later or current step
     is **invalid**; no such id in the job or action is **unresolved**. Then `steps.id` → `Step`; `.outcome`,
     `.conclusion` → `Step` with `member`; `.outputs.o` → the invocation's `CallOutput` for a local callee (**exact**, or
     **unresolved** when the callee declares no `o`), a per-site `CallOutput` bound to the external callee's output
     identity (**external**), or, for a `run:` step, the `Step` with `unresolved: outputs.o` (**runtime**: written to
     `GITHUB_OUTPUT` by an opaque command).
   - `needs.j…`: `j` must be a direct `needs:` entry of the job (another job of the workflow is **invalid**; no such job
     **unresolved**). `needs.j` → `Job`; `.result` → `Job` with `member`; `.outputs.o` → the job's `Output` (steps job),
     or the invocation's `CallOutput` (reusable-workflow job; **external** for a remote one).
   - `jobs.j…` (only in `on.workflow_call.outputs`): as `needs`, over every job of the workflow.
   - `matrix.N`: the job's `MatrixVariable`s named `N` (several: **multiple**). None: **dynamic** if the matrix is
     computed by an expression, else **unresolved**. In a composite action: **dynamic** (the caller's matrix).
   - `*` in place of a name (`needs.*.result`, `steps.*.outputs`): every visible candidate, **multiple**.
4. Any remaining static segments after the declaration (`inputs.cfg.sub`) go in `props.member`.

## Resolution classes

Every reference node has at least one `REFERS_TO`; all of its edges share one `resolution`.

| `resolution` | Meaning | Target |
| --- | --- | --- |
| `exact` | One declaration, statically | the declaration (`EnvVar`, `Input`, `Output`, `Step`, `Job`, `CallOutput`, `MatrixVariable`, `ContextProperty`, `Context`, `Secret(GITHUB_TOKEN)`) |
| `multiple` | Several candidates; which one applies depends on the trigger, the matrix combination or an object filter | one edge per candidate (`idx` 0…) |
| `dynamic` | The path contains a runtime-computed index, or the value comes from the invoking context (composite actions) | the deepest known entity: `Context`, `Step`, `Job` or `ContextProperty`; `props.unresolved` is the rest of the path |
| `external` | A value configured or produced outside the repository: a secret, a variable, an output of an external action or workflow | `Secret`, `Variable`, or the site's `CallOutput` (`BINDS_OUTPUT` from the external output identity) |
| `runtime` | Not declared, but a command may write it (`GITHUB_ENV`, `GITHUB_OUTPUT`) | `Context(env)` or the producing `Step`; `props.unresolved`, `props.reason` |
| `unresolved` | Should be declared in the repository but is not (typo, removed input, missing output) | an `UnresolvedReference {kind: <context>, reason}` at the reference, `DERIVED_FROM` the reference node |
| `invalid` | The context is not available in this field, or the named step or job is not visible from here | `Context(c)`; `props.reason`. Never the inaccessible declaration |

`REFERS_TO` edge properties: `key` = rendered path (`steps.build.outputs['a b']`, `steps[?].outputs.x`), `idx` =
candidate position, `props` = `{resolution, context, member?, unresolved?, reason?}`.

### Unresolved reference semantics

- **Never silent.** A reference that does not resolve still has an edge, to an `UnresolvedReference` (`unresolved`) or
  to the `Context` (`invalid`).
- **Unresolved is not runtime.** `unresolved` means the repository's own declarations should contain the name and do
  not. Names that may legitimately appear at run time through opaque commands (`GITHUB_ENV` after an earlier step,
  `GITHUB_OUTPUT` of a `run:` step) are `runtime`; values that depend on the caller or on a computed index are
  `dynamic`; values held outside the repository are `external`. When an analysed script writes the value, `FLOWS_TO`
  connects it to the reference; `resolution` stays `runtime`.
- **Data flow follows resolution.** Which resolutions give a reference an incoming `FLOWS_TO` (and its
  expression a `READS`) is listed in [Unknown and incomplete flow](flow-boundaries.md#resolution-classes-in-the-flow-graph);
  `invalid` and `unresolved` never do.
- **Invalid is not resolved.** For an unavailable value (a later step, a non-dependency job, a secret in a step `if:`), the
  edge goes to the context, so no query following `REFERS_TO` reaches the inaccessible declaration.
- YAML alias `REFERS_TO` edges start at `Alias` nodes (`language: yaml`) and have no
  `props`.

## Examples

```text
jobs.build.outputs.greeting: ${{ steps.g1.outputs.message }}
  IndexAccess -[REFERS_TO k=steps.g1.outputs.message {exact}]-> CallOutput(message)   (DECLARES from Step g1)
jobs.build.steps[1].env.OWN: ${{ env.SHARED }}      (the step also declares SHARED)
  IndexAccess -[REFERS_TO {exact}]-> EnvVar(SHARED)   (DECLARES from Job build, not from the step)
jobs.build.steps[3].run: … ${{ steps.later.outputs.x }} …
  IndexAccess -[REFERS_TO {invalid, reason: "step later has not run at this point"}]-> Context(steps)
jobs.build.steps[3].run: … ${{ steps[matrix.os].outputs.x }} …
  IndexAccess -[REFERS_TO k=steps[?].outputs.x {dynamic, unresolved: "[?].outputs.x"}]-> Context(steps)
  IndexAccess(matrix.os) -[REFERS_TO {exact}]-> MatrixVariable(os)
jobs.build.steps[4].if: steps.g1.outcome == 'success' && secrets.TOKEN
  IndexAccess -[REFERS_TO {exact, member: outcome}]-> Step(g1)
  IndexAccess -[REFERS_TO {invalid, reason: "the secrets context is not available at …(step-if)"}]-> Context(secrets)
jobs.after.steps[0].run: … ${{ steps.g1.outputs.message }} …     (g1 is a step of another job)
  IndexAccess -[REFERS_TO {unresolved}]-> UnresolvedReference(reason: "no step with id g1 in this job")
callee.yml jobs.work.outputs.r: ${{ steps.s.outputs.r }}            (s is a run: step)
  IndexAccess -[REFERS_TO {runtime, unresolved: outputs.r}]-> Step(s)
```

## Query examples

```cypher
// Expression references to event payload fields, with where they are used
MATCH (x:Node {type: 'Expression'})-[:CONTAINS]->(:Node)-[:SON*0..]->(r:Node)-[e:REFERS_TO]->(p:Node {type: 'ContextProperty'})
WHERE p.name STARTS WITH 'github.event.'
RETURN x.file, x.line, p.name

// Run scripts that embed an expression resolving to a caller-provided input
MATCH (s:Node {type: 'Script'})-[:HAS_EXPRESSION]->(x:Node)-[:CONTAINS]->(:Node)-[:SON*0..]->(r:Node)-[:REFERS_TO]->(i:Node {type: 'Input'})
RETURN s.file, s.line, x.value, i.name

// Reference nodes grouped by their REFERS_TO properties (resolution, context, reason); `espyal graph stats` sums by resolution
MATCH (r:Node {language: 'github-actions-expression'})-[e:REFERS_TO]->() WITH r, min(e.props) AS p RETURN p, count(*)
```
