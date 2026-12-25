# Unknown and incomplete flow

Where analysis stops, the graph says so: every trace ends with a reason (`end.kind`) and a detail. The absence of a path
is never evidence that a value cannot propagate, and an opaque element is never connected to everything around it.

## How uncertainty is represented

| Distinction | Representation |
| --- | --- |
| resolved flow | `FLOWS_TO {certainty: definite}`, no `call` |
| possible flow | `certainty: possible` (alternatives, candidates, dynamic prefixes) |
| conditional flow | `certainty: conditional` (the producing step/job has `if:`) |
| context-dependent flow | `call: enter \| exit, site`, plus `via: implicit` for caller-dependent values; matched by the traversal |
| opaque execution boundary | the command channels: `Script`, `EnvironmentEntry`, `CallOutput {provider: command, opaque}` ([Command boundaries](command-boundaries.md)) |
| external value | `Secret`, `Variable` (synthetic, `provider: external`), `ExternalReference {output}` → `CallOutput {provider: external}` |
| platform value | `ContextProperty`, `Context` of `github`/`runner`/`job`/`strategy`, status functions |
| unknown transformation | `kind: unknown`, possible |
| unresolved flow | a reference with no incoming flow, whose `REFERS_TO` says why: `unresolved`, `invalid`, `runtime`, `dynamic` |
| traversal bound | `incomplete` entries and `end.kind: bound` (recursion refused, call depth, path depth) |

## Resolution classes in the flow graph

| `REFERS_TO` resolution | Flow into the reference |
| --- | --- |
| `exact` | from the declaration; definite (or conditional) |
| `multiple` | from each candidate; possible |
| `external` | from the identity (`Secret`, `Variable`, external `CallOutput`); definite. Undeclared secrets in a reusable workflow: from its `ImplicitInput`, bound only where inherited |
| `dynamic` | from the known prefix when it is a platform `ContextProperty` (`member`, possible); in a composite action, from the `ImplicitInput` of the caller's `env`/`matrix`; otherwise none |
| `runtime` | for a run-step output, from the step's opaque `CallOutput {provider: command}` (itself an origin with no inflow); for `env`, none |
| `unresolved`, `invalid` | none |

A `runtime` classification does not establish that an earlier command writes the value: it says only that the
modelled declarations do not provide it and an opaque command could. The `runtime` `env` references therefore have no
source node, and no command is linked to them.

Whole-object references (`toJSON(env)`, `needs.build.outputs`, `steps.x`) are ends of kind `aggregate`: their members
are not expanded. Status members (`steps.x.outcome`, `needs.j.result`) are ends of kind `status`.

## Ends of the traversal

Backward (where values come from):

| `end.kind` | Meaning |
| --- | --- |
| `constant` | a literal (expression `Literal`, a declaration whose value has no expression, or a command with no expressions) |
| `unmodelled` | a declaration whose value has expressions that give no flow (an erroneous or unevaluated expression) |
| `action-program` | an output of a local JavaScript or Docker action, written by its program |
| `platform` | a GitHub- or runner-provided value (`github.*`, `runner.*`, `job.*`, `strategy.*`, job status) |
| `external` | a secret or configuration-variable identity, or an external action's output identity |
| `caller` | an input reached without a caller in context (a dispatcher, or a caller outside the repository, may supply it), or an implicit input not bound in this context |
| `opaque-command` | an output of a `run:` step |
| `runtime` | an `env` value only a runtime write could provide |
| `dynamic`, `unresolved`, `invalid` | the reference's resolution, with its reason |
| `status`, `aggregate` | a step/job status, or a whole object |
| `bound` | a traversal bound or refused recursion |

Forward (where values stop):

| `end.kind` | Meaning | Continues with |
| --- | --- | --- |
| `command-text` | interpolated into a command | Bash frontend |
| `process-environment` | in a command's environment | Bash frontend |
| `condition` | decides whether an element runs | (control dependency, not data) |
| `external-input` | an input of an external action | external action summaries |
| `action-program` | an input of a local Docker action, or of a JavaScript action whose entry is missing or not parsed | other JavaScript actions are analysed ([JavaScript actions](javascript-actions.md)) |
| `action-environment` | an `env` variable in scope only of steps that run actions (e.g. `actions/github-script` reading `process.env`) and that no analysed program reads | continues into a local JavaScript action's process when it reads the name (`SCOPES`); action summaries |
| `unresolved-callee` | an argument of an invocation that binds nothing (missing local definition, or an input the callee does not declare) | – |
| `field` | a configuration field (`runs-on`, `name`, `concurrency`, …) | runner model |
| `unused` | an output or input nothing reads (no other node type ends as `unused`) | – |
| `context` | flows continue only in another invocation context | – |
| `bound` | a traversal bound | raise `--max-depth` / `--max-call-depth` |

