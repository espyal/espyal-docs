# JavaScript

Espyal parses repository JavaScript files (`.js`, `.mjs`, `.cjs` and node-shebang scripts), analyses their scopes,
calls, modules and data flow, and connects them to the local JavaScript action or `node f.js` command that runs them.
Nothing is executed, no dependency is installed and no module is downloaded.

| Page | Contents |
| --- | --- |
| [JavaScript semantic model](../semantics/javascript-semantics.md) | Modules, scopes, variables, references, hoisting, functions, parameters, calls, exports |
| [JavaScript data flow](../semantics/javascript-dataflow.md) | `READS`/`WRITES`/`FLOWS_TO`, the `store` kind, reaching definitions, closures, objects, calls, builtin models, limits |
| [Module resolution](../semantics/javascript-modules.md) | Node.js CommonJS and ESM resolution over the repository snapshot, CommonJS export order, cycles |
| [Node.js API models](../semantics/node-models.md) | `process`, standard streams, `fs`, `path`, `os`, `child_process`; the model registry |
| [GitHub Actions toolkit models](../semantics/actions-toolkit.md) | `@actions/core`, `@actions/github`, `@actions/exec` |
| [JavaScript actions](../semantics/javascript-actions.md) | `runs.using: node*`: entries, inputs, environment, outputs, state |
| [Bash-to-JavaScript invocation](../semantics/bash-javascript.md) | `node f.js args`, shebang scripts: argv, environment, streams |
| [JavaScript and the runner layer](../semantics/javascript-runner.md) | Runner-file records and files from JavaScript, ordering with Bash |
| [Invocation context sensitivity](../semantics/javascript-context.md) | Definitions vs invocations, composed call strings, hubs, bounds |
| [Unsupported JavaScript features](../reference/javascript-unsupported.md) | Everything not modelled, and its effect |

## Parser

