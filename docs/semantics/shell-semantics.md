# Shell semantic model

What a parsed shell script declares and does, as semantic nodes over the bash AST. Every
node is `layer: semantic`, `language: bash`, with exactly one `DERIVED_FROM` to the bash AST node it was read from
(same file, same offsets), id `nodeId(Type, "bash", <AST id>, <qualifier>)`. Identities (variables, parameters) are kept
apart from values: values flow from definitions to reads, never through a `ShellVariable` node.

## Node types

| Type | Derived from | Declared / contained by | Props |
| --- | --- | --- | --- |
| `ShellProcess` | the script root `File`, `Subshell`, `CmdSubst`, `ProcSubst`, each element of a multi-command pipeline, a background `&` statement, a `CoprocClause` | parent process `-[CONTAINS]->` child; `Script -[EXECUTES]-> script process` (inline) | `kind`: `script`, `subshell`, `substitution`, `process-substitution`, `pipeline`, `background`, `coprocess`; the script process: `errexit`, `pipefail` when set |
| `ShellFunction` | `FuncDecl` | the process it is defined in (`DECLARES`, key = name) | name |
| `ShellCommand` | `CallExpr`, `DeclClause`, `LetClause` | its process or function (`CONTAINS`) | name (static command name after wrappers `command`, `exec`, `builtin`, `sudo`, `nohup`, `env`), `kind`, `argc`, `args` (static words, null where computed), `path` and `language` for scripts and interpreters, `evaluates`, `cwd` |
| `ShellVariable` | its first occurrence | the program process, or the function for `local` (`DECLARES`, key = name) | name, `scope` (`program`, `function-local`), `exported` |
| `ShellParameter` | the root or the `FuncDecl` | the script process / function (key `$1`, `$@` …) | name (`$1`), `index` (`0`…`n`, `@`, `*`, `#`, `?`, `$`, `!`, `-`) |
| `StandardStream` | the command's or process's AST node | its command / process / function (key `stdin`, `stdout`, `stderr`) | name and `stream` |
| `FileWrite` | a `>`/`>>`/`&>` `Redirect`, or a `tee` operand | its command | `path` (static text or null), `append`, `fd`, `target` (a `RunnerVariable` id when the path is exactly `$GITHUB_OUTPUT`, `$GITHUB_ENV`, `$GITHUB_PATH`, `$GITHUB_STEP_SUMMARY` or `$GITHUB_STATE`, unreassigned) |
| `FileRead` | a `<` `Redirect`, or a `cat` operand | its command | `path`, `fd` |
| `ImplicitInput {context: shell}` | the `FuncDecl` / sourced file root | the function / sourced file's process | name: a variable the body reads before defining it, bound by each caller |
| `CallOutput {provider: function \| source}` | the call | the calling command | name: a variable the callee may set, a possible definition after the call |
| `EnvironmentEntry` | a shell file root | the file's script process | name: one variable of the inherited environment of an executed shell file, bound by each invoker |

Reused from `ImplicitInput`, `CallOutput`, `EnvironmentEntry` keep their meaning (a value received from or
returned to an invoker), now also for shell bodies. Synthetic `RunnerVariable` identities: see
[YAML-to-Bash binding](yaml-bash-binding.md#runner-variables).

Command kinds: `assignment` (no command word), `builtin`, `function` (a function of the script or of a sourced file),
`source` (`source`, `.`), `script` (a path to run: `./x`, `dir/x`, `bash x`, `sh x`, `dash x`), `interpreter` (`node`,
`python`, `python3`, `ruby`, `perl`, `php`, `deno`, `bun`, `tsx`, `pwsh`, … — the list is `INTERPRETERS`),
`external` (any other program), `dynamic` (a computed command word). `evaluates: true` marks code evaluation (`eval`,
`trap`, `alias`, `bash -c`, a shell reading code from stdin).

Access is recorded as `ShellCommand -[READS {access: <ParamExp id>}]-> ShellVariable`,
`ShellCommand -[WRITES {access: <Assign id>, commandLocal?, unset?}]-> ShellVariable` (from the process when no
command encloses the access).

## Variables, scopes and dynamic scoping

Bash is dynamically scoped; Espyal does not reuse JavaScript's lexical rules:

| Kind | Model |
| --- | --- |
| shell-local variable | a program-scope `ShellVariable`; its definitions reach later reads in the same process only |
| exported variable | the same identity with `exported: true` (`export X`, `export X=v`, `declare -x`); reaches child processes started after the export. A variable inherited from the step's YAML `env:` is exported from the start (bash keeps the export attribute of inherited variables, also after a plain reassignment) |
| command-local environment (`X=v cmd`) | in that command's environment only; never reaches a later statement (`WRITES {commandLocal: true}`) |
| function-local (`local`, `declare` in a function) | a function-scope identity; invisible to the caller after return |
| inherited process environment | inline script: the step's YAML `EnvironmentEntry`s and `RunnerVariable`s; shell file: its own `EnvironmentEntry`s bound per invoker |
| function's free variables | the caller's value at each call (dynamic scoping): an `ImplicitInput {context: shell}` of the function bound at every call site |
| positional parameters | `ShellParameter` of the script (bound by each invoker's arguments) or of the function (by each call's arguments) |

Same-named variables in different bodies or processes are never connected by name: values move only along
reaching-definition, call and environment edges.

## Processes and environment inheritance

A **child process** (a subshell `( … )`, `$( … )`, `<( … )`, each element of a pipeline, `&`, a coprocess, an executed
script) starts with a copy of its parent's state: it reads the parent's variables, but nothing it assigns, exports,
`cd`s or `unset`s reaches the parent. For an **executed shell file** the copy is restricted to
the environment: only exported variables and the command's own `X=v` assignments reach the child (its
`EnvironmentEntry`s); unexported ones never do. **Sourcing** (`source`, `.`) runs the file in the caller's process:
the file reads every caller variable, exported or not, and its assignments come back to the caller.

Standard streams: each command has its own `stdin`/`stdout`/`stderr`; a pipeline connects `stdout(i) → stdin(i+1)`;
a script's top-level `stdout`/`stderr` are the job log (forward end `log`; workflow commands such as `::set-output::`
are not interpreted). `$?` is the exit status (origin `status`).

## Working directory

`cd`, `pushd`, `popd` with static operands update a directory stack recorded on every following command
(`props.cwd`, relative to the script's start directory); a computed `cd "$D"` makes it `unknown`. Subshell changes do
not leak. Function bodies start with an unknown directory. Used by [script resolution](script-resolution.md).

## Exit status and options

`exit` ends the script (inside a subshell: only the subshell); `return` ends the function or sourced file. `set -e`,
`set -o pipefail` and `set -u` are recorded on the script process (`errexit`, `pipefail`), not modelled: Espyal does
not prune paths after a failing command, so flows are over-approximated rather than lost. `shopt`, aliases and `trap`
are not modelled (`trap` and `alias` are code-evaluation boundaries).
