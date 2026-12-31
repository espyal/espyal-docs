---
title: Data-flow queries
description: Select sources and sinks, cut flows with barriers, record guards, and read evidence paths, confidence and unknowns.
---

# Data-flow queries

A flow rule asks whether a value from one set of nodes reaches another. You choose the nodes with Cypher. Espyal finds
the paths, keeps invocations of shared actions apart, and records the evidence. Use a flow rule whenever the question
contains "reaches"; use a [graph rule](walkthroughs.md#a-graph-rule) for questions about structure.

The examples come from one small pack, which reports issue text that becomes part of a shell script.

```ts title="rules/injection/issue-text-in-script.esq"
import type { EsqFlowRule } from "@espyal/espyal/query";
import { booleans, issueText, noIssueEvent, scriptText, stepCondition } from "../../lib/workflow.esq";

export default {
    id: "injection/issue-text-in-script",
    kind: "flow",
    name: "Issue text expanded into a script",
    message: "Issue or comment text becomes part of a shell script",
    description: "GitHub substitutes the expression before the shell parses the script, so the text can add commands.",
    invariant: "Text written by an outside user never becomes part of the code a workflow runs.",
    severity: "high",
    remediation: "Pass the value through env: and read it as a quoted shell variable.",
    references: ["https://docs.github.com/en/actions/concepts/security/script-injections"],
    cwe: ["CWE-78"],
    ruleset: ["default"],
    sources: issueText,
    sinks: scriptText,
    barriers: [booleans],
    interceptors: [stepCondition],
    exclusions: [noIssueEvent],
    unknowns: ["external-input", "unresolved-script"],
} satisfies EsqFlowRule;
```

| Part | Question it answers |
| --- | --- |
| `sources` | Which values are of interest? |
| `sinks` | Where must they not arrive? |
| `barriers` | Which nodes make a value harmless for this sink? |
| `exclusions` | Which findings are not violations at all? |
| `interceptors` | What should a reviewer know about a finding? |
| `unknowns` | Which ends of the analysis should be reported when a source reaches them? |

## Shared selectors

Put selectors that more than one rule needs in `lib/`. A library has named exports and no default export. Import it with a
relative path that ends in `.esq`.

```ts title="lib/workflow.esq"
import type { EsqBarrier, EsqSelector } from "@espyal/espyal/query";

/** Issue and comment text: anyone who can open an issue controls it. */
export const issueText: EsqSelector = {
    cypher: `MATCH (n:Node {type: 'ContextProperty'})
WHERE n.name IN ['github.event.issue.title', 'github.event.issue.body', 'github.event.comment.body']
RETURN n.id AS id, n.name AS kind`,
};

/** A ${{ }} expression whose value becomes part of a run: script's text. */
export const scriptText: EsqSelector = {
    cypher: `MATCH (e:Node {type: 'Expression'})-[r:FLOWS_TO]->(:Node {type: 'Script'})
WHERE r.props CONTAINS '"channel":"command-text"'
RETURN DISTINCT e.id AS id, 'script text' AS kind`,
};

/** Values computed only by a comparison or a function such as contains(). */
export const booleans: EsqBarrier = {
    cypher: `MATCH (n:Node)
WHERE EXISTS { MATCH (:Node)-[:FLOWS_TO]->(n) }
  AND NOT EXISTS { MATCH (:Node)-[r:FLOWS_TO]->(n) WHERE NOT r.props CONTAINS '"kind":"predicate"' }
RETURN n.id AS id`,
    reason: "the value is true or false, not the issue's text (GitHub Docs, Evaluate expressions)",
};

/** The condition of the step that holds the sink: a guard, so it lowers confidence but does not suppress. */
export const stepCondition = `MATCH (s:Node {id: $sink}), (st:Node {type: 'Step'})-[:HAS_CONDITION]->(c:Node)
WHERE st.file = s.file AND st.startOffset <= s.startOffset AND st.endOffset >= s.endOffset
RETURN c.id AS id, 'guard' AS kind, c.value AS text`;

/** Drops a finding in a file whose workflow has no issue or comment trigger: the field is empty there. */
export const noIssueEvent = `MATCH (s:Node {id: $sink}), (w:Node {type: 'Workflow'})
WHERE w.file = s.file
  AND NOT EXISTS { MATCH (w)-[:HAS_TRIGGER]->(t:Node) WHERE t.name IN ['issues', 'issue_comment', 'workflow_call'] }
RETURN w.id AS id`;
```

A selector that several rules import runs once per scan. Library code may contain functions that build Cypher text; only
what a rule exports has to be data ([exports are data](authoring.md#exports-are-data)).

## Sources

Select the node that holds the value, not the place that reads it. Common sources:

| Value | Node |
| --- | --- |
| an event field, such as `github.event.issue.title` | `ContextProperty`, `name` = the path. An array element is `github.event.commits['0'].message` |
| a whole event object (`toJSON(github.event)`) | `ContextProperty` or `Context` |
| a secret, a configuration variable | `Secret`, `Variable` |
| a workflow or action input | `Input` |
| a runner variable, such as `GITHUB_HEAD_REF` | `RunnerVariable` |
| the output of a command | `StandardStream` with `name` `stdout`, declared by its `ShellCommand` |
| the content of a file | `FileRead` |

The `kind` column of a source row is a label for your own use while debugging; it is not part of the finding.

## Sinks

Select the node whose source range a reader should see: the sink is the finding's location. Common sinks:

| Operation | Pattern |
| --- | --- |
| text expanded into a `run:` script | `Expression -[FLOWS_TO {channel: command-text}]-> Script` (select the `Expression`) |
| text expanded into a github-script script | `Expression -[FLOWS_TO {channel: source-text}]-> Interpolation` |
| a command and its arguments | `ShellCommand`, `name` = the program |
| a write to `GITHUB_ENV`, `GITHUB_OUTPUT` or a file | `FileWrite` |
| an input of an external action | `Argument` of the calling `Step`, or the `ExternalReference {kind: input}` |
| the job log | `StandardStream` with `name` `stdout` |

When the sink spans many lines, return a more precise node in an `anchor` column ([columns](authoring.md#columns)).

To find the right node types, trace a value in a small repository and read where it stops
([debugging](testing.md#find-the-nodes-a-rule-needs)).

## Barriers and sanitizers

A barrier is a set of nodes that a value cannot pass and still be dangerous **at this sink**. The search never enters a
barrier node, so a flow is unsuppressed when at least one path avoids every barrier. When every path passes one, the
finding is reported as suppressed, with the barrier's `reason`:

```text
$ espyal scan tests/injection/issue-text-in-script/neg-boolean --queries . --rules default
espyal 0.6.0, query pack example-queries@0.1.0, 1 rule(s): 1 finding(s) (1 suppressed), 0 unknown flow(s), 0 bound(s) hit, 0 rule error(s)

HIGH injection/issue-text-in-script .github/workflows/triage.yml:6:24 [high confidence, confirmed] suppressed: the value is true or false, not the issue's text (GitHub Docs, Evaluate expressions)
```

Before you add one, check that:

- **it holds in this context.** Quoting for a shell does not protect a JavaScript string. Escaping text does not make it a
  safe file name.
- **it restricts the whole value.** A replacement that removes one character is a transformation, not a barrier.
- **the `reason` says why**, with a source. Reviewers see it on every suppressed finding.

The graph never marks a node as sanitized. `FLOWS_TO.props.kind` tells you how a value was changed
([kinds](../semantics/expression-transfer.md#kinds)): `predicate` and `size` keep nothing of the text, while `transform`
only says that it may differ.

### Barrier, exclusion or interceptor?

| You know that… | Use | Result |
| --- | --- | --- |
| the value is harmless after passing a node | `barriers` | suppressed when every path passes it |
| the finding is not a violation of this rule, for example the event never supplies the field | `exclusions` | dropped, not reported |
| a check reduces the risk but does not remove it, such as an `if:` on the actor | `interceptors`, `kind` `guard`, no `barrier` | reported, one confidence level lower |
| the sink itself restricts the value completely | `interceptors` with a `barrier` text | reported as suppressed |
| the reviewer needs a fact, such as how the value is quoted | `interceptors`, any other `kind` | reported with an annotation |

An interceptor judges the one path that is reported. If the protection must hold on every path, use a barrier.

`exclusions` and `interceptors` are Cypher strings with fixed parameters: `$source`, `$sink` and `$path` (the ids of the
path's nodes, in order). A guard found by `stepCondition` above appears like this:

```text
HIGH injection/issue-text-in-script .github/workflows/triage.yml:7:20 [medium confidence, confirmed]
  Issue or comment text becomes part of a shell script
  at Expression, from ContextProperty "github.event.issue.title" (2 hop(s), definite)
  in .github/workflows/triage.yml / triage / step at line 6 on issues
  ? guard: github.actor == 'example-maintainer'
```

## Evidence paths

Every flow finding carries the path Espyal found, in `evidence.path`. In `pos-composite`, a comment body passes through a
local composite action:

```text
ContextProperty github.event.comment.body
  IndexAccess   .github/workflows/reply.yml:9      REFERS_TO
  Expression    .github/workflows/reply.yml:9      CONTAINS
  Argument text .github/workflows/reply.yml:9      HAS_EXPRESSION
  Input text    .github/actions/say/action.yml:3   BINDS_INPUT, call: enter, site: the calling step
  IndexAccess   .github/actions/say/action.yml:9   REFERS_TO
  Expression    .github/actions/say/action.yml:9   CONTAINS
```

- `nodes[].context` is the call string: the steps, jobs, commands or calls entered so far.
- `edges[]` has each hop's `kind`, `via` (the relationship that justifies it) and `certainty`, plus `call` and `site` where
  the path crosses an invocation.
- `context` on the finding names the workflow, job and step where the sink runs. Here it is the calling step in
  `reply.yml`, although the finding is located in the action.
- `landing` says how the value ends at the sink.

One finding is reported per source and sink, with the strongest and then shortest path. Other routes are not listed.
Field reference: [`EsqEvidence`](execution-api.md#esqevidence).

## Confidence and uncertainty

A rule sets `severity`: how bad a violation is. Espyal derives `confidence` and `status` from the evidence, and a rule
cannot override them. Each reason is listed in the finding's `uncertainty`
([full table](architecture.md#confidence-and-status)):

| Uncertainty | Typical cause | Confidence at most |
| --- | --- | --- |
| `possible` | an `\|\|` in an expression, a matrix value, a variable set in one branch | low |
| `truncated` | the search hit a bound | low |
| `major-line`, `unknown-caller`, `any-caller`, `assumed-checkout` | a mutable action tag, or a definition whose caller is not known | medium |
| `guard` | one of your interceptor rows | one level lower |
| `conditional`, `summary` | an `if:` on the path, an action summary | unchanged |

`accept` sets the weakest certainty that is still reported. Its default, `possible`, reports everything with its
confidence. Set `accept: "definite"` for a rule that should stay silent when the path is uncertain.

## Unknowns

The analysis ends at an external action without a summary, or at a script that is not in the repository. List the end
kinds that matter in `unknowns`, and Espyal reports them separately from findings:

```text
unknown injection/expression-in-run: ShellCommand "./scripts/reply.sh" .github/workflows/comment.yml:8:14: unresolved-script: argument or environment of ./scripts/reply.sh: no file scripts/reply.sh in the repository
```

An unknown is a place to look, not a vulnerability. All end kinds: [flow boundaries](../semantics/flow-boundaries.md).
