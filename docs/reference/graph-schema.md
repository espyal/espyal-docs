# Graph schema

The public shape of an Espyal graph (schema version 8). Per-type detail is in [Node types](node-types.md) and [Relationships](relationships.md).

## Node columns

Every node, of every layer and language, is a row of `Node` with these columns:

| Column | Type | Meaning | Null when |
| --- | --- | --- | --- |
| `id` | STRING, primary key | `<Type>_<16 hex>`, deterministic (see [identifiers](#identifiers-and-determinism)) | never |
| `layer` | STRING | `repository`, `ast`, `semantic`, `synthetic`, `reference`, `diagnostic`, `state` | never |
| `language` | STRING | Producer: `yaml`, `github-actions`, `github-actions-expression`, `bash`, `javascript`; interpreter targets may be `File` nodes with `python`, …, imported JSON data `File`s `json` | `Repository` |
| `type` | STRING | Native node type for `ast` (`YAMLMap`, …), otherwise the Espyal type (`Job`, …) | never |
| `file` | STRING | Repository-relative POSIX path of the owning file (the file identifier) | `Repository`, `ExternalReference`, `synthetic` nodes |
| `startOffset`, `endOffset` | INT64 | UTF-16 offsets into the file, end exclusive | no source position |
| `line`, `col` | INT64 | Start: 1-based line, 0-based column | as above |
| `endLine`, `endCol` | INT64 | End position, same convention | as above |
| `name` | STRING | The node's name: mapping key of a `Pair`, anchor of an `Alias`, job id, env name, event, `uses:` text, diagnostic code | no natural name |
| `value` | STRING | Scalar value (stringified parsed value), condition text, permission level, expression body, diagnostic message | no natural value |
| `props` | STRING (JSON) | Every other property; null and absent properties are omitted | no extra properties |

A **source-backed node** is any node with `file` and offsets. All `ast`, `semantic`, `UnresolvedReference` and
`diagnostic` nodes are source-backed; `ExternalReference`, `synthetic` nodes and `Repository` are not.

## Layers and types

| Layer | Language | Types |
| --- | --- | --- |
| `repository` | – / `yaml` / `bash` / `javascript` / `json` / interpreter languages | `Repository`, `File` |
| `ast` | `yaml` | `Document`, `YAMLMap`, `YAMLSeq`, `Pair`, `Scalar`, `Alias` |
| `ast` | `bash` | the 46 native sh-syntax types (`File`, `Stmt`, `CallExpr`, `Word`, `Lit`, `ParamExp`, `CmdSubst`, …) |
| `ast` | `javascript` | the native `@babel/parser` types (`Program`, `Identifier`, `CallExpression`, `MemberExpression`, `StringLiteral`, …) and `CommentLine` / `CommentBlock`; also the rows of embedded `actions/github-script` scripts, whose `file` is the YAML file |
| `ast` | `github-actions-expression` | `ContextAccess`, `IndexAccess`, `Literal`, `Star`, `FunctionCall`, `Unary`, `Binary`, `Logical`, `Grouping` |
| `semantic` | `github-actions` | `Workflow`, `Action`, `Trigger`, `Job`, `Step`, `Input`, `Output`, `EnvVar`, `Permission`, `Condition`, `Script`, `Expression`, `MatrixVariable`, `DefaultValue`, `Argument`, `CallOutput`, `ImplicitInput`, `EnvironmentEntry` |
| `semantic` | `bash` | `ShellProcess`, `ShellFunction`, `ShellCommand`, `ShellVariable`, `ShellParameter`, `StandardStream`, `FileWrite`, `FileRead`, `Interpolation`, `ImplicitInput`, `CallOutput`, `EnvironmentEntry` |
| `semantic` | `javascript` | `Module`, `Scope`, `Variable`, `Function`, `Parameter`, `Export`, `OpaqueCall`, `ProcessArgument`, `EnvironmentEntry`, `StandardStream`, `FileRead`, `FileWrite`, `ChildProcess`; `Interpolation` (a `${{ }}` site of a github-script script) |
| `synthetic` | `github-actions` | `Context`, `ContextProperty`, `Secret`, `Variable`, `RunnerVariable`; `ActionModel` (an applied action summary) |
| `synthetic` | `javascript` | `Global` |
| `reference` | `yaml`, `github-actions`, `bash`, `javascript` | `UnresolvedReference`, `ExternalReference` |
| `state` | `github-actions` | `RunnerResource`, `ResourceVersion` ([runner state](../semantics/runner-lifecycle.md)) |
| `diagnostic` | `yaml`, `github-actions`, `github-actions-expression`, `bash`, `javascript` | `Diagnostic` |

## Relationship columns

Every relationship table is `FROM Node TO Node` with `key STRING, idx INT64, props STRING`. See
[Relationships](relationships.md) for what each relationship puts in them.

| Relationship | Class | From → To |
| --- | --- | --- |
| `CONTAINS` | structural | Repository → File; File → Document, Diagnostic; Expression → expression AST root; File / Script → bash root; File → `Program`, comments; `Module` → root `Scope`, `Scope` → child `Scope`; github-script `Argument` → `Program` |
| `SON` | structural | AST parent → AST child (YAML; Scalar → expression root; expression AST; Scalar → embedded `Program`, `key: script`) |
| `HAS_KEY` | structural | Pair → key node |
| `HAS_VALUE` | structural | Pair → value node |
| `REFERS_TO` | structural / semantic | Alias → anchored node or UnresolvedReference; expression reference → declaration, synthetic node or UnresolvedReference (`props.resolution`); JavaScript reference `Identifier` → `Variable`, `Global`, `UnresolvedReference`, `Interpolation` (`resolution: interpolation`); external `ExternalReference` → `ActionModel` (`resolution: summary`, `match`, `certainty`, `mutable`) |
| `DERIVED_FROM` | semantic (provenance) | semantic node, GitHub Actions / bash / JavaScript UnresolvedReference → AST node |
| `HAS_TRIGGER` | semantic | Workflow → Trigger |
| `HAS_JOB` | semantic | Workflow → Job |
| `HAS_STEP` | semantic | Job, Action → Step |
| `DEPENDS_ON` | semantic | Job → Job, UnresolvedReference |
| `PRECEDES` | semantic | Step → next Step |
| `DECLARES` | semantic | Workflow, Job, Step, Trigger, Action → EnvVar, Input, Output, MatrixVariable; site Step/Job → Argument, CallOutput; Context → synthetic members; external ExternalReference → its input/output identities; `Scope` → `Variable`, `Function` → `Parameter`, `Module` → `Export` |
| `SCOPES` | semantic | EnvVar → Job, Step; Permission → Job |
| `CALLS_ACTION` | semantic | Step → Action, ExternalReference, UnresolvedReference; to an external action: `props.resolution` (`summary` with `model`, `version`, `match`; `opaque`, with `reason` for an unsupported version) |
| `CALLS_WORKFLOW` | semantic | Job → Workflow, ExternalReference, UnresolvedReference |
| `EXECUTES` | semantic | Step → Script; Script → bash ShellProcess; JavaScript `Action` → entry `Module` / `File` / UnresolvedReference (`key`: `pre`, `main`, `post`); Step → github-script `Module` (`key: script`) |
| `HAS_PERMISSION` | semantic | Workflow, Job → Permission |
| `HAS_CONDITION` | semantic | Job, Step → Condition |
| `HAS_EXPRESSION` | semantic | evaluating element → Expression |
| `CALLS_SCRIPT` | semantic | ShellCommand → repository File, UnresolvedReference (`props.mode`; `language: javascript` for node targets) |
| `CALLS` | semantic | JavaScript call AST node → `Function`, `ExternalReference`, `UnresolvedReference` (`props.certainty`, `model`, `callback`) |
| `IMPORTS` | semantic | JavaScript import site AST node → `Module`, repository `File`, `ExternalReference`, `UnresolvedReference` (`props.kind`, `specifier`, `resolvedFrom`) |
| `HAS_DEFAULT` | semantic | Input → DefaultValue |
| `BINDS_INPUT` | semantic (per invocation) | Argument, DefaultValue → Input, ExternalReference, UnresolvedReference (`props.site`) |
| `BINDS_OUTPUT` | semantic (per invocation) | Output, ExternalReference → CallOutput (`props.site`) |
| `READS` | data flow (access) | Expression → the declaration a reference in it consumes (`props.access`, `props.resolution`); bash command → ShellVariable; JavaScript operation AST node → `Variable` / `Global` / `UnresolvedReference`; readers → `ResourceVersion` |
| `WRITES` | data flow (access) | Expression → the holder its result is stored in; Script → its step's command CallOutput (possibly); bash command → ShellVariable; JavaScript operation AST node → `Variable`; writers (`FileWrite`, …) → `ResourceVersion`, step `CallOutput` |
| `FLOWS_TO` | data flow (value) | value → value (`props.kind`, `certainty`, `via`; `call`/`site` across invocations; `channel` at commands); a summary's input → output transfer between external identities (`via: summary`) |

### Provenance of summary rows

Every node and relationship an [action summary](external-actions.md) contributes carries `props.source: "summary"`,
`props.model` (the `ActionModel` id) and `props.rule`. Other rows never carry `source: "summary"`.

## Invariants

- Every `ast` node except a YAML `Document`, the bash root (`File`, language bash) of a shell file, a JavaScript
  `Program` and a JavaScript comment has exactly one `SON` parent; `(parent, key, idx)` is unique. A JavaScript
  `Program` and its comments are `CONTAINS`ed by their repository `File`. An inline script's bash root hangs under its `run:` `Scalar`.
  Exception: a `run:` scalar reached through a YAML alias by two steps has one bash root per step, both
  `SON {key: script, idx: -1}` of the same scalar.
- Every `SON` edge stays within one file; every `ast` node is reachable from its file's `Document`s, or from the
  shell file's bash root.
- Every JavaScript semantic
  node has exactly one `DERIVED_FROM` (process nodes: to the module's `Program`); every call AST node has at least one
  `CALLS`; a reference `Identifier` has at most one `REFERS_TO`, exactly one when a `READS` names it as `access`, and a
  binding `Identifier` none; a non-computed member property name is never a reference; every `FLOWS_TO` has `kind`,
  `certainty` and `via`, a `site` when it has `call`.
- Every shell semantic node and `Interpolation` has one `DERIVED_FROM` to a bash AST node with the same offsets;
  no shell flow crosses a process boundary except
  on call edges.
- For every `Pair`, `HAS_KEY`/`HAS_VALUE` point at the same nodes as its `SON` `key`/`value` children.
- Every `semantic` node has exactly one `DERIVED_FROM` edge, to an `ast` node of the same file, and (except
  `Expression`, which is narrower) the same offsets.
- Every expression AST node is reachable by `SON` from the YAML `Scalar` that contains it, has that scalar's file, and
  lies within its offsets.
- Every `Expression` either has exactly one `CONTAINS` root or carries `props.error` (and a diagnostic).
- Every expression reference node has at least one `REFERS_TO`; an `invalid` one never points at the inaccessible
  declaration.
- Every `BINDS_INPUT` / `BINDS_OUTPUT` has `props.site`; every `Argument` and `CallOutput` is `DECLARES`d by exactly
  that site.
- Every `FLOWS_TO` has `kind`, `certainty` and `via`; a call edge's `site` is a `Step`, a `Job`, a
  `ShellCommand` or a JavaScript call AST node.
- No `FLOWS_TO` leaves a `Script` or `Condition`, or a reference resolved `invalid` or `unresolved`; a YAML
  `EnvironmentEntry` flows only into bash nodes of its own command or into the `EnvironmentEntry` of a JavaScript process that command runs (`INHERITS`, call enter); nothing flows into a command `CallOutput`,
  and nothing out of an external input identity.
- Every YAML `READS` goes from an `Expression`, and its `props.access` is a reference node with `REFERS_TO`; every bash
  `READS` goes from a `ShellCommand` or `ShellProcess` with a bash AST access node.
- Every `ResourceVersion` is `DECLARES`d by exactly one `RunnerResource`; consecutive versions of one resource are
  linked by `PRECEDES`; a version is `WRITES`-targeted by its operation; env, path and file resources are scoped by
  one `Job` (or composite `Action`), and no `FLOWS_TO` connects a version to a read in another job.
- Two github-script scripts in one YAML file never share a `Module`.
- No relationship has an endpoint missing from `Node`.
- Ids are unique across files, including files with identical content, and identical in every run and file order.

## Identifiers and determinism

`nodeId(type, ...parts)` = `<Type>_` + the first 16 hex digits of `sha256(parts.join("\0"))`. Parts never include
absolute paths, time or randomness:

| Node | Parts |
| --- | --- |
| `Repository` | `"repository"` (one repository per database) |
| `File` | repository-relative path |
| YAML AST node | `"yaml"`, path, structural path (`<doc>/c/<item>/k` or `/v` …) |
| YAML `Diagnostic` | `"yaml"`, path, document index, ordinal |
| YAML `UnresolvedReference` (alias) | `"yaml"`, path, the alias's structural path |
| GitHub Actions semantic node | `"github-actions"`, the source AST node's id, the owning semantic node's id and position |
| `Expression` | `"github-actions"`, the scalar's id, the YAML path it is evaluated at, its position in the scalar |
| Expression AST node | `"github-actions-expression"`, the `Expression`'s id, the node's position in the expression tree (`r/expr/index`, `r/args/1` …) |
| `ExternalReference` | `"github-actions"`, kind, the `uses:` text; input / output identity: the callee's `ExternalReference` id, `input`/`output`, lower-cased name |
| Synthetic node (`Context`, `ContextProperty`, `Secret`, `Variable`) | `"github-actions"`, name |
| `Argument`, `CallOutput`, expression `UnresolvedReference` | as semantic nodes; the owner part includes the invocation site (`<site>/with/<i>`, `<site>/out/<name>`) or the reference position. A command `CallOutput`: the `run:` scalar, `<step>/out/<lower-cased name>` |
| `ImplicitInput` | as semantic nodes: the definition's `Document`, `<definition>/<context>/<name>` |
| `EnvironmentEntry` | `"github-actions"`, the `Script` id, the variable name |
| GitHub Actions `Diagnostic` | `"github-actions"`, path, [site or expression id,] code |
| Bash AST node | `"bash"`, root key (the `Script` id for an inline script, the file path for a shell file), structural path (`r/stmts/0/cmd/args/1`, field names and indices from the root) |
| Shell semantic node, `Interpolation` | `"bash"`, the source bash AST node's id, a qualifier (the process kind, the stream, the variable name and its scope owner, the expression id for an `Interpolation`, the call site for a `CallOutput`) |
| `RunnerVariable` | `"github-actions"`, name |
| `RunnerResource` | `"github-actions"`, kind, scope node id, base, name (or the operation and site for a symbolic resource) |
| `ResourceVersion` | `"github-actions"`, resource id, operation id, step, site, record index |
| Bash `Diagnostic` | `"bash"`, path, the root key (or, for `SHELL_ANALYSIS_LIMIT`, the loop's or root's AST id), code |
| Bash `UnresolvedReference` | as shell semantic nodes: the path word's AST id, `"script"` (one per site; `layer: reference`) |
| JavaScript `File` | repository-relative path (shared with a shell command that runs the file) |
| JavaScript AST node | `"javascript"`, file path, structural path (`p/body/0/expression/callee`, Babel field names and indices from the `Program`); comments `c/<i>` |
| `Module`, `Scope`, `Variable`, `Function`, `Parameter` | `"javascript"`, the source AST node's id (a `Variable`: its first binding `Identifier`; qualifiers `annexB`, `arguments`) |
| `Export`, `ProcessArgument`, `EnvironmentEntry`, `StandardStream` | `"javascript"`, the module's file path, the export name / argv index / variable name / stream |
| `OpaqueCall`, `FileRead`, `FileWrite`, `ChildProcess` | `"javascript"`, the call's AST id, `call` / `read` / `write` / `child` |
| `Global` | `"javascript"`, name |
| JavaScript `ExternalReference` | `"javascript"`, `module` / `global` / `method`, specifier or name, member |
| JavaScript `UnresolvedReference` | names: `"javascript"`, file, name; imports: the import site's id, `import`; callees: the call's id, `callee` |
| JavaScript `Diagnostic` | `"javascript"`, path, the error key, code; analysis limits: path, `analysis`, the message or the AST id |

Structural paths make AST ids unique by construction, including zero-width implicit nulls that share an offset. The
owner and position in semantic ids keep nodes distinct when YAML aliases make two owners, or two positions of one
owner, read the same AST node (`steps: *common` in two jobs; `on: [*t, *t]`).

Consequences:

- Generating the same repository twice gives the same node ids and the same edges. `espyal graph export --format json`
  of two such databases is byte-identical; the database files themselves are not.
- An id changes when the element it names moves to another structural position, so do not store ids across commits. Use
  a finding's `id` or its SARIF fingerprint to track findings.

## Storage

A graph is one [LadybugDB](https://ladybugdb.com/) 0.21.2 file, queried with openCypher. Besides `Node` and the
relationship tables there are two tables without relationships: `Source {path, code}` holds the text of every ingested
file, and `Meta {key, value}` holds run metadata (`schemaVersion`, `schema`, `shellParser`, `jsParser`, `actionModels`,
`durationMs`, counts). Every relationship table exists in every database, so a query for a type with no rows returns an
empty result.

Offsets are UTF-16 code units. Slice source text in JavaScript (`code.slice(startOffset, endOffset)`), not with Cypher's
`substring()`, which counts code points.

## Query examples

```cypher
// Steps that invoke an action from outside the repository, with location
MATCH (s:Node {type: 'Step'})-[c:CALLS_ACTION]->(t:Node {type: 'ExternalReference'})
RETURN s.file, s.line, c.key

// Expressions inside run scripts of reusable workflows
MATCH (w:Node {type: 'Workflow'})-[:HAS_TRIGGER]->(:Node {name: 'workflow_call'}),
      (w)-[:HAS_JOB]->(:Node)-[:HAS_STEP]->(:Node)-[:EXECUTES]->(sc:Node)-[:DERIVED_FROM]->(src:Node),
      (x:Node {type: 'Expression'})-[:DERIVED_FROM]->(src)
RETURN w.file, x.line, x.value

// What every expression in a step's run script refers to, and how it resolved (one row per target)
MATCH (s:Node {type: 'Step'})-[:EXECUTES]->(:Node)-[:HAS_EXPRESSION]->(x:Node)-[:CONTAINS]->(:Node)-[:SON*0..]->(r:Node)-[e:REFERS_TO]->(t:Node)
RETURN s.file, x.line, e.key, t.type, t.name, e.props

// Per invocation: argument -> callee input
MATCH (a:Node {type: 'Argument'})-[b:BINDS_INPUT]->(i:Node {type: 'Input'}) RETURN a.file, a.line, a.name, i.file, b.props

// Env declarations visible in a step, with where they were declared
MATCH (d:Node {type: 'EnvVar'})-[:SCOPES]->(s:Node {id: $step}) RETURN d.name, d.file, d.line

// What reads a declaration, and through which reference
MATCH (x:Node {type: 'Expression'})-[r:READS]->(d:Node {id: $decl}) RETURN x.file, x.line, x.value, r.props

// One data-flow hop out of a node (context-insensitive; use `espyal graph flow` for matched invocations)
MATCH (a:Node {id: $id})-[f:FLOWS_TO]->(b:Node) RETURN b.type, b.name, b.file, b.line, f.props

// Command text vs process environment of every command
MATCH (src:Node)-[f:FLOWS_TO]->(c:Node) WHERE c.type IN ['Script', 'EnvironmentEntry']
RETURN c.type, c.file, c.line, src.type, src.name, f.props

// The source text of a node is Source.code sliced by offsets (in the client: offsets are UTF-16)
MATCH (s:Source {path: $file}) RETURN s.code

// Action summaries: how each external action resolved, and the rows summaries contributed
MATCH (s:Node {type: 'Step'})-[c:CALLS_ACTION]->(x:Node {type: 'ExternalReference'}) RETURN s.file, s.line, x.name, c.props
MATCH ()-[f:FLOWS_TO]->() WHERE f.props CONTAINS '"source":"summary"' RETURN f.props

// JavaScript: what each call in a file resolves to, and every module import
MATCH (c:Node {file: $file})-[k:CALLS]->(t:Node) RETURN c.line, t.type, t.name, k.props
MATCH (i:Node)-[m:IMPORTS]->(t:Node) RETURN i.file, i.line, m.props, t.type, t.name
```
