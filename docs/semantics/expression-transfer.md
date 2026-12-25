# Expression transfer models

How values flow through the native GitHub Actions expression AST (`language: github-actions-expression`). The edges go
from an operand (a `SON` child) to the operation that consumes it, then from the AST root to the `Expression`, then
from the `Expression` into whatever stores its result. Nothing is evaluated.

## Sources of the semantics

- Operators and functions: `@actions/expressions` **0.3.62**, `evaluator.js` (`visitLogical`, `visitUnary`,
  `visitBinary`) and `funcs.js` / `funcs/*.js` (`wellKnownFunctions`: `case`, `contains`, `endsWith`, `format`,
  `fromJSON`, `join`, `startsWith`, `toJSON`), the same package Espyal parses with.
- Field-specific functions (`success`, `failure`, `always`, `cancelled`, `hashFiles`): GitHub's workflow schema
  (`@actions/workflow-parser` 0.3.62) and the documented expression functions.

## Kinds

| Kind | The destination's value… | Certainty |
| --- | --- | --- |
| `value` | is the source's value | definite |
| `member` | is a part of the source (property, index, object filter `.*`) | definite |
| `select` | may be the source's value, as one of several alternatives | possible |
| `transform` | is computed from the source and carries its content (`format`, `join`, `toJSON`, `fromJSON`) | definite |
| `interpolate` | contains the source's text together with other parts (a scalar's literal text, a command) | definite |
| `predicate` | is a boolean computed from the source | definite |
| `selector` | is chosen by the source without containing it (a dynamic index; `hashFiles` patterns) | definite |
| `size` | is the length or count of the source (shell `${#X}`; JavaScript `process.argv.length`, `Buffer.byteLength`) | definite |
| `store` | contains the source as one of its parts (an object property, an array element, a value spread into an object or array, a named CommonJS export in `module.exports`, a yielded value in a generator's iterator); reading the part back is `member` ([JavaScript data flow](javascript-dataflow.md#the-store-kind)) | definite (possible where the part may not be written) |
| `unknown` | depends on it in an unmodelled way (a function with no model; none exist for the pinned parser) | possible |

GitHub expressions use the kinds above except `size` and `store`; the JavaScript transfer rules (operators,
templates, builtin functions and methods) are in [JavaScript data flow](javascript-dataflow.md#expressions), with the
same kinds.

The kinds are deliberately not a sanitiser model: `toJSON`, `format`, comparisons and `hashFiles` are described by
what they compute, and none is treated as making a value safe ([Limitations](../limitations.md)).

## Rules per AST node

| Node | Operand → node | Kind |
| --- | --- | --- |
| reference (outermost `ContextAccess`/`IndexAccess` chain rooted at a context) | its value comes from its declaration(s): `FLOWS_TO` declaration → reference node, added by resolution ([Resolution](resolution.md)); the chain's inner nodes carry no flow | `value`, or `member` when the path goes past the declaration (`inputs.cfg.a`) |
| — its dynamic index (`steps[matrix.id]`, `github.event[inputs.k]`) | index expression → reference node | `selector` |
| `IndexAccess` that is not a reference (`fromJSON(x).a`, `fromJSON(x)[i]`, `fromJSON(x).*.name`) | `expr` → node; a non-literal `index` → node | `member`; `selector` |
| `Grouping` | inner → node | `value` |
| `Unary` (`!`, the only unary operator) | operand → node | `predicate` |
| `Binary` (`==`, `!=`, `<`, `<=`, `>`, `>=`, the only binary operators) | both operands → node | `predicate` |
| `Logical` (`&&`, `\|\|`) | every operand → node | `select`, possible: GitHub returns an operand, not a boolean (`&&`: the first falsy or the last; `\|\|`: the first truthy or the last) |
| `FunctionCall` `format(template, v0, …)` | template and every value → call | `transform` (the template's text is part of the result) |
| `join(array, separator?)` | both → call | `transform` |
| `toJSON(v)`, `fromJSON(s)` | argument → call | `transform` |
| `contains`, `startsWith`, `endsWith` | both arguments → call | `predicate` |
| `case(p1, v1, …, default)` | predicates → call; values and default → call | `predicate`; `select`, possible |
| `hashFiles(patterns…)` | patterns → call | `selector` (the result is a hash of the matched files' contents, which no graph node represents) |
| `success()`, `failure()`, `always()`, `cancelled()` | (arguments, if any) → call | `predicate`; with no arguments the call is an origin of kind `platform` (job status) |
| `Literal` | — | origin of kind `constant` |
| `Star` | — | part of a filter; no own flow |

Then, for each parsed `Expression` that is not an error and not a mapping key:

| Edge | Kind |
| --- | --- |
| AST root → `Expression` (`via: CONTAINS`) | `value` |
| `Expression` → the holder that owns it (`via: HAS_EXPRESSION`) and `WRITES` the same pair | `value` when the scalar is exactly the expression; `interpolate` when the scalar has literal text or other expressions around it (GitHub joins the parts with `format()`); `interpolate` + `channel: command-text` for a `Script`; `select`, possible, for a `MatrixVariable` (each matrix job gets one of the values) |

Holders are `EnvVar`, `Output` (job outputs, and the `value` of action and `workflow_call` outputs; never a
`description`), `Argument`, `DefaultValue`, `MatrixVariable` (including `include` entries for existing keys),
`Condition` and `Script`. An expression in any other field (`runs-on`, `name`, `concurrency`, `working-directory`,
`timeout-minutes`, `container`, `environment`, …) has no holder: its `Expression` is where the flow ends, with the
field in `props.field`/`props.path` (traversal end `field`).

Expressions with an error (`EXPRESSION_SYNTAX`, `EXPRESSION_NOT_ALLOWED`, …) get no flow: GitHub either rejects the
file or keeps the text literally.

## Example

```yaml
env:
  RELEASE: ${{ format('v{0}', inputs.version) }}
```

```text
Input(version) -[FLOWS_TO value via REFERS_TO]->         IndexAccess(inputs.version)
IndexAccess    -[FLOWS_TO transform via SON, format arg 1]-> FunctionCall(format)
Literal('v{0}')-[FLOWS_TO transform via SON, format arg 0]-> FunctionCall(format)
FunctionCall   -[FLOWS_TO value via CONTAINS]->           Expression
Expression     -[FLOWS_TO value via HAS_EXPRESSION]->     EnvVar(RELEASE)
Expression     -[READS {access: IndexAccess}]->           Input(version)
Expression     -[WRITES {kind: value}]->                  EnvVar(RELEASE)
```

## Short-circuit and conditions

`a || b` and `a && b` flow from every operand with `select`/`possible`: which operand is returned is decided at run
time, and an operand may not be evaluated at all (short-circuit). No edge goes from the left operand to the right.
An `if:` expression's value flows into its `Condition` node and stops there: the condition decides whether the element
runs (`HAS_CONDITION`, a control dependency), and no `FLOWS_TO` goes from a `Condition` to anything the element
reads or writes. See [Environment data flow](environment-flow.md#conditions) and
[Unknown and incomplete flow](flow-boundaries.md).
