# Node.js API models

What the Node.js process and its builtin modules do with values, as graph nodes and flows.
Value semantics only: which inputs become part of which result, and how. The models follow the
[Node.js documentation](https://nodejs.org/api/). The
GitHub Actions toolkit models are on [their own page](actions-toolkit.md).

## How models are found

Through bindings only, never by a bare function name:

- a global model applies to a value whose reference resolves to the **unshadowed** Node.js global (`process`,
  `console`, `JSON`, `Buffer`, …; `REFERS_TO {resolution: global}`). A local variable named `process` is not the
  global;
- a module model applies to the value of an import or `require` of its **specifier** (`fs`, `node:fs`, `fs/promises`,
  `child_process`, `path`, `os`, `@actions/core`, …): `const {readFileSync: r} = require("fs"); r(p)` is modelled,
  `readFileSync(p)` from nowhere is an unresolved call;
- the member path read from it is tracked (`process.env.X` → `["env", "X"]`, `fs.promises.readFile` →
  `["promises", "readFile"]`, a computed key as `*`), also through destructuring and variables;
- a reference a direct `eval` may shadow keeps its models with `possible` certainty.

A call or member read no model handles falls back to the default: `CALLS` to the API's `ExternalReference` and an
[`OpaqueCall`](javascript-dataflow.md#unknown-calls).

## Process nodes

The process's inputs and outputs are semantic nodes of the module that reads or writes them, `DERIVED_FROM` its
`Program`, id `nodeId(type, "javascript", <module file>, <key>)` (one per module and key; no `DECLARES`):

| Node | Key / name | Props |
| --- | --- | --- |
| `ProcessArgument` | argv index: `0` (node), `1` (the script), `2`… (user arguments), or `@` (the whole array); name `argv[i]` / `argv` | `index`; `actionArgv: true` in a JavaScript action's modules |
| `EnvironmentEntry` | the variable name, or `@` (read by computed name or as a whole) | – (the type, `language: javascript`) |
| `StandardStream` | `stdin`, `stdout`, `stderr` | `stream` |

Process inputs belong to the **process**, not the module: an entry module's [process summary](#process-summaries)
collects them over its whole local import closure, so a helper's `process.env.X` is bound where the entry is invoked.
A flow between a process node and code inside a function crosses the function's invocations: it is sited with the
function's call sites, like a module variable read in a function.

## process

| Expression | Model |
| --- | --- |
| `process.argv[i]` | `ProcessArgument i` → the read (`via: ARGV`, `value`); a string |
| `process.argv`, used as a whole | `ProcessArgument @` → the read (`value`) |
| `process.argv[k]` with computed `k` | `ProcessArgument @` (`member`) |
| `process.argv.length` | `ProcessArgument @` (`size`) |
| `process.argv.slice(k)` | keeps the offset: `const [a, b] = process.argv.slice(2)` binds `argv[2]` and `argv[3]`; other array methods by the builtin table |
| `process.env.X`, `process.env["X"]`, `const {X} = process.env` | `EnvironmentEntry X` → the read (`via: ENV`, `value`); a string |
| `process.env[k]` with computed `k`, `{...process.env}`, `process.env` passed to a call | `EnvironmentEntry @` (`member` / `value`): no invocation binds it by name; backward end `dynamic` |
| `process.env.X = v` | `v` → `EnvironmentEntry X` (`ENV`, possible); a computed name writes `@`. Every read of a written name (of every name, after a computed or whole-object write) anywhere in the analysed code becomes `possible`: the inherited value may have been replaced |
| `process.stdin` | `StandardStream stdin` → the read (`STDIN`) |
| `process.stdin.on("data", cb)` / `.once` | `cb`'s first parameter ← stdin (`STDIN`, at the call's site) |
| `process.stdout.write(v)`, `process.stderr.write(v)` | `v` → `StandardStream stdout` / `stderr` (`STDOUT`) |
| `process.cwd()` | no inflow; backward end `working-directory`; anchors relative file paths ([paths](#paths)) |
| `process.chdir(d)` | no value; relative paths of file operations after it (or of any operation, if the `chdir` is in a function) become unknown |
| `process.exit(code)` | the exit code only |
| other members | the default (a `member` of `process`, or an `OpaqueCall`) |

A write to `process.env` flows into the writing **module's** own `EnvironmentEntry`, so it reaches that module's
reads of the name (in any order: the entry is one node); other modules of the same process only see their reads
weakened to `possible`. A child process started afterwards is not given it (its environment is not modelled), and
nothing returns to an invoking shell.

## Standard streams

| Call | Stream | Kind |
| --- | --- | --- |
| `console.log`, `console.info`, `console.debug` | stdout | `value` with one argument, `interpolate` with several (formatted into one line) |
| `console.error`, `console.warn`, `console.trace` | stderr | as above |
| `process.stdout.write`, `process.stderr.write` | stdout / stderr | `value` |
| `fs.writeFileSync(1 \| 2 \| "/dev/stdout" \| "/dev/stderr", v)` | stdout / stderr | `value` (`STDOUT`) |
| `fs.readFileSync(0 \| "/dev/stdin")` | stdin → the result | `value` (`STDIN`) |

A file descriptor is a **number**: the string `"1"` names a file `1` in the working directory. Where an invoker
captures the stream (`$(node f.js)`, a pipeline), stdout flows back to it ([Bash to JavaScript](bash-javascript.md));
otherwise it ends at `log` (the job log). Other `console` methods (`dir`, `table`, …) are not modelled (default).

## fs

`fs`, `node:fs`, `fs/promises`, `node:fs/promises`, `fs.promises.*`:

| Function | Node | Flows |
| --- | --- | --- |
| `readFileSync`, `readFile` (callback), `createReadStream`; promises `readFile` | `FileRead` (`DERIVED_FROM` the call, props `api`, `base`, `path`; name = the static path) | path argument → `FileRead` (`selector`, `channel: path`); `FileRead` → the call (`MODEL`), or → the callback's data parameter (second) at the call's site |
| `writeFileSync`, `writeFile`, `appendFileSync`, `appendFile`, `createWriteStream`; promises `writeFile`, `appendFile` | `FileWrite` (props `api`, `append`, `base`, `path`) | path → `FileWrite` (`selector`, `channel: path`); data → `FileWrite` (`value`, `ARGUMENT`, `channel: file`); a callback is called with no values |

`readFileSync(p, "utf8")` (an encoding) gives a string. A read of the file at `process.env.GITHUB_EVENT_PATH` is the
event payload: the synthetic `ContextProperty github.event` flows into the `FileRead` (`MODEL`), and no runner
file operation is recorded for it. Every other `FileRead` / `FileWrite` is recorded per module as a file
operation (`JsFileOperation`: node, kind `read` / `write` / `append`, path, written content segments, whether it is
conditional, order) and handed to the runner layer per invocation ([runner integration](javascript-runner.md)).
Backward, a `FileRead` whose only inflows are selectors is the origin `file-content` (the content comes from the
file, not from the path literal), unless a runner file version flows in. Other `fs` functions (`readdirSync`,
`existsSync`, `copyFileSync`, `rmSync`, …) are the default (`OpaqueCall`; their file effects are not modelled).

## Paths

A file operation's path is described as far as it is static (`JsPathRef`), from literals, template literals and `+`
with static parts, single-assignment variables, `path.join` / `path.resolve` of static parts, `__dirname`,
`process.cwd()` and the environment variables below:

| Path text | `base` | `text` |
| --- | --- | --- |
| exactly `process.env.GITHUB_OUTPUT` / `GITHUB_ENV` / `GITHUB_PATH` / `GITHUB_STEP_SUMMARY` / `GITHUB_STATE` | `runner-file` | the variable name |
| `${process.env.GITHUB_WORKSPACE}/x`, `RUNNER_TEMP`, `HOME` | `workspace`, `runner-temp`, `home` | normalised `x` (leaving the directory: unknown) |
| `path.join(__dirname, "x")`, `__dirname + "/x"` | `workspace` | the module's directory joined with `x` (`relativeTo: dirname`) |
| a relative static path, `path.resolve("x")`, `path.join(process.cwd(), "x")` | `workspace` | `x`, relative to the process's working directory (`relativeTo: cwd`, joined per invocation by the runner adapter) |
| an absolute static path | `absolute` | normalised |
| anything else, a path after `process.chdir`, a path built on another variable or a runner file | `unknown` | null, with `reason` ("path not static", "path from environment variable X", "working directory changed by process.chdir", …) |

## os, path

`os.*` (`os`, `node:os`): facts about the machine; results have no inflow (backward end `platform`). `path.*`: the
builtin [transform table](javascript-dataflow.md#builtin-models) (every argument's text is part of the result), plus
the static path tracking above for `join` and `resolve`.

## Child processes

`child_process.exec`, `execSync`, `execFile`, `execFileSync`, `spawn`, `spawnSync`, `fork`, and `@actions/exec`
`exec`, `getExecOutput`:

| Element | Model |
| --- | --- |
| node | `ChildProcess` (`DERIVED_FROM` the call, props `api`, `shell: true` for `exec` / `execSync`) |
| command, arguments array, other options | → `ChildProcess` (`ARGUMENT`, `channel: argument`) |
| the `env` option of an options object | → `ChildProcess` (`channel: environment`): it replaces the child's environment |
| the result, and the `exec` / `execFile` callback's `(error, stdout, stderr)` | no inflow: backward end `child-process` |

Command strings are **never parsed**: a shell command given to `exec` is not handed to the Bash frontend, and an
argument vector is not interpreted. Forward, values end at `child-process` ("its command is not parsed; run by a
shell" for `exec`/`execSync`). The child's environment is not modelled (it would inherit the process environment
when no `env` option is given).

## Process summaries

Each parsed module, as a possible entry, has a process summary: the ids of
the `ProcessArgument` nodes by argv index, `EnvironmentEntry` nodes by name (not `@`), and the `stdin` / `stdout`
streams of every module in its **local import closure** (the module and the repository modules it imports,
transitively), plus `shebang` (the file has a node shebang, so it can be run directly). The shell analysis binds a
`node f.js` command or a shebang execution to that summary at the command's site ([Bash to JavaScript](bash-javascript.md)),
and a JavaScript action binds its inputs and environment the same way ([JavaScript actions](javascript-actions.md)).
