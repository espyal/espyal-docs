---
title: Repository settings
description: Read environments, event policies and token defaults from GitHub, and what they change in a scan.
---

# Repository settings

Some of what decides whether a workflow can be attacked is not in the repository's files. With `--github`, a scan reads it
from GitHub's REST API:

```sh
espyal scan . --github                  # the repository of the origin remote
espyal scan . --github owner/name
```

Without the option nothing is asked. To keep the scan itself offline, or to give several scans the same answer, write the
settings first:

```sh
espyal github settings owner/name > settings.json
espyal scan . --settings settings.json
```

## What is read

| Setting | Needs | Used for |
| --- | --- | --- |
| Environments: reviewers, custom protection rules, wait time, allowed branches | public, or *Actions: read* | whether `environment:` is an approval |
| Switched-off workflows | public, or *Actions: read* | whether a workflow can start |
| Recent `pull_request_target` runs (their outcome) | public, or *Actions: read* | whether GitHub blocks the event here |
| What the default branch requires: pull requests, approving reviews, checks | public | whether an [attack chain](attack-chains.md) can pass through the default branch |
| Actions policies: which events may start a workflow | *Administration: write* | whether a workflow can start |
| Default token permissions, required pinning, approval of fork pull requests | *Administration: read* | confidence of rules about them |

The token comes from `--token-file`, `GITHUB_TOKEN` or `GH_TOKEN`. Without one, Espyal reads what is public, within
GitHub's limit for anonymous requests. The token is sent only to GitHub's API (`GITHUB_API_URL` for GitHub Enterprise Server).

Each fact has its source: `api` (GitHub said so), `observed` (concluded from workflow runs) or `unknown`, with the reason.
Unknown is never taken for safe.

GitHub shows Actions policies only to a token that may also change them. Espyal only reads. You do not need such a token: without
the policies it looks at recent runs, as described below.

## Findings that a setting blocks

Some settings keep a workflow from starting: it is switched off, or an Actions policy does not allow its event. GitHub
also refuses `pull_request_target` in public repositories unless a policy allows it.

A finding is hidden if every event that it needs is blocked. The text output says how many are hidden, and
`--show-blocked` shows them with the setting. In JSON and SARIF they have `blockedBy`.

- **Hidden is not fixed.** The code is still vulnerable, and the finding is back when the setting changes.
- **Only a confirmed block hides.** Whether a policy allows `pull_request_target` is visible only with rights on the
  repository. Without them Espyal looks at recent runs: the event counts as blocked if GitHub refused to start this workflow and
  started no other one with that event. If there were no runs, the finding stays, with a note.

## What else changes

- An `environment:` that needs no approval is not an approval gate. One with reviewers is named as such.
- If the default token permissions are read-only, `permissions/undeclared-permissions` and
  `permissions/write-in-untrusted-job` are suppressed.
- If the repository requires pinned actions, the rules about unpinned actions are suppressed.
- If workflows of all outside contributors wait for an approval, `runners/self-hosted-on-public-trigger` has a lower
  confidence.

## Limits

- Settings are as they were when they were read. The output names the time.
- Branches that may deploy to an environment are recorded and not compared with the ref of a run.
- Of classic branch protection only its presence and its checks are public. What reviews it requires is unknown then.
- Who may bypass a ruleset, and the names of secrets, are not read.
- A `workflow_run` workflow is not taken for blocked because the workflow it waits for is.
