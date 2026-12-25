# Execution lifecycle, environment and output transfers

How values written to the runner's files by one step become state for later steps. The rules follow GitHub's
documentation and, where it is silent, the `actions/runner` implementation.

## Lifecycle

| Rule | Basis |
| --- | --- |
| A step's GITHUB_ENV, GITHUB_OUTPUT, GITHUB_PATH, GITHUB_STATE records are processed after the step finishes and apply from the **next** step of the job on, never to the writing step itself | GitHub documentation |
| They are processed even when the step fails | runner implementation |
| A step with `if:` may be skipped, a step with `continue-on-error` may fail and let later steps run: its versions are `conditional` | GitHub documentation |
| Records of one name: the last one wins | runner implementation |
| A later version **kills** earlier ones only when its step has no `if:` and its write is unconditional in the script; otherwise earlier versions still reach (`possible`) | Espyal approximation |
| Operations after a reachable top-level `exit` / `return` in the script (`[ -f x ] && exit 0`) are conditional | Espyal approximation (the step may end before the write) |
| A reader whose `if:` contains `always`, `failure` or `cancelled` may run after a skipped or failed step: later steps' writes do not kill earlier versions for it | GitHub documentation |
| An unknown-name record (or an opaque write) between a version and a read makes that read `possible` | Espyal approximation (any name could have been rewritten) |
| Background steps (`&` jobs waited on later) are not deferred | limitation |

## Record formats (GITHUB_ENV, GITHUB_OUTPUT)

The written content is reported as segments (static text and dynamic values). The runner parses the whole file after
the step (runner implementation), so the runner layer concatenates every operation of one step on
one runner file (per invocation context) in execution order and parses once: a heredoc opened by one `echo` and
closed by a later one is one record, and `echo -n "A="; echo "$V"` builds one line. Each record remembers the
operations that wrote it (all of them `WRITES` its version); a record any conditional operation contributed to is
`possible`. An unconditional truncating `>` discards the records before it (`dropped`, reason "discarded: a later
truncating write"); a conditional one makes them `possible`.

| Line | Record |
| --- | --- |
| `NAME=value` (`=` before any `<<`) | NAME, value = rest of the line (not trimmed; `NAME=` is empty) |
| `NAME<<DELIM` … `DELIM` | NAME, value = the lines up to the line exactly equal to DELIM |
| `NAME<<$D` (dynamic delimiter) | NAME, value = the following dynamic text up to the next static line (`possible`, no `delimiter` prop) |
| a line that starts with a dynamic segment, or any dynamic segment that may contain a newline | a record with an **unknown name** (`symbolic`), which reaches no named read and marks the step `unknownWriters` |
| `NODE_OPTIONS=…` (any case) | `dropped: true` (documented block) |
| a static line with neither form | ignored (the runner fails the step) |

Writers recognised by the Bash adapter: `echo` (arguments joined by spaces, newline unless `-n`, `-e` `\n`), `printf`
with a static format (`%s` replaced in order, `\n` interpreted), heredocs and here-strings, `cat` of a heredoc,
`tee`/`tee -a`, `{ …; } >> "$GITHUB_ENV"` groups, and writes from shell files and functions (with their invocation
site). Any other writer gives one dynamic segment.

## Environment (GITHUB_ENV)

Resource `env` per job (per action for composite inner steps). A read of `NAME` in step *k* — a shell read with no
definition in its script, a `runtime` reference `${{ env.NAME }}`, or a `${{ env.NAME }}` resolved to a
job/workflow `env:` value — receives the versions of earlier steps of the same job that reach step *k*:

| Precedence (low → high) | Effect |
| --- | --- |
| workflow `env:` < job `env:` | the declared value; its edge becomes `possible` when a GITHUB_ENV version also reaches |
| GITHUB_ENV | `ResourceVersion -[FLOWS_TO {via: STATE, channel: environment}]-> read` |
| the reading step's own `env:` | wins: no runner version flows to that step |

The expression of a step's own `env:` entry (`env: {PR_NUMBER: ${{ env.PR_NUMBER }}}`) is
evaluated against the env context before that entry applies, so it reads the `GITHUB_ENV` versions of earlier steps.
Inside `run:`, the step's own `env:` still beats `GITHUB_ENV`.

`GITHUB_*` / `RUNNER_*` names written to GITHUB_ENV can appear in the `env` expression context, but the runner
re-exports its own values into the process environment (runner implementation): such versions reach expression
reads only; shell reads keep the `RunnerVariable`.

Example:

```yaml
- run: echo "BUILD_ID=$(date +%s)" >> "$GITHUB_ENV"
- run: echo "building"
- run: echo "id is $BUILD_ID"
```

```text
CmdSubst $(date +%s) -[FLOWS_TO via RECORD]-> ResourceVersion(BUILD_ID, after step 1, definite)
  -[FLOWS_TO via STATE, channel environment]-> ParamExp($BUILD_ID) in step 3
RunnerResource(env BUILD_ID, Job build) -[DECLARES]-> ResourceVersion;  FileWrite -[WRITES]-> ResourceVersion;
ShellCommand(echo, step 3) -[READS]-> ResourceVersion
```

A read of `$BUILD_ID` in step 1 itself gets nothing.

## Step outputs (GITHUB_OUTPUT)

A record `NAME=value` of a step with `id` flows into that step's `CallOutput {provider: command}(NAME)` (created if no
expression referenced it yet; `opaque: false`), from where the edges carry it to `steps.<id>.outputs.NAME`
references, job outputs and `needs.<job>.outputs.NAME` in later jobs (GitHub documentation). A step without `id` has no
outputs: the record becomes an `output` version with `dropped: true, reason: "step has no id"` (runner implementation).
An `actions/github-script` v9 step's records (`core.setOutput`, and the encoded `result`, GS5) flow into its
`CallOutput {provider: callee}` like a JavaScript action's; when its analysed script is the only writer, references
resolve to the program-written output exactly. A github-script step without `id` drops them. A
composite inner step's outputs reach the caller only through the action's `outputs:`. A `CallOutput`
nobody references ends `unreferenced-output`.

