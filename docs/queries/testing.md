---
title: Test and debug queries
description: Structure positive and negative cases, run them with the Node.js API, and find out why a rule does or does not match.
---

# Test and debug queries

A rule needs evidence that it reports the problem and that it stays silent on the fixed version. Both are small
repositories that Espyal parses and never runs.

## Lay out the cases

```text
my-pack/
  package.json
  lib/workflow.esq
  rules/injection/issue-text-in-script.esq
  tests/injection/issue-text-in-script/
    pos-title/.github/workflows/triage.yml       must be reported
    neg-title/.github/workflows/triage.yml       the same workflow, fixed
    pos-composite/…                              through a local action
    pos-guarded/…                                a guard does not suppress
    neg-boolean/…                                suppressed by the barrier
    neg-push/…                                   dropped by the exclusion
  test.mjs
```

Write at least:

- a positive case for each way the value can arrive: direct, through `env:`, through a composite action;
- the fixed version of a positive case, with nothing else changed;
- a negative case for every barrier and exclusion. If you can delete the barrier and all tests still pass, the case is
  missing.

- for a capability or consequence rule, a case for each state it can return. `espyal-queries` compares strings such as
  `publish.yml:14 [confirmed, maintainer] from authorization/spoofable-actor-check`.

Keep the tests outside `rules/` and `lib/`, and keep `test.mjs` and `tests/` out of the package's `files`.

## Run them

This runner uses only the public API. Install the engine in the pack with
`npm install --save-dev @espyal/espyal`.

```js title="test.mjs"
// Runs each rule on tests/<rule id>/<case>/: a pos-* case must be reported, a neg-* case must not.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { checkCypher, loadQueryPack, openRepository, runRules, selectRules } from "@espyal/espyal";

const root = import.meta.dirname;
const pack = await loadQueryPack(root);
assert.deepEqual(pack.errors, []);

for (const { id } of pack.rules) {
    const { rules, report } = selectRules(pack.rules, id);
    const cases = readdirSync(join(root, "tests", id));
    for (const kind of ["pos-", "neg-"]) assert(cases.some((c) => c.startsWith(kind)), `${id} needs a ${kind} case`);
    for (const name of cases) {
        const target = await openRepository(join(root, "tests", id, name));
        try {
            assert.deepEqual(await checkCypher(target.db, rules), []);
            const { findings, errors } = await runRules(target, rules, { report });
            assert.deepEqual(errors, []);
            assert.equal(findings.some((f) => !f.suppression), name.startsWith("pos-"), `${id} ${name}`);
            console.log(`ok ${id} ${name}: ${findings.length} finding(s)`);
        } finally {
            await target.db.close();
        }
    }
}
```

```text
$ node test.mjs
ok injection/issue-text-in-script neg-boolean: 1 finding(s)
ok injection/issue-text-in-script neg-push: 0 finding(s)
ok injection/issue-text-in-script neg-title: 0 finding(s)
ok injection/issue-text-in-script pos-composite: 1 finding(s)
ok injection/issue-text-in-script pos-guarded: 1 finding(s)
ok injection/issue-text-in-script pos-title: 1 finding(s)
ok triggers/pull-request-target neg-label: 0 finding(s)
ok triggers/pull-request-target pos-label: 1 finding(s)
```

`neg-boolean` has a finding that the barrier suppressed. A suppressed finding does not count as reported, so the runner
checks `suppression`. In your own cases, also assert the location when the rule could match more than one place.

`espyal-queries` uses the same convention, with exact expected locations: [test layout](packages.md#test-layout).

## Debug a rule

Work from the outside in.

1. **Does the pack load?** `espyal rules list --queries ./my-pack` prints every problem in the pack and exits with code 2.
2. **Is it the rule you expect?** `espyal rules explain <id> --queries ./my-pack` prints the rule as Espyal sees it, with
   the final Cypher of every selector. A misspelt optional field is not an error; look for it here.
3. **Did it fail while running?** Check `errors` in the JSON output, or exit code 3.
4. **Does each selector match?** Run its Cypher on a database, as shown below.
5. **Where does the value stop?** Trace from the source.

### Find the nodes a rule needs

Generate a database from one case:

```bash
espyal graph generate tests/injection/issue-text-in-script/pos-title -o case.db --force
```

Run a selector against it. Rows are plain objects:

```js title="select.mjs"
import { GraphDb } from "@espyal/espyal";

const db = await GraphDb.open("case.db");
try {
    console.table(await db.query("MATCH (n:Node {type: 'ContextProperty'}) RETURN n.id AS id, n.name AS name"));
} finally {
    await db.close();
}
```

Then trace that id forward. Each path ends with the reason the value stopped, and lists every node type on the way:

```bash
espyal graph flow case.db --from ContextProperty_b9338d8fe5a2d634
```

Use `--to <id>` to trace backward from a sink, and `espyal graph inspect case.db <id>` to see a node with its
relationships and source text.

### Common causes

| Symptom | Likely cause |
| --- | --- |
| no finding, and the trace never reaches the sink | the value stops at a [boundary](../semantics/flow-boundaries.md); the trace names it |
| no finding, although the trace reaches the sink | an exclusion dropped it, or `accept` is stricter than the path. Remove them one at a time |
| no finding, and a selector returns nothing | a wrong `name` or `type`, or a `props` test with a space: `props` is compact JSON (`"kind":"value"`) |
| a finding is suppressed | read its `suppression.reason`; it names the barrier |
| low confidence | read the finding's `uncertainty` |
| `Cannot match a built-in function …` | `CONTAINS` with `+`: use `concat()` ([pitfalls](authoring.md#pitfalls)) |
| the rule is missing from a scan | `--rules` selects by id or rule set; `espyal rules list` shows each rule's sets |
