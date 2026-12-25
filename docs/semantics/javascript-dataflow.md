# JavaScript data flow

`READS`, `WRITES` and `FLOWS_TO` in JavaScript code use the common vocabulary ([data-flow semantics](../architecture/data-flow.md)):
every `FLOWS_TO` has `kind`, `certainty` and `via`; invocation edges carry `call: enter | exit` and `site` (and
`sites` when several invocations are crossed at once). Names and scopes come from the
[semantic model](javascript-semantics.md). Values move only along a
justified relationship: never between same-named variables by name, never from an unknown call's arguments to its
result. Certainty in JavaScript is `definite` or `possible` (no `conditional`: JavaScript has no step `if:`).

## Access: READS and WRITES

| Relationship | From (the operation) | To | Props |
| --- | --- | --- | --- |
| `READS` | the reference `Identifier`'s parent AST node: the `CallExpression`, `BinaryExpression`, `MemberExpression`, `VariableDeclarator`, `ReturnStatement`, `TemplateLiteral`, `ExportSpecifier`, … that uses the value | the reference's `REFERS_TO` target: `Variable`, `Global` or `UnresolvedReference` | `access`: the reference `Identifier` |
| `WRITES` | `VariableDeclarator`, `AssignmentExpression`, `UpdateExpression`, the `for-in`/`for-of` statement, `ImportDeclaration`, `CatchClause`, the function (its parameters), `FunctionDeclaration` / `ClassDeclaration` (their names) | the same targets (a write to an undeclared name goes to its `UnresolvedReference`) | `access`: the target `Identifier` |

The operation is the AST node itself, not a semantic statement node: JavaScript has no command
unit like `ShellCommand`. Runner-layer accesses reuse the relationships: a JavaScript `FileWrite` `WRITES` a
`ResourceVersion` or a step's `CallOutput`, a `FileRead` or a post entry's `EnvironmentEntry(STATE_x)` `READS` a
`ResourceVersion` ([runner integration](javascript-runner.md)).

## Edges

