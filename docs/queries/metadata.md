---
sidebar_position: 5
---

# Rule metadata

Every rule carries metadata that findings, SARIF and `espyal rules` show. The fields are those of `EsqRuleBase`; the checks are in `validateRules`.
A pack with any metadata error is refused (exit 2).

## Fields

| Field | Type | Required | Check | Meaning |
| --- | --- | --- | --- | --- |
| `id` | string | yes | `^[A-Za-z0-9][\w.\-/]*$`, unique in the pack | stable identifier ([Ids](#ids)) |
| `kind` | `graph \| flow \| capability \| consequence` | yes | one of the four | rule kind ([Rule fields](authoring.md#rule-fields)) |
| `name` | string | yes | non-empty | short human title |
| `message` | string | yes | non-empty | the one-line message of every finding |
| `description` | string | yes | non-empty | what the rule detects and why it matters |
| `severity` | `info \| low \| medium \| high \| critical` | yes | one of the five | how bad a violation is if true; evidence never changes it |
| `invariant` | string | yes | non-empty | the invariant a finding violates, as one sentence; the finding's `explanation` |
| `remediation` | string | yes | non-empty | how to fix a finding |
| `references` | string[] | yes | at least one non-empty string | published guidance the rule rests on ([References](#references)) |
| `context` | string | no | a string | where the rule applies (triggers, platforms, file kinds), in words |
| `requires` | `{nodeTypes?, relationships?}` | no | lists of strings; each relationship must exist in the graph schema | graph vocabulary the rule relies on |
| `limitations` | string[] | no | non-empty strings | known blind spots and over-approximations |
| `cwe` | string[] | no | non-empty strings | CWE ids, written `CWE-78` |
| `taxonomy` | string[] | no | non-empty strings | categories of the evaluation taxonomy ([Taxonomy](#taxonomy-codes)) |
| `tags` | string[] | no | non-empty strings | free-form tags (SARIF `properties.tags`) |
| `ruleset` | string[] | no | non-empty strings | named rule sets the rule belongs to ([Rule sets](#rule-sets)) |
| `red` | boolean | no | true or false | eligible for Espyal Red: a violation can lead to a compromise that reaches others. Independent of `severity` and `ruleset`; missing means false |
| `target` | string | consequence rules | `^[A-Za-z0-9][\w.\-/]*$` | what is reached ([chains](authoring.md#capability-and-consequence-rules)) |
| `after` | string[] | no | non-empty; known ids; acyclic | rules that run first; for a capability or consequence rule, those of all its links ([chaining](architecture.md#chaining-with-after)) |

`interceptors`, `exclusions`, `bounds` and the selector fields are queries, not metadata: they are left out of results
(`EsqRuleMeta`) and shown only by `espyal rules explain`. Fields the validator does not
know are not rejected and are not carried into results.

## Where metadata appears

| Field | JSON result | SARIF (`tool.extensions[0].rules[]`) | CLI |
| --- | --- | --- | --- |
| `id` | `rules[].id`, `findings[].ruleId` | `id`; results' `ruleId` | `rules list`, text findings |
| `name` | `rules[].name` | `name`, `shortDescription.text` | `rules list` |
| `message` | `findings[].message` | result `message.text` (with the source and suppression appended) | text findings |
| `description` | `rules[].description` | `fullDescription.text` | `rules explain` |
| `severity` | `rules[].severity`, `findings[].severity` | `defaultConfiguration.level`, result `level`, `properties.severity` | `rules list`, text findings |
| `invariant` | `rules[].invariant`, `findings[].explanation` | `properties.invariant`, result `properties.explanation` | `rules explain` |
| `remediation` | `rules[].remediation`, `findings[].remediation` | `help.text` | `rules explain` |
| `references` | `rules[].references` | `properties.references`; the first `http(s)` URL is `helpUri` | `rules explain` |
| `cwe` | `rules[].cwe` | `properties.cwe`, and `properties.tags` as `external/cwe/cwe-78` | `rules explain` |
| `tags` | `rules[].tags` | `properties.tags` | `rules explain` |
| `taxonomy`, `ruleset`, `limitations` | `rules[]` | `properties` | `rules list` (`ruleset`), `rules explain` |
| `red` | `rules[]` | `properties.red`, when true | `rules list`, `rules explain` |
| `context`, `requires`, `after` | `rules[]` | – | `rules explain` |

`rules[]` lists the reported rules in id order, keys in a fixed order (`ruleMeta`).
The SARIF mapping is `sarifRule`.

Severity to SARIF level:

| Severity | SARIF `level` |
| --- | --- |
| `info`, `low` | `note` |
| `medium` | `warning` |
| `high`, `critical` | `error` |

No numeric score is produced: no `rank`, no `security-severity`. Confidence and status are per finding and engine-derived, never rule metadata
([Confidence and status](architecture.md#confidence-and-status)).

## Ids

- **Form.** `<category>/<slug>`, matching the file `rules/<category>/<slug>.esq`. The
  engine enforces only the character set (letters, digits, `.`, `_`, `-`, `/`, starting with a letter or digit) and
  uniqueness; the file-name match is the pack's convention, used by its test layout (`tests/<rule-id>/`).
- **Stability.** An id is never reused for a different rule, and never renamed once released
  (`espyal-queries/README.md`, Contributing). Finding ids (`id`, SARIF `partialFingerprints["espyal/v1"]`) are derived
  from the rule id, so a rename changes every finding's fingerprint.
- **Example.** `injection/expression-in-run` in `rules/injection/expression-in-run.esq`.

## Rule sets

A rule set is a name in rules' `ruleset` lists; there is no other declaration. `--rules` takes comma-separated rule set
names and rule ids, and selects every rule whose id or `ruleset` matches (`selectRules`). A name that matches nothing is an error (exit 1):

```text
[!] --rules: no rule or rule set named nope
```

**Without `--rules`, every rule of the pack runs**, whatever its sets. Rules named in a selected rule's `after` run too,
and are reported only if selected themselves.

The engine attaches no meaning to set names. The pack's rules name `default` and `strict`:

| Set | Contents |
| --- | --- |
| `default` | the rules of the default, evaluated configuration |
| `strict` | the `default` rules plus rules that are run only in the strict configuration |
| `metadata` | rules that depend on data from outside the repository (such as an advisory snapshot); never in `default` |

`espyal rules list` prints the sets the pack's rules name, and each rule's sets (trimmed):

```text
$ espyal rules list --queries espyal-queries
espyal-queries@0.7.0 (/…/espyal-queries): query API 1, graph schema [9]
rule sets: default, metadata, strict
48 rule(s):
  artifacts/untrusted-artifact-download  graph low [strict]  Privileged workflow downloads artifacts of another, possibly untrusted run
  artifacts/untrusted-artifact-to-code  flow high [default, strict] red  Artifact from an untrusted run used as code in a privileged workflow
  authorization/mutable-ref-after-approval  flow high [default, strict] red  Approved run checks out a mutable PR ref
  …
  injection/expression-in-run  flow high [default, strict] red  Untrusted input expanded into run: script text
  …
  untrusted-checkout/workflow-run  flow critical [default, strict] red  Triggering run's code checked out and executed in a workflow_run workflow
```

## Taxonomy codes

`taxonomy` names the CI/CD vulnerability categories a rule covers. The engine checks only that it is a list of
strings.

| Code | Category |
| --- | --- |
| `T-INJ-01` | Expression injection into shell `run:` steps |
| `T-INJ-02` | Injection inside action implementations and code-evaluating inputs |
| `T-INJ-03` | Environment-file injection (`GITHUB_ENV` / `GITHUB_PATH`) |
| `T-INJ-04` | Tainted step/job outputs (`GITHUB_OUTPUT`, `set-output`) propagated to sinks |
| `T-INJ-05` | Argument / option injection |
| `T-INJ-06` | Workflow-command injection / insecure runner commands |
| `T-INJ-07` | Prompt injection into AI agents running in workflows |
| `T-PPE-01` | Untrusted code checkout and execution in `pull_request_target` |
| `T-PPE-02` | Untrusted code execution in `workflow_run` follow-up workflows |
| `T-PPE-03` | Comment/label-triggered execution of PR code (ChatOps) |
| `T-ART-01` | Artifact poisoning across workflows |
| `T-CACHE-01` | Cache poisoning across trust boundaries |
| `T-PERM-01` | Excessive `GITHUB_TOKEN` permissions |
| `T-CRED-01` | Credential persistence and leakage through workspace/artifacts |
| `T-SEC-01` | Secrets disclosed via logs, caches or outputs |
| `T-SEC-02` | Over-broad secret exposure to steps, jobs and called workflows |
| `T-DEP-01` | Unpinned third-party action or reusable workflow |
| `T-DEP-02` | Transitive / runtime-fetched mutable dependencies |
| `T-DEP-03` | Impostor commits and hijackable action namespaces |
| `T-DEP-04` | Known-vulnerable or known-compromised action versions |
| `T-RUN-01` | Self-hosted runners reachable by untrusted contributors |
| `T-AUTH-01` | Missing or bypassable authorization checks in privileged workflows |
| `T-AUTH-02` | TOCTOU between approval/label and checkout of a mutable ref |
| `T-TRIG-01` | Privileged trigger used where an unprivileged one suffices |
| `T-OIDC-01` | OIDC federation misconfiguration |
| `T-REPO-01` | Repository/organization CI settings and governance weaknesses |
| `T-ACC-01`, `T-PLAT-01` | Account and platform compromise (outside static scope) |

## References

`references` must list at least one source: the published guidance the rule is based on (URLs or citations). The
first entry that starts with `http://` or `https://` becomes the SARIF rule's `helpUri`. The pack's rules cite primary
guidance, for example `injection/expression-in-run`:

- GitHub Docs, "Security hardening for GitHub Actions", understanding the risk of script injections;
- GitHub Security Lab, "Keeping your GitHub Actions and workflows secure Part 2: Untrusted input";
- the CWE entry (`https://cwe.mitre.org/data/definitions/78.html`).

The same rule applies to barriers: a barrier's `reason` says why a value passing it cannot violate the invariant in
that sink context, with its citation. A transformation is not a barrier unless its effect in that context is
established (`espyal-queries/README.md`, Contributing).
