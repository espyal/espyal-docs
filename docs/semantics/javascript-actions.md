# JavaScript actions

What the runner gives the node process of a local action with `runs.using: node12 | node16 | node20 | node24`, and how
its results come back to the workflow. The rules follow the runner and toolkit implementations. The action's modules are shared definitions:
everything that depends on the calling step carries that step as `site`.

## Entries

Espyal reads `runs.pre`, `runs.main` and `runs.post` of the action metadata; each path is joined to the
action's directory (`$GITHUB_WORKSPACE/<path>` for
`./path`, assuming the repository is checked out). Each entry gets one edge:

```text
Action -[EXECUTES {key: pre | main | post}]-> Module            (a parsed module)
                                           -> File              (not parsed: too large, syntax error, not JavaScript)
                                           -> UnresolvedReference {kind: entry, reason}   (no such file; path leaves the repository)
```

| Rule | Model |
| --- | --- |
| `node12`, `node16`, `node20` | accepted and run on node24; treated alike |
| `pre` | recognised, **not run**: the runner warns and skips `pre` for local `./` actions. Its edge carries `{run: false, reason: "pre is not run for local actions"}`; it gets no bindings and no runner operations |
| `main` | run at the step; `Action.props.program` = `analysed` (a parsed module), `not-parsed` (a `File`), `missing` |
| `post` | run at job end, after every step, in reverse registration order, under `post-if` (default `always()`, so also after `main` failed): bound like `main`, its runner operations placed at job end and conditional ([runner](javascript-runner.md#post-stage)) |
| `pre-if`, `post-if` | not read (`post` is always treated as possibly running) |

The process an entry starts loads the entry's **local import closure**; bindings below go to the process nodes of
every module in it.

## Inputs

Every declared input and every `with:` key is in the process
environment as `INPUT_<name with spaces replaced by _, upper-cased>` (hyphens kept), with the passed value, else the
input's default, else `""`; inputs **overwrite** a same-named step `env:` entry.

| Source | Edge into the process's `EnvironmentEntry INPUT_X` |
| --- | --- |
| a declared `Input x` of the action | `Input -[FLOWS_TO {kind: value, via: INPUT, channel: environment}]->`, definition level, **no site**: each calling step's `Argument` (or the default) already enters the `Input` with `call: enter, site`, so the call string carries the invocation |
| an undeclared `with:` key `x` of a calling step | that step's `Argument x -[FLOWS_TO {via: INPUT, channel: environment, call: enter, site: <Step>}]->` (undeclared keys are passed too) |
| neither declared nor passed | the step's `env: INPUT_X`, through the [environment binding](#environment) (the only case where it reaches) |

`core.getInput("x")` reads that same entry ([toolkit](actions-toolkit.md#actionscore)); `process.env.INPUT_X` reads it
directly. Two steps calling one action with different `with:` values never exchange values, in either
direction; the step's `env: INPUT_V` never reaches a read of the declared input `v`.

## Environment

The process environment is the env context
(workflow < job < `GITHUB_ENV` < step env) < `STATE_*` < `INPUT_*` < runner variables (`GITHUB_*`, `RUNNER_*`,
`CI`). For each name the process reads (`EnvironmentEntry` not `INPUT_` of a declared input or passed key), per calling
step:

| Source | Edge |
| --- | --- |
| a documented runner variable | `RunnerVariable -[FLOWS_TO {via: RUNNER, channel: environment, call: enter, site}]->` (the identities; a YAML `env:` cannot override a fixed one) |
| the calling step's scoped `EnvVar` (step > job > workflow) | `EnvVar -[FLOWS_TO {via: SCOPES, channel: environment, call: enter, site}]->` |
| in a composite action, the action's `ImplicitInput(env, NAME)` | the same edge from the `ImplicitInput`: the calling step of the composite action supplies it per invocation (pass 4c creates one per name the inner JavaScript action's processes read, except the `INPUT_` names its inputs and `with:` keys set) |
| an earlier step's `GITHUB_ENV` record | through [runner state](runner-lifecycle.md); precedence decides (a step's own `env:` wins over `GITHUB_ENV`) |

`CI` may be overridden: both sources, `possible`. Backward, an entry no invocation binds is a `caller` origin.

## Working directory and argv

- **Working directory**: `GITHUB_WORKSPACE`, not the action's directory.
  Relative file paths of the action's modules resolve against the workspace root ([runner](javascript-runner.md#file-operations-and-paths));
  `__dirname`-based paths against the module's own directory.
- **argv**: `[node, <absolute entry path>]` (NodeScriptActionHandler.cs 127-135). The modules' `ProcessArgument`
  nodes get `actionArgv: true`; `argv[2+]` has no inflow and its backward end is `no-arguments` ("the runner starts a
  JavaScript action as `node <entry>`, with no further arguments"); `argv[0]` / `argv[1]` are `platform`.
- `GITHUB_ACTION_PATH` is not set for top-level node actions and gets no binding.

## Outputs

The runner sets every `GITHUB_OUTPUT` record of the step as a step output, without
checking the action's declared `outputs:`; undeclared outputs are readable as `steps.<id>.outputs.<name>`.

| Graph | Model |
| --- | --- |
| a declared output `o` | the per-site `CallOutput {provider: callee}` bound from `Output o` (`BINDS_OUTPUT`) |
| a reference to an undeclared output | resolves (`exact`) to a per-site `CallOutput {provider: callee, declared: false}` instead of "the callee declares no output" |
| a record the program writes (`core.setOutput`, `fs.appendFileSync(process.env.GITHUB_OUTPUT, …)`) | the runner layer turns it into a step output: `FileWrite -[WRITES {key, kind: append, channel: GITHUB_OUTPUT}]-> CallOutput`, value `-[FLOWS_TO {via: RECORD, call: exit, site: <Step>}]-> CallOutput`; the `CallOutput` gets `opaque: false` (and `unknownWriters` for records of unknown name) |
| a `post` record | not a step output: post runs after every step (version reason "written by the action's post entry, which runs at job end: no later step sees it") |

Backward ends: the declared `Output` of an analysed action is `declared-output` (a declaration; the program writes the
value); a `CallOutput` written only as literal text is `constant`, or `possible-writer` when the step also runs code
that may write the output unseen ([boundaries](flow-boundaries.md#javascript)).

## State

`core.saveState(name, v)` appends to `GITHUB_STATE`; the runner gives it to the same action's later stages as
`STATE_<name>` (case kept). A `post` entry's read of `EnvironmentEntry STATE_x`
(directly or through `core.getState("x")`) is bound to the state versions its own step's `main` wrote:
`ResourceVersion -[FLOWS_TO {via: STATE, channel: environment, call: enter, site: <Step>, certainty: possible}]->
EnvironmentEntry(STATE_x)`, and `EnvironmentEntry(STATE_x) -[READS {key: STATE_x}]-> ResourceVersion`. Each invocation's post sees only its own main's state. State resources are per step; inside a composite action, invocations of the inner step share them.

## Reads by computed name

A bundled action's inlined toolkit reads `process.env[\`INPUT_${name…}\`]`; `getInput(n)` with a computed `n` and
`{...process.env}` read the environment as a whole. Such reads are the module's `EnvironmentEntry @`. Every declared
input flows into it (`via: INPUT`, `possible`), and every undeclared `with:` key of a calling step (with its site), so
an input of such an action is never reported unused. Backward, `@` is itself an origin (`dynamic`: it holds every
other variable too), while the trace also follows the inputs bound into it.

Forward ends of an action `Input` whose program is analysed:

| End | When |
| --- | --- |
| (continues) | a module of the entry closure reads `INPUT_X` by name or the environment by computed name |
| `unused` | no module of the program can read it: "its analysed program reads no INPUT_ variable of this name, by name or computed" |
| `unanalysed-reader` | not read by the analysed modules, but the program runs code that is not analysed and inherits its environment: imports that are neither repository modules, JSON, Node.js builtins nor modelled packages, and child processes (`Action.props.unanalysed` lists them) |

## Entries Espyal does not analyse

| Situation | Graph | Ends |
| --- | --- | --- |
| `main` missing, or its path leaves the repository | `EXECUTES` → `UnresolvedReference {kind: entry, reason}`; `program: missing` | inputs: `action-program` ("input of a node24 action, read by its program (not analysed)") |
| `main` too large (a bundle over 1 MiB), a syntax error, not a `.js`/`.mjs`/`.cjs` file | `EXECUTES` → the `File` (with `notParsed` / `parseError`); `program: not-parsed` | inputs: `action-program`; outputs: `action-program` |
| `runs.using: docker` / `composite` | unchanged | – |

## External actions and actions/github-script

External actions (`owner/repo@ref`) are not fetched. Without a summary their inputs end at `external-input` and their
outputs start at `external`. **`actions/github-script`** runs its `script:` input as the body of an
`async function (require, __original_require__, github, octokit, getOctokit, context, core, exec, glob, io)`.
A v9.0.0 script is
parsed under its YAML scalar and bound like a local JavaScript action whose invocation site is the step: the step's
`env:` and `INPUT_` variables, `core` records into the step's outputs and `GITHUB_ENV`, the encoded `result`, and
`require` of repository modules ([github-script](../frontends/github-script.md)). v6, v7 and v8 stay opaque.

## Recognised, not modelled

| Feature | Status |
| --- | --- |
| `pre` of a local action | recognised (`EXECUTES {key: pre, run: false}`), not run |
| `pre-if`, `post-if` conditions | not evaluated: `post` is conditional (`possible`) |
| the order of several actions' post entries (LIFO) | post operations of a job are placed after every step, in reverse step order, but Espyal does not decide whether a post entry is registered |
| a post entry's `GITHUB_ENV` / `GITHUB_PATH` records | recorded as versions, visible to no step; later post entries of the same job do not see them |
| `$/path` actions (`{workflow_repository}/{path}@{workflow_sha}`) | not recognised (an unresolved `uses:`) |
| `GITHUB_ACTION_PATH` of a node action nested in a composite action | not modelled |
| runner-provided `ACTIONS_*` variables | not bound (an unbound `caller` entry) |
| background steps | not deferred |
