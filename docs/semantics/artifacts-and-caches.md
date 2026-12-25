# Artifacts and caches

The summaries of `actions/upload-artifact`, `actions/download-artifact`, `dawidd6/action-download-artifact` and
`actions/cache` (with `cache/restore` and `cache/save`) carry **content**: the files under an upload's `path` flow into
the artifact version, and a download writes file versions under its destination that later reads see; a cache save
reads the files under its `path` into the entry, and a restore writes them back. Nothing is invented: a value flows
only from file versions the analysed steps wrote (or an initial / abstract file set standing for the rest), and every
link records how it was matched. Rule ids such as `UA2` appear in the graph as `props.rule`; the applied
`ActionModel` node lists each with its citation.

## Uploads

`actions/upload-artifact` v7.0.2 (`@v7` possible) and the v4 line.

| Aspect | Rule | Graph |
| --- | --- | --- |
| identity | UA7: an artifact belongs to the workflow run | `RunnerResource {kind: artifact}` scoped by the `Workflow`, named by the static `name` (the identity, ids kept); a `${{ }}` name: no static name (the text is kept for matching) |
| default name | v7.0.2 manifest: `artifact` | `defaultName: true`, `manifest`; the v4 line states no default at every tag: the name is unknown |
| version | UA2, UA3, UA4 | the version, now with provenance; `Step -[WRITES {channel: artifact}]->` it |
| content | UA1, UA2, R9 | each `path` line (workspace-relative, `!` excludes not modelled) is read as a file tree: the file versions the job's analysed steps wrote under it before the upload, plus an initial / abstract file set for the rest, `FLOWS_TO {channel: artifact}` the artifact version |
| entries | UA2 | entry names relative to the root: several paths → their common ancestor; one literal file → its directory; else the path |
| hidden files | UA1, UA8 | v7.0.2: left out unless `include-hidden-files` is true (`true` / `True` / `TRUE`, as `getBooleanInput`); v4 line: left out only from v4.4.0, so kept |

## Downloads

`actions/download-artifact` v8.0.2 (`@v8` possible) and the v4 line; `dawidd6/action-download-artifact` v6, v28,
v2.27.0 (third-party).

**Which uploads a download reads.** The candidates are the uploads whose names may equal the download's:

| `match` | When | Certainty |
| --- | --- | --- |
| (none) | same run, the same static name | the upload version's certainty when the downloading job `needs` the uploading job (transitively) or is the same job later; `possible` otherwise; never an upload that comes later |
| `template-compatible` | the upload's name is a template this name may instantiate (`build-${{ matrix.os }}` → `build-linux`; each `${{ }}` part stands for any text) | possible |
| `unknown-name` | the upload's name is not known (a v4-line upload without `name`) | possible |
| `any-name` | the download names no artifact (every artifact of the run) | possible |
| `name+workflow` | another run, and the producer workflow is named: `on.workflow_run.workflows` of the downloading workflow, or dawidd6 `workflow:` | possible |
| `name` | another run, by name only | possible |

Names are never merged: two artifact identities with the same name stay two resources, linked to a download only
`possible`.

**Same run vs another run.** Artifact identities stay scoped by their `Workflow`. A download reads another run only
when its inputs say so:

| Action | Another run | Rule |
| --- | --- | --- |
| download-artifact | `run-id` (other than `${{ github.run_id }}`) **with a non-empty `github-token`**; without a token, `repository` and `run-id` are ignored and the download reads this run | DA5 |
| dawidd6 | always a run the service search picks: by `run_id`, or among the runs of `workflow:` (by default this workflow's); `workflow:` as static text names the producer | DW1, DW5 |

A run id names a run of any workflow of the repository, the downloader's own included (an earlier run of it). Uploads of this run the download cannot have seen yet (a later step, a job that needs the downloading one)
are excluded. `repository` / `repo` naming another repository: an external origin.

**No producer.** When no analysed upload can match, the download reads an `artifact` resource with
`origin: external` and a reason ("no upload the download can see in the analysed workflows can have this name",
"downloaded from another repository"); its content is not known. The traversal ends `artifact-external`.

**Where the files go** (`path` relative to the workspace; `~` expanded; DA1, DW6):

| Model | Into `path` itself | Into `path/<artifact name>` |
| --- | --- | --- |
| download-artifact v8.0.2 | with `name`, with `merge-multiple`, or when exactly one artifact matches | otherwise (both layouts, when the count is not known) |
| download-artifact v4 line | with `name` | otherwise (`merge-multiple`: both, as it exists only from v4.1.0) |
| dawidd6 v6, v2.27.0 | with a non-regexp `name`, or `skip_unpack` | otherwise |
| dawidd6 v28 | with a `name` (a regexp only with `merge_multiple`), or `skip_unpack` | otherwise |

The download writes one joined version per destination path (a file tree), fed by every matched upload (each
`FLOWS_TO` with its own `match`, `run`, `layout`), and the entries the uploads hold keep their relative layout, so a
later `cat path/x` reaches the uploaded `x`.

## Caches

`actions/cache`, `actions/cache/restore`, `actions/cache/save` v6.1.0 (`@v6` possible) and the v4 line.

| Aspect | Rule | Graph |
| --- | --- | --- |
| identity | CA2, CA11 | `RunnerResource {kind: cache}` scoped by the `Repository`, named by the `key` text (`${{ }}` parts kept, `template: true`); the service's branch scopes are not modelled |
| save | CA6 (`actions/cache`: post step, `success()` and not an exact primary-key hit), CA7 (`cache/save`: main step, always attempted) | the version `WRITES` by the step; the files under `path` (workspace and home bases) flow in; `condition`; `certainty: possible` for a post save |
| low-trust triggers | CA12 | in the default branch's scope a save is refused for runs of `pull_request_target`, `issue_comment`, `issues`, `workflow_run`, … : `saveRefusedOn` lists the workflow's such triggers, rule CA12 |
| restore | CA2, CA9 | the step `READS` the matched entries; the files at `path` get one joined version per path, conditional (a miss writes nothing), fed by every match |
| outputs | CA3, CA5 | `cache-hit`: a platform value (exact case-insensitive primary-key match `'true'`, restore-key match `'false'`, unset on a miss); `cache-primary-key` ← `key` (restore); `cache-matched-key`: resource |

**Matching a restore to saves** (each `${{ }}` part stands for any text):

| `match` | When | Certainty |
| --- | --- | --- |
| `exact-key` | equal static keys | possible (eviction, scopes: CA11, CA14) |
| `same-template` | the same key template | possible |
| `prefix` | a restore key is a prefix of the saved key (CA2) | possible |
| `template-compatible` | the key or a restore key, as a pattern, may match the saved key exactly or as a prefix | possible |
| `unknown` | nothing comparable: the restore reads a `cache` resource with `origin: cache-unknown` (neither a guaranteed hit nor a guaranteed miss) | possible |

Keys that differ only in case never match: the service's case handling is not verified. The traversal ends a
`cache-unknown` origin at its own end kind.

## Same workflow vs across workflows

| | Artifacts | Caches |
| --- | --- | --- |
| scope | the workflow run (identity per `Workflow`) | the repository (one scope; branch scopes not modelled) |
| within a run | `needs` and step order | a later restore in the same or another job, possible |
| across workflows | only through a run id with a token (DA5) or a dawidd6 search, `possible`, with `match` and `run: other` | any restore whose key is comparable, possible |
| evidence recorded | `match`, `run: same / other`, `layout`, `reason` | `match`, `reason` |
