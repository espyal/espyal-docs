# Unsupported JavaScript features

Everything the JavaScript frontend parses but does not model, models partially, or does not parse, and what
that does to the graph. Collected from the code (`src/javascript/*.ts` header comments and reasons), the independent
review's findings and their fixes (one `describe` per finding), and the stage reports.
"Missing flow" means a value may move at run time without a `FLOWS_TO` path; "over-approximation" means a path is
reported (always `possible`) that may not exist. Unknown behaviour is never silently dropped: where a value stops, the
traversal names the reason ([boundaries](../semantics/flow-boundaries.md#javascript)).

## Language

| Feature | Status | Effect |
| --- | --- | --- |
| TypeScript (`.ts`, `.tsx`, `.mts`, `.cts`) | not discovered, not parsed ([frontend](../frontends/javascript.md#typescript-and-jsx)) | a `node`/`tsx` run of a `.ts` file ends `unsupported-language`; actions are analysed through their compiled `.js` entry |
| JSX | no plugin | a `JS_SYNTAX` error in a `.js` file |
| temporal dead zone | not modelled | a read before a `let`/`const` declaration reads `undefined` (no `ReferenceError` path pruning): over-approximation |
| per-iteration bindings of `for (let …)` | one scope, one variable | closures created in different iterations share the variable: over-approximation |
| implicit globals (`x = 1` in sloppy code without a declaration) | not created | the write and later reads refer to one `UnresolvedReference` but are not connected: missing flow |
| `with`, direct `eval` | references in reach are `dynamic`; models and imports kept, `possible` | the evaluated code is not parsed: flows through it are missing |
| `new Function(…)`, indirect `eval`, `vm` | ordinary unknown calls | `OpaqueCall`; the code is not parsed |
| labels, `switch` fall-through, `try`/`finally` | modelled | – |
| `for await`, async generators | as `for-of` and generators | the asynchronous order is not modelled (flow-insensitive within the loop's fixed point) |
| regular expressions, `match` groups | `match` / `matchAll` are a `member` of the receiver | no capture-group precision |
| `Symbol` keys, computed property keys | the field is unknown | whole-object `member` reads: over-approximation |

## Objects and functions

| Feature | Status | Effect |
| --- | --- | --- |
| `this` | partial: a store `this.k = v` in a method or constructor reaches the objects the calls give as `this` (an object literal receiver, a `new` expression); a read of `this` is an origin (`this`) | reads of instance state through `this` are missing flows |
| class instance and static methods (`new C().m()`, `C.m()`) | not resolved (only the constructor of `new C()` is) | `UnresolvedReference` callee + `OpaqueCall`: missing flow into and out of the method |
| inheritance, `super(…)`, `super.m()`, prototypes | not modelled | unresolved calls; prototype methods are not candidates |
| getters and setters | not called; an accessor property drops the field | the accessor's code is not connected: missing flow |
| `Function.prototype.bind` | not modelled | calls of the bound function are unresolved |
| `f.call(t, …)`, `f.apply(t, args)` | modelled for a statically known `f`, arguments shifted; `this` ignored | `this` inside `f` is not `t` |
| `Object.defineProperty`, `Reflect.*`, `Proxy` | unknown calls | `OpaqueCall`: missing flow |
| aliasing: `Object.assign(this, …)`, `self = this`, stores into a callback's parameter, nested aliases (an object held by another object's field and also by a variable) | stores through these do not reach every holder | stores through plain aliases, `this` in methods and `Object.assign(o, …)` reach the allocation sites; these four shapes remain missing flows |
| field sensitivity beyond static keys of object / array literals and module namespaces | whole objects | after an object escapes (aliasing, a call, a return, a use in another body), reads are whole-object `member`: over-approximation |
| closures returned by a factory | one environment for all factory calls | `mk(a)` and `mk(b)` closures may exchange values: over-approximation, always `possible` ([context](../semantics/javascript-context.md#guarantees-and-over-approximations)) |
| generators | yielded values reach the call's iterator (`store`, possible); values passed to `next(v)` are an origin (`generator-input`) | the consumer's input is not connected: missing flow |
| `arguments` | every argument stored into it (`possible`) | index precision lost |
| methods of builtin values of unknown type | the builtin row by name, `possible`, plus an `OpaqueCall` | a user method of the same name is not a candidate |
| unmodelled globals and APIs | `OpaqueCall`; results have no inflow | missing flow through the API |

## Modules

| Feature | Status | Effect |
| --- | --- | --- |
| `require(x)`, `import(x)` with a computed specifier | unresolved ("dynamic specifier") | missing flow from the module |
| `require.resolve`, `module.require`, `createRequire` | unknown calls | no `IMPORTS` |
| package `"imports"` (`#x`), `--conditions`, TypeScript path mapping | not modelled | unresolved |
| bare specifiers (packages) | external, never read from `node_modules`; a same-named repository package is only a `candidate`, including workspace packages | flows into a local workspace package through its name are missing |
| `require()` probing of `.mjs` / `.cjs` | not done (as Node) | – |
| `Object.defineProperty(exports, …)`, `exports[k] = v` with computed `k`, `Object.assign(module.exports, …)` | not recognised as exports | missing exports |
| `export * from` a CommonJS module | re-exports only its recognised named exports (`exports.x`, static keys of `module.exports = {…}`) | other properties of `module.exports` are missing |
| CommonJS export order | top-level order and conditions decide (`possible` / dropped) | – |
| `require` cycles | flows `possible`, no fields | over-approximation |
| JSON modules | the repository `File` is the value's origin (`file-content`) | the JSON content is not analysed |
| native addons (`.node`) | the `File`, not analysed | – |

## Node.js and processes

| Feature | Status | Effect |
| --- | --- | --- |
| `process.env.X = v`, `core.exportVariable` in-process effect | flows into the writing module's own `EnvironmentEntry` only (`possible`); other modules' reads become `possible` | other modules of the same process and child processes do not receive the value: missing flow |
| child processes (`exec`, `spawn`, `@actions/exec`) | `ChildProcess` boundary; command never parsed; the child's environment not modelled | a shell command string is not analysed by the Bash frontend: missing flow |
| `fs` beyond read / write / append (`readdir`, `exists`, `stat`, `copyFile`, `rename`, `rm`, `mkdir`, streams' `pipe`) | unknown calls | file effects and directory listings are missing |
| `process.chdir` | relative paths after it become unknown | symbolic resources |
| `console.dir`, `console.table`, other `process` members | default | – |
| `worker_threads`, `cluster`, `net`, `http`, `fetch` | unknown calls | missing flow |
| `node --require X` / `--import X` preloads | recorded (`props.preload`), not bound | the preload's reads and writes are missing; arguments the script does not read end `unanalysed-preload` |
| unknown `node` options that take a separate value | not in `NODE_VALUE` | the value is taken for the script path (a wrong binding or an unresolved script) |
| inline code (`node -e`, `-p`, `-`), `--test`, `--run` | no script binding | arguments end `unsupported-language` with the reason |
| `deno`, `bun`, `tsx`, `ts-node` | interpreter calls, not bound | `unsupported-language`, no runner operations |
| the environment read by computed name or as a whole (`EnvironmentEntry @`) | bound only for action inputs | other variables are not bound by name: origin `dynamic` |

## GitHub Actions

| Feature | Status | Effect |
| --- | --- | --- |
| `actions/github-script` inline `script:` at v6, v7, v8 or another unverified ref | external action, not parsed; v9.0.0 scripts are parsed ([github-script](../frontends/github-script.md)) | expressions end `external-input`; modules it `require`s are run by nothing |
| bundled toolkit (ncc `__nccwpck_require__`) | not recognised | the inlined code is analysed as code; computed `INPUT_` reads are `possible` |
| entries over 1 MiB (bundles) | `JS_NOT_PARSED`, `program: not-parsed` | inputs end `action-program` |
| external JavaScript actions | not fetched | `external-input` / `external` |
| `pre` of local actions | recognised, not run | – |
| `pre-if`, `post-if` | not evaluated | `post` is always `possible` |
| `post` outputs and env | dropped / visible to no step | – |
| `STATE_` across composite invocations | state resources are per (inner) step | two invocations of a composite action share the inner step's state versions: over-approximation |
| `core.summary`, `@actions/io`, `glob`, `cache`, `artifact`, `tool-cache`, Octokit | unknown APIs | `OpaqueCall` |
| the `::set-output::` stdout fallback, `addPath`'s in-process `PATH` | not modelled | missing flow |
| `ACTIONS_*` runner variables, `GITHUB_ACTION_PATH` of nested node actions | not bound | `caller` origins |
| `$/path` actions | not recognised | unresolved `uses:` |

## Code shapes and bounds

| Shape | Behaviour |
| --- | --- |
| files over 1 MiB | `JS_NOT_PARSED` (info), no AST |
| nesting deeper than Babel's recursion | `JS_NOT_PARSED` |
| expressions nested deeper than 400 levels | conservative region (`LIMIT` flows, unresolved calls), `JS_ANALYSIS_LIMIT` warning |
| a body nested deeper than the analyser's stack | its remaining flows are missing, `JS_ANALYSIS_LIMIT` warning |
| loops not stable in 16 iterations, summaries not stable in 8 passes | last state kept, `JS_ANALYSIS_LIMIT` |
| more than 16 call-site combinations for one closure flow | unsited edge (any context) |
| minified code | analysed like any other |
