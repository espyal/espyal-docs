# YAML-to-Bash binding

How values declared in YAML reach a parsed shell script. The third channel, step outputs, is described in
[runner state](runner-lifecycle.md#step-outputs-github_output).

## Environment channel

Each free read at an inline script's top level (a `$NAME` with `ENTRY` in its reaching set, or a function's
`ImplicitInput` whose caller reads the entry value) is bound to exactly one source of the process environment:

| Order | Source | Edge |
| --- | --- | --- |
| 1 | NAME is a documented runner variable (below) | `RunnerVariable -[FLOWS_TO {via: RUNNER, channel: environment}]-> read`; a YAML `env:` entry of a `GITHUB_*` / `RUNNER_*` name cannot override it (docs) and is marked `ineffective: true` (forward end `ineffective-env`). `CI` may be overridden: both sources, possible |
| 2 | the `Script` has an `EnvironmentEntry(NAME)` (the step's effective YAML `env:`, step > job > workflow) | `EnvironmentEntry -[FLOWS_TO {via: INHERITS, channel: environment}]-> read` |
| 3 | a composite action script | the action's `ImplicitInput(env, NAME)`, bound at every calling step from that step's env: the value of the calling step reaches the read only in that call's context |
| 4 | none | no edge: the read is an `unknown-variable` origin ("not declared in YAML env, not a runner variable; may be set through GITHUB_ENV by an earlier step or unset") |

Certainty is the read's: `definite` when the entry value is the only reaching definition, `possible` when the script
may have assigned the name first; size / transform reads keep their kind. No flow connects a variable assigned in one
step's script to a read in a later step unless it is written to `GITHUB_ENV` ([runner state](runner-lifecycle.md#environment-github_env)).

## Interpolation channel

`Expression -[INTERPOLATES]-> Interpolation -[SPLICES]-> covering AST node`, then the ordinary shell flow
([Expression interpolation](../frontends/shell-interpolation.md)). Never a variable read, never `REACHES`.

## Execution channel

`Script -[CONTAINS]-> bash root` and `Script -[EXECUTES]-> script ShellProcess` (EXECUTES, the Step → Script
relationship, extended to "this element runs as this process"). A composite action's script is one shared
definition: invocation-specific values reach it only through call edges (`ImplicitInput(env, …)`, inputs), and the
traversal's call string tells the invocations apart; nothing is copied per call.

## Runner variables

Synthetic `RunnerVariable` identities (`layer: synthetic`, `language: github-actions`, id
`nodeId("RunnerVariable", "github-actions", NAME)`), one per name used, never with a value. The set is the "Default
environment variables" table of docs.github.com/en/actions/reference/workflows-and-actions/variables (46 names, read
2026-12-14) plus `GITHUB_STATE`:

CI, GITHUB_ACTION, GITHUB_ACTION_PATH, GITHUB_ACTION_REPOSITORY, GITHUB_ACTIONS, GITHUB_ACTOR, GITHUB_ACTOR_ID,
GITHUB_API_URL, GITHUB_ARTIFACTS, GITHUB_ARTIFACTS_LIST, GITHUB_BASE_REF, GITHUB_ENV, GITHUB_EVENT_NAME,
GITHUB_EVENT_PATH, GITHUB_GRAPHQL_URL, GITHUB_HEAD_REF, GITHUB_JOB, GITHUB_OUTPUT, GITHUB_PATH, GITHUB_REF,
GITHUB_REF_NAME, GITHUB_REF_PROTECTED, GITHUB_REF_TYPE, GITHUB_REPOSITORY, GITHUB_REPOSITORY_ID,
GITHUB_REPOSITORY_OWNER, GITHUB_REPOSITORY_OWNER_ID, GITHUB_RETENTION_DAYS, GITHUB_RUN_ATTEMPT, GITHUB_RUN_ID,
GITHUB_RUN_NUMBER, GITHUB_SERVER_URL, GITHUB_SHA, GITHUB_STATE, GITHUB_STEP_SUMMARY, GITHUB_TRIGGERING_ACTOR,
GITHUB_WORKFLOW, GITHUB_WORKFLOW_REF, GITHUB_WORKFLOW_SHA, GITHUB_WORKSPACE, RUNNER_ARCH, RUNNER_DEBUG,
RUNNER_ENVIRONMENT, RUNNER_NAME, RUNNER_OS, RUNNER_TEMP, RUNNER_TOOL_CACHE.

Props: `provider: runner`, `kind`: `file-command` (`GITHUB_ENV`, `GITHUB_OUTPUT`, `GITHUB_PATH`,
`GITHUB_STEP_SUMMARY`, `GITHUB_STATE`: "unique to the current step"), `path` (`GITHUB_EVENT_PATH`,
`GITHUB_WORKSPACE`, `RUNNER_TEMP`, `RUNNER_TOOL_CACHE`, `GITHUB_ACTION_PATH`, `GITHUB_ARTIFACTS`,
`GITHUB_ARTIFACTS_LIST`), else `value`. Backward end: `platform`. The docs state no per-variable context equivalence
(only "most … have a corresponding, and similarly named, context property", e.g. `GITHUB_REF` ↔ `github.ref`), so
Espyal does not link `RunnerVariable` to `ContextProperty`; `GITHUB_EVENT_PATH` is the identity of the event file's
path, not of its content.

A `FileWrite` whose path is exactly an unreassigned `$GITHUB_OUTPUT` (`"$GITHUB_OUTPUT"`, `${GITHUB_OUTPUT}`, likewise
the other file commands) gets `target` = that `RunnerVariable`: the end `runner-file`. What the written records mean
(step outputs, environment for later steps, PATH, summaries) is in
[runner state](runner-lifecycle.md).
