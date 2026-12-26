---
sidebar_position: 4
---

# Installation and development

How Espyal finds and updates its query pack, how to use your own, and how to develop `espyal-queries` against a local Espyal.

## Pack resolution

`scan`, `graph findings`, `rules list` and `rules explain` take the pack from the first of (`resolvePack`):

| Order | Source | Notes |
| --- | --- | --- |
| 1 | `--queries <dir>` | a directory with the pack's `package.json` |
| 2 | `ESPYAL_QUERIES` | same, from the environment |
| 3 | `~/.espyal/espyal-queries` | the default pack, downloaded and updated by the CLI |

Never from the current directory and never from the scanned repository.

### The downloaded pack

Without `--queries` and `ESPYAL_QUERIES`, the CLI uses a snapshot of the `main` branch of
[espyal-queries](https://github.com/espyal/espyal-queries):

- **First use:** it downloads the branch to `~/.espyal/espyal-queries`, without the pack's tests.
- **Every later use:** it reads `version.txt` on `main` and downloads the branch again if that version is higher than the
  one in the local `version.txt`. A new download replaces the whole directory, so do not edit files there.
- **When an update fails** (no network, a server error) or the new pack needs a newer Espyal, the local snapshot stays in
  use and a line on stderr says so. Without a local snapshot the command exits 2:

```text
[!] cannot download espyal-queries to /home/me/.espyal/espyal-queries: fetch failed: getaddrinfo ENOTFOUND raw.githubusercontent.com. Pass a query pack with --queries <dir> or ESPYAL_QUERIES
```

The requests go to `raw.githubusercontent.com` and `codeload.github.com`, and send nothing about the scanned repository.
A directory with a `.git` inside is taken for your own checkout and is never replaced.

Because the rules update on their own, two scans of the same commit can differ. Every result names the pack version
(`pack.version`). For fixed rules, use a checkout:

```bash
git clone https://github.com/espyal/espyal-queries.git
git -C espyal-queries checkout <commit>
espyal scan /path/to/repository --queries ./espyal-queries
```

### Packs inside the scanned repository

For `scan`, a pack whose real path is the scanned repository or inside it is refused, whichever of the three supplied
it and also through a symlink ([Security](security.md#trust-model)):

```text
[!] refusing query pack test/fixtures/query-packs/basic: it is inside the scanned repository test/fixtures (query modules never come from analysed content)
```

## Using a pack of your own

Loading a pack reads its `package.json` and evaluates its `rules/**/*.esq` (and the `lib/` files they import). `.esq`
files import Espyal's types with `import type` only, so a pack needs no `node_modules` to be used; `npm install` in
the pack is for development (tests, type-check, lint).

Keep the pack outside every repository you scan, and pass its directory:

```bash
espyal rules list --queries ./my-pack
espyal scan /path/to/repository --queries ./my-pack --format sarif
```

## Developing the pack

`espyal-queries` depends on the engine only as a `devDependency`, for the types and the test runner:

```json
"devDependencies": {
    "espyal": "file:../espyal",
    …
}
```

The dependency is a `file:` link to an engine checkout next to the pack (npm installs it as the symlink
`node_modules/espyal -> ../../espyal`), so the pack is tested with the engine you are working on. Its files import the
types from `espyal/query`, the name of that link. The link uses the checkout's build output, so build Espyal first, and
again after changing it:

```bash
cd ../espyal && npm ci            # also builds
cd ../espyal-queries && npm ci
npm test
```

In your own pack, `npm install --save-dev @espyal/espyal` and import from `@espyal/espyal/query`.

Espyal's `prepare` script is `npm run build`. Both packages require Node.js 22.18 or newer (`engines`).

### `npm test`

`scripts/test.mjs` (`node scripts/test.mjs`):

1. `loadQueryPack(<pack root>)`: every pack error is printed as `invalid: …` and counts as a failure;
2. `checkCypher` against the database of an empty repository: every query must compile;
3. for each rule, the cases in `tests/<rule-id>/` ([layout below](#test-layout)): a rule without a `pos-` case, a `neg-`
   case or a patched control fails;
4. each case directory is built with `openRepository` and run with the rule and the rules it chains after
   (`selectRules(pack.rules, rule.id)`, `runRules`);
5. a case passes when no rule failed, an **unsuppressed** finding of the rule exists exactly for `pos-` cases, and the
   findings match `<case>.expect.json` when it exists.

```bash
npm test                                   # every rule
npm test -- injection/expression-in-run    # one rule
```

Exit code 1 on any failure. The full run has 394 cases and takes several minutes:

```text
ok   artifacts/untrusted-artifact-download neg-allow-forks (0 finding(s))
…
ok   untrusted-checkout/workflow-run pos-script-same-repository-warning (1 finding(s))
pass: 48 of 48 rule(s), 394 case(s)
```

The summary counts what ran: `npm test -- <id>` reports one rule and its cases, and an unknown id fails with
`unknown rule: <id>`.

### Type checking and lint

`tsc` does not know the `.esq` extension. `npm run typecheck` mirrors `lib/` and `rules/` to
`.typecheck/` as `.ts` files, rewriting relative `.esq` imports to `.ts`, and runs `tsc -p .` with the pack's
`tsconfig.json` (`strict`, `module`/`moduleResolution` `nodenext`, `erasableSyntaxOnly`, `verbatimModuleSyntax`,
`noEmit`). `.typecheck/` sits inside the pack so that `espyal/query` resolves from `node_modules`; line numbers are
unchanged, and errors are printed with the `.esq` paths. Rules annotated with `satisfies EsqFlowRule` (or
`EsqGraphRule`) are checked field by field.

`npm run lint` runs ESLint (`typescript-eslint` recommended rules on `**/*.esq` and `scripts/**/*.mjs`; test
repositories under `tests/` are ignored as analysed input) and `prettier --check .`.

## Test layout

| Path | Content |
| --- | --- |
| `tests/<rule-id>/pos-<case>/` | a small repository the rule must report (an unsuppressed finding) |
| `tests/<rule-id>/neg-<case>/` | a repository it must not report |
| `neg-<case>` with the same `<case>` as a `pos-<case>` | that case's **patched control**: the vulnerable repository with the fix applied |
| `tests/<rule-id>/<case>.expect.json` | optional: the exact findings, as sorted `"file:line"` strings, `"file:line [suppressed]"` for a suppressed one |

Every rule needs at least one `pos-` case, one `neg-` case and one patched control. Example
(`tests/injection/expression-in-run/`):

```text
neg-env-expansion/.github/workflows/comment.yml
neg-fork-pull-request/.github/workflows/lint.yml
neg-issue-title/.github/workflows/triage.yml
neg-push-reads-pull-request-field/.github/workflows/build.yml
pos-composite-input/.github/actions/greet/action.yml
pos-composite-input/.github/workflows/welcome.yml
pos-composite-input.expect.json        [".github/actions/greet/action.yml:9"]
pos-env-expansion/.github/workflows/comment.yml
pos-env-expansion.expect.json          [".github/workflows/comment.yml:8"]
pos-issue-title/.github/workflows/triage.yml
pos-issue-title.expect.json            [".github/workflows/triage.yml:14"]
```

The pack's README (Contributing) asks that test cases be written from the rule's semantics, never copied from a
benchmark. The walkthrough shows how a test case pins an exclusion: removing it makes two `neg-` cases fire
([example](testing.md)). Test repositories are inert input: nothing in them is ever
executed, and GitHub does not run workflows outside the repository root's `.github/workflows/`.

## Espyal without a pack

The query commands load the query runtime only when they run (dynamic imports in `packRules` and
`findings`). Without a pack:

| Command | Result |
| --- | --- |
| `espyal graph generate / inspect / stats / flow / resources / export` | unchanged; no pack is looked for |
| `espyal scan`, `espyal graph findings`, `espyal rules list`, `espyal rules explain` | download the default pack; exit 2 if that fails and there is no downloaded pack |
| library: `generate`, `GraphDb`, `FlowGraph`, … | unchanged |