| `via` | From → to | Kind |
| --- | --- | --- |
| `DECLARE` | initializer → `VariableDeclarator` | `value` |
| `ASSIGN` | right side → `AssignmentExpression` | `value` |
| `REACHES` | a definition (declarator, assignment, update, import specifier, parameter, function / class declaration, pattern `Identifier`, `Variable` hub) → a reading `Identifier`; a definition → the `Variable` hub | the definition's kind (`value`, or `store` for a property write); `hub: true` on module-variable hub edges |
| `OPERAND` | operand → `BinaryExpression` / `LogicalExpression` / `ConditionalExpression` / `UnaryExpression` / `UpdateExpression` / compound assignment / `SequenceExpression` / parenthesized expression | per the [expression table](#expressions) |
| `TEMPLATE` | template expression → `TemplateLiteral` | `interpolate` |
| `AWAIT` | argument → `AwaitExpression` | `value` |
| `PROPERTY` | property value → `ObjectExpression` (`store`); object → member read (`member`); a known field's definition → member read (`value`); stored value → the written object's root `Identifier` and its allocation sites (`store`) | as stated |
| `ELEMENT` | element → `ArrayExpression` (`store`); iterable → `for-of` binding (`member`) / `for-in` binding (`transform`: the keys); receiver → a callback's element parameter (`member`) | as stated |
| `SPREAD` | spread argument → object / array literal | `store` |
| `SELECTOR` | computed key → member read | `selector` |
| `ARGUMENT` | argument → callee `Parameter` (`call: enter`); argument → `OpaqueCall` / model result / `FileWrite` / `ChildProcess` (`channel: argument`, `file`, `path`, `environment`) | `value`; `member` (spread), `store` (rest, `arguments`), the model's kind |
| `RECEIVER` | receiver → `OpaqueCall` (`channel: receiver`) or a builtin method's result | `value`; the row's kind |
| `RETURNS` | returned value → the call (`call: exit`, `site`); a callback's return → the API call's result or accumulator | `value`, or the row's kind |
| `DEFAULT` | default value → parameter / pattern target | `select`, possible |
| `THROW` | thrown value → the catch parameter | `value`, possible |
| `YIELD` | yielded value → the generator's call (`call: exit`) | `store`, possible |
| `IMPORT` | `Export` / `ExternalReference` / module `File` → import specifier, `require()` / `import()` call, re-export | `value`; `store` (each export into a namespace); `member` (a named import of a CommonJS module or package) |
| `EXPORT` | exported variable's definitions / exported value → `Export`; named CommonJS export → `*` | `value`, `store` |
| `LIMIT` | every value read in an expression too deep to analyse → the expression | `transform`, possible |
| `ENV`, `ARGV`, `STDIN`, `STDOUT`, `MODEL`, `INPUT` | Node.js and toolkit models, action inputs | [Node.js models](node-models.md), [toolkit](actions-toolkit.md), [actions](javascript-actions.md) |

These shell and runner `via` values also apply where they cross languages: `INHERITS` (exported shell variables → a JavaScript
`EnvironmentEntry`), `ARGUMENT` and `STDOUT`/`STDIN` across `node f.js` ([Bash to JavaScript](bash-javascript.md)),
`SCOPES` and `RUNNER` (a step's environment into an action's process), `RECORD`, `STATE`, `FILE` (runner state).

## The `store` kind

A flow of kind **`store`** means the source becomes **a part** of the destination
(an object property, an array element, a value spread into an object or array, a named CommonJS export into
`module.exports`, a yielded value into a generator's iterator). Reading the part back is `member`. `store` is the
inverse of `member`. The kind table is in
[Expression transfer models](expression-transfer.md#kinds).

## Reaching definitions

Per body (the module top level, each function, static block and class field initializer), a state maps each variable
to its reaching definitions and known fields:

| Construct | Rule |
| --- | --- |
| declaration, assignment, update, `for-in/of` head, catch parameter, import, parameter | a new definition (the operation node is the definition); an unconditional one kills the earlier ones |
| `let x;` | a definition with no value: a later read with only it is not reached by any value; with others, the read is `possible` |
| `if`/`else`, `?:`, `&&`, `\|\|`, `??`, logical assignment, `switch` (with fall-through), labelled blocks | states copied per branch and merged (union); a variable missing on one path adds an "undefined" placeholder, so the read becomes `possible` |
| `while`, `do-while`, `for`, `for-in`, `for-of` | the body re-run until the head state is stable (at most `LOOP_LIMIT` = 16 iterations; then `JS_ANALYSIS_LIMIT`); `for-in/of` may run zero times; `break` / `continue` (labelled too) join the right states; an enclosing loop's next iteration restarts an inner loop from its last head state |
| `try` / `catch` / `finally` | an exception may come from anywhere in the block: the handler and the finalizer start from the state before the block, at its end, and **every** definition made inside it; `finally` also runs after the handler and on abrupt exits |
| `return`, `throw`, `break`, `continue` | the path ends (dead state) |

Certainty: a read reached by exactly one definition with a value, on every path, is `definite`; anything else is
`possible`. There is no path feasibility: conditions are evaluated (their reads are analysed) but never decide a
branch.

## Closures and module variables

A variable read or written in another body than its own (a closure; a module variable used inside a function; a
function's variable used by a nested arrow) is shared by those bodies, so its definitions cannot be ordered against
the reads. Such a **captured** variable's value goes through its `Variable` node as a hub:

```text
 definition in body D ──REACHES {call: exit, site(s) of the functions from D up to the variable's body}──▶ Variable
 Variable ──REACHES {call: enter, site(s) of the functions from the variable's body down to R}──▶ read in body R
```

- Every definition with a value flows in; certainty of the hub → read edge is `definite` only for a single definition
  of a module-level (or static-block) `const` / `import` / function / class; everything else is `possible`.
- **`hub: true`** marks the hub edges of a **module-level** variable (its body is the `Program`): a module variable
  exists once per process, so when the traversal reaches it, the JavaScript call frames on the path no longer matter
  and are dropped, while the invocations of the process itself (a `Step`, a `ShellCommand`) stay
  ([traversal](../architecture/traversal.md#javascript)). That is what lets a value stored by one function
  reach a read in a sibling function (`set(v)` then `get()`), also through intermediate calls.
- A function's own variable read by a closure keeps its frames (no `hub`): the closure is entered from the function's
  invocation. A closure returned by a factory shares one environment across the factory's calls: its reads are
  `possible`, and the call string cannot separate `mk(a)()` from `mk(b)()` ([guarantees](javascript-context.md#guarantees-and-over-approximations)).
- A variable of the body itself that other bodies also assign (a called closure reassigning it): up to 8 foreign
  definitions flow straight into its own reads (`call: exit`); beyond `FOREIGN_DIRECT` = 8 it becomes a hub too, so
  N writers and M readers cost N + M edges, not N × M.
- Without known call sites for a function on the way, the edge is unsited (any caller).

## Expressions

| Construct | Operand → node | Kind |
| --- | --- | --- |
| `+`, `-`, `*`, `/`, `%`, `**`, bitwise, shifts | both operands | `transform` (string concatenation included) |
| `==`, `!=`, `===`, `!==`, `<`, `>`, `<=`, `>=`, `instanceof`, `in` | both operands | `predicate` |
| `a && b`, `a \|\| b`, `a ?? b` | every operand (the right side on some paths only) | `select`, possible |
| `c ? a : b` | consequent and alternate; the test gives no flow (control dependency only) | `select`, possible |
| `!x`, `typeof x` | operand | `predicate` |
| `-x`, `+x`, `~x` | operand | `transform` |
| `void x`, `delete o.k` | none (`delete` forgets the object's fields) | – |
| `x++`, `x += y` | old value (and `y`) → the operation, which is the new definition | `transform` |
| `x &&= y`, `x \|\|= y`, `x ??= y` | old value and `y` | `select`, possible |
| `` `a${x}b` `` | each expression | `interpolate` |
| `(a, b)` | the last expression | `value` |
| `await p` | `p` | `value` (an async function's call is its promise; `await` passes the returned value through) |
| `x = v` | `v` → the assignment (the expression's value) and → the new definition | `value` |
| `{k: v, ...o}`, `[a, ...b]` | each value / element / spread | `store` |
| `o.k`, `o[k]` | the object (or the known field's definition) → the read; a computed key → the read | `member` / `value`; `selector` |
| literals, functions, classes | origins (`constant`, `function`) | – |

## Objects, arrays and fields

Field sensitivity is per variable and per static key:

- An object literal's static keys (an array literal's indexes before any spread, a module namespace's exports) are
  tracked on the variable holding it. `o.a` reads exactly the definitions of field `a`; a static write `o.a = v` replaces field `a` and is also a `store` into
  `o` (a new definition of `o`).
- The fields stay known only while the object is used through property reads and static writes on that variable, or
  by consumers that cannot alias it (comparisons, templates, tests, `typeof`, `for-in`). Any other use **forgets**
  them: an assignment to another variable, passing it to a call, returning it, a method call whose function uses
  `this`, a mutating builtin (`push`, `sort`, `Object.assign` target), `delete`, a use in another body. Later reads
  are then whole-object `member` reads, `possible` wherever several definitions reach.
- Every store also flows (`store`, possible) into the object and array literals and `new` expressions the target may
  be (its allocation sites, `objs`), so a write through an alias (`b = a; b.k = v`), through `this` in a method or
  constructor, or by `Object.assign(o, …)` reaches reads of the original holder.
- Destructuring (`const {a, b: [c]} = o`) reads the known field, else a `member` of the source; a default is a
  `possible` alternative (`DEFAULT`); a rest element is a `member` of the whole.
- Getters and setters are code: an accessor property drops the field; its function is never called by a property read.

## Calls and returns

At a call of known functions ([`CALLS`](javascript-semantics.md#calls)):

| Edge | Props |
| --- | --- |
| argument `i` → `Parameter i` | `via: ARGUMENT, call: enter, site: <call AST id>`; `possible` with several candidate functions, through a parameter callee, after a spread argument, or into a parameter with a default |
| spread argument → every later parameter | `member` (`store` into a rest parameter), possible |
| arguments from the rest index on → the rest `Parameter` | `store`, possible |
| every argument → the implicit `arguments` `Variable` (when the function references `arguments`) | `store`, possible |
| each return value → the call | `via: RETURNS, call: exit, site`; `possible` with several returns or candidates |
| `new C(…)` | arguments into the constructor's parameters; no return flow: the result is the new object (an allocation site for `this.k = v` stores in the constructor) |

A destructuring parameter binds its names from the `Parameter` through `PROPERTY` / `ELEMENT` edges (`member`). The site is the call's AST node, so two calls of
one function never exchange values; recursion is finite in the graph (one subtree per function)
and refused by the traversal at a repeated site.

## Callbacks, async and generators

- **Callbacks of resolved functions**: a function passed as an argument is known at the callee's parameter when every
  analysed call passes known functions there; calls through the parameter then resolve (`possible`).
- **Callbacks of APIs**: a model or builtin method row that invokes a callback (`arr.map(f)`, `p.then(f)`,
  `fs.readFile(p, cb)`, `process.stdin.on("data", cb)`, `exec(cmd, cb)`) binds the callback's parameters at the API
  call's site (`call: enter`, possible) and its return into the result (`call: exit`) when the row says so
  ([table](#builtin-models)). A callback that is not a known function (`.map(decodeURIComponent)`, `.then(handler)`)
  sends the receiver and arguments to an `OpaqueCall`: never silently discarded.
- **`async` / `await`**: an `async` function's returned values flow into its call (the promise); `await` passes them
  through (`value`); `Promise.resolve(x)` is `x`'s value, `Promise.all([…])` a `member`.
- **Generators**: each `yield v` flows into every call of the generator (`via: YIELD`, `store`, possible): the
  iterator's elements, read back by `for-of` as `member`. The value of a `yield` expression itself is what the
  consumer passes to `next()`: no inflow, origin `generator-input`.
- `try` / `catch`: thrown values flow into the catch parameter (`THROW`, possible); an exception from code not tracked
  is the origin `exception`.

## Unknown calls

A call whose callee is not a known function and has no model gets an **`OpaqueCall`** boundary node (semantic,
`DERIVED_FROM` the call, id `nodeId("OpaqueCall", "javascript", <call id>, "call")`, props `{callee, reason}`):

```text
 argument ──FLOWS_TO {kind: value, via: ARGUMENT, channel: argument}──▶ OpaqueCall      forward end: unknown-call
 receiver ──FLOWS_TO {kind: value, via: RECEIVER, channel: receiver}──▶ OpaqueCall
 (nothing) ─────────────────────────────────────────────────────────▶ the call's result  backward end: unknown-call
```

The result has **no** inflow: an unknown function is never assumed to return its arguments. The same holds for
modelled APIs whose results come from outside (`os.*`, child processes, `process.cwd()`), which get their own origin
kinds. Values handed to any call (known or not) forget their fields.

## Builtin models

No row is a sanitiser (encoders, JSON and hashing are
`transform`). Applied only to values that resolve to the unshadowed global or to an import of the module (never by a
bare function name), except the method rows, which apply by method name on a receiver that has no own field of that
name: `definite` when the receiver is known to be a string, array or promise that has the method, otherwise a guess
(`possible`, plus an `OpaqueCall`). Sources: ECMA-262 2025 and the Node.js 22 docs.

| Function | Inputs → result | Result type |
| --- | --- | --- |
| `String`, `encodeURIComponent`, `encodeURI`, `decodeURIComponent`, `decodeURI`, `escape`, `unescape`, `atob`, `btoa`, `JSON.stringify`, `String.raw`, `String.fromCharCode` | argument(s): `transform` | string |
| `Number`, `BigInt`, `parseInt`, `parseFloat`, `Number.parseInt`, `Number.parseFloat`, `JSON.parse`, `Buffer.from`, `Buffer.concat`, `Math.abs … exp` (16 functions) | argument(s): `transform` | – |
| `Boolean`, `isNaN`, `isFinite`, `Number.isInteger`, `Array.isArray` | argument: `predicate` | – |
| `Buffer.byteLength` | argument: `size` | – |
| `structuredClone`, `Object.freeze` | argument: `value` | – |
| `Object.keys` | argument: `transform` | array |
| `Object.values`, `Object.entries` | argument: `member` | array |
| `Object.fromEntries` | argument: `member` | – |
| `Object.assign(t, …s)` | `t`: `value`; each source: `store` into the result and into `t`'s variable and objects | – |
| `Array.from(x, f)` | `x`: `member`; `x`'s elements → `f`'s element parameter (`member`, the row's `source: 0`); `f`'s return: `store` | array |
| `Array.of(…)` | all: `store` | array |
| `Promise.resolve(x)` | `value` | promise |
| `Promise.all`, `allSettled`, `race`, `any` | argument: `member` | promise |
| `path.join`, `resolve`, `normalize`, `relative`, `dirname`, `basename`, `extname`, `format`, `toNamespacedPath` (also `path.posix.*`, `path.win32.*`) | every argument: `transform` | – |

| Method | Receiver / arguments → result; callback |
| --- | --- |
| `toUpperCase`, `toLowerCase`, `toLocale*Case`, `trim`, `trimStart`, `trimEnd`, `normalize`, `repeat`, `split`, `toString`, `toWellFormed` | receiver: `transform` |
| `slice`, `substring`, `substr`, `charAt`, `at`, `match`, `matchAll` | receiver: `member` |
| `concat` | receiver and arguments: `transform` |
| `padStart`, `padEnd` | receiver, pad string: `transform` |
| `replace`, `replaceAll` | receiver, replacement: `transform`; a replacer function gets the receiver, its return: `transform` |
| `includes`, `startsWith`, `endsWith` | receiver, argument: `predicate` |
| `join` | receiver, separator: `transform` |
| `map` | element parameter ← receiver (`member`); return: `store` |
| `flatMap` | as `map`, return: `member` |
| `filter`, `find`, `findLast` | receiver: `member`; element parameter ← receiver |
| `forEach` | element parameter ← receiver |
| `some`, `every` | element parameter ← receiver; return: `predicate` |
| `reduce`, `reduceRight` | initial value: `select`; accumulator ← initial value and the callback's returns; element ← receiver; return: `value` |
| `sort`, `reverse` | receiver: `value` (mutates) |
| `pop`, `shift` | receiver: `member` (mutates) |
| `flat`, `toSorted`, `toReversed`, `values`, `entries` | receiver: `member` |
| `push`, `unshift` | arguments stored into the receiver's variable and objects (mutates) |
| `then` | value parameter ← receiver; return: `value` |
| `catch` | receiver: `select`; return: `select` |
| `finally` | receiver: `value` |

The Node.js `process`, `console`, `fs`, `child_process`, `os` and toolkit models are on [Node.js models](node-models.md)
and [toolkit models](actions-toolkit.md).

## Analysis limits

| Limit | Value | When exceeded |
| --- | --- | --- |
| `EXPR_DEPTH` | 400 levels of recursive expression analysis | the deeper part is walked iteratively and taken conservatively: every value read in it flows into it (`via: LIMIT`, `transform`, possible), every variable it assigns gets it as an added definition, its calls go to `UnresolvedReference` callees with the reason; located `JS_ANALYSIS_LIMIT` warning. Left-nested `+` / `&&` chains are always walked iteratively (3,000-term concatenations stay exact) |
| JavaScript stack | – | a body nested deeper than the analyser's stack stops there (its remaining flows are missing): located `JS_ANALYSIS_LIMIT` warning; the repository build never crashes |
| `LOOP_LIMIT` | 16 iterations per loop fixed point | the last state is kept: `JS_ANALYSIS_LIMIT` (info) with the line |
| `PASS_LIMIT` | 8 passes until function, closure and export summaries are stable | the last pass is emitted: `JS_ANALYSIS_LIMIT` (info) per module |
| `SITE_LIMIT` | 16 call-site combinations for one flow crossing several nested functions | the flow is emitted unsited (valid in any context, [context](javascript-context.md#recursion-and-bounds)) |
| `FOREIGN_DIRECT` | 8 definitions from other bodies flowing straight into a variable's own reads | through the `Variable` hub instead (possible) |
| parser | 1 MiB per file; Babel's recursion | `JS_NOT_PARSED` ([frontend](../frontends/javascript.md#diagnostics)) |

Summaries (which functions a parameter receives, returned and exported shapes, closure-variable shapes, foreign
definitions, escaped objects, `this` stores) are recomputed in passes until stable; only one final pass over the
stable summaries emits the graph, so the result is deterministic.

## Completeness

| Supported | Effect on completeness |
| --- | --- |
| locals, closures, module variables, branches, loops, try | sound for the modelled constructs, with `possible` where order is unknown |
| calls of statically known functions, callbacks, modules | exact call/return matching per site |
| static-key fields with escape | precise until an object escapes, then whole-object (sound, imprecise) |
| Node.js and toolkit models | values of the modelled APIs |

| Unsupported | Effect |
| --- | --- |
| unknown and unmodelled calls | arguments end (`unknown-call`); results have no origin beyond the call: **flows through such calls are missing** |
| getters, setters, `bind`, `Proxy`, `Reflect`, `Object.defineProperty` | the code they run is not connected: missing flows |
| `this` beyond allocation-site stores, class instance state across methods | partial: some stores reach, reads of `this` are an origin (`this`) |
| implicit globals, TDZ, per-iteration bindings | flows by name through undeclared globals are missing; TDZ errors and per-iteration copies are not distinguished (over-approximation) |
| `eval`, `with`, computed `require` | references `dynamic`, imports unresolved: missing or `possible` flows, explicitly marked |

The absence of a path is never proof that no value moves; the end kinds say where the modelled flow stops. Full list:
[Unsupported JavaScript features](../reference/javascript-unsupported.md).

## Boundaries

Where a trace ends in JavaScript code. Forward:
`unknown-call` (an `OpaqueCall`), `log` (a stream no invoker captures), `file-write`, `file-path` (a value that only
selects a file), `child-process`, `unimported-export`, `unread-parameter`, `unread-definition`, `discarded`.
Backward: `unknown-call`, `no-return` (a resolved function returning nothing), `new-object`, `global`, `unresolved`,
`external`, `platform` (`argv[0]`/`argv[1]`, `os`, meta properties), `working-directory` (`process.cwd()`),
`child-process`, `caller` (an unbound parameter, argv entry or inherited variable), `no-arguments` (a JavaScript
action's `argv[2+]`), `dynamic` (the environment read by computed name; a `dynamic` reference), `stdin`,
`file-content`, `undefined` (a read no definition reaches), `this`, `unbound-export`, `unresolved-import`,
`exception`, `generator-input`, `constant`, `function`, `origin` (a binding with no incoming value). Meanings: [Unknown and incomplete flow](flow-boundaries.md#javascript).

## Example

```js
const fs = require("fs");
const title = process.env.TITLE;
const msg = { text: `title: ${title}`, n: 1 };
fs.writeFileSync("out.txt", msg.text);
```

```text
EnvironmentEntry(TITLE) -ENV-> MemberExpression(process.env.TITLE) -DECLARE-> VariableDeclarator(title)
  -REACHES-> Identifier(title) -TEMPLATE (interpolate)-> TemplateLiteral
TemplateLiteral -PROPERTY (store)-> ObjectExpression -DECLARE-> VariableDeclarator(msg)      (msg as a whole)
TemplateLiteral -PROPERTY (value)-> MemberExpression(msg.text)                               (msg's known field `text`)
  -ARGUMENT (value, channel file)-> FileWrite(out.txt)
StringLiteral("out.txt") -ARGUMENT (selector, channel path)-> FileWrite(out.txt)      ends: file-write, or the runner's
                                                                                       file version when a step runs it
NumericLiteral(1) (field n) reaches only the ObjectExpression, never msg.text or the FileWrite (field-sensitive)
```
