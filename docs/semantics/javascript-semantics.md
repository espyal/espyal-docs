# JavaScript semantic model

What a parsed JavaScript file declares, as semantic nodes over the Babel AST. Every node is `layer: semantic`, `language: javascript`, with exactly one
`DERIVED_FROM` to the Babel node it was read from (same file, same offsets), except the synthetic `Global` identities.
Identities (variables, parameters, exports) are kept apart from values: values flow from definitions to reads
([data flow](javascript-dataflow.md)), never between same-named identities by name.

## Node types

| Type | Derived from | Owned by | Id parts | name / props |
| --- | --- | --- | --- | --- |
| `Module` | the `Program` | – (`CONTAINS` its root `Scope`) | the `Program` id | name = file path; `format`: `esm`, `commonjs` |
| `Scope` | the node creating it (`Program`, function, class, `CatchClause`, block, `switch`, `for (let …)`, `StaticBlock`) | parent `Scope` (`CONTAINS`), the root by `Module` | the AST id | `kind`: `module`, `script`, `function`, `block`, `catch`, `class`, `static_block` |
| `Variable` | its first binding `Identifier` (the function for `arguments`) | its `Scope` (`DECLARES {key: name}`) | the binding id (`+ annexB`, `+ arguments`) | name; `kind`: `var`, `let`, `const`, `using`, `param`, `function`, `class`, `import`, `catch`, `arguments`; `exported: true` |
| `Function` | `FunctionDeclaration`, `FunctionExpression`, `ArrowFunctionExpression`, `ObjectMethod`, `ClassMethod`, `ClassPrivateMethod` | – | the AST id | name (own id, else method key, else the declarator's name); `kind`: `declaration`, `expression`, `arrow`, `method`, `getter`, `setter`, `constructor`; `async`, `generator` |
| `Parameter` | the parameter node (`Identifier`, `AssignmentPattern`, `RestElement`, `ObjectPattern`, `ArrayPattern`) | its `Function` (`DECLARES {key: name, idx: position}`) | the AST id | name (null for a pattern); `pattern`: `identifier`, `default`, `rest`, `object`, `array`; `binding`: `object` / `array` when destructured |
| `Export` | the export declaration / specifier, the `module.exports` / `exports.x` assignment, the `ObjectProperty` of `module.exports = {k}`, the `Program` (`*`) | its `Module` (`DECLARES {key: name}`) | file, name | name: the exported name, `default`, or `*` (CommonJS `module.exports`) |
| `Global` (synthetic) | – | – | name | a Node.js global; `provider: node`; one per repository and name |
| `UnresolvedReference` (reference) | the first reference of the name / the import site / the call | – | file + name; import AST + `import`; call AST + `callee` | names: `{name, reason}`; imports: `{kind: module, reason}`; callees: `{kind: callee, reason}` |
| `ExternalReference` (reference) | – (no source) | – | `of`, name, member | a module specifier (`of: module`, `specifier`, `member`), a global's member (`of: global`, `name`, `member`), a builtin method (`of: method`) |

Process, file and child-process nodes are added by the [Node.js models](node-models.md); `OpaqueCall` by the
[data flow](javascript-dataflow.md#unknown-calls). Full column reference: [Node types](../reference/node-types.md#javascript-semantic-layer-layer-semantic-language-javascript).

## Modules

One `Module` per parsed file (a file with a fatal syntax error or not parsed has none; its `File` stands in for it).
`format` is Babel's decision under the [module-system rules](../frontends/javascript.md#discovery-and-module-system):
`esm` (strict code, `import`/`export`, no CommonJS wrapper variables) or `commonjs` (the CommonJS wrapper's `require`,
`module`, `exports`, `__dirname`, `__filename` are globals of the module; a top-level `return` is legal). A module is a
definition: its top level runs once per process that loads it, and nothing is copied per importer.

## Scopes

`scopeKind()` follows ECMA-262's environment records:

| Scope kind | Created by | Holds |
| --- | --- | --- |
| `module` / `script` | the `Program` of an ES / CommonJS module | top-level declarations, `var`s, imports |
| `function` | every function, arrow, method, accessor, constructor (its body block shares the scope) | parameters, `var`s, the implicit `arguments`, a function expression's own name |
| `block` | a block that is not a function or catch body, a `switch`, a `for`/`for-in`/`for-of` with a `let`/`const` head | `let`, `const`, `using`, `class`, block function declarations |
| `catch` | a `CatchClause` (its body block shares the scope) | the catch parameter |
| `class` | a class declaration or expression | a class expression's own name |
| `static_block` | a class `static { }` block | its `var`s |

`Scope -[CONTAINS]-> child Scope` mirrors the nesting; the `Module` `CONTAINS` the root scope. A computed property key,
a decorator and a `switch` discriminant are evaluated in the enclosing scope (`outerKey`). A `for (let …)` head is one
scope: the per-iteration copies of the loop variable are not modelled
([unsupported](../reference/javascript-unsupported.md#language)). Every AST node also records the body it runs in
(the `Program`, a function, a static block, a class field initializer): the unit of reaching definitions and of call
sites.

## Variables and declarations

| Declaration | Scope it binds in | `Variable.kind` |
| --- | --- | --- |
| `var x`, `var {a, b} = …` | nearest function / module / script / static block | `var` |
| `let`, `const`, `using` | the enclosing scope | `let`, `const`, `using` |
| `function f() {}` | the enclosing scope (a block, in a block) | `function` |
| `class C {}` | the enclosing scope | `class` |
| parameters (all pattern names) | the function | `param` |
| `catch (e)` | the catch scope | `catch` |
| `import x, {y as z}, * as ns` | the module scope | `import` |
| a function / class expression's own name | its own scope, only if no parameter or `var` there has that name | `function`, `class` |
| `arguments` (referenced in a non-arrow function) | the function, created lazily | `arguments` |

A name's `Variable` is its first declaration in the scope (`var x; var x` and a parameter redeclared by `var` are one
identity); every binding `Identifier` maps to it. `exported: true` marks a variable an ESM `export` names.

## References

Every reference `Identifier` (not a binding, a non-computed property key or member name, a label, an import/export
name, a meta property or a private name) gets exactly one `REFERS_TO {resolution}`; none is skipped:

| `resolution` | Target | When |
| --- | --- | --- |
| `exact` | the `Variable` | the nearest enclosing scope declaring the name |
| `global` | the synthetic `Global` | no declaration, and the name is a Node.js 22 global (ECMA-262 §19 globals and Node's: `process`, `console`, `Buffer`, `URL`, `fetch`, `setTimeout`, …; `NODE_GLOBALS`) or, in a CommonJS module only, a wrapper variable (`require`, `module`, `exports`, `__dirname`, `__filename`) |
| `unresolved` | one `UnresolvedReference` per module and name | otherwise (reason: "no declaration in scope and not a Node.js global", or, in an ES module, "`require` is a CommonJS wrapper variable, not defined in an ES module") |
| `dynamic` | the static candidate (a `Variable`, `Global` or `UnresolvedReference`), `props.reason` | the reference is inside a `with` body (and the binding is not declared inside it), or its scope chain passes a function / module containing a direct `eval(…)`: the name may be bound at run time |

Assignment targets are references too (`x = v` refers to `x`). A `dynamic` reference to a global keeps its models and
imports with `possible` certainty: `eval("…")` does not turn off `require` or `process`, but every
flow through them may be wrong. An indirect eval (`(0, eval)(…)`) is an ordinary call and changes no resolution.
Implicit globals (an assignment to an undeclared name in sloppy code) are not created: the name stays unresolved
([unsupported](../reference/javascript-unsupported.md#language)).

## Hoisting, Annex B and the temporal dead zone

Names are resolved after the whole file is walked, so a use before its declaration (`f(); function f() {}`, a `var`
read before its assignment) finds the hoisted binding with no ordering logic. Reaching definitions then decide what
value reaches each read: a function declaration is defined at the start of its body, a `var` is `undefined` until
assigned.

| Rule | Model |
| --- | --- |
| parameter defaults with non-simple parameters (ECMA-262 §10.2.11 step 28) | a reference in a parameter initializer does not see the body's `var`s or functions of the same name (`function f(a = b) { var b }` reads the outer `b`) |
| Annex B.3.3: sloppy-mode block function declarations | in CommonJS (non-strict) code, `{ function f() {} }` also sets a `var f` of the enclosing function (an existing `var`/function binding, or a new `Variable` with id suffix `annexB`) when the declaration is evaluated, unless that conflicts with a lexical declaration or parameter; strict code (ES modules, classes, `"use strict"`) never does |
| Annex B.3.4: `var e` inside `catch (e)` | the `var` is hoisted to the function, but its initializer assigns the catch parameter |
| temporal dead zone | not modelled: a read of a `let`/`const` before its declaration reads whatever reaches it (`undefined`), not a `ReferenceError` |

## Functions and parameters

One `Function` per function AST and one `Parameter` per formal parameter, in order (`DECLARES {idx}`). A parameter's
default (`AssignmentPattern.right`) flows into it as a `possible` alternative; a destructuring pattern binds its
names from the parameter ([data flow](javascript-dataflow.md#calls-and-returns)). A function's return values are its
`return` arguments and a concise arrow body. A class constructor is recorded per class (for `new`); a class without
one has no code to call (`new C()` is then an unresolved call: "a class without a constructor").

## Calls

`CALLS` (new relationship, schema version 6) goes from every call AST node (`CallExpression`,
`OptionalCallExpression`, `NewExpression`, `TaggedTemplateExpression`) to what it calls. Every call gets at least one
edge; none is silently omitted:

| Callee | `CALLS` target | Props |
| --- | --- | --- |
| a value known to be one or more functions (a function declaration, expression or arrow reaching the callee through reaching definitions, an object literal's static method, a module export, a closure variable) | each `Function` | `certainty: definite`, or `possible` with several candidates, through a parameter, or when another body reassigns the variable |
| `new C()` of a known class | its constructor `Function` | as above |
| `f.call(t, …)` / `f.apply(t, [...])` of a known `f` | `f`'s `Function` (arguments shifted; `this` ignored) | as above |
| a callback a modelled API or builtin method invokes | the callback's `Function` | `callback: true` (`possible` with several) |
| `require("…")` (the unshadowed CommonJS global) | `ExternalReference(global require)` | `model: true`; `possible` when an eval may shadow it |
| a global or imported API (`JSON.parse`, `fs.readFileSync`, `core.getInput`) | its `ExternalReference` (`of: global` / `module`, member path) | `model: true` when a [model](node-models.md) handled it; else an [`OpaqueCall`](javascript-dataflow.md#unknown-calls) |
| a builtin method by name (`s.trim()`, `a.map(f)`) on a value with no own field of that name | `ExternalReference(of: method)` | `model: true`; `definite` when the receiver is known to be a string / array / promise, else `possible` plus an `OpaqueCall` |
| anything else | a per-call `UnresolvedReference {kind: callee, reason}` | reasons: "not declared and not a Node.js global", "a parameter not bound to a known function by every analysed call", "its value is not a statically known function", "a method of a value whose type is not tracked", "a computed callee", "expression nested deeper than 400 levels" |

Callee resolution is value-based: the shape of the callee's reaching definitions, merged
over function summaries recomputed until stable ([passes](javascript-dataflow.md#analysis-limits)). A parameter is
callable only if every analysed call passes known functions for it (all-or-nothing). The traversal loads `CALLS` to
explain a call's result (`no-return`, `new-object`, `unknown-call`).

## Exports and imports

`Export` nodes (`Module -[DECLARES {key}]-> Export`):

| Source | Export |
| --- | --- |
| `export const x = …`, `export function f`, `export class C`, `export {a as b}` | `x`, `f`, `C`, `b`: the exported variable's definitions flow in |
| `export default e` | `default` |
| `export {x} from "./m"`, `export * as ns from "./m"` | re-exports, linked to the import site |
| `export * from "./m"` | no node: names are looked up through the module's star list (never `default`) |
| CommonJS (every CommonJS module) | `*` = `module.exports`, always present |
| `module.exports = {k: v, m() {}}` | `*`, plus one `Export` per static key (not accessors, not spreads) |
| `exports.x = v`, `module.exports.x = v` | `x`, also stored into `*`; dropped or `possible` by the [CommonJS ordering rules](javascript-modules.md#commonjs-exports) |

`IMPORTS` (new relationship) goes from each import site AST node (`ImportDeclaration`, `ExportNamedDeclaration` /
`ExportAllDeclaration` with a source, `require("…")`, `ImportExpression`) to the resolved `Module`, a repository
`File` (JSON data, an unparsed JavaScript file), an `ExternalReference(of: module)` (a package or Node builtin) or an
`UnresolvedReference {kind: module, reason}`, with `props {kind: esm | require | dynamic-import | reexport, specifier,
resolvedFrom?, candidate?, reason?, certainty?}`. Resolution rules: [Module resolution](javascript-modules.md).

## Definitions and executions

| Level | Graph |
| --- | --- |
| source definition | one `Module`, its `Function`s, `Scope`s, `Variable`s and AST, shared by every importer, caller and process |
| function invocation | the call AST node: `site` on argument (`call: enter`) and return (`call: exit`) edges |
| Node.js process execution | a Bash command (`ShellCommand`) running `node f.js` or a shebang file, or the `Step` calling a JavaScript action: `site` on the edges into the module's `ProcessArgument` / `EnvironmentEntry` / `StandardStream` nodes |
| GitHub Actions invocation | the `Step` / `Job` sites, outer frames of the same call string |

Nothing is duplicated per call or per process: the traversal's call string tells invocations apart
([Invocation context sensitivity](javascript-context.md)).