Files are parsed with [`@babel/parser`](https://babeljs.io/docs/babel-parser) 8.0.4 without plugins. Every database
records the version as `Meta.jsParser`. The parser recovers from many syntax errors: a recovered error becomes a
`JS_SYNTAX` diagnostic and the rest of the file is still analysed. CommonJS files are parsed as the body of Node.js's
module wrapper, so a top-level `return` is accepted.

## Discovery and module system

| Rule | Detail |
| --- | --- |
| Extensions | `.js`, `.mjs`, `.cjs` (case-sensitive, as Node.js), any size |
| Shebang | an extensionless file of at most 1 MiB whose first line matches `#!…node` / `#!…nodejs`, directly or through `/usr/bin/env [-S]` (`NODE_SHEBANG`) |
| Skipped | `.git`, `node_modules`, symlinks (as for every file Espyal reads) |
| Size | a file over 1 MiB (`MAX_JS_FILE`, 2^20 bytes of UTF-8) gets its repository `File` and a `JS_NOT_PARSED` diagnostic, no AST |
| Precedence | a `.js` file is JavaScript whatever its shebang; YAML first, then shell files, then JavaScript files, each in sorted order (`CONTAINS.idx` continues) |

The module system follows the Node.js 22 rules:

| File | Decision | `File.props` |
| --- | --- | --- |
| `.mjs` | ES module | `sourceType: module`, `sourceTypeFrom: extension` |
| `.cjs` | CommonJS | `sourceType: commonjs`, `sourceTypeFrom: extension` |
| `.js` or extensionless, nearest `package.json` in the snapshot with `"type": "module"` | ES module | `sourceTypeFrom: package.json`, `packageJson` (its path) |
| same, `"type": "commonjs"` | CommonJS | as above |
| same, nearest `package.json` without `type` (or malformed), or none up to the repository root | `unambiguous`: ES module if it has ESM syntax, else CommonJS (Node's syntax detection, on by default since 22.12) | `sourceType: unambiguous`, `sourceTypeFrom: default`, `packageJson` when one was found |

Only `package.json` files of the repository snapshot are read (`generate()` passes them in; never under
`node_modules`); the search stops at the nearest one, as Node's does, and never leaves the repository. The format
actually used is the `Module`'s `format` (`esm` / `commonjs`, from Babel's `program.sourceType`).

## AST representation

Every node Babel produces becomes one row of the `Node` table: `layer: "ast"`, `language: "javascript"`, `type` = the
Babel type name (`Program`, `Identifier`, `CallExpression`, `MemberExpression`, `StringLiteral`, `TemplateLiteral`,
`ObjectProperty`, `ClassMethod`, `OptionalCallExpression`, `Directive`, `InterpreterDirective`, …). The AST is not
converted to ESTree or any other shape.

| Aspect | Rule |
| --- | --- |
| Children | `SON {key, idx}`: `key` = the Babel field (`body`, `declarations`, `init`, `callee`, `arguments`, `object`, `property`, `quasis`, `expressions`, …), `idx` = array index or -1. |
| Scalars | `props`: every non-node, non-null native field (`operator`, `kind`, `computed`, `async`, `generator`, `method`, `shorthand`, `prefix`, `optional`, `sourceType` on the `Program`, …; BigInt values as strings); `extra.parenthesized` → `props.parenthesized` |
| `name` | an `Identifier`'s name, else a literal's raw text (`extra.raw`) |
| `value` | a literal's value as a string (strings, numbers, booleans); a `RegExpLiteral`'s pattern (flags stay in `props.flags`); a `TemplateElement`'s cooked text (null for an invalid escape in a tagged template; `props.raw` keeps the raw text) |
| Root | `Program`; repository `File {language: javascript}` `-[CONTAINS]->` it |
| Comments | `CommentLine` / `CommentBlock` rows (`value` = the text), `File -[CONTAINS {key: "comment", idx}]->` each, in source order; not in the `SON` tree. A hashbang is Babel's `InterpreterDirective` under the `Program` |
| Ids | `nodeId(type, "javascript", file, structuralPath)`; path like `p/body/0/declarations/0/init`; comments `c/<i>`. Deterministic, independent of offsets |
| Locations | `start`/`end` are UTF-16 offsets; 1-based line, 0-based UTF-16 column. Lines break at LF only, as for every other node |

The repository `File` of a JavaScript file is also the target of `CALLS_SCRIPT` when a shell command runs the file. A
repository file that a module imports but that is not JavaScript Espyal parses (JSON data, a native addon) gets a
`File` without AST (`language: json` for `.json`, `props.notParsed` = the reason), created by module linking.

## Diagnostics

All are `Diagnostic` nodes (`language: javascript`) contained by the repository `File`.

| Code | Severity | When | Effect |
| --- | --- | --- | --- |
| `JS_SYNTAX` | error | each error Babel recovers from (located at its offset; the AST is kept and analysed), or the fatal one | fatal: no AST, `File.props.parseError` = the message; the file stays an explicit boundary (`unparsed-script`, `file-content`) |
| `JS_NOT_PARSED` | info | the file is larger than 1 MiB, or the parser's recursion exceeded the JavaScript stack (valid code nested a thousand levels deep) | no AST; `File.props.notParsed` = the reason |
| `JS_ANALYSIS_LIMIT` | warning when located (an expression nested deeper than 400 levels; a body nested deeper than the analyser's stack), info per module (a loop fixed point not reached in 16 iterations; summaries not stable after 8 passes) | the analysis of that part was cut short | conservative flows or missing flows, as the message says ([limits](../semantics/javascript-dataflow.md#analysis-limits)) |

Babel's ` (line:col)` suffix is stripped from messages (the location is the row's). `stats` counts JavaScript files
parsed, not parsed and with syntax errors ([CLI](../reference/cli.md#espyal-graph-stats-db---json)).

## Supported and unsupported syntax

Every ECMAScript 2025 construct Babel 8 parses without plugins is ingested as AST rows. What the semantic and data-flow
layers do with it:

| Analysed | Analysed approximately | Parsed, not analysed (explicit boundary) |
| --- | --- | --- |
| `var`/`let`/`const`, function and class declarations, destructuring (object, array, defaults, rest), all scopes, hoisting, closures | `this` (stores into the receiver's known objects only), classes and instance methods, getters/setters (an accessor property drops the field) | `with` and direct `eval` bodies (references `dynamic`; models kept, possibly) |
| operators, template literals, optional chaining, `??`, logical assignment, spread, sequence, `await` | loops (bounded fixed point), `try`/`catch`/`finally`, labelled `break`/`continue`, `switch` fall-through | `Proxy`, `Reflect`, getters' code, `Object.defineProperty` |
| calls of statically known functions, `new` of known classes, callbacks of resolved functions and builtin methods, `f.call`/`f.apply` of a known `f` | generators (yielded values reach the iterator, `possible`), `arguments`, rest parameters | `Function.prototype.bind`, computed callees, unknown APIs (`OpaqueCall`) |
| `import`/`export` (named, default, namespace, re-export), `require`, `import()` with a literal specifier, CommonJS `module.exports`/`exports.x` | `export *` (ES modules only), CommonJS export order and conditions (`possible`) | `import()`/`require()` of a computed specifier (unresolved), `package.json` `imports` (`#x`) |
| Node.js `process`, `fs`, `path`, `os`, `child_process`, `@actions/core`, `@actions/github`, `@actions/exec` by binding | builtin String / Array / Promise methods on a receiver of unknown type (`possible`, plus an `OpaqueCall`) | everything else outside the repository (`ExternalReference`) |

The full list, with each feature's effect on the graph: [Unsupported JavaScript features](../reference/javascript-unsupported.md).

## TypeScript and JSX

Not supported. Espyal does not read `.ts`, `.tsx`, `.mts`, `.cts` or `.jsx` files. A TypeScript action is analysed
through the compiled `.js` file its `runs.main` names, which is what the runner runs. A `node` command running a `.ts`
file under a loader (`tsx`, `ts-node`) is an interpreter call to an unsupported language. JSX syntax in a `.js` file is
a `JS_SYNTAX` error.

## Bundled and minified code

Most published JavaScript actions commit a bundle (`dist/index.js` from `@vercel/ncc`, rollup or esbuild). Consequences:

- **Size.** Bundles are often over 1 MiB: `JS_NOT_PARSED`, the action's program is `not-parsed`, its inputs end at
  `action-program`. Smaller bundles are parsed; bundles of a few hundred KB can take a few seconds each.
- **Inlined toolkit.** ncc replaces `require('@actions/core')` by `__nccwpck_require__(<numeric id>)` and inlines the
  toolkit's code, so the toolkit models (found by specifier) do not apply. The inlined code still reads
  `process.env[\`INPUT_${…}\`]` and appends to `process.env.GITHUB_OUTPUT`; the computed read is the module's
  `EnvironmentEntry` `@`, into which every declared input flows (possible), so inputs are never reported `unused`
  ([computed reads](../semantics/javascript-actions.md#reads-by-computed-name)).
- **Minified code** parses and is analysed like any other; deep nesting hits the [analysis limits](../semantics/javascript-dataflow.md#analysis-limits)
  rather than crashing the build.
- `src/` is not preferred over `dist/`: the analysed entry is exactly the file `runs.main` names.
