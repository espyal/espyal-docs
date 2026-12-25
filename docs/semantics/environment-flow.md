# Environment data flow

How `env` values move: from their declarations to `env.*` references (by the [resolution](resolution.md) rules), into
each command's process environment, and from a caller step into a composite action.

## Declarations to references

An `env.X` reference gets a `FLOWS_TO` from exactly the declaration it resolves to, and from nothing else:

| Case | Flow |
| --- | --- |
| declared in scope (step > job > workflow) | the innermost `EnvVar(X)` → reference, `value`, definite. Shadowed outer declarations get no edge |
| a step's own `env:` value referencing `env.X` | the job's or workflow's `EnvVar(X)` (the step's own variables are not visible to each other) |
| job-level fields (`jobs.<id>.outputs`, …) | the job's or workflow's |
| not declared, in a workflow, after an earlier step | none: `resolution: runtime` (a command may have written `GITHUB_ENV`); the reference is an explicit `runtime` end |
| not declared, at the first step or a job field | none: `unresolved` |
| not available in the field (`env` in a job's `if:`, in a job's `env:`) | none: `invalid` |
| not declared, inside a composite action | `ImplicitInput(env, X)` of the action → reference (below) |
| `env[expr]`, `env.*` | none: `dynamic` / aggregate end |

There is never an edge from every declaration that shares the name, and an invalid reference produces no flow.

## Process environment

Each command (`Script` of a `run:` step) gets one `EnvironmentEntry` per variable in its step's scope, `DECLARES`
from the `Script`, fed by the effective declaration:

```text
EnvVar(VERSION) -[FLOWS_TO value via SCOPES, channel: environment, key VERSION]-> EnvironmentEntry(VERSION)
Script          -[DECLARES k=VERSION]->                                           EnvironmentEntry(VERSION)
```

The step's `SCOPES` edges already list exactly the effective declarations (step over job over workflow), so
shadowing holds here too. In a composite action a command's environment also has the caller's variables: an entry per
`ImplicitInput(env, X)` of the action that the step does not redeclare.

Nothing flows from an `EnvironmentEntry` to the `Script`. When the script is parsed (bash or POSIX sh), the entry flows into the shell's free reads of that name
(`EnvironmentEntry -[FLOWS_TO {via: INHERITS}]-> $VERSION`, [YAML-to-Bash binding](yaml-bash-binding.md)); for other
shells it is still the end. This is a different channel from command-text interpolation:

```yaml
- run: echo "${{ inputs.version }}"     # Expression -[FLOWS_TO interpolate, channel: command-text]-> Script
- run: echo "$VERSION"                  # EnvVar(VERSION) -[FLOWS_TO value, channel: environment]-> EnvironmentEntry(VERSION)
  env:
    VERSION: ${{ inputs.version }}
```

See [Command execution boundaries](command-boundaries.md).

Variables the runner sets itself (`GITHUB_*`, `RUNNER_*`, `CI`) are bound to shell and JavaScript reads directly, not as
entries. Environments of external actions are not represented.

## Caller-dependent environment in composite actions

A composite action's steps see the calling step's environment (workflow, job and the calling step's own `env:`), plus
their own `env:`, which wins. This follows the runner's
implementation; GitHub's documentation does not state it. Each embedded step's `env` context is the job's global environment, overlaid with the calling step's own
variables (`StepEnvironmentOverrides`), overlaid with the embedded step's `env:` block, and the same map becomes the
process environment. Such references have the resolution `dynamic` ("the calling step's environment applies"). The action has one
`ImplicitInput(env, X)` per such name, flows it into the references, and binds it at every local site that invokes the
action:

| Site | Source bound to `ImplicitInput(env, X)` |
| --- | --- |
| a workflow step | the step's effective `EnvVar(X)` (step, else job, else workflow) |
| a step of another composite action | that step's own `EnvVar(X)`, else the outer action's `ImplicitInput(env, X)` (bound in turn at its sites) |
| neither declares `X` | nothing: the value is runtime or absent, and the traversal ends at the unbound implicit input |

The binding is a call-entry `FLOWS_TO {via: implicit, call: enter, site, implicit: env}`: the caller step's `RELEASE`
reaches the action only in that step's invocation context. `matrix.x` in a composite action works the same way, bound
from the calling job's `MatrixVariable(x)`s (none inside a job without a matrix).

## Runtime modifications

`GITHUB_ENV` records and `core.exportVariable` change the environment of later steps. A reference that only they can
satisfy has the resolution `runtime`. When an analysed step writes the name, its value flows into the reference
([runner state](runner-lifecycle.md#environment-github_env)); otherwise the trace ends there with kind `runtime` and the
reason.

## Conditions

`if: ${{ env.X == 'y' }}` flows `EnvVar(X)` into the comparison (`predicate`), the `Expression` and the `Condition`,
and stops: the condition controls whether its job or step runs (`HAS_CONDITION`), it is not a value of anything the
element reads or writes. Flows *out of* a conditional element (its outputs read by later steps or jobs) are
`conditional` ([Interprocedural data flow](interprocedural-flow.md#steps-and-jobs)).
