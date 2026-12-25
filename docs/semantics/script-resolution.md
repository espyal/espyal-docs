# External script resolution and interprocedural shell flow

Shell commands that run or source a repository file, or hand one to another interpreter, are resolved to that file and
bound at the command like a function call. Each repository file is parsed and analysed once;
every invocation binds at its own site, and the traversal keeps invocations apart by call string.

## Which commands

| Form | Mode |
| --- | --- |
| `bash x.sh`, `sh x.sh`, `dash x.sh`, `./x.sh`, `dir/x.sh`, `$GITHUB_WORKSPACE/x.sh` | `execute` (a child process) |
| `source x.sh`, `. x.sh` | `source` (the caller's process) |
| `python x.py`, `node x.js`, `ruby x.rb`, … (`INTERPRETERS`) with a file operand | `interpreter` ([Bash to JavaScript](bash-javascript.md#which-commands)) |
| `./tool` with a node shebang | `execute` of a JavaScript program (`language: javascript`) |
| `bash -c …`, `bash -s …`, a shell reading stdin, `python -c` / `-m` / `-e` | not a file invocation (`eval` / inline code ends); shell options taking an argument (`-o`, `+o`, `-O`, `+O`, `--rcfile`, `--init-file`) are skipped, `--` ends options |

## Resolution

1. **Path text**: static text only. Two prefixes are understood: `$GITHUB_WORKSPACE/…` (the repository root) and, in a
   composite action step, `$GITHUB_ACTION_PATH/…` (the action's directory); either variable must be unreassigned.
   Otherwise: unresolved "dynamic path".
2. **Refused**: absolute paths and `~`; a bare name executed without `/` (looked up in `PATH`, not in the workspace).
3. **Base directory**: the script's start directory joined with the command's static `cd` stack.
   - Inline script: its step's static `working-directory` (relative to the workspace = the repository root;
     `defaults.run.working-directory` of job and workflow apply); an expression or absolute value makes it unknown.
   - Composite action step: the workspace root, not the action directory.
   - Shell file: every directory it is invoked from (collected across passes); none → "the script is run by no
     analysed command".
   - Function bodies: unknown (relative calls inside functions stay unresolved).
4. **Normalise**; leaving the repository root → unresolved "path leaves the repository". Symlinks are never followed
   (discovery skips them).
5. **Target**: `execute` / `source` need a discovered shell `File` (`<p> is not a shell file`, `no file <p> in the
   repository` otherwise); `interpreter` accepts any path in the repository snapshot (a repository `File` with the
   interpreter's language and no AST is created).

Result: `ShellCommand -[CALLS_SCRIPT {mode, interpreter, language?, workspace: "assumed-checkout"}]-> File`, or one
`UnresolvedReference {kind: script | source | interpreter, reason}` per site. `workspace: "assumed-checkout"`: the
file exists in the repository snapshot; whether it exists in the runner's workspace (a checkout step, generated or
deleted files, another ref) is not established, and every path through the call says so (`workspace` on the path
edge).

## Execute (child process)

At the calling command (`site`):

- static argument words → the file's `ShellParameter($i)` (enter, definite), all → `$@`/`$*` (possible); `$0` from
  the path word;
- the caller's **exported** reaching definitions of each name the file reads freely (and the command's `X=v`
  assignments) → the file's `EnvironmentEntry(NAME)` (enter, `via: INHERITS`, channel `environment`); for an inline
  caller, names it does not define pass on from its own YAML `EnvironmentEntry`; for a shell-file caller, from its
  own `EnvironmentEntry`; runner variables bind directly to `RunnerVariable` inside the file;
- the call's stdin → the file's stdin (enter); the file's stdout → the call's stdout (exit);
- the child's assignments never return; unexported variables never reach.

A file invoked from several start directories resolves its own relative calls against each; such a site's call edges
are `possible` and its `CALLS_SCRIPT` edges carry `ambiguousStart: true` (the start directory is not part of the
invocation context).

## Source (same process)

- the caller's reaching definitions (exported or not) of each name the file reads freely → the file's
  `ImplicitInput(NAME)` (enter, `via: BINDS`);
- the file's exit definitions → `CallOutput {provider: source}(NAME)@site` (exit, possible, `via: RETURNS`), possible
  definitions after the `source` in the caller;
- functions the file defines are callable in the caller and bind at the caller's site;
- the file's exports become exported in the caller (they reach child processes started after the `source`); its
  unsets kill or weaken the caller's definitions;
- without arguments, the caller's positional parameters are the file's.

## Nesting and contexts

Call strings stack across every invocation kind: workflow step → composite action step → `./x.sh` → function →
`./y.sh` gives a path whose nodes carry `[Step, ShellCommand, ShellCommand, …]` contexts. Two invocations of one
file with different arguments return each value only to its own caller (`X=$(./echo.sh "$P")` and
`Y=$(./echo.sh "$Q")`). A self-invoking script terminates with the traversal's recursion marker.

A three-file chain:

```text
 .github/workflows/release.yml            scripts/extract.sh                     scripts/lib/fmt.sh
 ─────────────────────────────            ──────────────────                     ──────────────────
 env: PR_BODY: ${{ …pull_request.body }}
 EnvVar(PR_BODY) → EnvironmentEntry
 run: ./scripts/extract.sh "$OUT"  ──enter [cmd]──▶ EnvironmentEntry(PR_BODY)
   (CALLS_SCRIPT execute)                          → ${PR_BODY:-} → printf | sed
                                                   → notes=$(…)
                                                   source lib/fmt.sh  ──enter──▶ ImplicitInput(notes) → fmt …
                                                                       ◀─exit── CallOutput(formatted)@source
                                                   printf … >> "$GITHUB_ENV"     GITHUB_ENV record
```

## JavaScript targets

`node f.js`, `nodejs f.js` and a node-shebang file executed directly resolve exactly like other interpreter operands
(the rules above), to the JavaScript `File` (`CALLS_SCRIPT {mode: interpreter, interpreter: node,
language: javascript}`, or `{mode: execute, interpreter: shebang, language: javascript}`). When the file is a parsed
module, the command binds its arguments to `argv[i+1]`, its exported environment to the program's
`EnvironmentEntry`s and its streams, at the command's site ([Bash-to-JavaScript invocation](bash-javascript.md)); the
argument continues into JavaScript (`unread-argument`, `unanalysed-preload`,
`unparsed-script` or `unresolved-script` when it stops). Options with a value (`--require x`, `-C cond`) are skipped
before the script operand; `-e`, `-p`, `-`, `--test`, `--run` and `--check` run no script file. `deno` and `bun`
targets (`language: javascript`) are not bound.

## Unsupported languages

`CALLS_SCRIPT {mode: interpreter, language}` to a repository `File {language: python | typescript | …}` with no AST
(JavaScript since [above](#javascript-targets)). The command keeps the executable identity, its arguments and environment, the resolved source path and its
invocation context; arguments end `unsupported-language` naming the file.
