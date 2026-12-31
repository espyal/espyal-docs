---
sidebar_position: 8
---

# Security of query modules

A query pack is code: its `.esq` modules are evaluated to obtain the rules, and its Cypher runs against the graph.
This page states what Espyal trusts, what the sandbox does, what it does not do, and which hostile cases the engine's tests
cover.

## Trust model

- **The default pack comes from one place.** Without `--queries <dir>` or `ESPYAL_QUERIES`, the CLI downloads the `main`
  branch of `espyal/espyal-queries` over HTTPS and updates it on its own ([Pack resolution](packages.md#pack-resolution)).
  Whoever can push to that branch decides which rules you run. There is no signature check beyond TLS to GitHub.
- **Or from where you say.** With `--queries` or `ESPYAL_QUERIES` nothing is downloaded. Use a checkout at a reviewed
  commit if rules must not change without you. Running a pack means trusting it as you trust an installed dependency.
- **Never from analysed content.** A pack is never looked for in the current directory or in the scanned repository,
  and `scan` refuses a pack whose real path is the scanned repository or inside it, also when a symlink points there
  (`resolvePack`). A repository under analysis is data: nothing in it is executed, installed
  or fetched.
- **Data out, not code.** Rules leave the sandbox as JSON data; the engine never calls anything a module defined.

## The sandbox

`loadQueryPack` evaluates the modules in a child Node process:

| Layer | Mechanism | Source |
| --- | --- | --- |
| Separate process | `process.execPath` with `--permission`, so file-system writes, child processes, worker threads, native addons and WASI are denied (none of the `--allow-*` flags for them is passed) | `load.ts:138-147` |
| Read-only pack root | `--allow-fs-read=<real path of the pack root>` and `--allow-fs-read=<child script>`; nothing else is readable | `load.ts:140-141` |
| Import hook | `module.registerHooks` `resolve`: only a `file:` URL ending in `.esq` whose real path is inside the pack root; bare specifiers, `node:` builtins, other extensions and paths outside are refused. The real-path check exists because the permission model follows symbolic links out of a granted directory | `child.ts:20-40` |
| Type stripping only | `load` passes each module through `module.stripTypeScriptTypes`; nothing else is compiled or transformed | `child.ts:36-39` |
| Network globals removed | `fetch`, `WebSocket`, `EventSource`, `XMLHttpRequest`, `Request`, `Response`, `Headers`, `navigator` are deleted before any module runs | `child.ts:47-48` |
| Process controls removed | `process.exit`, `reallyExit`, `abort`, `kill`, `chdir`, `dlopen`, `binding`, `_linkedBinding` throw `esq: process.<name> is not available to query modules`; `process.getBuiltinModule` is `undefined` | `child.ts:49-54` |
| Empty environment | the child is started with `env: {}`: no variable, token or path of the parent reaches query code | `load.ts:154` |
| Heap cap | `--max-old-space-size=256` (MB) | `load.ts:142` |
| Time cap | `timeoutMs` (default 30,000 ms); the child is killed and the pack refused: `evaluation failed (killed after <n> ms)` | `load.ts:131`, `:154-160` |
| Output cap | at most 256 MiB on stdout | `load.ts:154` |
| Result channel | query code's `console.log` / `info` / `debug` and `process.stdout.write` are redirected to stderr; the loader writes the result line on stdout with the original `write` it kept, and the engine reads only the last line | `child.ts:44-57`, `:96`; `load.ts:165-170` |
| Data-only transport | each default export is encoded as JSON; functions, symbols, bigints, class instances and non-finite numbers are refused; the engine only parses JSON and rebuilds plain objects | `child.ts:59-84`, `load.ts:99-121` |
| Validation | after the transport: rule structure, metadata, parameter binding, `uses` and `after` cycles, and the [Cypher restrictions](#cypher-restrictions) | `validate.ts:50-188` |

### What the sandbox does not protect against

The sandbox is defence in depth for code the operator already trusts, not an isolation boundary for hostile code:

- **Node's permission model is not a security boundary.** Node's documentation describes it as a "seat belt" that
  "prevents trusted code from unintentionally changing files or using resources", and states that "it does not provide
  security guarantees in the presence of malicious code" (Node.js 22 API, Permissions). The other layers narrow what a
  module can reach; they do not make running an untrusted pack safe.
- **Node versions.** On Node 22 and 24 the permission model does not cover the network: there the network is closed by
  removing the network globals and refusing `node:` imports (`node:net`, `node:http`, …) in the import hook. On
  Node 25 and later, `--permission` without `--allow-net` also blocks it. Espyal requires
  Node 22.18 or newer.
- **Everything under the pack root is readable** to the evaluation, including `tests/` and anything else stored there.
- **Symbolic links.** The import hook refuses an `.esq` import whose real path leaves the root, but the
  permission model itself follows links (Node.js documentation, Permissions, "Limitations and Known Issues"). Keep packs
  free of symbolic links.
- **Resource use within the caps.** A module can use up to the time and heap limits; stderr output is collected and
  shown only when evaluation fails.
- **Cypher runs in the engine process**, outside the sandbox. It is restricted to one read-only statement (below) but
  has no time limit: an expensive query (an unbounded variable-length pattern, a large cross product) can run long or
  use much memory. Only the flow traversal is bounded by a rule's `bounds`.
- **Queries see the whole graph**, including the `Source` table with every analysed file's text. That is by design: the
  graph is the analysed repository, and rules read it.
- **The library API checks less than the CLI.** `runRules` does not validate rules or their Cypher
  ([Query execution API](execution-api.md#runrulestarget-rules-options)); pass it only rules returned by
  `loadQueryPack` without errors.

## Cypher restrictions

Pack Cypher runs in the engine against the database. `cypherProblem` accepts a query
only if, outside string literals, backtick names and comments:

- it contains no `;` (one statement);
- it contains none of `CREATE MERGE SET DELETE DETACH REMOVE DROP ALTER COPY LOAD EXPORT IMPORT ATTACH USE INSTALL CALL
  BEGIN COMMIT ROLLBACK CHECKPOINT PROJECT` as a word (case-insensitive);
- it starts with `MATCH`, `OPTIONAL MATCH`, `WITH`, `UNWIND` or `RETURN`;
- its last `RETURN` names the required columns.

Every selector query, interceptor and exclusion is checked when the pack loads, and a pack with any violation is
refused (exit 2). The reasons are in the code: a read-only LadybugDB handle still runs
`COPY … TO`, `LOAD FROM` and `EXPORT DATABASE`, `CALL` reaches table functions and settings, and `scan`'s database is
writable.

| Command | Database | Protection |
| --- | --- | --- |
| `espyal graph findings <db>` | the file, opened read-only (`GraphDb.open`) | read-only handle + the statement check |
| `espyal scan <repo> --db <file>` | the file is written, then reopened read-only | read-only handle + the statement check |
| `espyal scan <repo>` | in memory (`GraphDb.memory`); writable, as LadybugDB has no read-only in-memory mode | the statement check |

The check is a deny-list over the statement text, not a parser. It errs on the side of refusal (a variable or alias
named like a keyword, such as `AS set`, is refused unless written in backticks), and `checkCypher` then compiles every
query against the database before any rule runs.

## Tested hostile cases

The engine's tests load deliberately hostile packs and assert the outcome. Only cases with a test are listed.

| Case | Fixture | Outcome (asserted) |
| --- | --- | --- |
| network call during evaluation | `hostile/rules/fetch.esq`: `await fetch("http://127.0.0.1:9/")` | `fetch is not defined`; the file contributes no rule |
| file read through `node:fs` | `hostile/rules/fs.esq` | `esq: can't import "node:fs"` |
| command execution | `hostile/rules/child.esq`: `execSync("id")` from `node:child_process` | `esq: can't import "node:child_process"` |
| builtin through the process object | `hostile/rules/builtin.esq`: `process.getBuiltinModule?.("node:fs")` | `undefined` (the rule loads with description `"undefined"`) |
| reading the environment | `hostile/rules/env.esq`: `Object.keys(process.env)` | empty (description `"env: "`) |
| exiting the loader | `hostile/rules/exit.esq`: `process.exit(0)` | `esq: process.exit is not available to query modules` |
| code in an export | `hostile/rules/function.esq`: a function in `match` | `default.match.run: a function isn't data` |
| importing outside the pack | `escape/rules/outside.esq`: `../../basic/lib/common.esq` | `can't import "../../basic/lib/common.esq"`; no rules |
| symlink in the pack leading outside | created by the test: `lib/common.esq` → another pack | `can't import "../lib/common.esq"` |
| a module that never finishes | `loop/rules/loop.esq`: `while (true) {}` | killed: `killed after 2000 ms` (test timeout) |
| writing Cypher | `hostile/rules/invalid.esq`: `SET` | `'SET' is not allowed (queries are read-only)` |
| two statements, `CALL` | same file | `more than one statement (';')`, `'CALL' is not allowed` |
| more write forms | `cypherProblem` unit test: `DETACH DELETE`, `COPY … TO`, `LOAD FROM`, `MERGE`, `EXPORT DATABASE` | refused; `'CREATE; DROP'` inside a string literal is accepted |
| unbound or misplaced parameters | same file: `$x`, `$flagged` without `after`, `$source` in a graph rule's interceptor | refused with the parameter named |
| selector cycle, missing `id`, bad metadata, unknown end kind | same file | refused |
| duplicate rule id across files | `hostile/rules/ok.esq`, `dup.esq` | `rule id already used in …` |
| `after` cycle, unknown `after` id | `hostile/rules/chain.esq` | `'after' cycle hostile/a -> hostile/b -> hostile/a`, `'after' names unknown rule` |
| the whole hostile pack on the CLI | `espyal rules list --queries …/hostile` | exit 2, every problem listed |
| pack inside the scanned repository | `resolvePack` unit test (directly and through a symlink); `espyal scan test/fixtures --queries test/fixtures/query-packs/basic` | refused; exit 2 |
| no pack and no network | `updateSnapshot` unit test, `fetch` failing | exit 2, never the current directory |
| a failed, invalid or incompatible update | `updateSnapshot` unit test | the local snapshot stays |
| a manifest for another API | `incompatible/package.json`: `queryApi 2`, `graphSchema [9]` | refused before evaluation; exit 2 |

Not covered by a test: the heap cap, file-system writes, worker threads, native addons, and the network on Node 25 or
later (the permission model's own guarantees there are Node's).
