# actions/checkout

What a checkout puts in the workspace. Espyal resolves repository scripts, local actions and file reads against the
**analysed snapshot**, assuming the workspace holds the triggering commit. For each checkout it records which repository
and revision was fetched and where, and marks the files, scripts and local actions under its destination accordingly. It
never fetches content. Rule ids such as `CO1` appear in the graph as `props.rule`; the applied `ActionModel` node lists
each with its citation.

Models: v4.4.0 (`11d5960`), v4.2.2 (`11bd719`, without `allow-unsafe-pr-checkout`), and the v4 line (
`ssh-user`, `filter` and `allow-unsafe-pr-checkout` possible; outputs exist from v4.2.0, so they are possible).

## The checkout operation

Each checkout step (per calling job step for a composite action's checkout) writes one version of a `RunnerResource
{kind: checkout}` scoped by the `Job`, named by its destination:

| Prop | Value |
| --- | --- |
| `path` | the destination under the workspace (CO1; `.` by default). Elsewhere, or not static: `null`, with a reason (the action fails outside the workspace) |
| `repository`, `ref` | the input texts (`${{ }}` kept) |
| `revision` | `event`: the workflow repository with no `ref` (CO2: the triggering commit); `expression`: a `ref` with `${{ }}`; `sha`: a 40-hex ref; `named-ref`: a branch or tag name; `other-repository`: another `repository` |
| `snapshot` | `assumed` only for `revision: event` (the analysed snapshot); `not-assumed` otherwise |
| `certainty` | `definite`, `conditional` (the step has `if:`), `possible` (a major tag of a once-verified model) |
| provenance | `source: summary`, `model`, `rule` (CO1, CO2, CO4–CO6) |

`Step -[WRITES {channel: checkout}]-> ResourceVersion`.

## What it marks

| Element | Under the destination, after the checkout in the same job | Effect |
| --- | --- | --- |
| initial version of a workspace file (or file set) | the most specific destination holding the path, from a checkout before the reading step | the checkout version `FLOWS_TO {channel: checkout}` the initial version: the content's origin is that checkout. With `snapshot: not-assumed`, the initial version gets `assumption: not-snapshot` (all covering checkouts are of another revision: the `snapshot` prop is dropped, with a reason naming the ref) or `possibly-not-snapshot` (the event checkout and another revision both cover it) and `checkout` (the steps) |
| a script or local action a job step runs from under the destination | resolved or unresolved | `READS` the checkout version (`access`, `path`, `snapshot`, and for another revision `reason: "checked out from <ref>, not the snapshot"`) |
| an unresolved local action or script under `path: P` (P not the root) of an `event` checkout | e.g. `uses: ./test` after `path: test` | `REFERS_TO` the repository's file at its path inside P, `possible`; never for another revision |

The traversal ends at the checkout version: `checkout` ("the triggering commit of the workflow repository, assumed to
be the analysed snapshot") or `not-snapshot` ("<repository> at <ref> (<revision>), not the analysed snapshot")
([flow boundaries](flow-boundaries.md#action-summaries)).

Under `path: base` with an expression `ref`, `base/…` is never the snapshot's file as
definite: its initial versions are `not-snapshot`, and a file not in the repository under `base/` says why.

## Credentials (CO4–CO6)

With `persist-credentials` absent (default `true`, R2) or equal to `true` case-insensitively (the action upper-cases
it), the step writes `<path>/.git/config`: a file version receiving the `token` input's value (`FLOWS_TO {channel:
git-config, kind: transform}` from the `token` `Argument`, or `token: "${{ github.token }} (default, R2)"` when the
default applies), and the post stage writes a second version with `credentials: removed` (CO6). An expression value
makes the write conditional. The token is recorded as a flow into a file version, never as content.

## Inputs and outputs

Inputs are documented on their identities (`role`, `does`, `default`, `rule`): `repository` and `ref` are selectors,
`token` and `ssh-key` credentials, `path` the destination, the rest parameters. Outputs (CO8): `ref` comes from the
`ref` input (`FLOWS_TO {via: summary, kind: transform, certainty: possible}`: `''` for a SHA, the event's ref when no
input is given), `commit` is a platform value (the checked-out SHA). Forward, a `ref` value whose output no step reads
ends `action-input`: "the branch, tag or SHA to fetch (CO2); its value reaches output ref (CO8, CO2), which no step
reads".

## Not modelled

Fetching, the content of another revision, submodules, LFS, sparse checkout patterns, `clean`, the fork guard of
v4.4.0 (CO10, recorded as an input), SSH key files, the default branch of another repository (an API call), a
composite action's inner steps, shell files run by scripts, and github-script `require` under a checkout destination.
