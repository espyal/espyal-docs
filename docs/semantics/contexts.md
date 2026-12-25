# Context model and availability

GitHub Actions expressions read twelve named contexts. Espyal represents each one, says who provides its values, and
resolves a reference only where GitHub makes the context available. Platform semantics are those of
**`@actions/workflow-parser` 0.3.62** (`workflow-v1.0` and `action-v1.0` schemas) and **`@actions/expressions`
0.3.62**, both from github.com/actions/languageservices; the version is recorded in every database's `Meta.schema`.

GitHub Actions scopes are not lexical scopes. There is no nesting of blocks that bind names: each context is a
dictionary that the platform fills at a specific moment (before the run, before a job, while steps run), and each YAML
field is evaluated at one of those moments with a fixed set of contexts. Espyal models that directly: a field's
availability list comes from the schema; the declarations a context holds come from the scope (definition, job, step)
the expression sits in.

## Providers

| Context | Provider | Holds | Represented by |
| --- | --- | --- | --- |
| `github` | github | event payload and run metadata | `ContextProperty` per referenced path (synthetic) |
| `runner` | runner | runner OS, arch, temp paths | `ContextProperty` (synthetic) |
| `job` | runner | job status, container, services | `ContextProperty` (synthetic) |
| `strategy` | github | matrix strategy facts (`job-index`, …) | `ContextProperty` (synthetic) |
| `env` | repository | `env:` of workflow, job, step (plus `GITHUB_ENV` writes at run time) | `EnvVar` |
| `inputs` | caller | `workflow_dispatch` / `workflow_call` inputs; action inputs | `Input {kind: input}` |
| `secrets` | external | repository, organisation and environment secrets; `workflow_call` secrets | `Secret` (synthetic, identity only); `Input {kind: secret}` in a reusable workflow |
| `vars` | external | configuration variables | `Variable` (synthetic, identity only) |
| `steps` | repository | earlier steps of the job: `outputs`, `outcome`, `conclusion` | `Step`, `CallOutput` |
| `needs` | repository | direct dependencies of the job: `outputs`, `result` | `Job`, `Output`, `CallOutput` |
| `jobs` | repository | jobs of a reusable workflow (only in `on.workflow_call.outputs`) | `Job`, `Output` |
| `matrix` | repository | `strategy.matrix` variables of the job | `MatrixVariable` |

**Repository-defined** values are declared in the repository's YAML (semantic nodes with source). **Runner-** and
**GitHub-provided** values exist only at run time; Espyal gives each referenced path one synthetic `ContextProperty`
(for example `github.event.pull_request.title`) that stands for the value's identity, never its content.
**Caller-provided** values are `Input` declarations; per invocation, what the caller passes is a `BINDS_INPUT` edge
([Invocations](invocations.md)). **Externally configured** values (secrets, variables) are `Secret` and `Variable`
synthetic nodes named by the referenced name, upper-cased (GitHub stores both case-insensitively); a `Secret` stands
for the identity of a secret, never its value. `secrets.GITHUB_TOKEN` is a `Secret` with `provider: github`. Values
that **cannot be statically resolved** are `REFERS_TO` edges with `resolution` `dynamic` or `runtime`
([Resolution](resolution.md)).

Synthetic nodes have `layer: synthetic`, no file and no location, one per name per repository graph; each is
`DECLARES`d by its `Context` node (`Context(github) -[DECLARES]-> ContextProperty(github.actor)`). `Context` nodes carry
`props.provider`.

## Scopes

An expression is evaluated in a scope, found from its YAML path:

