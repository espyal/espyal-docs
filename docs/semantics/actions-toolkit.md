# GitHub Actions toolkit models

Models of the GitHub Actions toolkit packages a JavaScript action (or any repository script) imports:
`@actions/core`, `@actions/github` and `@actions/exec`.
They describe each function's effect on values and runner files, as the toolkit implements it; no source, sink or
sanitizer is classified.

## Versions

Modelled against **actions/toolkit `01538f29fbbf970ef8b044790b8c4f5139406db2`** (main, 2026-12-15): `@actions/core`
**3.1.0**, `@actions/github` **9.1.1**, `@actions/exec` **3.0.0**. The package is recognised **by specifier**
(`import … from "@actions/core"`, `require("@actions/core")`), whether or not it is in the repository: the toolkit is
never read from `node_modules`.

All four toolkit packages at that commit are **ESM-only** (`"type": "module"`, `exports` with only an `import`
condition; `core/RELEASES.md`: "CommonJS consumers must use dynamic `import()` instead of `require()`"). The models
apply by specifier whatever the import form, so `require("@actions/core")` is modelled too. Espyal does not decide which version an
action pins (no `node_modules`, no lockfile reading).

## `@actions/core`

| Function | Model | Source (toolkit file:line) |
| --- | --- | --- |
| `getInput(name)`, `getMultilineInput(name)`, `getBooleanInput(name)` | the module's `EnvironmentEntry INPUT_<NAME>` (spaces → `_`, upper-cased, hyphens kept) → the call (`via: ENV`, `transform`: trimmed / split / parsed); result a string, an array (multiline) or unknown (boolean). A computed name reads `EnvironmentEntry @` and the name flows in as `selector` | J2, J5 (core.ts 151-163, 173-186, 198-208) |
| `getState(name)` | `EnvironmentEntry STATE_<name>` (case kept) → the call (`value`) | core.ts 392-394 |
| `setOutput(name, v)` | a `FileWrite` (props `api`, `append`, `base: runner-file`, `path: GITHUB_OUTPUT`) receiving `v` (`ARGUMENT`, `channel: file`); file operation: append `name<<ghadelimiter_<uuid>\n`, `v`, `\nghadelimiter_<uuid>\n` | core.ts 217-225; file-command.ts 11-47 |
| `exportVariable(name, v)` | as `setOutput`, to `GITHUB_ENV`; also `v` → the module's `EnvironmentEntry name` (`MODEL`, possible): the toolkit sets `process.env[name]` at once | core.ts 83-93 |
| `saveState(name, v)` | as `setOutput`, to `GITHUB_STATE` | core.ts 377-384 |
| `addPath(p)` | a `FileWrite` to `GITHUB_PATH` appending `p\n` (the toolkit also prepends `process.env.PATH`: not modelled) | core.ts 132-140 |
| `info(m)` | `m` → `StandardStream stdout` (`value`) | core.ts 322-324 |
| `debug`, `notice`, `warning`, `error` | the message → stdout (`interpolate`: a `::cmd::` line) | core.ts 266-317 |
| `setSecret`, `setFailed`, `isDebug`, `startGroup`, `endGroup`, `setCommandEcho` | no value effect | – |
| anything else (`summary`, `group(fn)`, `getIDToken`, `toPlatformPath`, …) | the default: `CALLS` the `ExternalReference`, arguments end at an `OpaqueCall` | – |

The delimiter is written as the static text `ghadelimiter_<uuid>`, and the value segment is marked `delimited`
(`Segment.delimited`): the toolkit generates a random delimiter and refuses to write a
value that contains it (file-command.ts 27-47), so the value can never close the heredoc or start another record. The
runner layer therefore parses a `setOutput` as exactly one record of the static name (no `unknownWriters`), while a
hand-written `fs.appendFileSync(process.env.GITHUB_OUTPUT, \`x=${v}\n\`)` record keeps the rule that dynamic text
may contain further records. A computed name (`setOutput(n, v)`) writes `n` as dynamic text: a record of unknown name
(a symbolic resource). The stdout `::set-output::` fallback the toolkit uses when the file variable is absent
is not modelled. How the records become step outputs, environment for later steps, PATH lines and state:
[JavaScript actions](javascript-actions.md#outputs) and [runner integration](javascript-runner.md).

Inputs read through `getInput` are bound by the action, not by `core`: a declared input flows into
`EnvironmentEntry INPUT_X` ([inputs](javascript-actions.md#inputs)). The same module run by `node f.js` from a shell
gets `INPUT_X` from the shell's environment like any other variable.

## `@actions/github`

`context` is built at module load from the environment (context.ts 31-86):

| Member | Model |
| --- | --- |
| `context.payload` | the synthetic `ContextProperty github.event` → the read (`MODEL`, `value`): the event JSON at `GITHUB_EVENT_PATH`, the same identity that `${{ github.event }}` resolves to, so `context.payload.pull_request.title` is a `member` of `github.event` |
| `context.eventName`, `sha`, `ref`, `refName`, `refType`, `workflow`, `action`, `actor`, `job`, `apiUrl`, `serverUrl`, `graphqlUrl` | the module's `EnvironmentEntry GITHUB_EVENT_NAME`, `GITHUB_SHA`, … → the read (`ENV`, `value`), which a JavaScript action's invocation binds to the `RunnerVariable` of that name (backward end `platform`) |
| `context.runId`, `runNumber`, `runAttempt` | as above from `GITHUB_RUN_ID` / `_NUMBER` / `_ATTEMPT`, `transform` (parsed as numbers) |
| `context.repo` | `EnvironmentEntry GITHUB_REPOSITORY` (`transform`) |
| `context.issue` | `GITHUB_REPOSITORY` (`transform`) and a `member` of `github.event` (`payload.issue \|\| payload.pull_request \|\| payload`).number |
| `getOctokit(token)` and every other member | the default (`OpaqueCall`): API calls are not modelled |

Reading the event file directly (`fs.readFileSync(process.env.GITHUB_EVENT_PATH)`, then `JSON.parse`) gives the same
`github.event` identity ([Node.js models](node-models.md#fs)); it is never a job file resource.

## `@actions/exec`

`exec(cmd, args, opts)` and `getExecOutput(…)` are [`ChildProcess`](node-models.md#child-processes) boundaries:
command, arguments and options end there (an `env` option on channel `environment`: it replaces the child's
environment); the result has no inflow (`child-process`). The command is not parsed.

## What is not modelled

| Not modelled | Effect |
| --- | --- |
| toolkit calls inside bundles (`__nccwpck_require__(<id>)`) | not recognised as toolkit calls: they are analysed as the inlined code they are (computed `process.env` reads, `fs` appends to the runner file) |
| `core.summary` (GITHUB_STEP_SUMMARY), `core.group`, OIDC tokens | default `OpaqueCall` |
| `@actions/io`, `@actions/glob`, `@actions/cache`, `@actions/artifact`, `@actions/tool-cache`, `@octokit/*` | external modules without a model (`OpaqueCall`) |
| `getBooleanInput`'s accepted values (YAML 1.2 core booleans) | the result is a `transform` of the input with no type |
| the `::set-output::` / `::save-state::` stdout fallback | not a runner-file operation (the stdout write of `info` etc. ends at `log`) |
| `addPath`'s immediate `process.env.PATH` update | later `PATH` reads in the same process do not see it |
