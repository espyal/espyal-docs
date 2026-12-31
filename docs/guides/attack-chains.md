---
title: Attack chains
description: Follow a finding to what it leads to, such as a published package, with the evidence and the controls on the way.
---

# Attack chains

A finding says that one workflow is weak. An attack chain says what that leads to: whether an outsider could get code
into a package, a release or a container image that the project publishes, and what stands in the way.

A chain has two kinds of sink with a capability between them:

| Level | What it is | Rules |
| --- | --- | --- |
| First-level sink | a finding: an injection, a checkout of untrusted code, a check that an outsider can pass | all rules that report findings |
| Capability | what somebody holds after it: code that runs in a job, write access to the default branch | `capabilities/*` |
| Second-level sink | a job that publishes to PyPI, npm, GitHub Releases or a container registry | `consequences/*` |

A chain is not a finding. It does not change a finding's severity, confidence or id, and it is not counted.
A repository that can only be written to and one that also publishes by itself have the same finding, with different chains.

## See the chains

`espyal scan` shows them under the finding they start from. With the [repository's settings](repository-settings.md) more
of the steps are known:

```sh
espyal scan . --github
```

```text
espyal 0.7.0, query pack espyal-queries@0.7.0, 2 rule(s): 1 finding(s), 0 unknown flow(s), 0 bound(s) hit, 0 rule error(s)
settings of example-org/example on GitHub, read 2026-12-31T00:00:00.000Z
1 place(s) that publish, 1 chain(s) from a finding to one of them, 0 stopped by a control

HIGH authorization/spoofable-actor-check .github/workflows/merge.yml:9:9 [high confidence, confirmed]
  This if: compares the triggering actor (github.actor, triggering_actor, sender) to a constant; it does not identify who wrote the code or text
  at Condition
  in Merge updates / merge on pull_request_target
  leads to pypi .github/workflows/publish.yml:15:15 [confirmed]
    confirmed: The job merges the pull request without a person
    confirmed: Code from the repository is published: it runs on a schedule, with the code of the default branch
```

`--format json` has the lists `chains`, `capabilities` and `sinks` (every place that publishes, also when nothing leads there).
In SARIF, `chains` is in the properties of the result it starts from.

A capability or consequence rule also runs alone. The rules it needs run with it, and are not reported:

```sh
espyal scan . --rules consequences/npm-publish
```

## Read a chain

Each step has a state, with the reason in its text. The state of a chain is the weakest one of its steps.

| State | Meaning |
| --- | --- |
| `confirmed` | what was read shows this step |
| `conditional` | it depends on something that may or may not hold, such as an `if:` or required checks |
| `unknown` | it depends on something that could not be read. Never read this as safe |
| `blocked` | a control that was read stops it |

`interaction` is `maintainer` if a person of the project has to do something ordinary first, such as push to the
branch or publish a release. It is `none` if the chain needs nobody.

There is one chain for each finding and sink: the surest path between them. A finding without a chain has no path that these
rules know. That is not proof that there is none.

## How repository access reaches a publishing job

Someone who can change the default branch does not yet publish anything. A workflow has to start, with that code:

| Trigger of the publishing workflow | Who starts it |
| --- | --- |
| `schedule` | nobody has to: the next run uses the default branch |
| `push` to a branch | the change itself, if it was made with a personal or app token. Otherwise the next push of a person: what the `GITHUB_TOKEN` pushes starts no workflow |
| tags, `release` | a person, unless outside code holds another token than the `GITHUB_TOKEN` |
| `workflow_dispatch` | the attacked job, if its token has `actions: write`; else a person |
| `repository_dispatch` | the attacked job, if its token has `contents: write` |
| `workflow_run`, `workflow_call` | whatever starts the workflow before it (one level) |

Two shorter ways need no change to the repository: the attacked job publishes by itself, or a later job publishes files or uses
a cache that the attacked job wrote.

## Controls that stop a chain

- An environment with required reviewers, on the publishing job or on a job that it needs.
- Required approving reviews on the default branch, unless the workflow approves the pull request itself.
- `dependabot/fetch-metadata` before an automatic merge: it fails for pull requests that Dependabot did not open.
- A workflow that is switched off, or an event that GitHub does not let start.

The first two are known only with `--github` or `--settings`. Without them the step is `unknown`.

## Limits

- Registry settings, such as trusted publishers, are not known. Whether the changed file ends up in the package is not checked.
- Reusable workflows, scripts and local actions are followed one level.
- Classic branch protection does not say publicly what it requires, so the step is `unknown`. Who may bypass a ruleset is not read.
- Releases or packages that outside code creates directly with a token, without a step of the workflow that publishes, are not
  reported as a chain.
- Chains stay inside one repository. [Espyal Cloud](../oss-vs-cloud.mdx) and Espyal Red follow dependencies between repositories.

To write such rules yourself, see [capability and consequence rules](../queries/authoring.md#capability-and-consequence-rules).
