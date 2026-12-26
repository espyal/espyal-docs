// Checks the example pack the query docs quote. Usage: node scripts/check-examples.mjs <built espyal checkout>
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = join(import.meta.dirname, "..");
const pack = join(root, "examples/query-pack");
if (!process.argv[2]) throw new Error("usage: node scripts/check-examples.mjs <built espyal checkout>");

let quoted = 0;
for (const page of readdirSync(join(root, "docs/queries"))) {
    const text = readFileSync(join(root, "docs/queries", page), "utf8");
    for (const [, file, code] of text.matchAll(/```\w+ title="([^"]+)"\n([\s\S]*?)\n```/g)) {
        if (!existsSync(join(pack, file))) continue;
        if (readFileSync(join(pack, file), "utf8").trimEnd() !== code) throw new Error(`${page}: ${file} differs from examples/query-pack`);
        quoted++;
    }
}
if (!quoted) throw new Error("no quoted example found");

const dir = mkdtempSync(join(tmpdir(), "espyal-examples-"));
try {
    cpSync(pack, dir, { recursive: true });
    mkdirSync(join(dir, "node_modules/@espyal"), { recursive: true });
    symlinkSync(resolve(process.argv[2]), join(dir, "node_modules/@espyal/espyal"));
    execFileSync(process.execPath, ["test.mjs"], { cwd: dir, stdio: "inherit" });
} finally {
    rmSync(dir, { recursive: true });
}
console.log(`ok ${quoted} quoted file(s) match`);
