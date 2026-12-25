# Bash-to-JavaScript invocation

A shell command that runs a repository JavaScript file with Node.js (`node f.js args`, `nodejs f.js`, or a
node-shebang file executed directly) is bound to that file's program like an executed shell script
(the program side is the module's
[process summary](node-models.md#process-summaries)). Each JavaScript file is parsed and analysed once; every command
binds at its own site (the `ShellCommand`), and the traversal keeps the runs apart by call string. As in Node.js,
`argv` is `[node, abs f.js, a, b]`, the working directory is the shell's, and only exported variables are inherited.

## Which commands

`node` and `nodejs` (after the wrappers `command`, `exec`, `env`, `sudo`, …) are parsed as
`node [options] [script | -e code | -] [arguments]`:

| Command line | Result |
| --- | --- |
| `node f.js a b`, `node -- f.js a`, `node --no-warnings f.js a` | `CALLS_SCRIPT {mode: interpreter, interpreter: node, language: javascript}` to `File(f.js)`; `a`, `b` are its arguments |
| options with a separate value: `-r`/`--require`, `--import`, `--loader`, `-C`/`--conditions`, `--env-file`, `--input-type`, `--title`, `--inspect-port`, … (`NODE_VALUE`, from cli.md v24) | the value is skipped, the next word is the script (`node -r ./pre.js f.js "$A"` runs `f.js`); `--opt=value` is one word |
| `-r X`, `--require X`, `--import X`, `--require=X` | `X` recorded as `ShellCommand.props.preload`: loaded into the same process before the script, **not bound** |
| `-e`/`--eval`, `-p`/`--print` (and `-pe`, `-ep`) | inline code: no script file, `props.code`; arguments end `unsupported-language` ("inline code (-e/--eval) is not analysed") |
| `-` or no script operand | code from standard input (`props.code`) |
| `--test`, `--run`, `-c`/`--check`, `-i`, `-v`, `--version`, `-h`, `--help`, `--v8-options` | no script runs with the arguments (the test runner spawns files, `--run` runs a package.json script, `--check` only parses, informational options run nothing); `props.code` explains; no `CALLS_SCRIPT` |
| `./tool a`, `scripts/tool a` where `tool` has a node shebang (`#!/usr/bin/env node`) | `CALLS_SCRIPT {mode: execute, interpreter: shebang, language: javascript}`; bound exactly like `node tool a` |
| `bun f.js`, `deno f.js`, `tsx f.ts` | interpreter calls (`language: javascript` for deno / bun, whose process APIs differ): **not bound**, arguments end `unsupported-language`; no runner operations |

Unknown options without a value are skipped; an unknown option that takes a value would make its value look like
the script ([unsupported](../reference/javascript-unsupported.md#nodejs-and-processes)).

## Arguments

`node f.js w1 w2 …` binds word `i` (1-based, after the script) to the program's `ProcessArgument argv[i+1]`: shell
parameter `$N` of an executed script corresponds to `argv[N+1]` of a node process, since `argv[0]` is the node
executable and `argv[1]` the script.

| Word | Edge |
| --- | --- |
| a static or quoted word at position `i` | `Word -[FLOWS_TO {kind: value, via: ARGUMENT, call: enter, site: <ShellCommand>}]-> ProcessArgument argv[i+1]` of every module of the closure reading it; `definite` unless a spread word precedes it |
| `"$@"`, `$*`, an unquoted expansion that may split | `member` into every later index, `possible` |
| any word | also → `ProcessArgument @` (`process.argv` used as a whole), `possible` |

`argv[0]` and `argv[1]` get no inflow (backward end `platform`). An argument the program never reads ends
`unread-argument` ("not read by f.js"), or `unanalysed-preload` when the command preloads modules that might read it.

## Environment

The node process inherits the shell's **exported** environment. For each variable name the program's modules
read (`EnvironmentEntry` by name):

| Caller state | Edge into `EnvironmentEntry NAME` |
| --- | --- |
| an exported variable (`export X`, `declare -x`, a YAML `env:` name, which bash keeps exported) | its reaching definitions `-[FLOWS_TO {via: INHERITS, channel: environment, call: enter, site}]->` |
| a command-local assignment (`X=v node f.js`) | `v` → the entry (same props) |
| a name the caller never assigns | the caller's own inherited value: the inline script's YAML `EnvironmentEntry`, a shell file's own `EnvironmentEntry`, passed on (`INHERITS`) |
| an unexported shell variable | **nothing**; with an inherited value as well, the edge from that value is `possible` |

A program's assignments to `process.env` never return to the shell. A documented runner variable the caller does not
assign (`GITHUB_SHA`, `RUNNER_TEMP`, …) is bound from its `RunnerVariable` (`via: RUNNER`, with the site)
binds a script's free reads. `process.env[x]` with a computed name reads `EnvironmentEntry @`, which no invocation
binds by name (backward end `dynamic`).

## Standard streams

| Direction | Edge |
| --- | --- |
| the program writes stdout (`console.log`, `process.stdout.write`, `fs.writeFileSync(1, …)`) | `StandardStream stdout -[FLOWS_TO {via: STDOUT, call: exit, site}]->` the command's stdout, so `X=$(node f.js)`, a pipeline or `>> file` receive it |
| the command has an input (pipeline, heredoc, here-string, `<` redirect) and the program reads stdin (`process.stdin`, `fs.readFileSync(0)`) | the command's stdin `-[FLOWS_TO {via: STDIN, call: enter, site}]-> StandardStream stdin` |

stderr is not connected back (as for shell scripts). Unbound streams end at `log` (stdout written into the job log)
or start at `stdin`.

## Working directory

The process runs in the shell's current directory: the script's start directory (`working-directory` of the step)
joined with the command's static `cd` stack. The script path resolves against it like any
interpreter operand ([Script resolution](script-resolution.md#resolution)): static text, `$GITHUB_WORKSPACE/`
prefix, no absolute paths, never leaving the repository, any repository file accepted. The same directory anchors the
program's relative file paths in the runner layer (`cd sub && node w.js` writes `sub/rel.txt`;
[runner](javascript-runner.md#file-operations-and-paths)); a computed `cd` makes them unknown. A shell file run from
several directories resolves its `node` commands to each candidate (`ambiguousStart`, all bindings `possible`).

## Several invocations

Every command is its own site. Two runs of one module in a step (`node f.js "$A"; node f.js "$B"`), in two steps, or
in two jobs share every node of the module but bind and return only through their own site: `$A` never reaches the
second command's output. Nested runs compose: a workflow step runs `./scripts/run.sh`, which runs
`node scripts/nested.js`; the edges into the module carry the inner command as `site`, and the call string is
`[ShellCommand(./scripts/run.sh), ShellCommand(node scripts/nested.js)]` ([context](javascript-context.md#how-sites-compose)).

## Unresolved, unparsed and unbound targets

Forward ends of a word or exported variable given to a `node` command:

| Target | End |
| --- | --- |
| the script path is dynamic, absolute, outside the repository or absent from the snapshot | `unresolved-script` (an `UnresolvedReference {kind: interpreter}`) |
| a repository JavaScript file with a fatal syntax error, or not parsed (over 1 MiB, nesting) | `unparsed-script` |
| a parsed module that does not read this argument / variable | `unread-argument`; `unanalysed-preload` with `--require` / `--import` preloads |
| inline code, stdin, `--test`, `--run`, `--check` | `unsupported-language` with the reason in the detail |
| a `.ts`, `.py`, … operand, or deno / bun | `unsupported-language` |

## Example

```yaml
jobs:
  chain:
    env:
      TITLE: ${{ github.event.issue.title }}
    steps:
      - run: node scripts/args.js "$TITLE"
```

```js
// scripts/args.js
const title = process.argv[2];
console.log(title);
```

```text
EnvVar(TITLE) -SCOPES-> EnvironmentEntry(TITLE) -INHERITS-> ParamExp($TITLE) -SON-> DblQuoted -SON-> Word("$TITLE")
  -ARGUMENT {call: enter, site: ShellCommand(node scripts/args.js "$TITLE")}-> ProcessArgument(argv[2])   (scripts/args.js)
  -ARGV-> MemberExpression(process.argv[2]) -DECLARE-> VariableDeclarator(title) -REACHES-> Identifier(title)
  -STDOUT-> StandardStream(stdout) -STDOUT {call: exit, site}-> the command's stdout     ends: log (the job log)
```
