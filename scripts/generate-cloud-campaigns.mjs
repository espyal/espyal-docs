import { readFile } from "node:fs/promises";

const entries = JSON.parse(await readFile(new URL("../src/cloud-placements.json", import.meta.url), "utf8"));
const values = Object.entries(entries).map(([placement, [path, name]]) => {
    const key = `oss-${placement}`;
    if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(key) || !/^\/[a-z0-9/-]+$/.test(path)) {
        throw new Error(`Invalid OSS campaign: ${placement}`);
    }
    return `    ${JSON.stringify({ key, name, channel: "documentation", path })},`;
});
console.log(`// Generated from espyal-docs/src/cloud-placements.json by scripts/generate-cloud-campaigns.mjs.
export const OSS_CAMPAIGNS = [
${values.join("\n")}
] as const;`);
