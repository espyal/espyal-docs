# Interprocedural data flow

How values cross invocations of local composite actions and reusable workflows, and how values move between steps and
jobs. The stored graph keeps one copy of every definition ([Invocations](invocations.md)); the edges that cross into or
out of a definition carry the invocation site, and the [traversal](../architecture/traversal.md) pairs them.

## Call-entry and call-return edges

| Derived from | `FLOWS_TO` | `props` |
| --- | --- | --- |
| `Argument -[BINDS_INPUT]-> Input` | `Argument → Input` | `call: enter, site, via: BINDS_INPUT, crosses: action \| workflow` |
| `DefaultValue -[BINDS_INPUT {default}]-> Input` | `DefaultValue → Input` | as above, `default: true`: only at sites that do not pass the input |
| `Argument -[BINDS_INPUT]-> ExternalReference {input}` | `Argument → ExternalReference` | `call: enter, site`; nothing flows out of the identity |
| `Output -[BINDS_OUTPUT]-> CallOutput` | `Output → CallOutput` | `call: exit, site, via: BINDS_OUTPUT` |
| `ExternalReference {output} -[BINDS_OUTPUT]-> CallOutput` | identity → the site's `CallOutput` | `call: exit, site`; nothing flows into the identity |
| caller's value → `ImplicitInput` (no `BINDS_*`: not a declared argument) | caller `EnvVar` / `MatrixVariable` / `Input` / `Secret` / outer `ImplicitInput` → `ImplicitInput` | `call: enter, site, via: implicit, implicit: env \| matrix \| secrets` |
| inherited declared secret (`secrets: inherit`) | caller's secret source → callee secret `Input` | `call: enter, site, via: implicit, implicit: secrets, inherited: true` |

Every edge is generated from a binding of one site: one call edge per binding, none shared between sites. The
`Argument {kind: inherit}` → secret `Input` binding gets no flow: it stands for a set of secrets. Each
inherited secret is bound from its own source instead, so two secrets never merge in one node.

A top-level input (`workflow_dispatch`) has no site: its default flows into it with `possible` certainty
(`via: HAS_DEFAULT`), since the dispatcher may pass a value, and the input itself is an origin of kind `caller`.
A callee input's default also has one site-less `possible` edge, `callerUnknown: true`, which the traversal takes only
with an empty call string: for an action or reusable workflow called from outside the repository (or with no local
caller), the default is a possible value; inside a known invocation only that site's default binding applies.

## Composite actions

1. Caller expression or literal → `Argument` (the `with:` value, `HAS_EXPRESSION`).
2. `Argument` → callee `Input`, entering the site (default: `DefaultValue` → `Input` at sites that do not pass it).
3. `Input` → each `inputs.x` reference inside the action (resolution).
4. Reference → its expression and holder: a command, an environment variable, a nested call's `Argument`, an `Output`'s
   `value`.
5. `Output` → the site's `CallOutput`, returning through the site.
6. `CallOutput` → the caller's `steps.<id>.outputs.x` references (`crosses: step`).

The caller's environment and matrix reach the action through `ImplicitInput`s
([Environment data flow](environment-flow.md#caller-dependent-environment-in-composite-actions)).

## Reusable workflows

1. Caller job `with:` → `Argument` → callee `workflow_call` `Input` (entering the job site); defaults per site.
2. `secrets:` entries → `Argument {kind: secret}` → callee secret `Input`. With `secrets: inherit`: each secret the callee
   declares is bound from what `secrets.<name>` is in the caller (its own declaration if it declares it, else its
   own inherited `ImplicitInput`, plus the repository `Secret` when the caller also runs as a top-level workflow).
   A secret the callee uses without declaring is an `ImplicitInput(secrets, NAME)`, bound only at sites with
   `secrets: inherit`. Without `inherit` there is no binding: GitHub passes no such secret, and the traversal ends
   at the unbound input. Secrets are identities: `Secret` nodes hold no value.
3. Inside the callee: `inputs.x`, `secrets.x` references; job `Output`s; `jobs.<id>.outputs.x` → the workflow `Output`'s
   `value`.
4. Workflow `Output` → the calling job's `CallOutput` (returning through the job site) → the caller's
   `needs.<job>.outputs.x` references (`crosses: job`).

`env` and `matrix` do not reach a reusable workflow (GitHub does not pass them); no implicit inputs are created for them.

## Steps and jobs

| Flow | Edge | Notes |
| --- | --- | --- |
| step output → later step / job output | `CallOutput → steps.<id>.outputs.x` | `crosses: step`; only steps that ran before |
| job output → dependent job | job `Output` (or the reusable job's `CallOutput`) `→ needs.<job>.outputs.x` | `crosses: job`; only direct `needs` |
| job output → `workflow_call` output | `jobs.<id>.outputs.x` reference | `crosses: job` |
| output of an element with `if:` | as above | `certainty: conditional` (the element may be skipped and the output empty) |
| output of a `run:` step | `CallOutput {provider: command, opaque}` → reference | the value has no incoming flow ([Command boundaries](command-boundaries.md)) |
| matrix variable → reference in its job | `MatrixVariable → matrix.x` | the variable is fed by each of its values with `select`/possible |

`DEPENDS_ON`, `PRECEDES` and `HAS_STEP` never produce flow: execution order is not value propagation, and jobs share
no filesystem or process environment in the model. A step's `outcome`/`conclusion` and a job's `result` are
platform-set status values (traversal end `status`), not flows from the step or job.

## Context sensitivity

The design and its guarantees are in [Context-sensitive traversal](../architecture/traversal.md). In short: the stored
graph shares definitions and labels crossings with sites; the traversal keeps a call string (the stack of sites
entered), lets a return edge through only if it matches the top of that stack, and keys its visited set on
(node, call string). For the nested example of the specification:

```text
Workflow ── step A ──> wrap ── step C ──> leaf          call string A·C
         └─ step B ──> wrap ── step C ──> leaf          call string B·C
```

`leaf`'s `Input` reached as `A·C` returns through `C` to `wrap`, then through `A`, never through `B`: two instances
of `C` with one source identity stay distinct.

Recursion (`rec` invoking itself) is not expanded: entering a site already on the call string stops with an explicit
`recursive invocation … not expanded` marker; the `CYCLIC_INVOCATION` diagnostic and `cyclic` flag remain on the
definition graph.

## Not modelled

External actions' internals (no input-to-output approximation is generated; the identities are separate ends),
`GITHUB_OUTPUT`/`GITHUB_ENV` writes, artifacts, caches, and the files a job writes. See
[Unknown and incomplete flow](flow-boundaries.md).
