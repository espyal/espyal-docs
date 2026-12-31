# Node types

Columns not listed for a type are null. `props` keys are omitted when null. Location columns (`startOffset` …
`endCol`) are set for every source-backed type.

## Repository layer

### `Repository`
- **language** null · **file** null · no location.
- **name**: base name of the generated directory. One per database.

### `File`
- **language** `yaml`; `bash` (a shell file: `props.dialect` `bash`/`posix`/null, `dialectFrom` `shebang`/
  `extension`, `shell`, `parseError`), or an interpreter's language (`python`, `javascript`, `typescript`, …: a file
  named by an interpreter command, no AST, no location) · **file** and **name**: repository-relative POSIX path.
- **language** `javascript` (a JavaScript source: `props.sourceType` `module`/`commonjs`/`unambiguous`,
  `sourceTypeFrom` `extension`/`package.json`/`default`, `packageJson` (the deciding file), `notParsed` (over 1 MiB, or
  nested deeper than the parser supports), `parseError` (a fatal syntax error)); **language** `json` (a JSON file a
  module imports: `props.notParsed` = the reason, no location); a file of another kind a module imports (a `.node`
  addon): language null, `props.notParsed`.
- Location: the whole file (`startOffset` 0, `endOffset` = text length), except interpreter targets and imported
  non-JavaScript files.

## YAML AST layer (`layer: ast`, `language: yaml`)