## Other runner files

| File | Resource | Readers |
| --- | --- | --- |
| GITHUB_PATH | `path` per job, one version per line (prepended for later steps) | none modelled (command lookup through `PATH` is not resolved) |
| GITHUB_STEP_SUMMARY | `summary` per step | none (rendered on the run page); end `job-summary` |
| GITHUB_STATE | `state` per step, reason "STATE_<name> is visible only to the same action's pre/post (not modelled)" | none for `run:` steps; a JavaScript action's post entry reads its own step's state as `STATE_<name>` ([JavaScript actions](javascript-actions.md#state)) |
| stdout workflow commands (`::set-output`, `::save-state`; `::set-env` / `::add-path` disabled) | not modelled  | – |

## Post steps of action summaries

Action summaries add post-stage operations of their own, placed after the job's steps like the JavaScript post
entries: `actions/checkout`'s post step removes the credentials from `<path>/.git/config` (CO6, `post-if: always`), and
`actions/cache` saves in its post step when the job succeeded and the restore was not an exact primary-key hit (CA6).
`cache/save` saves in its main step. See [checkout](checkout.md) and [artifacts and caches](artifacts-and-caches.md#caches).

## Composite actions and reusable workflows

Composite actions: an inner step's GITHUB_ENV write reaches later inner steps of the same invocation
and, after the action, later steps of the calling job (call `exit` edge at the calling step); the calling job's
versions enter the action at the calling step (call `enter`, into the action's `ImplicitInput(env, NAME)` when it has
one). The calling step's own `env:` wins inside the action. Reusable workflows: no environment
crosses the call in either direction.