## JavaScript

End kinds for JavaScript nodes (`FlowGraph.javascript()`) and for the YAML and Bash elements that now
continue into JavaScript. Every new kind:

Backward (where values come from):

| `end.kind` | Node | Meaning |
| --- | --- | --- |
| `unknown-call` | a call whose callee is unresolved or an API without a model | its result has no inflow (an unknown function is never assumed to return its arguments) |
| `no-return` | a call of resolved functions | the functions return no value (`undefined`) |
| `new-object` | `new C()` of a known class | the constructed object (`this` is not modelled) |
| `global` | a `Global` | a Node.js global whose members are not modelled (`Buffer`, `globalThis`, …) |
| `working-directory` | `process.cwd()` | the working directory of the process |
| `child-process` | a `child_process` / `@actions/exec` call or callback parameter | output of a child process (not analysed) |
| `platform` | `ProcessArgument argv[0]` / `argv[1]`, `os.*`, meta properties | provided by the runtime or the machine |
| `no-arguments` | `argv[2+]` of a JavaScript action's modules | the runner starts the action as `node <entry>` with no further arguments |
| `caller` | an unbound `ProcessArgument`, `EnvironmentEntry`, `Parameter`, `arguments` | no analysed invocation or call binds it |
| `dynamic` | `EnvironmentEntry @`; a `dynamic` reference | the environment read by computed name or as a whole (an origin even when action inputs are bound into it); a name in reach of `with` / direct `eval` |
| `stdin` | `StandardStream stdin` | the process's standard input, with no modelled input |
| `file-content` | a `FileRead` whose inflows only select it; a repository `File` (JSON data, an unparsed module) | the content comes from the file, not from its path |
| `undefined` | a reading `Identifier` no definition reaches | `undefined`, or assigned where not tracked |
| `this` | `ThisExpression` | the receiver is not modelled |
| `unbound-export` | an `Export` with no value | – |
| `unresolved-import` | an import specifier | the imported module does not export the name |
| `exception` | a catch parameter with no thrown value in reach | thrown by code not tracked |
| `generator-input` | a `yield` expression's value | what the consumer passes to `next()` |
| `constant`, `function` | literals, template elements; function and class values | – |
| `unresolved`, `external` | `UnresolvedReference`, `ExternalReference` (a package, module member) | with the reason / outside the repository |
| `declared-output` | the declared `Output` of a JavaScript action whose program is analysed | a declaration; the program writes the value (`GITHUB_OUTPUT`) |
| `possible-writer` | a `CallOutput` written only as literal record text | the step also runs code that may write the output unseen: a record of unknown name, an unanalysed command (external program, other language, unresolved or unparsed script, `eval`, dynamic command), `node` preloads, a write to a computed path, a JavaScript child process or computed-path write. Without such writers the end is `constant` |

Forward (where values stop):