Types are the class names of the [eemeli/yaml](https://eemeli.org/yaml/) AST. See [YAML frontend](../frontends/yaml.md).

| Type | name | value | props | Location |
| --- | --- | --- | --- | --- |
| `Document` | – | – | `index` (0-based position in the file), `explicitStart` (`---` present) | document range, including its trailing comments |
| `YAMLMap` | – | – | `anchor`, `tag`, `flow` (`true` for `{ }`) | first key to end of last value |
| `YAMLSeq` | – | – | `anchor`, `tag`, `flow` (`true` for `[ ]`) | first `-`/`[` to end of last item |
| `Pair` | key text, when the key is a scalar | – | – | key start to value end (synthesised: the parser gives pairs no range) |
| `Scalar` | – | parsed value as a string (`null` stays null) | `scalarType` (`PLAIN`, `QUOTE_SINGLE`, `QUOTE_DOUBLE`, `BLOCK_LITERAL`, `BLOCK_FOLDED`), `valueType` (`string`, `number`, `boolean`, `null`, …), `raw` (exact source text), `anchor`, `tag` | the scalar's source, including quotes and block header, excluding anchor/tag tokens |
| `Alias` | anchor name (without `*`) | – | – | `*name` |

## GitHub Actions semantic layer (`layer: semantic`, `language: github-actions`)

Every node has one `DERIVED_FROM` edge to the AST node in the "Derived from" column and copies that node's location.

| Type | Derived from | name | value | props |
| --- | --- | --- | --- | --- |
| `Workflow` | `Document` (index 0) of `.github/workflows/*.y[a]ml` | `name:` or the path | – | `path`, `multiDocument` |
| `Action` | `Document` of an `action.yml` / `action.yaml` | `name:` or the path | – | `path`, `using` (`runs.using`) |
| `Trigger` | `Pair` (`on:` mapping), or `Scalar` (`on: push`, `on: [a, b]`) | event name | – | with [settings](../guides/repository-settings.md) that say something about it: `allowed` (`yes`, `no`, `unknown`), `source` (`api`, `observed`, `unknown`), `detail` |
| `Job` | `Pair` under `jobs:` | job id | – | `kind` (`steps` or `reusable-workflow`), `name` (`name:`) |
| `Step` | `YAMLMap` item of `steps:` | `name:`, else `id:` | – | `index`, `id`, `kind` (`action`, `run`, `unknown`) |
| `Input` | `Pair` under `inputs:` / `secrets:` | input name | – | `kind` (`input`, `secret`), `trigger` (`workflow_call` / `workflow_dispatch`; absent for actions) |
| `Output` | `Pair` under `outputs:` | output name | – | `trigger` (for `on.workflow_call.outputs`) |
| `EnvVar` | `Pair` under `env:` | variable name | – | – |
| `Permission` | `Pair` (scope: level), `Scalar` (`read-all`), or empty `YAMLMap` (`{}`) | scope, or `*` | level: `read`, `write`, `none`, `read-all`, `write-all` | – |
| `Condition` | the `if:` value node | – | the `if:` text, as written (with or without `${{ }}`) | – |
| `Script` | the `run:` `Scalar` | – | – | `shell`, `shellFrom` (`step`, `job`, `workflow`: the step's `shell:`, else `defaults.run.shell` of the job, else of the workflow), `workingDirectory`, `workingDirectoryFrom` (same precedence), `dialect` (`bash`, `posix`, null), `support` (`bash`, `posix`, `unsupported`, `ambiguous`), `shellReason`, `parseError`, `opaque` (`false` once parsed and analysed) |
| `Expression` | the `Scalar` containing it | – | the expression text, trimmed (between `${{` and `}}`, or the whole implicit `if:`) | `form` (`explicit`, `implicit`, `unclosed`), `precision` (`exact`, `span`, `scalar`), `raw` (source text, when mapped), `field` (schema definition), `path` (YAML path), `embedded` (other text in the scalar), `key` (found in a mapping key), `error` |
| `MatrixVariable` | the `Pair` in `strategy.matrix` or in an `include` entry | variable name | – | `source` (`matrix`, `include`) |
| `DefaultValue` | the `default:` value node of an input | – | the default as text | – |
| `Argument` | the `Pair` under `with:` / `secrets:`; the `inherit` `Scalar` | argument name (`inherit` for `secrets: inherit`) | – | `kind` (`with`, `secret`, `inherit`) |
| `CallOutput` | the invocation's `uses:` value `Scalar`; for a `run:` step, its `run:` `Scalar` | output name | – | `provider` (`callee` for a local definition, `external`, `command` for a `run:` step's output), `opaque: true` (command outputs) |
| `ImplicitInput` | the definition's `Document` | variable, matrix key or secret name (secrets upper-cased) | – | `context` (`env`, `matrix`: composite actions; `secrets`: reusable workflows), `provider: caller` |
| `EnvironmentEntry` | the command's `run:` `Scalar` | variable name | – | `command`: the `Script` id; `ineffective: true` for a `GITHUB_*` / `RUNNER_*` name, which YAML cannot override |

`Expression` is the one semantic type with its own, narrower location: the `${{ … }}` (or implicit expression) within
the scalar's source, at the precision recorded in `props.precision`; with `precision: scalar` it takes the whole
scalar's location ([frontend](../frontends/github-actions-expressions.md#source-locations)). Expressions are found in
every scalar (keys included) of workflow and action documents that get semantics, guided by GitHub's schema.
`Argument` and `CallOutput` are invocation-specific: `DECLARES`d by exactly one `Step` or `Job` site
([Invocations](../semantics/invocations.md)).

Value nodes ([Data-flow architecture](../architecture/data-flow.md#value-representations)):
`ImplicitInput` is `DECLARES`d by its `Workflow` or `Action` (key `context.name`) and receives a call-entry
`FLOWS_TO` per invoking site; `EnvironmentEntry` is `DECLARES`d by its `Script`, one per variable in the command's
process environment; a command `CallOutput` is `DECLARES`d by its `run:` step, created only when referenced, and
written (`WRITES`, possibly) only by the step's `Script`. Nodes double as value summaries: an `EnvVar`,
`Input`, `Output`, `Argument`, `DefaultValue`, `CallOutput` or `MatrixVariable` is the declaration's identity
(`DECLARES`, `REFERS_TO`) and the place its value flows through (`FLOWS_TO`).

## Expression AST layer (`layer: ast`, `language: github-actions-expression`)

Types are the class names of GitHub's `@actions/expressions` parser. Each node is located at its own source text
(including `(`, `)`, `]` that the parser keeps no token for), or at its expression's location when the expression's
precision is `scalar`. See [expression frontend](../frontends/github-actions-expressions.md#ast-in-the-graph).

| Type | name | value | props |
| --- | --- | --- | --- |
| `ContextAccess` | context name as written | – | – |
| `IndexAccess` | – | – | `syntax`: `dot`, `bracket`, `star` |
| `Literal` | – | literal as a string; null for `null` | `kind` (`string`, `number`, `boolean`, `null`), `lexeme` |
| `Star` | – | – | – |
| `FunctionCall` | function name | – | – |
| `Unary`, `Binary`, `Logical` | operator | – | – |
| `Grouping` | – | – | – |

## Bash AST layer (`layer: ast`, `language: bash`)

The native sh-syntax node types, one row per node ([Bash frontend](../frontends/bash.md#ast-representation)):
`value` = `Lit.value` / `SglQuoted.value` / `Comment.text`; `name` set where a name is natural (`ParamExp`, `Assign`,
`CallExpr`, `FuncDecl`, `WordIter`); scalar fields and operator names (`opName`) in `props`; `props.precision` when the
location is not exact; the root (`File`) has `props.dialect`.

## Shell semantic layer (`layer: semantic`, `language: bash`)

Each `DERIVED_FROM` one bash AST node, same file and offsets. Details: [Shell semantic model](../semantics/shell-semantics.md).

| Type | Derived from | name | props |
| --- | --- | --- | --- |
| `ShellProcess` | script root, `Subshell`, `CmdSubst`, `ProcSubst`, pipeline element `Stmt`, background `Stmt`, `CoprocClause` | – | `kind` (`script`, `subshell`, `substitution`, `process-substitution`, `pipeline`, `background`, `coprocess`), `errexit`, `pipefail` |
| `ShellFunction` | `FuncDecl` | function name | – |
| `ShellCommand` | `CallExpr`, `DeclClause`, `LetClause` | static command name | `kind` (`assignment`, `builtin`, `function`, `source`, `script`, `interpreter`, `external`, `dynamic`), `argc`, `args`, `path`, `language`, `evaluates`, `cwd`, `effects`, `wrappers` ([command semantics](../semantics/command-semantics.md)) |
| `BuildTarget`, `Hook` | the configuration `File` | script, target, task, recipe or hook id | `dir` (the directory it starts in, `?` unknown), `isolated`, `reason` (why its code is not analysed); location: its definition; `language: config` |
| `ShellVariable` | first occurrence | variable name | `scope` (`program`, `function-local`), `exported` |
| `ShellParameter` | script root / `FuncDecl` | `$1`, `$@` … | `index` |
| `StandardStream` | command / process AST node | `stdin`, `stdout`, `stderr` | `stream` |
| `FileWrite` | `Redirect`, `tee` operand | – | `path`, `append`, `fd`, `target` (a `RunnerVariable` id) |
| `FileRead` | `<` `Redirect`, `cat` operand | – | `path`, `fd` |
| `Interpolation` | the bash node covering a `${{ }}` placeholder | – | `expression`, `quoting`, `context`, `breakout`, `placeholder`, `placeholderPrecision`, `precision` ([Interpolation](../frontends/shell-interpolation.md)) |
| `ImplicitInput` | `FuncDecl`, sourced file root | variable name | `context: shell` |
| `CallOutput` | the calling command | variable name | `provider` (`function`, `source`) |
| `EnvironmentEntry` | executed shell file root | variable name | – |

## JavaScript AST layer (`layer: ast`, `language: javascript`)

The native `@babel/parser` 8.0.4 node types, one row per node ([JavaScript frontend](../frontends/javascript.md#ast-representation)):
`Program` (the root, `File -[CONTAINS]->` it; `props.sourceType` `module`/`script`), statements, expressions,
patterns, literals (`StringLiteral`, `NumericLiteral`, `BooleanLiteral`, `NullLiteral`, `RegExpLiteral`,
`BigIntLiteral`), `TemplateLiteral`/`TemplateElement`, `ObjectProperty`, `ObjectMethod`, `ClassMethod`,
`ClassPrivateMethod`, `ClassProperty`, `PrivateName`, `OptionalMemberExpression`, `OptionalCallExpression`,
`Directive`, `DirectiveLiteral`, `InterpreterDirective`, … Comments are `CommentLine` / `CommentBlock` rows
(`value` = the text) contained by the `File` (`CONTAINS {key: comment, idx}`), not in the `SON` tree.

| Column | Value |
| --- | --- |
| name | an `Identifier`'s name; else a literal's raw text |
| value | a literal's value as a string; a `RegExpLiteral`'s pattern; a `TemplateElement`'s cooked text |
| props | every scalar native field (`operator`, `kind`, `computed`, `async`, `generator`, `shorthand`, `prefix`, `optional`, `flags`, `sourceType`, …); `parenthesized` (from `extra`); `raw` on `TemplateElement` |
| location | Babel's UTF-16 `start`/`end`; line/column from Espyal's locator |

## JavaScript semantic layer (`layer: semantic`, `language: javascript`)

Each `DERIVED_FROM` one JavaScript AST node of the same file (process nodes: the module's `Program`). Details:
[JavaScript semantic model](../semantics/javascript-semantics.md), [Node.js models](../semantics/node-models.md),
[data flow](../semantics/javascript-dataflow.md).

| Type | Derived from | name | props | Id parts (`nodeId(type, "javascript", …)`) |
| --- | --- | --- | --- | --- |
| `Module` | `Program` | file path | `format` (`esm`, `commonjs`) | `Program` id |
| `Scope` | `Program`, function, class, `CatchClause`, block, `SwitchStatement`, `for` with a lexical head, `StaticBlock` | – | `kind` (`module`, `script`, `function`, `block`, `catch`, `class`, `static_block`) | AST id |
| `Variable` | first binding `Identifier` (a function, for `arguments`) | variable name | `kind` (`var`, `let`, `const`, `using`, `param`, `function`, `class`, `import`, `catch`, `arguments`), `exported` | binding id (`annexB`, `arguments` qualifiers) |
| `Function` | `FunctionDeclaration`, `FunctionExpression`, `ArrowFunctionExpression`, `ObjectMethod`, `ClassMethod`, `ClassPrivateMethod` | function name | `kind` (`declaration`, `expression`, `arrow`, `method`, `getter`, `setter`, `constructor`), `async`, `generator` | AST id |
| `Parameter` | the parameter node | parameter name (null for a pattern) | `pattern` (`identifier`, `default`, `rest`, `object`, `array`), `binding` (`object`, `array`) | AST id |
| `Export` | export declaration / specifier, `module.exports` / `exports.x` assignment, `ObjectProperty`, `Program` (`*`) | exported name, `default`, `*` | – | file, name |
| `OpaqueCall` | the call | display name of the callee | `callee`, `reason` | call id, `call` |
| `ProcessArgument` | `Program` | `argv[i]`, `argv` (`@`) | `index` (`0`, `1`, …, `@`), `actionArgv` (in a JavaScript action's modules) | file, index |
| `EnvironmentEntry` | `Program` | variable name, or `@` (computed / whole) | – | file, name |
| `StandardStream` | `Program` | `stdin`, `stdout`, `stderr` | `stream` | file, stream |
| `FileRead` | the `fs` call | static path | `api` (`fs.readFileSync`, …), `base`, `path` | call id, `read` |
| `FileWrite` | the `fs` / toolkit call | static path, or the runner file name | `api`, `append`, `base` (`runner-file` for toolkit file commands), `path` | call id, `write` |
| `ChildProcess` | the `child_process` / `@actions/exec` call | `child_process.exec`, … | `api`, `shell` | call id, `child` |

`ProcessArgument`, `EnvironmentEntry` and `StandardStream` are one per module and key (no `DECLARES`); the process
summary of an entry gathers them over its import closure ([Node.js models](../semantics/node-models.md#process-nodes)).
`EnvironmentEntry` is the type (a variable of a process environment), now also with `language: javascript`;
`StandardStream`, `FileRead`, `FileWrite` are the types with `language: javascript`.

**Embedded github-script scripts.** A script's rows have `file` = the YAML file and ids keyed by the script
scalar ([github-script](../frontends/github-script.md)). Extra props, each with the summary's provenance (`source:
summary`, `model`, `rule`):

| Type | props |
| --- | --- |
| `Module` | `format: github-script`, `embedded: true`, `wrapper` (`v9.0.0`), `match`, `certainty`; `name` is the YAML file path (several scripts of one file share it; the id differs) |
| `Variable` (wrapper parameter) | `kind: param`, `wrapper: true`, `idx` (GS2 order), `binding` (what the parameter is bound to) |
| `Variable` (a placeholder in a binding position) | `name: dynamic` (in props), `interpolation` (the `Interpolation` id); the `name` column is null |
| `Interpolation` (`language: javascript`) | `placement` (`string`, `template`, `code`, `comment`, `regexp`, …), `index`, `placeholder` (`[start, end]` offsets), `denotes`, `expression` (the step's `Expression` id, a list for an aliased script); `DERIVED_FROM` the AST node it lands in |
| `FileWrite` (the result) | `api: core.setOutput('result')`, `base: runner-file`, `path`/`name`: `GITHUB_OUTPUT`, `output: result`, `encoding` (`json`, `string`, or both), `noReturn` (the constant a body completing without a return gives); `DERIVED_FROM` the `Program` |
| `OpaqueCall` | `reason` names GS4 for a GitHub API request through the wrapper's client |

## State layer (`layer: state`, `language: github-actions`)

Abstract runner state ([Runner state](../semantics/runner-lifecycle.md)). No `DERIVED_FROM`: provenance is the
operation that `WRITES` a version and the nodes that `READS` it.

| Type | name | location | props |
| --- | --- | --- | --- |
| `RunnerResource` | env variable, output, `PATH` line, `GITHUB_STEP_SUMMARY`, state name, normalised file path, artifact name, cache key; null when unknown | none | `kind` (`env`, `output`, `path`, `summary`, `state`, `file`, `artifact`, `cache`, `checkout` (the tree a checkout writes under its destination, scoped by the Job)), `scope` (Job / Action / Step / Workflow / Repository id), `base` (files: `workspace`, `runner-temp`, `home`, `absolute`, `unknown`), `symbolic`, `reason`, `basis` |
| `ResourceVersion` | the record or resource name | the writing operation's | Summary versions also: `source`, `model`, `rule`; checkout: `repository`, `ref`, `path`, `revision` (`event`, `expression`, `sha`, `named-ref`, `other-repository`), `snapshot` (`assumed`, `not-assumed`); `.git/config`: `token` (the default's text when no `token` is passed), `credentials: removed` (post); artifacts: `defaultName`, `manifest`; downloaded files and restored files: `match`, `run` (`same`, `other`), `layout` (`path`, `path/<name>`); caches: `template`, `condition`, `saveRefusedOn`; external or unmatched origins: `origin` (`external`, `cache-unknown`), `match: unknown`; initial files under a checkout: `assumption` (`not-snapshot`, `possibly-not-snapshot`), `checkout` (the checkout steps). `resource`, `after` (the Step after which it holds, absent for initial versions), `operation`, `order`, `certainty` (`definite`, `conditional`, `possible`), `content` (`known`: static structure, the value's origins on its `FLOWS_TO` edges; `unknown`; `initial`), `format` (`line`, `heredoc`), `delimiter`, `dropped`, `reason`, `snapshot` (initial workspace files: the repository `File`), `assumption` (`assumed-checkout`), `path`, `retention-days`, `restore-keys`, `lifecycle` (artifacts, caches) |

Props on existing nodes: `CallOutput {provider: command}` gets `opaque: false` when a parsed program writes it
and `unknownWriters: true` when its step writes unknown-name records; a bash `ParamExp` / expression read gets
`unknownEnvWriters` (steps writing unknown-name GITHUB_ENV records before it).

Props on existing nodes: a github-script `Argument script` with a fatal syntax error gets `parseError`; a
`CallOutput` of a github-script step is written by its analysed script (`opaque: false` / `unknownWriters` as for a
JavaScript action).

Props on existing nodes: `RunnerResource.matrix: true` (a resource scoped by a job with `strategy.matrix`: the
scope stands for every leg); a `uses:` step's `CallOutput {provider: callee}` gets `opaque: false` / `unknownWriters`
like a command output when its JavaScript action writes records, and `declared: false` when it is an undeclared output
of a JavaScript action; `Action.program` (`analysed`, `not-parsed`, `missing`) and `Action.unanalysed` (code the
program runs that is not analysed) for `runs.using: node*`; `ShellCommand.code` (what a `node` command runs instead of
a script file: inline code, stdin, the test runner …) and `ShellCommand.preload` (`--require` / `--import` modules).

## Synthetic layer (`layer: synthetic`, `language: github-actions`)

Declarations the platform provides; no file, no location, no `DERIVED_FROM`. One node per name per graph, created when
first referenced, `DECLARES`d by its `Context`. They stand for identities, never values. See
[Context model](../semantics/contexts.md).

| Type | name | props |
| --- | --- | --- |
| `Context` | context name (`github`, `env`, `vars`, `secrets`, `inputs`, `steps`, `needs`, `jobs`, `matrix`, `strategy`, `runner`, `job`) | `provider` (`github`, `runner`, `repository`, `caller`, `external`) |
| `ContextProperty` | rendered path (`github.event.pull_request.title`, `github.event.issue.labels.*.name`) | `context`, `provider` |
| `Secret` | secret name, upper-cased | `provider` (`external`; `github` for `GITHUB_TOKEN`) |
| `Variable` | configuration variable name, upper-cased | `provider: external` |
| `Global` (`language: javascript`) | a Node.js global (`process`, `console`, `JSON`, `require` in CommonJS, …) that a reference resolves to | `provider: node`; one per repository and name; not `DECLARES`d by a `Context` |
| `RepositorySettings` | `owner/name`. Only in a graph built with [settings](../guides/repository-settings.md) | `checkedAt`, `visibility`, `defaultTokenPermissions`, `actionsCanApprovePullRequests`, `forkPullRequestApproval`, `shaPinningRequired`, `defaultBranch`, `branchPullRequest`, `branchReviews`, `branchChecks`; what could not be read is left out. Referred to by the `Repository` (`REFERS_TO`) |
| `DeploymentEnvironment` | Name in small letters of an environment that a job uses; none for an expression | value: `reviewers`, `custom` (a custom protection rule), `none` or `unknown`; `exists`, `reviewers`, `preventSelfReview`, `adminsCanBypass`, `waitMinutes`, `customRules`, `branches` when known |
| `CommandModel` | A development tool that Espyal has a [command model](../semantics/command-semantics.md) of | `documentation`; referred to by the `ShellCommand` (`REFERS_TO`) |
| `ActionModel` | `owner/repo@version` of an applied [action summary](external-actions.md), one per (model, version) and repository | `action`, `version`, `provenance` (`official`, `third-party`), `manifest`, `revisions` (`{sha, tag}`), `tags`, `major`, `sources` (`{id, cite}` of every rule the model cites), `limitations`, `unknown` (unmodelled effects with rules), `source: summary`, `model` (its own id), `rule: [RV1]`; referred to by the external `ExternalReference` (`REFERS_TO`); not `DECLARES`d by a `Context` |
| `RunnerVariable` | a documented default environment variable (`GITHUB_EVENT_PATH`, `RUNNER_TEMP`, …) | `provider: runner`, `kind` (`file-command`, `path`, `value`); created when a shell read or file write uses it; not `DECLARES`d by a `Context` ([Runner variables](../semantics/yaml-bash-binding.md#runner-variables)) |

## Reference layer (`layer: reference`)

| Type | language | Represents | name | props | file / location |
| --- | --- | --- | --- | --- | --- |
| `ExternalReference` | `github-actions` | An action or reusable workflow outside the repository, or a Docker image. One node per distinct `uses:` text, shared by all sites: it stands for the definition | the `uses:` text | `kind`: `action`, `workflow`, `docker` | none |
| `ExternalReference` | `github-actions` | The identity of an input or output of an external definition, `DECLARES`d by the definition's `ExternalReference`; shared by its sites | input / output name | `kind`: `input`, `output`; `of`: the `uses:` text. When a summary applies: `model`; inputs `role`, `does`, `default`, `fallback`, `possible`, `rule`, `manifest`; outputs `value` (`input`, `platform`, `resource`, `embedded`, `unknown`), `does`, `possible`, `rule`; a name the summary does not declare: `declared: false` | none |
| `UnresolvedReference` | `github-actions` | A `uses:` or `needs:` that cannot be resolved, an argument the callee does not declare, or an expression reference with no declaration. One per site | the referenced text (expression references: the rendered path) | `kind` (`action`, `workflow`, `job`, `input`, `secret`, or the expression's context), `reason` | the referencing node; `DERIVED_FROM` it |
| `UnresolvedReference` | `yaml` | An alias with no preceding anchor in its document | anchor name | `kind: alias`, `reason` | the alias |
| `UnresolvedReference` | `bash` | A script, source or interpreter file operand that cannot be resolved. One per site | the path text | `kind` (`script`, `source`, `interpreter`), `reason` | the path word; `DERIVED_FROM` it |
| `UnresolvedReference` | `github-actions` | A JavaScript action entry (`runs.pre`/`main`/`post`) with no file in the repository. One per action and key | the entry text | `kind: entry`, `reason` | the entry scalar |
| `UnresolvedReference` | `javascript` | A name with no declaration that is not a Node.js global (one per module and name); an import whose target cannot be found (one per site); a callee that is not a known function (one per call) | the name; the specifier; the callee's display name | names: `name`, `reason`; imports: `kind: module`, `reason`; callees: `kind: callee`, `reason` | the first reference / the import site / the call; `DERIVED_FROM` it |
| `ExternalReference` | `config` | A pre-commit hook of another repository, referred to by its `Hook` | repository | `kind: hook`, `repository`, `ref`, `hook` | none |
| `ExternalReference` | `javascript` | A module outside the repository (a package, a Node.js builtin), a global's member or a builtin method that a call or import targets. One per repository and name | `specifier[.member]`, `name.member` | `of` (`module`, `global`, `method`; `wrapper`, an unmodelled github-script wrapper API: `octokit`, `getOctokit`, `@actions/glob`, `@actions/io`, `require`, `__original_require__`), `specifier` or `name`, `member` | none |

## Diagnostic layer (`layer: diagnostic`)

### `Diagnostic`
- **name**: code. **value**: message (first line). **props**: `severity` (`error`, `warning`, `info`), `document`.
- `language: bash`: `SHELL_SYNTAX` (error), `SHELL_UNSUPPORTED` (info: unsupported or ambiguous shell,
  zsh/ksh file), `SHELL_ANALYSIS_LIMIT` (warning: a loop or summary fixed point hit its bound).
- `language: javascript`: `JS_SYNTAX` (error: a recovered or fatal Babel error), `JS_NOT_PARSED`
  (info: over 1 MiB, or nested deeper than the parser supports), `JS_ANALYSIS_LIMIT` (warning for a located limit:
  expression or body nesting; info for a loop fixed point or summary passes)
  ([frontend](../frontends/javascript.md#diagnostics)).
- `language: yaml`: every error and warning eemeli/yaml reports (`DUPLICATE_KEY`, `BAD_INDENT`,
  `BLOCK_AS_IMPLICIT_KEY`, `TAG_RESOLVE_FAILED`, …, see the
  [yaml error codes](https://eemeli.org/yaml/#errors)), plus `UNRESOLVED_ALIAS`. Location: the parser's error range.
- `language: github-actions`: `SEMANTIC_SKIPPED` (warning) when a workflow or action file's first document has YAML
  errors or its root is not a mapping (location: the document); `CYCLIC_INVOCATION` (warning) at an invocation site on
  a cycle of local invocations; `EXPANSION_LIMIT` (warning) when alias expansion exceeds the visit budget.
- `language: github-actions-expression` (errors): `EXPRESSION_NOT_CLOSED`, `EXPRESSION_SYNTAX`,
  `EXPRESSION_NOT_ALLOWED`, `FUNCTION_NOT_AVAILABLE`. Location: the expression, or the error position within it
  ([frontend](../frontends/github-actions-expressions.md#errors)).
- Reached from its `File` by `CONTAINS`.
