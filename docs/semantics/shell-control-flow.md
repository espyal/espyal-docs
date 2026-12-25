# Shell control flow and reaching definitions

Espyal does not build a separate control-flow graph for shell code. It computes reaching definitions by abstract
interpretation over the AST in execution order, which is enough to decide which assignment a read can see, and keeps
syntactic order apart from possible execution order where they differ (branches, loops, functions, subprocesses).

## State

Per point of a body (the script, a function, a sourced file): name → set of definitions, plus the function-local
names, exported names, the directory stack and a `dead` flag (after `exit` / `return`). A definition is one of:

| Definition | Value node |
| --- | --- |
| `X=v`, `export X=v`, `local X=v`, `declare X=v` | the `Assign` |
| `for X in …` | the `WordIter` (kind `member`) |
| `read X`, `mapfile`/`readarray` | the command's stdin stream (`member`) |
| `${X:=w}`, `((X=…))`, `let` | the expansion / arithmetic node |
| `printf -v X` | the command's stdout |
| after a call / `source` | a `CallOutput` (possible) |
| `unset X`, `local X` without a value | `UNSET` (no value) |
| entry | `ENTRY`: the value the body starts with (environment, caller, invoker) |

A name that is not in the state is `{ENTRY}`.

## Transfer

| Construct | Effect on the state |
| --- | --- |
| sequence | kill (replace the name's set) and gen |
| `if`/`elif`/`else`, `case` (including the no-match path), `a && b`, `a \|\| b` | each branch from a copy; union at the merge |
| `while`/`until`/`for`/C-style loops | iterate the body to a fixed point (sets only grow); at most 16 iterations, then a `SHELL_ANALYSIS_LIMIT` warning |
| subshell, `$( )`, `<( )`, pipeline elements, background, coprocess | analysed with a copy; the copy is discarded |
| `break [N]` / `continue [N]` | the state joins the exit / next iteration of the N-th enclosing loop (innermost by default; any of them when N is computed); the rest is dead |
| `set -- a b`, `set a b` | operand i defines `$i+1` (kill); `$@`/`$*` see all operands (possible) |
| `exit` | merges into the process's exit state; marks the rest dead (in a subshell: only the subshell) |
| `return` | merges into the function's / sourced file's exit state |
| function definition | not executed where it appears; its body is analysed separately |
| function call, `source` | possible definitions from the callee summary (union, no kill) |

A read is bound to every definition in its reaching set: `FLOWS_TO {via: REACHES}`, `definite` when exactly one
value-carrying definition reaches it, else `possible`. `ENTRY` in the set means the inherited value may be the one read
(bound later by the caller or environment: [YAML-to-Bash binding](yaml-bash-binding.md),
[script resolution](script-resolution.md)); `UNSET` contributes no value. A later unconditional assignment therefore
kills an earlier value (no path from the first assignment to a read after the second), and a conditional one
leaves both possible.

## Functions and sourced files: summaries

Each function body (and each sourced or executed shell file) is analysed **once** per pass from an empty state, with
`ENTRY` reads becoming lazily created `ImplicitInput`s and `$1…` `ShellParameter`s. Its summary is: free names,
non-local names it may assign (with their exit definitions), names it exports, names it may or always unsets,
parameters used, whether it uses stdin/stdout, and (for files) the functions it defines. Within a pass, functions are
analysed callee-first (post-order over the names each body calls) and use the current pass's summaries; across roots,
passes alternate caller-first and callee-first, so long call and `source` chains converge in a few passes. A call site binds the summary with call edges (`call: enter|exit`, `site` = the
calling `ShellCommand`):

- arguments → `$i` (enter; definite unless the body uses `shift` / `set --`, then possible), all arguments → `$@`/`$*`
  (possible);
- the caller's reaching definitions of each free name → the callee's `ImplicitInput` (enter, `via: BINDS`);
- the callee's exit definitions → `CallOutput(name)@site` (exit, possible, `via: RETURNS`), then a possible definition
  in the caller; names the callee may unset add an `UNSET` definition, names it always unsets are killed; names it
  exports become exported in the caller;
- a `"$@"` / `$*` / `"${a[@]}"` argument binds to every parameter from its position on (possible, `member`);
- `source f` without arguments passes the caller's own positional parameters to the file's;
- the callee's stdout → the call's stdout (exit), the call's stdin → the callee's stdin (enter).

Whole-root passes repeat until every summary (and, across files, every file's start directories and invocation modes)
is stable, at most 8 passes, then `SHELL_ANALYSIS_LIMIT`. Recursion terminates: summaries are reused, bodies are never
inlined, and the traversal refuses to re-enter a site already on its call string.

## What is not claimed

- No path feasibility: conditions are not evaluated; both branches are always possible.
- `set -e` / `pipefail` early exits are not modelled (over-approximation).
- `eval`, `trap`, aliases and `source` of a computed path are boundaries, not analysed.
- Arrays are whole values (no per-index definitions).
- Functions are resolved by name across the root regardless of definition order; functions of sourced files are
  callable anywhere in the sourcing root (flow-insensitive).

Termination and bounds are reported, never silent: `SHELL_ANALYSIS_LIMIT` diagnostics, and
the traversal's own `incomplete` list.