| `end.kind` | Node | Meaning |
| --- | --- | --- |
| `unknown-call` | `OpaqueCall` | an argument or receiver of a call Espyal does not know |
| `child-process` | `ChildProcess` | given to a child process (its command is not parsed; "run by a shell" for `exec`/`execSync`) |
| `file-write` | `FileWrite` | written to a file (in a runner context, the file's version continues it) |
| `file-path` | `FileRead` | the value only selects the file read |
| `log` | `StandardStream stdout` / `stderr` | printed to the job log where no invoker captures it |
| `unimported-export` | `Export` | not imported by an analysed module |
| `unread-parameter` | `Parameter` | the parameter is not read |
| `unread-definition` | a declarator, assignment, update, import specifier, `Variable`, binding | the value is not read by later code |
| `discarded` | any other JavaScript node without outflow | a condition, callee, statement result or value without modelled consumer |
| `unused` | the `Input` of an analysed JavaScript action | no module of its program reads the input, by name or by computed name |
| `unanalysed-reader` | the same, when the program also runs unanalysed code that inherits its environment | external imports, child processes (`Action.props.unanalysed`) may read it |
| `action-program` | the `Input` / `Output` of a JavaScript action whose entry is missing or not parsed | the program was not analysed |
| `unread-argument` | a word or exported variable of `node f.js` / a shebang run | the parsed module does not read it |
| `unanalysed-preload` | the same, with `node --require` / `--import` preloads | the preloaded modules (not analysed) may read it |
| `unparsed-script` | the same, for a JavaScript file with a fatal syntax error or not parsed | – |
| `unresolved-script` | the same, when the `node` script path cannot be resolved | the detail gives the path and the reason |
| `unsupported-language` | `node -e` / `-p` / stdin / `--test` / `--run` / `--check`, deno, bun, `.ts` | the detail names what is not analysed |

## Action summaries

End kinds for the boundaries of modelled external actions ([external actions](../reference/external-actions.md)).
Every detail names the summary (`owner/repo@version`) and the rule ids. Inputs and outputs of actions without a
summary keep `external-input` / `external`; for a modelled action at an unsupported ref the detail adds "no summary for
this version: unsupported version: <ref>; verified: …".

Backward (where values come from):

| `end.kind` | Node | Meaning |
| --- | --- | --- |
| `platform` | an output a summary documents as a platform value | e.g. checkout `commit` (CO8), cache `cache-hit` (CA3), dawidd6 `found_artifact` (DW7); the detail says what the value is |
| `action-output` | another documented output (`resource`, `embedded`, `unknown` value) or an output the summary does not declare | the summary's description; an undeclared output of github-script is "set by the step's script through core.setOutput, if at all": an analysed script's records reach the step's output directly |
| `action-default` | an input identity not passed in this invocation | "its default `<text>` applies (R2)", or the action's fallback (checkout `ref`: the event's ref), or "no default (empty)" |
| `checkout` | a checkout version of the triggering commit | the workspace content under its destination: "assumed to be the analysed snapshot" ([checkout](checkout.md)) |
| `not-snapshot` | a checkout version of another revision or repository | "`<repository>` at `<ref>` (`<revision>`), not the analysed snapshot" |
| `artifact-external` | an artifact no analysed upload can match | content not known; the reason (no visible upload with this name, another repository) |
| `cache-unknown` | a restore with no comparable saved key | "neither a guaranteed hit nor a guaranteed miss"; content not known |
| `unmodelled-api` | a github-script wrapper parameter's API (`octokit`, `getOctokit`, `glob`, `io`, `__original_require__`) | what the parameter gives is not modelled (GS2) |
| `constant` | the `result` of a github-script body that can complete without a return | `''` (json) or `'undefined'` (string), GS5; an origin of its own beside the returned values |
| `exception` | a catch parameter (and the names its pattern binds) | the value thrown into the handler by code in its `try` block or code it calls |

An external output a summary fills from an input only possibly (checkout `ref`, CO8; any transfer under a major tag)
is an origin of its own (the platform's alternative) while the trace also follows the input.

Forward (where values stop):

| `end.kind` | Node | Meaning |
| --- | --- | --- |
| `action-input` | an input identity of a summarised action | what the action does with it (`role`, `does`, rules) and whether an output carries it ("its value reaches output ref (CO8, CO2), which no step reads" / "no output carries its value"); an undeclared input: "passed with a warning (R4), read by nothing the summary models" |
| `source-text` | a github-script `Interpolation` | "spliced into the JavaScript source … before it is parsed (GS8, R10)"; the trace also continues into the string, template or name the text lands in ([github-script](../frontends/github-script.md#expression-sites-gs8-r10)) |
| `unreferenced-output` | a summarised output identity, or an external `CallOutput`, nothing reads | – |
| `artifact`, `cache` | an artifact or cache version no analysed download or restore reads | "read by no analysed download / restore", with the lifecycle and rules |

## What is not inferred

- no flow from a command's inputs to its outputs;
- no flow from an external action's inputs to its outputs, except the transfers a summary states (`FLOWS_TO {via:
  summary, source: summary}`); no conservative approximation is generated for unmodelled actions;
- no flow from a condition to the controlled element's values;
- no flow along `DEPENDS_ON`, `PRECEDES`, `HAS_STEP`, `SCOPES` (except into process-environment entries), or between
  nodes that merely share a name;
- no flow between repositories (one repository per database; a missing local definition is an `UnresolvedReference`
  with no bindings).
