---
title: Release notes
description: What changed in each Espyal and espyal-queries release, how to upgrade, and known limitations.
---

# Release notes

## Espyal 0.7.0 and espyal-queries 0.7.0

- **Attack chains.** A scan follows findings to what they lead to: a job that publishes to PyPI, npm, GitHub Releases or a
  container registry. Each step says what was read, what is unknown, which control stops it, and whether a person of the
  project has to act. See [attack chains](../guides/attack-chains.md).
- Findings are the same as in 0.6.0. Chains are separate, and are not counted as findings.
- New kinds of rule for query packs, `capability` and `consequence`:
  [how to write them](../queries/authoring.md#capability-and-consequence-rules).
- `--github` also reads what the default branch requires. Settings files of 0.6.0 still work.

The graph schema stays **9** and the query API **1**. Espyal 0.6.0 cannot load pack 0.7.0, so upgrade the engine first.

## Espyal 0.6.0 and espyal-queries 0.6.0

- **Settings on GitHub.** `espyal scan --github` reads what the files do not say: environments and their reviewers,
  switched-off workflows, which events may start a workflow, and token defaults. Without the option nothing is asked. See
  [repository settings](../guides/repository-settings.md).
- **Findings that a setting blocks are hidden**, and their number is shown. GitHub refuses `pull_request_target` in public
  repositories by default, so many findings of that event cannot be used now. They are not fixed: `--show-blocked` shows
  them, and so does the next scan after the setting changes.
- `espyal github settings <owner/name>` writes the settings as JSON, and `--settings <file>` uses the file offline.
- With settings, an `environment:` without reviewers is no approval gate, a read-only token default suppresses the rules
  about undeclared permissions, required pinning suppresses the rules about unpinned actions, and a required approval for
  all outside contributors lowers the confidence of `runners/self-hosted-on-public-trigger`.
- Tests of a query pack can have settings: `<case>.settings.json`.

Scans without `--github` or `--settings` find the same as before. The graph schema is **9** (query API still 1). Upgrade
both components together: Espyal 0.6.0 refuses packs for schema 8, and pack 0.6.0 is refused by older engines.
Regenerate stored databases.

## Espyal 0.5.0 and espyal-queries 0.5.0

- **Commands are resolved to what the repository's configuration makes them run**: package scripts, make, just, task and
  mise, Python runners, hook managers, container builds and release tools, also through several of them. The code is
  analysed with the workflow. See [command semantics](../semantics/command-semantics.md).
- Tools whose configuration is a program (Gradle, ESLint, pytest, Terraform …) are linked to that file, with the reason
  why what they run is not resolved.
- `npx`, `uv run`, `timeout` and similar programs are seen as the command they run.
- `curl -o`, `wget -O`, `cp`, `mv` and the file operands of common filters are file reads and writes.
- New options `--max-command-depth` and `--max-command-targets`.
- New rules: [`injection/tool-variable`](/security-rules/injection/tool-variable) and, in the strict set,
  [`dependencies/unpinned-hook`](/security-rules/dependencies/unpinned-hook).
- The untrusted checkout rules know every tool above, not a fixed list of names. Expect new findings for commands such as
  `pre-commit install-hooks`, `task`, `just` or a linter after a pull request checkout, and none for
  `npm ci --ignore-scripts`.
- `permissions/excessive-permissions` and `artifacts/untrusted-artifact-published` look into configured scripts.

The graph schema is **8** (query API still 1). Upgrade both components together: Espyal 0.5.0 refuses packs for schema 7,
and pack 0.5.0 is refused by older engines. Regenerate stored databases.

## Espyal 0.4.0 and espyal-queries 0.4.2

- **Rules can declare `red: true`**, eligible for Espyal Red: a violation can lead to a compromise that reaches others.
  20 rules of the default pack declare it. The field is in JSON results, in SARIF rule properties and in
  `espyal rules list`; see [rule metadata](../queries/metadata.md).

Rules find the same as before. The query API (1) and the graph schema (7) are unchanged, and pack 0.4.2 works with
Espyal 0.3.0, which leaves the new field out of its results.

## Espyal 0.3.0 and espyal-queries 0.4.1

- **On npm.** Install the engine with `npm install -g @espyal/espyal`. The command is still `espyal`, and results still name
  the tool `espyal`. Library code imports from `@espyal/espyal`.
- **Rules are downloaded.** Without `--queries` or `ESPYAL_QUERIES`, Espyal downloads the query pack from GitHub to
  `~/.espyal/espyal-queries` and [keeps it up to date](../queries/packages.md#the-downloaded-pack). If you pass a pack
  yourself, nothing changes and nothing is downloaded.
- **Removed:** an `espyal-queries` package installed next to the engine is no longer found. Pass its directory with
  `--queries`.

Rules, findings, the query API (1) and the graph schema (7) are the same as in 0.2.0 and 0.4.0.

## Espyal 0.2.0 and espyal-queries 0.4.0

| Component | Previous | This release |
| --- | --- | --- |
| `espyal` (engine and CLI) | 0.1.0 | **0.2.0** |
| `espyal-queries` (default query pack) | 0.1.0 | **0.4.0** (0.2.0 and 0.3.0 were not released) |
| Query API | 1 | 1 |
| Graph schema | 7 | 7 |
| Node.js | >= 22.18 | >= 22.18 |

Upgrade both components together. Pack 0.4.0 loads on engine 0.1.0 without an error, but silently misses detections.

### Highlights

- Four new rules, and new sources and sinks for JavaScript actions, GitHub API responses and runner files.
- Fewer false positives: checks on the repository, author or label, and common sanitizers, are recognised.
- Faster analysis, but slower rule loading: total scan time grew ([Performance](#performance)).
- `GraphDb.query` now runs exactly one statement ([Breaking changes](#breaking-changes-for-library-users)).

### Upgrade

1. Update the engine and the pack together, following [Installation](../getting-started/installation.mdx). Keep both
   outside the repository you scan.
2. Regenerate stored graph databases with `espyal graph generate --force`. Databases from 0.1.0 still open, but lack the
   new facts, and no check can detect this.
3. Expect findings to change. Rule ids are stable, so re-baseline your SARIF results.
4. If you use the library, read the breaking changes below.

#### Breaking changes for library users

- **`GraphDb.query(cypher, params?)` runs one statement.** It used to accept several separated by `;` and return the last
  one's rows. Split them into separate calls.
- **`FlowGraph.trace` continues past a target**, so it can report more paths. The new `witnesses` option lists loop-free
  paths to a node, fewest hops first.
- **Exclusions that read `$path` must hold on every path.** A pack with such exclusions can report findings it used to
  drop. Up to 16 paths are checked per source and sink; beyond that the finding is dropped with a `truncated` unknown.
- **`graph export` orders parallel edges by their properties**, so its output can differ from 0.1.0 for the same input.

No CLI command or option was removed, and exit codes are unchanged.

### Engine changes

**Bash**

- Encoders and dumps (`base64`, `base32`, `basenc`, `xxd`, `rev`, `od`, `hexdump`, `uuencode`) pass their input on as a
  transform.
- An external program that prints to the job log, such as `gh api --jq`, has a standard output in the script.
- A check that stops the script on failure narrows the variable it tests: an anchored `=~` pattern, or `==`, `=` and
  `case` with literal words.
- `docker login` writes its credential to `~/.docker/config.json`.

**Runner files**

- A script whose path is computed or written earlier reads that file's version.
- A path that starts with a variable takes the path of the word the variable comes from, when it does not depend on a
  working directory.
- `$(<file)` resolves its path in the directory of the enclosing command.
- A dynamic heredoc delimiter that a later line repeats closes the runner record.

**JavaScript**

- A helper that writes a runner file from its parameters gives one record per call in its module.
- A computed `require()` or `import()` specifier flows into the module it selects.
- `getOctokit` and `new Octokit` clients are modelled, including `paginate`. A `fetch` response reaches `json()` and
  `text()`.

**Data flow**

- A trace continues through a sink, so an exclusion that drops the first sink no longer hides a later one.

**CLI**

- `--version` reports the package's version.
- `graph flow --max-depth`, `--max-call-depth` and `--max-paths` reject values that are not non-negative integers.
- `scan --db` refuses an existing file before it does any work.
- The text output prints a guard's label once.

### Query pack changes

**New rules** (44 → 48)

- [`injection/javascript-argument`](/security-rules/injection/javascript-argument): untrusted data in the arguments of a JavaScript child process.
- [`permissions/excessive-permissions`](/security-rules/permissions/excessive-permissions): a write scope that no step of the job uses.
- [`permissions/unscoped-app-token`](/security-rules/permissions/unscoped-app-token): `create-github-app-token` without `permission-*` inputs.
- [`artifacts/untrusted-artifact-published`](/security-rules/artifacts/untrusted-artifact-published): an untrusted artifact that a later step publishes.

**More detections**

- New sources: GitHub API responses, `jq` on `$GITHUB_EVENT_PATH`, and `git show` or `git cat-file` of pull request refs
  after a fetch.
- New sinks: JavaScript logs, computed module loads, `require()` of files that a download can overwrite, scripts that are run
  from a written file, `curl -v -u`, and downloaded archives put on `GITHUB_PATH`.
- Untrusted checkouts are followed one level into repository scripts and local composite actions.

**Fewer false positives**

- Checks on a sink's `if:` suppress the finding when they hold on every true branch: same head repository, an author
  allowlist, author or commenter association, or a label at the event's head commit.
- Recognised on the path: single-line transforms, anchored allowlists that stop on failure, `printf %q`, `::add-mask::`,
  and checksum or signature verification.
- Numeric and typed API fields are no longer untrusted text.
- `workflow-command` is reported only where a forged command has an effect.

**Changed behavior**

- `undeclared-permissions` now reports workflows that run only on pull requests as possible.

### Performance

Medians per repository on a shared host. Differences under about 10% are noise.

| | 0.1.0 | 0.2.0 |
| --- | ---: | ---: |
| Rule loading | 10.9 s | 22.0 s |
| Security analysis | 10.6 s | 8.8 s |
| Total findings run | 21.8 s | 32.1 s |
| Peak memory | 440 MiB | 577 MiB |

Reusing compiled statements cut analysis time by 60%, but the larger rule set costs more than it saved, mostly in loading.
Graph generation is unchanged, at about 2.6 s and 190 MiB.

### Detection results

On a corpus of 36 vulnerable and fixed pairs that was unseen until the release was frozen:

| | 0.1.0 | 0.2.0 |
| --- | ---: | ---: |
| Detected | 18 | 22 |
| Fixed version also flagged | 7 | 7 |
| F1 | 0.590 | 0.677 |

The improvement is suggestive, not statistically established (exact McNemar p = 0.125). Two of the new detections also flag
the fixed version. [Full results, comparison and limitations](../evaluation/summary.mdx).

### Known limitations

See [Limitations](../limitations.md) for coverage. Specific to this release:

- **Neither package is on npm.** Install from source.
- **Network access in the query sandbox.** On Node.js 22 and 24 the permission model does not cover the network. The
  sandbox removes `fetch` and blocks `node:` imports. Node.js 25 and later block the network completely.
- **Pack and engine versions are not cross-checked.** A pack cannot declare the engine version it needs.
- **`npm audit` can report `tar`** through LadybugDB's build-from-source fallback (`cmake-js`), which is not used when the
  prebuilt binary loads. Your project can set its own `overrides`.
- **An empty scan succeeds.** A directory without YAML, shell or JavaScript files gives 0 findings and exit code 0.
- **`graph findings` on a file that is not a graph database** exits 1 with the database's own error message.
- **`graph findings` and `rules list` do not check** whether the pack is inside the scanned repository, because they have
  no repository argument.
- **SARIF paths are relative**, without a `uriBaseId`.
