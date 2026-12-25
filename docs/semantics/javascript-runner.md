# JavaScript and the runner layer

How JavaScript programs change runner state: the files they read and write, the `GITHUB_OUTPUT` / `GITHUB_ENV` /
`GITHUB_PATH` / `GITHUB_STATE` records they append, and the environment a JavaScript action reads. The rules for records,
precedence and files are the same as for shell scripts ([runner state](runner-lifecycle.md)).

An operation is recorded for each `FileRead` and `FileWrite` of a module ([fs](node-models.md#fs) and the toolkit's file
commands), once for every way the module is run. An operation in a branch, loop, callback or function body is
conditional.

## Invocation chains and sites

| Invoker | Context | Sites | Working directory |
| --- | --- | --- | --- |
| a Bash command `node f.js` / a node-shebang file (`CALLS_SCRIPT` with `language: javascript`, interpreter `node`/`nodejs` or `shebang`) | the step, job and composite action of the command, in each of its invocation chains | the chain's commands, outermost first, ending with the `node` command | the command's directory (step `working-directory` + static `cd`), `?` when unknown |
| a step calling a local JavaScript action (`Action -[EXECUTES {key: main \| post}]-> Module`; `pre` is skipped) | the calling `Step` (inside a composite action: the inner step, its `Action`) | `[the calling Step]`; for an inner step of a composite action preceded by the step calling the composite action (`sites: [outer step, inner step]`) | `GITHUB_WORKSPACE` |

Every operation carries the last site as `site` and the whole chain as `sites` when there are several, so the
`FLOWS_TO` edges into and out of versions are context-sensitive (`call: exit` from the written value
into the version, `call: enter` from a version into a read). The operations of an imported module (its top level runs
at import, before or during the entry's code) are placed after the entry's own and marked conditional: their position
is not known. A `node` command whose path resolves to several candidates (`ambiguousStart`) makes its operations
conditional.

For a JavaScript action, the process's `EnvironmentEntry` nodes (except `INPUT_` names bound to an `Input` or
`Argument` at that step) are reported as `EnvRead`s with the step as `site` and the edges binding them so far as
`boundTo` (the step's `env:`, runner variables), so the precedence applies: an earlier step's `GITHUB_ENV`
record reaches the action's `process.env.X` unless the step's own `env:` sets `X`. A post entry's `STATE_x`
reads are bound to its own step's state versions ([state](javascript-actions.md#state)).

## Order within a step

Operations of one step are sorted by an execution-order key: Bash operations by the positions of their invoking
commands, a JavaScript program's operations at **its `node` command's position** (`[...command key, operation
order]`). All appends to one runner file in a step are read together, once, after the step, so Bash and JavaScript appends interleave exactly as they would at run
time:

```yaml
- id: order
  run: |
    echo "a=1" >> "$GITHUB_OUTPUT"
    node scripts/part.js           # appends `b=${process.env.TITLE}\n`
    echo "c=3" >> "$GITHUB_OUTPUT"
    echo "multi<<EOF" >> "$GITHUB_OUTPUT"
    node scripts/body.js           # appends `${process.env.TITLE}\n`
    echo "EOF" >> "$GITHUB_OUTPUT"
```

gives outputs `a`, `b`, `c` and `multi`; `multi`'s heredoc record has its opening and closing lines from Bash and its
value line from the JavaScript process (writers `[workflow, scripts/body.js, workflow]`). `b` is `possible`:
dynamic text follows it in the file (the rule). A `core.setOutput` record cannot be broken this way: its value is
`delimited` ([toolkit](actions-toolkit.md#actionscore)).

## Post stage

A JavaScript action's `post` entry runs at job end, after every step, in reverse order of registration, and by default
also after `main` failed (as the runner does). Its operations:

- they are placed after the last step of the job (post entries in reverse step order) and are always conditional (the
  runner may not have registered the post step; `post-if` is not evaluated);
- their records are a parse of their own, never the step's: a post `GITHUB_OUTPUT` record is not a step output, a post
  `GITHUB_ENV` / `GITHUB_PATH` record is a version no later step reads (reason "written by the action's post entry,
  which runs at job end: no later step sees it");
- file writes are ordinary job file versions at job end.

## File operations and paths

A path relative to the working directory is joined with the invocation's directory (a Bash
command's directory; the workspace root for an action), giving the same normalised workspace path a Bash redirect
would. A path built from `__dirname` is relative to the module. A path leaving the workspace, or relative to an
unknown directory, is `unknown` with the reason, and the operation gets a symbolic resource. Content segments
are the static parts of a template literal, concatenation or literal, and the value nodes spliced in.

## One resource across languages

A resource is identified by its kind, scope, base and normalised name: a file written by `fs.writeFileSync("out.txt")`
in one step and read by `cat out.txt` in a later step of the same job is one `RunnerResource`, whatever language
touches it, and through nested invocations (inline Bash → `./scripts/run.sh` → `node scripts/nested.js` appending to
`nested.txt`, then `echo more >> nested.txt`, then `cat nested.txt`: one resource, two writers in execution order). Jobs keep separate file systems: the same module run in another job reads that job's file versions only.

## Modules nothing runs

A module that no `node` command, shebang execution, JavaScript action or analysed github-script script runs (a library
only `require`d by an unmodelled github-script version, a test helper, a build script) gets **no** runner operations
(a module a v9 github-script script `require`s runs in that step: [github-script](../frontends/github-script.md)): its `FileWrite`
nodes write no version and its `FileRead` nodes read none (backward ends `file-content`, `constant` for a path
literal). Its intra-module flows exist as for any module. Interpreters Espyal does not bind (`bun`, `deno`) produce no
operations either.

## Matrix jobs

A job with `strategy.matrix` has one `Job` node for all its legs, and one abstract scope; each leg is a
separate job run whose files and environment are never shared with another leg. Every resource
scoped by such a job has `matrix: true`: the scope stands for every leg, not one run.

## Scenarios

Five paths that cross languages, as the graph records them.

### Scenario 1: YAML input → JavaScript action input → output → later YAML

```text
 .github/workflows/io.yml               .github/actions/echo/action.yml      .github/actions/echo/index.js
 ────────────────────────               ───────────────────────────────      ─────────────────────────────
 Input(first) (workflow_dispatch)
   │ REFERS_TO
 IndexAccess(inputs.first)
   │ CONTAINS, HAS_EXPRESSION
 Expression ─▶ Argument(v)@step a
   │ BINDS_INPUT {enter, site: a} ─────▶ Input(v)
                                          │ INPUT (definition level) ──────▶ EnvironmentEntry(INPUT_V)
                                                                              │ ENV (transform)
                                                                            core.getInput("v") ─DECLARE─▶ v ─REACHES─▶ v
                                                                              │ core.setOutput("x", v): FileWrite → GITHUB_OUTPUT record
 CallOutput(x)@a {provider: callee} ◀──────────── RECORD {exit, site: a} ──────┘
   │ REFERS_TO
 IndexAccess(steps.a.outputs.x)  (a later step's command text and env)
```

Definite. Not connected: `inputs.first` never reaches `steps.b.outputs.x` (step `b` calls the same action), nor
`inputs.second` `steps.a.outputs.x`; the record edges into the two `CallOutput`s differ only by their site.

### Scenario 2: YAML env → Bash argument → JavaScript argv

```text
 .github/workflows/chain.yml                                              scripts/args.js
 ───────────────────────────                                              ───────────────
 EnvVar(TITLE) (job env)
   │ SCOPES
 EnvironmentEntry(TITLE) ─INHERITS─▶ ParamExp($TITLE) ─SON─▶ DblQuoted ─SON─▶ Word
   │ run: node scripts/args.js "$TITLE"
   └── ARGUMENT {enter, site: ShellCommand(node scripts/args.js "$TITLE")} ──▶ ProcessArgument(argv[2])
                                                                                │ ARGV
                                                                              process.argv[2] ─DECLARE─▶ title ─REACHES─▶ title
```

Definite ([Bash to JavaScript](bash-javascript.md#example)).

### Scenario 3: Bash write → JavaScript read

```text
 .github/workflows/chain.yml                     job file state            scripts/read.js
 ───────────────────────────                     ──────────────            ───────────────
 EnvVar(TITLE) ─SCOPES─▶ EnvironmentEntry(TITLE)
   ─INHERITS─▶ ParamExp ─SON─▶ DblQuoted ─SON─▶ Word
   ─ARGUMENT─▶ stdout(echo) ─STDOUT─▶ FileWrite (echo "$TITLE" > data.txt)
                                ─FILE─▶ ResourceVersion(data.txt)
                                          ─FILE {enter, site: node scripts/read.js}─▶ FileRead(data.txt)
                                                                                     │ MODEL
                                                                                   fs.readFileSync(…) ─DECLARE─▶ data ─REACHES─▶ data
 CallOutput(data)@step read ◀───────────── RECORD {exit, site: node scripts/read.js} ─┘   (appendFileSync(GITHUB_OUTPUT, `data=${data}\n`))
```

Definite. Not connected: the same `read.js` run in job `other` reads only that job's initial (absent) `data.txt`.

### Scenario 4: JavaScript write → Bash read

```text
 .github/workflows/chain.yml                 scripts/write.js                        job file state         chain.yml (later step)
 ───────────────────────────                 ────────────────                        ──────────────         ──────────────────────
 EnvVar(TITLE) ─SCOPES─▶ EnvironmentEntry(TITLE)
   ─INHERITS {enter, site: node scripts/write.js}─▶ EnvironmentEntry(TITLE)
                                               ─ENV─▶ process.env.TITLE
                                               ─ARGUMENT (file)─▶ FileWrite(out.txt)
                                                    ─FILE {exit, site}─▶ ResourceVersion(out.txt)
                                                                             ─FILE─▶ FileRead (cat out.txt)
```

Not connected: job `other`'s `cat out.txt` sees only the initial (absent) file.

### Scenario 5: JavaScript export → next step's environment

```text
 .github/workflows/env.yml           .github/actions/exporter/index.js        job env state            env.yml (next step)
 ─────────────────────────           ─────────────────────────────────        ─────────────            ───────────────────
 github.event.issue.title ─▶ IndexAccess ─▶ Expression ─▶ EnvVar(SOURCE) (step env)
   ─SCOPES {enter, site: the step}─▶ EnvironmentEntry(SOURCE)
                                      ─ENV─▶ process.env.SOURCE
                                         core.exportVariable("TOOLKIT", …) ─RECORD {exit, site}─▶ ResourceVersion(TOOLKIT) ─STATE─▶ $TOOLKIT
                                         appendFileSync(GITHUB_ENV, `RAW=${…}\n`) ─RECORD {exit}─▶ ResourceVersion(RAW)    ─STATE─▶ $RAW
```

`TOOLKIT` is `possible` (dynamic text follows its record in the file); `RAW` definite. The same through Bash:
`node .github/scripts/export.js` appending `NODE_RAW=…` reaches `$NODE_RAW` of the **next** step only, not the same
step's later Bash. Not connected: job `other` (which `needs: first`) never sees `TOOLKIT` or `RAW`; a post
entry's `exportVariable` reaches no step.
