# Bash and shell scripts

Espyal parses inline `run:` scripts and repository shell files into native Bash / POSIX shell syntax trees, analyses
their control flow and data flow, and connects them to the workflow that runs them. Nothing is executed. This page
covers which scripts are parsed, how they appear in the graph, and which shell features are analysed.

| Page | Contents |
| --- | --- |
| [Expression interpolation and source mapping](shell-interpolation.md) | `${{ }}` in scripts: masking, Interpolation nodes, quoting and syntax context, offsets |
| [Shell semantic model](../semantics/shell-semantics.md) | Processes, commands, variables, parameters, streams, files; process and environment inheritance |
| [Shell control flow](../semantics/shell-control-flow.md) | Reaching definitions, branches, loops, functions, subprocesses, bounds |
| [Shell data flow](../semantics/shell-dataflow.md) | `READS`/`WRITES`/`FLOWS_TO` in shell code: kinds, vias, streams, boundaries |
| [YAML-to-Bash binding](../semantics/yaml-bash-binding.md) | Environment, interpolation and execution channels; runner variables |
| [External script resolution](../semantics/script-resolution.md) | `bash x.sh`, `./x.sh`, `source`, `.`, interpreters; execute vs source; nested calls |

## Parser

Scripts are parsed with [`sh-syntax`](https://github.com/un-ts/sh-syntax) 0.8.7, a WebAssembly build of mvdan/sh (the
parser behind `shfmt`). Every database records the version as `Meta.shellParser`.

## AST representation

Every node sh-syntax produces becomes one row of the `Node` table: `layer: "ast"`, `language: "bash"`, `type` = the
parser's own type name (46 types: `File`, `Stmt`, `CallExpr`, `Word`, `Lit`, `DblQuoted`, `SglQuoted`, `ParamExp`,
`CmdSubst`, `ArithmExp`, `BinaryCmd`, `IfClause`, `WhileClause`, `ForClause`, `CaseClause`, `FuncDecl`, `Subshell`,
`Block`, `Redirect`, `Assign`, `DeclClause`, `TestClause`, `Comment`, …).

| Aspect | Rule |
| --- | --- |
| Children | `SON {key, idx}`: `key` = the native field (`stmts`, `cmd`, `args`, `parts`, `redirs`, `hdoc`, …), `idx` = array index or -1. Wrapper objects under `ParamExp` are flattened (`exp.word`, `repl.orig`, `slice.offset`) |
| Scalars | `props` (booleans, numeric operators plus their enum name `opName`, e.g. `AppOut` for `>>`) |
| Values | `value` = `Lit.value`, `SglQuoted.value`, `Comment.text` (raw source text) |
| Token positions | `props` as file UTF-16 offsets (`opPos`, `lparen`, `valuePos`, …), dropped when absent or unmappable |
| Root | the native `File` type (`layer: ast`, `language: bash`: not the repository-layer `File`), `props.dialect` (`bash` / `posix`) |
| Ids | `nodeId(type, "bash", rootKey, structuralPath)`; `rootKey` = the `Script` id (inline) or the file path; path like `r/stmts/0/cmd/args/1` |
| Locations | UTF-16 offsets into the file; sh-syntax's UTF-8 byte offsets converted from the parsed string. Inline scripts are mapped back through the YAML scalar with explicit precision ([source mapping](shell-interpolation.md#source-mapping)) |
| Tree | an inline script's root hangs under its `run:` `Scalar` (`SON {key: "script", idx: -1}`), as expression ASTs hang under theirs (`key: "expression"`): one AST tree per YAML file. A shell file: repository `File {language: bash}` `-[CONTAINS]->` root |
| Comments | kept (`Comment` under `Stmt.comments` / `lastComments`); a shebang is a `Comment` |
| Heredocs | `Redirect {op: Hdoc / DashHdoc}` with `word` (delimiter) and `hdoc` (body `Word`; with an unquoted delimiter its parts are expansions with exact locations; quoted: one `Lit`) |
| Errors | sh-syntax returns no partial tree: a `ParseError`, dialect error or `RangeError` (pathological nesting) becomes a `SHELL_SYNTAX` diagnostic (severity error) at the mapped position and `props.parseError` on the `Script` / `File`; the script stays opaque |

