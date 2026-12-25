# GitHub Actions expressions

Every `${{ … }}` in a workflow or action file, and every implicit `if:` expression, becomes a syntax tree in the graph,
under language `github-actions-expression`. Expressions are parsed with GitHub's own
[`@actions/expressions`](https://github.com/actions/languageservices) 0.3.62, and resolved but never evaluated.

## Where expressions are found

`walkSchema()` walks a workflow or action document through `YamlView` (aliases dereferenced) together with the
schema definitions, applying the same rules as the official template reader:

- The root is `workflow-root` (workflows) or `action-root-strict` (action metadata, as the official action parser).
- A mapping key's definition comes from the mapping's `properties`, else its `loose-value-type`; a sequence item's from
  `item-type`. For a `one-of`, the alternative whose properties cover every key of the mapping is chosen (`job-factory`
  versus `workflow-job`; `run-step` versus `regular-step`).
- A definition's `context` list is **added** to the inherited list when the definition is entered as a property type,
  loose value type or item type. A `one-of` alternative's own context is not added (the reader parses scalars with the
  `one-of` definition's context).
- A key the schema does not know allows no expression (GitHub rejects the file).

Every scalar (mapping keys included) is visited with its YAML path and **field**: `{def, context}`, for example
`jobs.build.steps[2].env.TITLE` → `step-env` with `github, inputs, vars, needs, strategy, matrix, secrets, steps, job,
runner, env, hashFiles(1,255)`. The tables of every definition with a context are in [Context model](../semantics/contexts.md#availability-by-field).

A scalar yields expressions when its decoded value contains `${{`, or when its field is an **implicit** expression
field: `job-if`, `step-if`, `runs-if` and `snapshot-if` (the reader's if-condition conversion). An implicit field
whose value contains no `${{` is one expression: the whole trimmed value. An implicit field whose value contains
`${{` is scanned like any other scalar.

A visit budget (200,000 YAML nodes per document) bounds alias expansion; exceeding it skips expressions for the
document with an `EXPANSION_LIMIT` diagnostic.

## Scanning

`scan(value)` is GitHub's own algorithm (`parseScalar` in the template reader): find `${{`; then the expression ends at
the first `}}` **outside a single-quoted string literal** (`''` toggles twice and stays balanced). It runs on the
**decoded** YAML value, as GitHub does, so `"${{ x }}"` is an expression and `${{ format('}}', x) }}` is one
expression. An unclosed `${{` ends the scan and gives an `EXPRESSION_NOT_CLOSED` diagnostic.

Each occurrence becomes one `Expression` node. Its `value` is the inner text, trimmed. Literal text around expressions
stays in the YAML `Scalar` (`value` decoded, `props.raw` exact); `Expression.props.embedded` is `true` when the scalar
has text besides the expression (GitHub then joins the parts with `format()`, so an embedded expression in an `if:`
makes it a non-empty string). Several expressions in one scalar are ordered by `idx` on `HAS_EXPRESSION` and on the
scalar's `SON {key: expression}` edges.

## Source locations

Expressions are found in the decoded value, but locations must point at the original text. `align(value, raw)` maps
each decoded character to its source offset (a greedy subsequence alignment of the decoded value against the scalar's
raw source; characters produced by escapes map to nothing). Every Expression records the result in
`props.precision`:

| Precision | Meaning | Location | `props.raw` |
| --- | --- | --- | --- |
| `exact` | the source slice equals the decoded text | the exact `${{ … }}` (or the implicit expression) | the source text |
| `span` | the bounds are exact, but YAML indentation, folding or line breaks inside differ from the decoded text (multi-line `\|` / `>` scalars) | the exact source span | the source text, with its indentation |
| `scalar` | no reliable mapping (an escape inside or around the expression, e.g. `${{`) | **the whole scalar**: never an invented position | absent |

Each expression AST node is located the same way: its span in the expression text goes through the same alignment;
when that fails or the expression is `scalar`, the node takes the expression's location. Locations are therefore always
inside the scalar, and exact wherever the source contains the expression's text.

## AST in the graph

The parser's classes become `ast` nodes with `language: github-actions-expression`, type = class name:

| Type | name | value | props | Children (`SON key`) |
| --- | --- | --- | --- | --- |
| `ContextAccess` | context name as written | – | – | – |
| `IndexAccess` | – | – | `syntax`: `dot` (`a.b`), `bracket` (`a['b']`, `a[x]`), `star` (`a.*`, `a[*]`) | `expr`, `index` |
| `Literal` | – | the literal as a string (`null` for `null`) | `kind`: `string`, `number`, `boolean`, `null`; `lexeme` | – |
| `Star` | – | – | – | – |
| `FunctionCall` | function name as written | – | – | `args` (idx 0…) |
| `Unary` | operator (`!`) | – | – | `expr` |
| `Binary` | operator (`==`, `!=`, `<`, `<=`, `>`, `>=`) | – | – | `left`, `right` |
| `Logical` | operator (`&&`, `\|\|`) | – | – | `args` (idx 0…) |
| `Grouping` | – | – | – | `group` |

Member access `a.b` is an `IndexAccess` whose index is a `Literal` (`syntax: dot`), exactly as in the parser. Node
locations include tokens the AST does not keep (`(`, `)`, `]`), so `FunctionCall` spans `name(…)` and `Grouping` its
parentheses.

The links between YAML and expression:

```text
Scalar ─SON {key: expression, idx: i}─> expression AST root          (the YAML AST continues into the expression's)
Expression ─DERIVED_FROM─> Scalar                                     (provenance, as every semantic node)
Expression ─CONTAINS─> expression AST root                            (which root is this expression's)
owner ─HAS_EXPRESSION {key: field definition, idx: i}─> Expression    (where it is evaluated)
```

`owner` is the most specific semantic node at the expression's YAML path: `Condition`, `Script`, `EnvVar`, `Input`,
`Output`, `Argument`, `DefaultValue`, `MatrixVariable`, else the `Step`, `Job`, `Trigger`, `Workflow` or `Action`.

Through a YAML alias, one scalar can be evaluated in several places; each place gets its own `Expression` and AST
(ids include the YAML path), so each is resolved in its own scope.

## Errors

| Diagnostic (`language: github-actions-expression`) | When | Expression |
| --- | --- | --- |
| `EXPRESSION_NOT_CLOSED` | `${{` without `}}` | `form: unclosed`, no AST |
| `EXPRESSION_SYNTAX` | the parser rejects it (syntax, empty `${{ }}`, unknown context name or function, argument count, depth, length) | no AST; located at the parser's error position when it maps |
| `EXPRESSION_NOT_ALLOWED` | an expression in a field that allows none (`uses:`, `on.push.branches`, unknown keys) | AST kept; every reference `invalid` |
| `FUNCTION_NOT_AVAILABLE` | `always()`, `success()`, `failure()`, `cancelled()` or `hashFiles()` where the field does not allow it | AST kept; located at the call |

Every failure also sets `Expression.props.error`. No expression is dropped: each is either parsed (exactly one
`CONTAINS` root) or carries an error.

## References

`parseExpression()` also returns the expression's **references**: maximal access chains rooted at a named context,
`github.event.issue.title`, `steps['build'].outputs[matrix.k]`, `needs.*.result`. The outermost `IndexAccess` (or the
`ContextAccess` itself) is the reference node; its path is a list of segments: static (a literal member or index),
`*`, or dynamic (any other index expression, rendered `[?]`). A dynamic index is itself searched for references, so
`steps[matrix.id]` also references `matrix.id`. `fromJSON(x).a` is not a context reference (its chain starts at a
function), but `x` inside it may be. How references resolve: [Declaration and reference resolution](../semantics/resolution.md).

## Example

`run: echo "title=${{ github.event.issue.title }}"` produces:

```text
Step -[EXECUTES]-> Script -[HAS_EXPRESSION key=string-steps-context idx=0]-> Expression("github.event.issue.title")
Expression {form: explicit, precision: exact, embedded: true, raw: "${{ github.event.issue.title }}"}
Expression -[DERIVED_FROM]-> Scalar("echo \"title=${{ … }}\"") -[SON key=expression idx=0]-> IndexAccess (dot)
Expression -[CONTAINS]-> IndexAccess
IndexAccess -[SON expr]-> IndexAccess -[SON expr]-> IndexAccess -[SON expr]-> ContextAccess(github)
                                                                 -[SON index]-> Literal("event")
            ...                                   -[SON index]-> Literal("issue")
IndexAccess -[SON index]-> Literal("title")
IndexAccess -[REFERS_TO key=github.event.issue.title {resolution: exact}]-> ContextProperty(github.event.issue.title)
```
