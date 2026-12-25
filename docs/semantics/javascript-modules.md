# JavaScript module resolution

How an import site (`import … from`, `export … from`, `require("…")`, `import("…")`) finds its
target, and how module values cross files. Resolution follows the [Node.js documentation](https://nodejs.org/api/modules.html)
but runs **over the repository snapshot only**: nothing is
read from disk beyond the files Espyal already discovered and the snapshot's `package.json` files, `node_modules` is
never looked into, and no path ever leaves the repository.

## Module system of a file

Decided at parse time ([frontend](../frontends/javascript.md#discovery-and-module-system)): `.mjs` ESM, `.cjs`
CommonJS, else the nearest repository `package.json` `"type"`, else syntax detection (Babel's `unambiguous`). The
decision fixes the module's `format`, which wrapper variables exist (`require`, `module`, `exports`, `__dirname`,
`__filename` only in CommonJS) and whether code is strict.

## Resolution rules

| Specifier | Rule | Source |
| --- | --- | --- |
| `node:x`, or a builtin name (`fs`, `path`, `child_process`, `fs/promises`, …; `module.builtinModules`) | external: `ExternalReference(of: module, specifier)`; builtins win over files of that name | Node.js modules |
| `#x` | unresolved: "package.json imports (#) are not modelled" | – |
| absolute `/x` | unresolved: "absolute path (outside the repository)" | – |
| relative `./x`, `../x`, `.`, `..`, with `require()` | **LOAD_AS_FILE**: `X`, `X.js`, `X.json`, `X.node`; then **LOAD_AS_DIRECTORY**: `X/package.json` `"main"` (probed as a file, then as a directory index), else `X/index.js`, `X/index.json`, `X/index.node`; a missing `main` falls back to the index | Node.js modules |
| a `require()` specifier ending in `/`, `.` or `..` | LOAD_AS_DIRECTORY only (`require('./')`, `require('./lib/')` load the directory's index) | Node.js modules |
| relative, with `import` / `export … from` / `import()` | **exactly** the named file: no extension or index probing. When `require()` would have found another file, the reason says so ("ESM requires the full path (no extension or index lookup; require() would load x.js)") | esm.md 150-194; `import()` always uses the ESM loader (Node.js modules) |
| bare `name` / `@scope/name[/sub]`, and the importing file's nearest `package.json` has that `name` **and** an `"exports"` field | self-reference: resolved through `"exports"` (string, array, condition object, `"."` and `"./sub"` keys, one `*` pattern with longest-prefix match, `null` = not exported); conditions in key order, `["node", "require" \| "import", "module-sync", "default"]`; the target must be relative, inside the package and in the snapshot | Node.js modules, packages.md 656-720 |
| any other bare specifier | external: it lives in `node_modules`, which is never read. A repository directory whose `package.json` has that name is noted as `candidate` on the `IMPORTS` edge, not bound (a fixture, vendored copy or unlinked workspace package must not receive the importer's flows). ESM subpaths of such packages are not probed either | Node.js modules |
| a path leaving the repository (`../../x` above the root, a `main` or `exports` target outside the package) | unresolved, with the reason | – |
| a computed specifier (`require(name)`, `import(x)`) | unresolved: "dynamic specifier (not a string literal)" | – |

Symlinks are never followed (discovery skips them). `require()` does not probe `.mjs` or `.cjs` (Node's
LOAD_AS_FILE does not either). Node's `--conditions` and package `"imports"` are not modelled.

## Results

`IMPORTS` from the import site AST node, with `props {kind, specifier, resolvedFrom?, candidate?, reason?, certainty?}`:

| Target | `resolvedFrom` / reason | Import value |
| --- | --- | --- |
| the `Module` of a parsed repository file | `exact`, `extension`, `index`, `package-main`, `package-exports` | the module's exports ([below](#es-module-imports-and-exports)) |
| a repository `File` that is not a parsed module: JSON data (`language: json`, "JSON data (its value is the file's content, not analysed as code)"), a `.node` addon, a JavaScript file with a fatal syntax error or not parsed (`not parsed (…)`) | as above, plus `reason` | the `File` is the value's origin (backward end `file-content`) |
| `ExternalReference(of: module, specifier)` (one per repository and specifier) | `candidate`: repository directories with a package of that name | the external module; its members are API references for the [models](node-models.md) (`fs.readFileSync`, `core.getInput`) |
| a per-site `UnresolvedReference {kind: module, reason}` | – | nothing (backward end `unresolved`) |

`certainty: possible` (and the reason) when a direct `eval` may shadow `require`. Each repository file is parsed
and analysed once, whatever imports it: modules are definitions, evaluated once per process.

## CommonJS exports

A CommonJS module's value is `module.exports`, the `Export` `*` (always present). Writes:

| Write | Effect |
| --- | --- |
| `module.exports = v` | `v` → `*` (`EXPORT`); `module.exports = {k: …}` also gives one `Export` per static key |
| `exports.x = v`, `module.exports.x = v` | `v` → `Export x` → `*` (`store`): a property of `module.exports` |
| `Object.defineProperty(exports, …)`, `exports[k] = v` with computed `k`, `Object.assign(module.exports, …)` | not recognised as exports ([unsupported](../reference/javascript-unsupported.md#modules)) |

**Order and conditions.** `module.exports = …` replaces the object `exports` still names, so
which writes reach importers depends on order. A top-level statement runs once, in order; anything else (a branch, a
function body) may not run, or run after a reassignment:

| Situation | Result |
| --- | --- |
| `exports.x = v` in a module whose every `module.exports = …` is an unconditional top-level statement not involving `exports`, and `exports` is never rebound | the write is **dropped** (it lands on an object that is no longer `module.exports`), before or after the reassignment |
| `module.exports.x = v` at top level followed by an unconditional top-level `module.exports = …` | dropped |
| `module.exports.x = v` after the last reassignment | kept, `definite` |
| a write inside a branch, a loop or a function, under a conditional reassignment, through an eval-shadowed `module`, or several reassignments | kept, `possible` (`cjsWeak`) |
| a plain top-level `exports.x = v` in a module that never reassigns `module.exports` | kept, `definite` |

An export with several written values is `possible`. Importing a CommonJS module by name from an ES module
(`import {x} from "./cjs.js"`) reads `x` from its export `x` if there is one, else a `member` of `module.exports`
(Node's interop); the default import is `module.exports`.

## ES module imports and exports

| Import | Value flow (`via: IMPORT`) |
| --- | --- |
| `import {x as y}` | `Export x` → the specifier (the binding's definition); `export *` chains are followed (never for `default`), cycle-safe |
| `import d` | `Export default`, or `module.exports` of a CommonJS module |
| `import * as ns`, `require()`, `import()` | the namespace: a CommonJS module's `*`; an ES module's exports each `store`d into the import node, and known as fields (`ns.x` reads exactly `x`) |
| an external module | `ExternalReference` → the specifier (`value`, or `member` for a named import); the binding is an API reference for the models |
| an unresolved or non-module target | the target → the import node |

Exports flow without a call site: a module's top level runs once per process, so its export is the same value for
every importer. Exported variables' definitions flow into the `Export` (`possible` unless there is exactly one);
`export default e` flows `e`; re-exports flow the source module's export (`store` for each name of `export * as`).

## Cycles

Import cycles are allowed in the graph: every module is analysed once, so linking terminates whatever the cycle. The
values they carry depend on evaluation order:

- **ES modules**: imports are live bindings; flows across a cycle are kept as they are (the value is the exported
  variable's definitions, which hoisting makes available for functions).
- **CommonJS `require` cycles**: Node returns the partial `exports` object of a module that is
  still loading. A `require()` site whose target imports the requiring module back (transitively, `cyclic`) gets the
  target's exports as `possible` flows, with **no known fields and no known functions**: the importer may see the
  object before it is complete, even the object a later `module.exports = …` replaces. Requires outside any cycle stay
  `definite`.

Data flow over cycles needs no special handling: summaries are recomputed until stable (at most 8 passes).
