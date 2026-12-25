# GitHub Actions semantic layer

What the graph records for workflows and action metadata files: what they **declare**, the `${{ }}` expressions they
contain, what each expression reference resolves to, and the per-invocation bindings of local actions and reusable
workflows. Related pages: [expressions](../frontends/github-actions-expressions.md), [context model](contexts.md),
[resolution](resolution.md), [invocations](invocations.md).

Node types are in [Node types](../reference/node-types.md#github-actions-semantic-layer-layer-semantic-language-github-actions),
edges in [Relationships](../reference/relationships.md#github-actions).

## Files and documents

| File | Treated as |
| --- | --- |
| `.github/workflows/*.yml`, `*.yaml` (directly in that directory) | workflow → `Workflow` |
| any `action.yml` / `action.yaml` | action metadata → `Action` |
| anything else | YAML structure only |

- Only document 0 of a file is interpreted (GitHub reads one document). `Workflow.props.multiDocument` flags files
  with more.
- A document with any YAML error (including a duplicate key) or a non-mapping root gets no semantics and a
  `SEMANTIC_SKIPPED` diagnostic. GitHub rejects such files too, so declared semantics are undefined.
- Every reference resolves whatever the file order.

## YAML access

`YamlView` dereferences aliases everywhere (`deref` follows `REFERS_TO`), so `steps: *common` or `env: *base` read the
anchored node. `get(map, key)` returns the last pair with that key. Merge keys (`<<`) are not applied.

## What is recognised

| Construct | Source | Result |
| --- | --- | --- |
| Workflow | document root | `Workflow`, `name` from `name:` |
| Triggers | `on:` scalar, sequence or mapping | `Trigger` per event, `HAS_TRIGGER` |
| Workflow inputs | `on.workflow_dispatch.inputs`, `on.workflow_call.inputs` | `Input {kind: input}`, `DECLARES` from the trigger |
| Reusable-workflow secrets | `on.workflow_call.secrets` | `Input {kind: secret}` |
| Reusable-workflow outputs | `on.workflow_call.outputs` | `Output`, `DECLARES` from the trigger |
| Jobs | `jobs.<id>` | `Job`, `HAS_JOB` |
| Job dependencies | `needs:` (string or list) | `DEPENDS_ON` |
| Job outputs | `jobs.<id>.outputs` | `Output`, `DECLARES` |
| Env | `env:` on workflow, job, step | `EnvVar`, `DECLARES`; `SCOPES` to every job/step where effective |
| Permissions | `permissions:` on workflow, job | `Permission`, `HAS_PERMISSION`; workflow ones `SCOPES` jobs without their own |
| Conditions | `if:` on job, step | `Condition`, `HAS_CONDITION` |
| Steps | `steps:` items | `Step`, `HAS_STEP`, `PRECEDES` |
| Action invocations | step `uses:` | `CALLS_ACTION` |
| Reusable workflow invocations | job `uses:` | `CALLS_WORKFLOW` |
| Command invocations | step `run:` | `Script`, `EXECUTES` |
| Expressions | `${{ … }}` in any scalar; implicit `if:` | `Expression`, its native AST, `HAS_EXPRESSION` from the evaluating element ([frontend](../frontends/github-actions-expressions.md)) |
| Expression references | context access chains in expressions | `REFERS_TO {resolution}` to declarations ([resolution](resolution.md)) |
| Matrix variables | `strategy.matrix` keys and `include` keys | `MatrixVariable`, `DECLARES` from the job |
| Input defaults | `inputs.<name>.default` | `DefaultValue`, `HAS_DEFAULT` |
| Invocation arguments | `with:`; reusable-workflow `secrets:` | `Argument`, `DECLARES` from the site; `BINDS_INPUT` ([invocations](invocations.md)) |
| Invocation outputs | callee outputs, per site | `CallOutput`, `DECLARES` from the site; `BINDS_OUTPUT` |
| Action metadata | `action.yml` `inputs`, `outputs`, `runs.using`, `runs.steps` (composite) | `Action`, `Input`, `Output`, `HAS_STEP` |
| JavaScript action entries | `runs.using: node12/16/20/24`, `runs.pre`, `runs.main`, `runs.post` | `Action -[EXECUTES {key}]->` the entry `Module` / `File` / `UnresolvedReference {kind: entry}`; `Action.program`; input, environment and output bindings ([JavaScript actions](javascript-actions.md)) |
| Undeclared outputs of a JavaScript action | `steps.<id>.outputs.<name>` not in the action's `outputs:` | a per-site `CallOutput {provider: callee, declared: false}` (`exact`), written by the program's `GITHUB_OUTPUT` records |

## Reference resolution

`uses:` text is classified in this order:

1. Empty or non-scalar → unresolved ("empty or non-scalar uses").
2. Contains `${{` → unresolved ("dynamic (expression in uses)").
3. Starts with `./` → local. The rest is normalised (`posix.normalize`, trailing `/` dropped); leaving the repository
   → unresolved. A step resolves to the `Action` of `<dir>/action.yml` or `<dir>/action.yaml`; a job resolves to the
   `Workflow` of that exact path. Missing → unresolved with the path in `reason`.
4. `docker://…` (steps) → `ExternalReference {kind: docker}`.
5. `owner/repo[/path]@ref` → `ExternalReference {kind: action | workflow}`.
6. Anything else → unresolved ("not a recognised uses reference").

An external action (5) is then looked up in the action-summary registry: a verified version of a modelled
action resolves to a **summary** (`CALLS_ACTION {resolution: summary, model, version, match}`, an `ActionModel` node,
documented input and output identities); any other ref stays opaque (`resolution: opaque`, with `reason` when only the
version is not modelled). Local actions are always analysed natively ([action summaries](../reference/external-actions.md)).

`needs:` names resolve to jobs of the same workflow, otherwise to `UnresolvedReference {kind: job}`.

Nothing is downloaded. A reference to the repository itself by `owner/repo` is external, because the repository's own
name is not known.

### Definitions versus invocation sites

- The invocation site is the `Step` (actions) or `Job` (reusable workflows) holding `uses:`: one node per site, with
  its own `with:` subtree in the AST. Two steps using the same action are two `Step` nodes with two edges to one
  definition.
- Definitions (`Action`, `Workflow`, `ExternalReference`) carry no per-call state. `ExternalReference` is shared by
  every site with the same `uses:` text.
- `UnresolvedReference` is per site (with the site's location), because the reason can depend on the site.
- Through YAML aliases, one AST node can be read by several owners (two jobs with `steps: *common`). Semantic ids
  include the owner and position, so each job gets its own `Step` nodes.

## Opaque representations

- **Scripts**: `Script` derived from the `run:` scalar. The text stays on that `Scalar` (`props.raw` is the exact
  source, `value` the de-indented script); the `Script` node stores the working directory and the effective shell (with
  `defaults.run` precedence). A bash or POSIX script is parsed under the scalar (`opaque: false`,
  [Bash](../frontends/bash.md)); other shells stay opaque ([command boundaries](command-boundaries.md)).
- **Expressions**: parsed, never evaluated ([expressions](../frontends/github-actions-expressions.md#source-locations)).
- **Conditions**: `Condition.value` is the `if:` text as written; its expression (implicit or explicit) hangs off the
  `Condition` through `HAS_EXPRESSION`.
- **External definitions**: `ExternalReference` for the callee, plus identities of its referenced inputs and outputs;
  their contents are unknown. A supported version of a modelled action gains documented inputs and outputs and its
  effects on files, artifacts and caches ([external actions](../reference/external-actions.md)).
- **Local JavaScript actions**: the entry modules are parsed, analysed and bound per calling step
  ([JavaScript actions](javascript-actions.md)); a missing or unparsed entry ends flows at `action-program`.

## Examples

Input `.github/workflows/hello.yml`:

```yaml
on: pull_request
jobs:
  greet:
    steps:
      - uses: actions/checkout@v4
      - run: echo "${{ github.head_ref }}"
```

Semantic and structural-ownership edges generated (`SON`, `HAS_KEY`, `HAS_VALUE` omitted):

```text
Repository(ex) -[CONTAINS idx=0]-> File(.github/workflows/hello.yml)
File(.github/workflows/hello.yml) -[CONTAINS idx=0]-> Document
Workflow(.github/workflows/hello.yml) -[DERIVED_FROM]-> Document
Workflow -[HAS_TRIGGER idx=0]-> Trigger(pull_request)      Trigger -[DERIVED_FROM]-> Scalar("pull_request")
Workflow -[HAS_JOB idx=0]-> Job(greet)                     Job -[DERIVED_FROM]-> Pair(greet)
Job(greet) -[HAS_STEP idx=0]-> Step                        Step -[DERIVED_FROM]-> YAMLMap
Job(greet) -[HAS_STEP idx=1]-> Step                        Step -[DERIVED_FROM]-> YAMLMap
Step -[PRECEDES]-> Step
Step -[CALLS_ACTION key=actions/checkout@v4]-> ExternalReference(actions/checkout@v4)
Step -[EXECUTES]-> Script                                  Script -[DERIVED_FROM]-> Scalar("echo \"${{ github.head_ref }}\"")
Expression("github.head_ref") -[DERIVED_FROM]-> Scalar("echo \"${{ github.head_ref }}\"")
```

The graph also has `Expression -[CONTAINS]-> IndexAccess` (the expression's syntax tree under the scalar),
`Script -[HAS_EXPRESSION]-> Expression` and `IndexAccess -[REFERS_TO {exact}]-> ContextProperty(github.head_ref)`.