| Scope | Path | Visible declarations |
| --- | --- | --- |
| workflow | anything outside `jobs.<id>` | workflow `env`; inputs of `workflow_dispatch` and `workflow_call`; `workflow_call` secrets |
| job | `jobs.<id>.*` except steps | the job's `env` merged over the workflow's; the job's `needs`; its matrix; with `outputs.*` also every step of the job |
| step | `jobs.<id>.steps[i].*` | step `env` over job over workflow (for the step's own `env:` values, job over workflow only); steps before `i` |
| composite action | anything outside `runs.steps` | the action's inputs; for `outputs.*` every composite step |
| composite action step | `runs.steps[i].*` | the step's own `env`; the action's inputs; composite steps before `i` |
| reusable workflow | a workflow with `on.workflow_call` | as workflow, plus `jobs` in `on.workflow_call.outputs.*.value` |

Rules modelled:

- **Environment precedence**: step > job > workflow, by name (case-sensitive, as on Linux and macOS runners). A step's
  own `env:` values are evaluated before the step's variables exist, so `env.X` there resolves to the job's or
  workflow's `X`.
- **Step output visibility**: `steps.<id>` is only the steps that ran before the current one in the same job (or the
  same composite action); job and action `outputs` see every step. A later step, or the current one, is `invalid`.
- **Job dependencies**: `needs.<id>` is only a direct `needs:` entry of the current job. Another job of the workflow is
  `invalid`, never resolved transitively.
- **Reusable workflow inputs**: `inputs.*` sees both `workflow_call` and `workflow_dispatch` inputs; a name declared by
  both is `multiple`. `secrets.<name>` is the `workflow_call` secret, plus the repository secret of that name when the
  workflow also has other triggers (`multiple`).
- **Composite action inputs**: `inputs.*` resolves to the action's own inputs only, never the caller's or a nested
  action's.
- **Restrictions**: a context missing from the field's schema list is `invalid`, for example `secrets` in a step `if:`,
  `env` in a job's `env:` values, `steps` in a job `if:`, `secrets` anywhere in a composite action.
- **Matrix-dependent values**: `matrix.<name>` resolves to the `MatrixVariable` (a top-level `strategy.matrix` key or a
  new key an `include` entry adds). When the matrix, `include`, or `strategy` itself is an expression, unknown names
  are `dynamic`. In a composite action, `matrix`, `job`, `strategy` and `env` belong to the calling job: `dynamic`.
- **Expressions evaluated before the runner**: job-level fields (`if`, `strategy`, `runs-on`, `environment`,
  `concurrency`, `env`, `container`, `services`, reusable-workflow `with`/`secrets`) are evaluated by GitHub before any
  step runs; their schema lists exclude `steps`, `runner`, `job` and (except `defaults.run` and
  `container` credentials) `env`, so such references are `invalid`.

Functions are checked the same way: `always()`, `success()`, `failure()`, `cancelled()` and `hashFiles()` are allowed
only where the field lists them (`FUNCTION_NOT_AVAILABLE` otherwise). `contains`, `startsWith`, `endsWith`, `format`,
`join`, `toJSON`, `fromJSON` and `case` are always available.

## Availability by field

Every schema definition that sets a context list, as shipped in `@actions/workflow-parser` 0.3.62 (generated from the
JSON; a field inherits the list of the nearest enclosing definition that has one). Function arities are omitted.
### workflow

| Definition | Contexts | Functions |
| --- | --- | --- |
| `run-name` | github, inputs, vars | – |
| `workflow-call-input-default` | github, inputs, vars | – |
| `workflow-output-context` | github, inputs, vars, jobs | – |
| `workflow-env` | github, inputs, vars, secrets | – |
| `job-if` | github, inputs, vars, needs | always, failure, cancelled, success |
| `job-if-result` | github, inputs, vars, needs | always, failure, cancelled, success |
| `strategy` | github, inputs, vars, needs | – |
| `snapshot-if` | github, inputs, vars, needs, strategy, matrix | – |
| `runs-on` | github, inputs, vars, needs, strategy, matrix | – |
| `job-env` | github, inputs, vars, needs, strategy, matrix, secrets | – |
| `workflow-concurrency` | github, inputs, vars | – |
| `job-concurrency` | github, inputs, vars, needs, strategy, matrix | – |
| `job-environment` | github, inputs, vars, needs, strategy, matrix | – |
| `job-environment-name` | github, inputs, vars, needs, strategy, matrix | – |
| `job-defaults-run` | github, inputs, vars, strategy, matrix, needs, env | – |
| `step-continue-on-error` | github, inputs, vars, needs, strategy, matrix, secrets, steps, job, runner, env | hashFiles |
| `step-if` | github, inputs, vars, needs, strategy, matrix, steps, job, runner, env | always, failure, cancelled, success, hashFiles |
| `step-if-result` | github, inputs, vars, strategy, matrix, steps, job, runner, env | always, failure, cancelled, success, hashFiles |
| `step-env` | github, inputs, vars, needs, strategy, matrix, secrets, steps, job, runner, env | hashFiles |
| `step-name` | github, inputs, vars, needs, strategy, matrix, secrets, steps, job, runner, env | hashFiles |
| `step-timeout-minutes` | github, inputs, vars, needs, strategy, matrix, secrets, steps, job, runner, env | hashFiles |
| `step-with` | github, inputs, vars, needs, strategy, matrix, secrets, steps, job, runner, env | hashFiles |
| `container` | github, inputs, vars, needs, strategy, matrix | – |
| `services` | github, inputs, vars, needs, strategy, matrix | – |
| `services-container` | github, inputs, vars, needs, strategy, matrix | – |
| `container-registry-credentials` | github, inputs, vars, secrets, env | – |
| `boolean-needs-context` | github, inputs, vars, needs | – |
| `number-needs-context` | github, inputs, vars, needs | – |
| `string-needs-context` | github, inputs, vars, needs | – |
| `scalar-needs-context` | github, inputs, vars, needs, strategy, matrix | – |
| `scalar-needs-context-with-secrets` | github, inputs, vars, needs, secrets, strategy, matrix | – |
| `boolean-strategy-context` | github, inputs, vars, needs, strategy, matrix | – |
| `number-strategy-context` | github, inputs, vars, needs, strategy, matrix | – |
| `string-strategy-context` | github, inputs, vars, needs, strategy, matrix | – |
| `boolean-steps-context` | github, inputs, vars, needs, strategy, matrix, secrets, steps, job, runner, env | hashFiles |
| `number-steps-context` | github, inputs, vars, needs, strategy, matrix, secrets, steps, job, runner, env | hashFiles |
| `string-runner-context` | github, inputs, vars, needs, strategy, matrix, secrets, steps, job, runner, env | – |
| `string-runner-context-no-secrets` | github, inputs, vars, needs, strategy, matrix, steps, job, runner, env | – |
| `string-steps-context` | github, inputs, vars, needs, strategy, matrix, secrets, steps, job, runner, env | hashFiles |

### action

| Definition | Contexts | Functions |
| --- | --- | --- |
| `input-default-context` | github, strategy, matrix, job, runner | hashFiles |
| `output-value` | github, strategy, matrix, steps, inputs, job, runner, env | – |
| `runs-if` | runner, github, job, strategy, matrix, env, inputs | always, success, failure, cancelled, hashFiles |
| `container-runs-env` | inputs | – |
| `container-runs-context` | inputs | – |
| `string-steps-context` | github, inputs, strategy, matrix, steps, job, runner, env | hashFiles |
| `boolean-steps-context` | github, inputs, strategy, matrix, steps, job, runner, env | hashFiles |
| `step-env` | github, inputs, strategy, matrix, steps, job, runner, env | hashFiles |
| `step-if` | github, inputs, strategy, matrix, steps, job, runner, env | always, failure, cancelled, success, hashFiles |
| `step-with` | github, inputs, strategy, matrix, steps, job, runner, env | hashFiles |

Examples of fields and their definitions: `jobs.<id>.if` → `job-if`; `jobs.<id>.outputs.*` → `string-runner-context`;
`jobs.<id>.with.*` (reusable workflow) → `scalar-needs-context`; `jobs.<id>.secrets.*` →
`scalar-needs-context-with-secrets`; `jobs.<id>.steps[*].run` → `string-steps-context`; `steps[*].with.*` →
`step-with`; `on.workflow_call.outputs.*.value` → `workflow-output-context`; action `inputs.*.default` →
`input-default-context`; action `outputs.*.value` → `output-value`.
