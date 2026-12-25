# Shell data flow

`READS`, `WRITES` and `FLOWS_TO` in shell code use the common vocabulary ([data-flow semantics](../architecture/data-flow.md)):
every `FLOWS_TO` has `kind`, `certainty` and `via`; call edges carry `call: enter|exit` and `site`. Values move only
along a justified relationship; never between same-named variables by name, and never from an opaque program's
arguments to its output.

## Value nodes

Bash AST nodes are the values of sub-expressions, as expression AST nodes are in `Word` and its parts (`Lit`,
`SglQuoted`, `DblQuoted`, `ParamExp`, `CmdSubst`, `ArithmExp`, `ProcSubst`), `Assign` (the value assigned), arithmetic
nodes. Semantic nodes carry values across commands and processes: `StandardStream`, `FileWrite`, `FileRead`,
`ShellParameter`, `ImplicitInput`, `CallOutput`, `EnvironmentEntry`. Literal-only words are `constant` origins with no
edges of their own (a literal part flows only inside a word that also has a dynamic part).

## Edges

| `via` | From → to | Kind |
| --- | --- | --- |
| `REACHES` | a definition (`Assign`, `WordIter`, stream, `CallOutput`, `ImplicitInput`, parameter, entry) → a read (`ParamExp`, arithmetic name) | `value`, or the read's kind (`size`, `transform`, …) |
| `SON` | word part → `Word`; `DblQuoted` part → `DblQuoted`; `Assign` value → `Assign`; operand → operation | `value` (one part) / `interpolate` (several parts), operator kinds below |
| `ARGUMENT` | argument `Word` → the command (an end), its stdout (`echo`, `printf`), a parameter (functions, scripts) | `value` / `transform` (printf format) |
| `STDOUT`, `STDIN` | stream → stream (pipelines, `$( )`, function and script calls, `>`/`>>`/`tee` writes, `<` reads) | `value` |
| `FILTER` | stdin → stdout of a filter (`cat`, `tee`, `tr`, `head`, `tail`, `cut`, `sort`, `uniq`, `grep`, `sed`, `awk`, `jq`: the `FILTERS` list) | `transform`, possible |
| `REDIRECT` | a computed path word → its `FileWrite` / `FileRead` | `selector` |
| `CONDITION` | operands → a test (`[[ ]]`, `[ ]`, `test`, `case` word, `(( ))` condition) | `predicate` |
| `ENVIRONMENT` | a command-local `X=v` → the command (an end) | `value`, channel `environment` |
| `BINDS`, `RETURNS` | caller definition → callee `ImplicitInput` (enter); callee exit definition → `CallOutput` (exit) | `value`, possible on return |
| `INHERITS` | `EnvironmentEntry` → free read; caller exported definition → executed file's `EnvironmentEntry` (enter) | `value`, channel `environment` |
| `RUNNER` | `RunnerVariable` → free read | `value`, channel `environment` |
| `INTERPOLATES`, `SPLICES` | `Expression` → `Interpolation` → covering AST node | `interpolate`, channel `command-text` |

Parameter expansion operators: `${X:-w}`, `${X:=w}`, `${X:+w}`, `${X:?w}` → `select` (possible) from `X` and `w`;
`${X#p}`, `${X%p}`, `${X/a/b}`, `${X^^}`, `${X,,}`, `${X:o:l}` → `transform`; `${#X}` → `size` (a new kind: the
length or count of the source); `${!X}` → `selector` (the value is the variable named by `X`: dynamic, no value flow).
Arithmetic → `transform`. An unquoted expansion in a word-splitting position (command arguments, `for … in`, redirect
targets) carries `split: true` on its edge: word splitting and pathname expansion may apply to the value; quoted
expansions do not.

## Streams and commands

- `echo` / `printf` arguments → that command's stdout; heredoc / here-string body → the command's stdin; `read X`
  from stdin; pipelines connect stdout to the next stdin; the stdout of the commands in `$( )` → the `CmdSubst`;
  `> f`, `>> f`, `tee f` → `FileWrite`; `< f`, `cat f` → `FileRead` → stdin / stdout.
- External programs and interpreters: arguments and environment end at the command (`external-command`,
  `unsupported-language`); their output is an opaque origin (`command-output`) wherever it is captured, with **no**
  inflow from their arguments. Filters additionally pass stdin to stdout (possible); with a file operand their output
  is an opaque origin too. `node` / `nodejs` running a parsed repository JavaScript file (and a
  node-shebang file run directly) is bound as a program ([Bash-to-JavaScript invocation](bash-javascript.md)).
- No command summary beyond the documented filter list and the builtins above is applied; none is a sanitiser.

## Boundaries

Forward (where a value stops): `external-command`, `unsupported-language` (names the resolved repository file when
known), `eval`, `dynamic-command`, `builtin`, `condition` (also tests and `case`), `file-write`, `runner-file` (a
`FileWrite` to `GITHUB_OUTPUT` / `GITHUB_ENV` / `GITHUB_PATH` / `GITHUB_STEP_SUMMARY` / `GITHUB_STATE`: the content is
not interpreted), `log`, `discarded` (`/dev/null`), `unread-variable`, `unread-argument`, `uncalled`,
`unresolved-script`, `unsupported-dialect`, `unparsed-script`, `ineffective-env`, `unmodelled`.

Backward (origins): `constant`, `status` (`$?`), `platform` (`$$`, `$!`, `$-`, runner variables), `caller`
(parameters, implicit inputs or environment entries no invoker binds), `file-content`, `command-output`, `stdin`,
`unbound`, `unknown-variable` (a read with no definition, no YAML env and no runner variable: possibly set through
`GITHUB_ENV` by an earlier step).

## Example

```yaml
- env: { NAME: "${{ github.head_ref }}" }
  run: |
    X=a
    X=b
    V=$(echo "$X" | tr a-z A-Z)
    echo "v=$V-$NAME" >> "$GITHUB_OUTPUT"
```

```text
Assign(X=a)                                     ends: unread-variable (killed by X=b)
Assign(X=b) -REACHES-> ParamExp($X) -SON-> DblQuoted -SON-> Word -ARGUMENT-> stdout(echo) -STDOUT-> stdin(tr)
  -FILTER (transform, possible)-> stdout(tr) -STDOUT-> CmdSubst -SON-> Word -SON-> Assign(V)
  -REACHES-> ParamExp($V) ... -ARGUMENT-> stdout(echo) -STDOUT-> FileWrite {target: RunnerVariable(GITHUB_OUTPUT)}   ends: runner-file
ContextProperty(github.head_ref) -> … -> EnvVar(NAME) -> EnvironmentEntry(NAME) -INHERITS-> ParamExp($NAME) -> … -> same FileWrite
```
