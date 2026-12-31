# Known limitations

What Espyal 0.7.0 and espyal-queries 0.7.0 do not analyse, and what they approximate. A scan without findings means no
rule matched, not that a workflow is safe. Two rules hold throughout:

- **Unknown is explicit.** Where analysis stops, a trace ends with a named reason ([flow boundaries](semantics/flow-boundaries.md)).
- **Nothing is executed or downloaded.** Everything comes from the files of one repository snapshot.

For a short version, see [supported technologies](project/support.md).

## Outside the analysis

- **Repository and organization settings:** branch protection and secret scopes are not visible in the files. Environment
  reviewers, default token permissions and approval policies are known only in a scan with the repository's
  [settings](guides/repository-settings.md#limits).
- **Other languages:** Python, PowerShell, `cmd`, zsh, fish and Terraform are not parsed. Of build tools, the
  commands their configuration names are analysed; configuration written as a program is not
  ([command semantics](semantics/command-semantics.md)). TypeScript and JSX files are not read; a TypeScript action is analysed through its compiled `.js` entry.
- **External actions** without an [action summary](reference/external-actions.md), Docker actions, and remote reusable
  workflows. Nothing is assumed to flow from their inputs to their outputs.
- **External programs** such as `gh`, `git`, `jq` and `curl`: values passed as arguments end there. A documented set of
  filters passes standard input to standard output as `possible`.
- **`node_modules`** is never read.

## Workflows and expressions

- A file with a YAML error, including a duplicate key, gets a syntax tree but no workflow semantics (`SEMANTIC_SKIPPED`).
  Only the first document of a file is interpreted.
- YAML merge keys (`<<: *base`) are not applied.
- Expressions are parsed and resolved, never evaluated: no constant folding, no `fromJSON`, no truth value for `if:`. A
  flow behind a condition that can never hold is still reported.
- `strategy.matrix` is not expanded. A matrix variable takes every value of its list as `possible`, `exclude` is ignored,
  and a matrix computed by an expression is not connected to its variables. All legs of a job share one scope.
- `environment:`, `concurrency:`, `container`, `services` and `continue-on-error` are not declarations in the graph;
  their expressions are still parsed.
- Default token permissions are not represented when a workflow declares none.
- `inputs[x]`, `env[x]` and `steps[x]` with a computed key get no value flow.
- Names under `github`, `runner`, `job` and `strategy` are not checked against GitHub's documented lists.
- `env` names are case-sensitive, as on Linux and macOS runners.
- A reference to the same repository as `owner/repo@ref` is external; use `./` for it to be analysed.
- An expression whose text differs from the source because of YAML escapes gets the location of the whole value.

## Shell scripts

- Only bash and POSIX sh are parsed. A script with a syntax error stays opaque, with a `SHELL_SYNTAX` diagnostic.
- A `${{ }}` in a script is recorded with its quoting context. How its value would change the script's syntax is not
  computed; a template that parses only with real text (`${VAR_${{ x }}}`) is a syntax error.
- Not modelled: `set -e` and `pipefail` exits, `set -a`, `trap`, aliases, `shopt`, `getopts`, persistent `exec`
  redirections, `case` fall-through, array elements (whole arrays only), brace expansion.
- `eval`, `bash -c` and computed command names are boundaries.
- Approximated: `shift N`, forwarded `$@`, `exit` inside a function, functions redefined or defined in a subshell.
- Scripts resolve from static paths, `$GITHUB_WORKSPACE`, and `$GITHUB_ACTION_PATH` in a composite action. Relative
  calls inside functions stay unresolved.
- Very long scripts that build one variable across many branches can take several seconds.

## JavaScript

The full list, with the effect of each gap, is in [Unsupported JavaScript features](reference/javascript-unsupported.md).

- Files over 1 MiB, typically bundles, are not parsed (`JS_NOT_PARSED`). In a smaller bundle, toolkit code inlined by a
  bundler is not recognised as `@actions/core`.
- Packages are external. Package `imports` (`#x`), computed specifiers and `createRequire` are not resolved.
- `this` is partial. Class methods, inheritance, accessors, `bind`, `Proxy` and `Reflect` are not modelled.
- Properties are tracked for static keys only, and dropped when an object escapes.
- Calls without a model end their arguments at an `OpaqueCall`. Commands started by a child process are not parsed.
- `process.env.X = v` reaches reads in the same module only.
- `node -e`, code from standard input, `--require` / `--import` preloads, `deno` and `bun` are not analysed.

## Runner state, artifacts and caches

- Writes to `GITHUB_ENV`, `GITHUB_OUTPUT` and files are found in parsed shell and JavaScript only. A Python script or an
  unsupported action that writes them is not seen, so later reads stay unknown.
- The deprecated `::set-output` and `::save-state` commands do not set outputs or state.
- Files are tracked through redirections, `tee`, `cat`, `cp` and `mv` of one file, `curl -o`, `wget -O`, file operands of
  common filters, and modelled JavaScript APIs. The effects of `rm`, `tar`, `git` and copied directories are not.
- The repository's own files are assumed to be in the workspace. Another checked-out revision is marked, not analysed.
- Artifacts and caches match by name and key pattern, so links between runs are `possible`
  ([details](reference/external-actions.md#limits)).

## Tracing

- `FlowGraph.trace` returns one shortest path per origin or end, not every path.
- Traces stop at 100 hops and 8 nested calls unless you raise `--max-depth` and `--max-call-depth`; recursion is not
  expanded. A trace that hits a bound says so.
- Conditions are recorded, not solved: there is no path-sensitive feasibility check.

## Security rules

Each [rule page](/security-rules) lists its own limitations. Across the rule set:

- **Guards.** Recognised: conditions on the code's origin, exact `author_association` checks, a `labeled` gate read at
  the head SHA, and a step that compares the head repository with `$GITHUB_REPOSITORY` and exits. Not recognised: other
  authorization scripts, the outputs of a gate job, and repository settings. A comment command such as `/deploy` alone
  is not treated as approval.
- **Sanitizers.** `printf %q`, one-line transforms, `grep` allowlists, `[[ … =~ … ]] || exit`, JavaScript `Number()`,
  `::add-mask::` and checksum checks are recognised. A `case` allowlist for the *name* of an environment record and
  helpers in other modules are not.
- **Untrusted checkouts.** The rules do not weigh the job's privilege, so code from a pull request that runs in a job
  with a read-only token and no secrets is reported too. For a checkout made by a command (`git clone <dir>`,
  `gh pr checkout`), the workspace root is assumed as the destination.
- **Sources not covered:** files read from a pull request checkout, and untrusted data saved to a cache.
- **Sinks not covered:** `actions/github-script` v6 to v8, `docker/login-action`, caches of `setup-*` actions, agent
  command lines outside the catalogue, and option injection through globs.
- **Known vulnerable actions** match release tags, and commit SHAs that an action summary verifies. Other commit SHAs are
  not matched, and commits that exist only in a fork are not detected.
- **Excessive permissions.** A job with an unknown action or a repository script counts as using every scope, so it is
  never reported.
- **Attack chains** cover four targets and stay inside one repository. [Their limits](guides/attack-chains.md#limits).
- **Call depth.** Evidence that checked-out code runs is followed one call into scripts and composite actions.

How these gaps show up in measured results: [evaluation](evaluation/summary.mdx).

## Running Espyal

- Analyse one repository per process. Building many in-memory databases in one process can fail with
  `Cannot find prepared statement`.
- A database is tied to its graph schema version. After an upgrade that changes it, generate the graph again.
