---
title: Query walkthroughs
description: A graph rule, a data-flow rule, and a tour of a production rule from the default pack.
---

# Walkthroughs

The first two rules form a complete pack. Its manifest:

```json title="package.json"
{
    "name": "example-queries",
    "version": "0.1.0",
    "private": true,
    "type": "module",
    "files": ["lib", "rules"],
    "espyal": { "queryApi": 1, "graphSchema": [7] }
}
```

## A graph rule

A graph rule reports every row its query returns. This one lists `pull_request_target` triggers for review:

```ts title="rules/triggers/pull-request-target.esq"
import type { EsqGraphRule } from "@espyal/espyal/query";

export default {
    id: "triggers/pull-request-target",
    kind: "graph",
    name: "pull_request_target trigger",
    message: "This workflow runs on pull_request_target, with the base repository's token and secrets",
    description: "Lists every pull_request_target trigger, for review.",
    invariant: "Code or data from a fork never runs with the base repository's privileges.",
    severity: "info",
    remediation: "Use pull_request unless the workflow needs write access; never check out the head ref.",
    references: ["https://securitylab.github.com/resources/github-actions-preventing-pwn-requests/"],
    requires: { nodeTypes: ["Workflow", "Trigger"], relationships: ["HAS_TRIGGER"] },
    ruleset: ["review"],
    match: {
        cypher: `MATCH (w:Node {type: 'Workflow'})-[:HAS_TRIGGER]->(t:Node {type: 'Trigger', name: 'pull_request_target'})
RETURN t.id AS id, 'trigger' AS kind, [w.id] AS evidence`,
    },
} satisfies EsqGraphRule;
```

- `id` is the node to report. Its source range becomes the finding's location.
- `kind` labels the evidence.
- `evidence` adds related nodes, here the workflow. They become related locations.

Given this workflow:

```yaml title="tests/triggers/pull-request-target/pos-label/.github/workflows/label.yml"
name: label
on:
  pull_request_target:
    types: [opened]
jobs:
  label:
    runs-on: ubuntu-latest
    steps:
      - run: echo "labelling"
```

```text
$ espyal scan tests/triggers/pull-request-target/pos-label --queries . --rules review
espyal 0.4.0, query pack example-queries@0.1.0, 1 rule(s): 1 finding(s), 0 unknown flow(s), 0 bound(s) hit, 0 rule error(s)

INFO triggers/pull-request-target .github/workflows/label.yml:3:3 [high confidence, confirmed]
  This workflow runs on pull_request_target, with the base repository's token and secrets
  at Trigger "pull_request_target"
  in label on pull_request_target
```

When a query needs the result of another, bind it with [`uses`](authoring.md#uses-parameter-binding).

## A data-flow rule

`injection/issue-text-in-script` reports issue text that becomes shell code. [Data-flow queries](data-flow-queries.md)
explains each part of the rule and its library. The rule on its own cases:

| Case | Workflow | Result | Why |
| --- | --- | --- | --- |
| `pos-title` | `run: echo "${{ github.event.issue.title }}"` | reported, high confidence | direct expansion |
| `neg-title` | the title in `env: TITLE`, then `echo "$TITLE"` | none | the value reaches the environment, not the script text |
| `pos-composite` | the comment passed to a local action that expands `${{ inputs.text }}` | reported in `action.yml` | the trace enters the action from the calling step |
| `pos-guarded` | `if: github.actor == 'example-maintainer'` on the step | reported, medium confidence | the `if:` is a guard |
| `neg-boolean` | `${{ contains(github.event.issue.title, 'bug') }}` | suppressed | the barrier: the value is a boolean |
| `neg-push` | the title in a workflow that runs on `push` | none | the exclusion: a push has no issue |

```text
$ espyal scan tests/injection/issue-text-in-script/pos-composite --queries . --rules default
espyal 0.4.0, query pack example-queries@0.1.0, 1 rule(s): 1 finding(s), 0 unknown flow(s), 0 bound(s) hit, 0 rule error(s)

HIGH injection/issue-text-in-script .github/actions/say/action.yml:9:18 [high confidence, confirmed]
  Issue or comment text becomes part of a shell script
  at Expression, from ContextProperty "github.event.comment.body" (6 hop(s), definite)
  in .github/workflows/reply.yml / reply / step at line 7 on issue_comment
```

## A production rule

[`injection/expression-in-run`](/security-rules/injection/expression-in-run) in `espyal-queries` has the same shape and
covers far more:

```ts
sources: untrustedInputs,
sinks: runScriptText,
barriers: textBarriers,
interceptors: guards,
exclusions: [xEventGate, xUnprivilegedOnly, xOutputHop, xBenignMember],
unknowns: [...INJECTION_UNKNOWNS],
accept: "possible",
```

| Part | What it adds to the simple rule |
| --- | --- |
| `untrustedInputs` | every event field an outside user controls, whole event objects, `GITHUB_HEAD_REF`, the output of `gh` commands that print pull request data, event payload reads, and pull request file content |
| `textBarriers` | predicates, lengths, and JavaScript number conversion |
| `guards` | conditions on the actor, the author association and the repository, and approval gates |
| `xEventGate` | drops a field that no trigger of the workflow supplies |
| `xUnprivilegedOnly` | drops fields supplied only by fork `pull_request` runs, which have a read-only token. The strict set reports them as `injection/fork-pull-request-input` |
| `xOutputHop` | leaves values that pass through step or job outputs to `injection/output-to-code` |
| `xBenignMember` | drops harmless members of an event object, such as a number |

The same mechanisms show in its results. A guard lowers confidence:

```text
$ espyal scan tests/injection/expression-in-run/pos-guarded-actor-check --queries . --rules injection/expression-in-run
espyal 0.4.0, query pack espyal-queries@0.4.2, 1 rule(s): 1 finding(s), 0 unknown flow(s), 0 bound(s) hit, 0 rule error(s)

HIGH injection/expression-in-run .github/workflows/comment.yml:7:20 [medium confidence, confirmed]
  An attacker-controlled value is substituted into the script of this run: step before the shell parses it
  at Expression, from ContextProperty "github.event.comment.body" (2 hop(s), definite)
  in .github/workflows/comment.yml / reply / step at line 7 on issue_comment
  ? guard: if: github.actor != 'example-bot'
```

An uncertain path does too, here a command's output that passes through `GITHUB_ENV`:

```text
HIGH injection/expression-in-run .github/workflows/pr-info.yml:8:20 [low confidence, possible]
  An attacker-controlled value is substituted into the script of this run: step before the shell parses it
  at Expression, from StandardStream "stdout" .github/workflows/pr-info.yml:7:28 (5 hop(s), possible)
  in .github/workflows/pr-info.yml / info / step at line 8 on issue_comment
  ? possible: the weakest edge on the path is possible
```

## Chain rules

A rule with `after` runs after the rules it names, and can use their findings as `$flagged`. A pack can first find jobs
that run untrusted code, then report secrets available to exactly those jobs. See
[chaining](architecture.md#chaining-with-after).
