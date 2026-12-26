# External actions

Espyal does not download or run the actions a workflow uses. For a few widely used actions it ships an **action
summary**: a model of what the action does with its inputs, what its outputs hold, and which files, artifacts and caches
it reads and writes. Every other external action is an explicit boundary: values passed to it end there
(`external-input`), and its outputs start there (`external`).

## Supported actions and versions

| Action | Exact commit or release tag | Major tag |
| --- | --- | --- |
| `actions/checkout` | v4.4.0, v4.2.2 | `v4` |
| `actions/github-script` | v9.0.0 | `v9` (possible) |
| `actions/upload-artifact` | v7.0.2 | `v7` (possible), `v4` |
| `actions/download-artifact` | v8.0.2 | `v8` (possible), `v4` |
| `actions/cache`, `actions/cache/restore`, `actions/cache/save` | v6.1.0 | `v6` (possible), `v4` |
| `dawidd6/action-download-artifact` (third-party) | v28, v6, v2.27.0 | – |

What each one contributes: [checkout](../semantics/checkout.md), [github-script](../frontends/github-script.md),
[artifacts and caches](../semantics/artifacts-and-caches.md).

## How a version is matched

| `uses:` | Result |
| --- | --- |
| `./path` | analysed from the repository itself; a summary never replaces it |
| a supported action at the full commit SHA of a listed release | the summary, definite |
| … at a listed release tag | the summary, definite, `mutable: true` |
| … at a listed major tag | the summary, `mutable: true`. Where the table says *possible*, the model was verified at one release only, so its facts are `possible`. The `v4` models assert what is stable across the whole line |
| … at any other ref (short SHA, branch, another version) | opaque; `CALLS_ACTION.props.reason` names the supported versions |
| any other action, or `docker://…` | opaque |

Owner, repository and path are compared case-insensitively and in full, so a fork never matches. The ref is compared
exactly. A `# v4.4.0` comment after a commit SHA is not used.

Resolve a reference from code with `resolveAction()`:

```js
import { resolveAction } from "@espyal/espyal";

resolveAction("actions/checkout@v5");
// { resolution: "opaque", known: "actions/checkout",
//   reason: "unsupported version: v5; verified: v4.4.0 (11d5960), v4.2.2 (11bd719), v4" }
```

## In the graph

| Element | Meaning |
| --- | --- |
| `CALLS_ACTION.props.resolution` | `summary` or `opaque`; with `model`, `version` and `match`, or a `reason` |
| `ActionModel` node | one per applied model: `action`, `version`, `provenance`, `revisions`, `sources` (each rule id with its citation), `limitations` |
| `ExternalReference -[REFERS_TO]-> ActionModel` | which model explains this reference |
| `ExternalReference {kind: input \| output}` | gains what the summary documents: `role`, `does`, `default`, `rule`. A name the action does not declare gets `declared: false` |
| `FLOWS_TO {via: summary}` | an input that reaches an output of the action |

Every node and edge that comes from a summary carries `source: "summary"`, `model` and `rule`. `Meta.actionModels` lists
the models the engine had when the database was built.

```cypher
// Which external actions are not covered
MATCH (:Node)-[c:CALLS_ACTION]->(x:Node {type: 'ExternalReference'})
WHERE c.props CONTAINS '"resolution":"opaque"' RETURN DISTINCT x.name
```

## Limits

**All actions**

- Which commit a mutable tag named when a job ran is not known.
- Container actions and remote reusable workflows are always opaque.

**github-script**

- v6, v7 and v8 are opaque: their scripts are not parsed.
- GitHub API calls (`github.rest.*`, `octokit.*`, `graphql`), `glob`, `io` and packages the script loads are not modelled.
- A `${{ }}` in the script is recorded as a site in the program text. How the substituted text would change the parse is
  not computed.

**Checkout**

- The content of another revision is never fetched. Files, scripts and local actions under such a checkout are marked
  `not-snapshot`, not analysed again.
- Not modelled: submodules, LFS, sparse checkout, `clean`, SSH keys, and another repository's default branch.

**Artifacts**

- `!` excludes and globs in an upload's `path` are not evaluated. A download by `pattern` or `artifact-ids` counts as
  every artifact of the run.
- Names with `${{ }}` match as patterns and are `possible`. Cross-run downloads are always `possible`.
- A reusable workflow and its caller do not share artifacts in the graph, although they do at run time.
- Not modelled: `if-no-files-found`, `overwrite`, retention and digests.

**Caches**

- Branch scopes and eviction are not modelled, so every restore is `possible`; whether one hits is never decided.
- Keys that differ only in case never match.
- Not modelled: `lookup-only`, `fail-on-cache-miss` and `enableCrossOsArchive` (kept as inputs).

**Size.** Each producer is linked to each consumer it may match. A repository with hundreds of same-name uploads and
downloads, or of caches with compatible keys, produces a graph that grows with the square of that number.
