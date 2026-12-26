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