A heredoc body `Word`, its parts and their token positions end at the start of the delimiter line (`precision: span` when it cannot be found). A
heredoc statement in a pipeline can still extend past its parent's range, so containment is never assumed from
ranges.

## Effective shell

GitHub runs a `run:` script with the step's `shell`, else `defaults.run.shell` of the job, else of the workflow
([workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax)). Every `Script`
gets `dialect`, `support` (`bash`, `posix`, `unsupported`, `ambiguous`) and `shellReason`:

| Setting | Result |
| --- | --- |
| unspecified, Linux/macOS runner | `bash` ("bash -e {0}"; GitHub falls back to `sh` when bash is not installed: recorded in the reason, analysed as bash) |
| unspecified, `runs-on` label containing `windows` | `unsupported` (the Windows default is `pwsh`) |
| unspecified, `runs-on` is an expression | `ambiguous` |
| `bash` | `bash` (`bash --noprofile --norc -eo pipefail {0}`) |
| `sh` | `posix` (`sh -e {0}`), parsed with the POSIX variant |
| `pwsh`, `powershell`, `cmd`, `python` | `unsupported` |
| custom template `prog … {0}` | by the program's basename (after `env`): `bash` → bash, `sh`/`dash` → posix, else unsupported |
| a `shell` containing `${{` | `ambiguous` |
| composite action step without `shell` | `unsupported` (metadata syntax: "Required if `run` is set") |

Unsupported and ambiguous scripts are not parsed: a `SHELL_UNSUPPORTED` diagnostic (severity info) with the reason, and
the `Script` stays an opaque boundary (`opaque: true`). Parsed and analysed scripts get `opaque: false`.

Repository shell files: discovered by extension (`.sh`, `.bash`) or, for extensionless files of at most 1 MiB, a
shell shebang (`#!/bin/bash`, `#!/usr/bin/env sh`, …). Dialect: shebang `sh`/`dash`/`ash` → posix, `bash` → bash; no
shebang → bash (`dialectFrom: "extension"`). zsh / ksh shebangs → a `File` node with an info diagnostic and no parse.
How a file is *invoked* (e.g. `sh x.sh` of a bash file) is recorded on the call (`CALLS_SCRIPT.props.interpreter`);
the file is parsed once in its own dialect.

## Supported and unsupported features

| Supported (parsed and analysed) | Parsed, analysed approximately | Parsed, not analysed (explicit boundary) |
| --- | --- | --- |
| simple commands, assignments, `export`/`declare`/`local`/`readonly`/`unset`, `X=v cmd`, `set --` | arrays (whole-value), `mapfile`/`readarray`, `getopts` (not bound), `shift N` (later parameters become a union) | `eval`, `bash -c`, `bash -s`, `trap`, `alias`, a shell reading code from stdin (`eval` end) |
| quoting (single, double, `$'…'`, `$"…"`), parameter expansions (`:-`, `:=`, `:+`, `:?`, `#`, `%`, `/`, `^`, `,`, `:o:l`, `#X`, `!X`) | `${!X}` (selector, value dynamic), brace expansion (kept as a literal) | dynamic command names (`$CMD args`: `dynamic-command`) |
| command substitution, process substitution, arithmetic (`$(( ))`, `(( ))`, `let`) | `>(cmd)` input, `exec` redirections that persist, `\|&` stderr | external programs (`external-command`), interpreters (`unsupported-language`) |
| pipelines, `&&`/`\|\|` lists, `if`/`elif`/`else`, `case`, `for`, `while`/`until`, C-style `for`, `break`/`continue [N]`, subshells, groups, background `&`, coprocesses | `exit` inside a function (as `return`), `case` fall-through `;&` (not modelled) | `set -e`/`pipefail` (recorded on the script process, not modelled), `shopt`, aliases |
| functions (`f() {}`, `function f {}`), positional parameters, `$@`/`$*`, `local`, dynamic scoping, recursion (summaries) | sourced functions (callable anywhere in the sourcing script) | zsh, ksh, fish (files and custom shells) |
| redirections, heredocs, here-strings, `read`, `echo`/`printf`, `tee`/`cat` file operands, a documented filter list | `cd`/`pushd`/`popd` (static paths only) | programs that write runner files themselves (records written by the script are analysed: [runner state](../semantics/runner-lifecycle.md)) |
