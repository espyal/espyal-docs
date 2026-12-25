import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { load } from "cheerio";
import type { Plugin } from "@docusaurus/types";

export default function searchIndex(): Plugin {
    return {
        name: "espyal-search-index",
        async postBuild({ outDir, routesPaths }) {
            const index = await Promise.all(routesPaths
                .filter((route) => route !== "/404.html" && route !== "/search")
                .map(async (route) => {
                    const path = route === "/" ? "index" : route.slice(1).replace(/\/$/, "");
                    const $ = load(await readFile(join(outDir, `${path}.html`), "utf8"));
                    const main = $("main").first();
                    main.find("aside, nav, script, style, button, .hash-link, [aria-hidden=true]").remove();
                    return {
                        path: route,
                        title: main.find("h1").first().text(),
                        description: $('meta[name="description"]').attr("content") ?? "",
                        text: main.find("h2, h3, p, pre, li, td").map((_, el) => $(el).text()).get().join(" ").replace(/\s+/g, " "),
                    };
                }));
            await writeFile(join(outDir, "search-index.json"), JSON.stringify(index.filter((page) => page.title)));
        },
    };
}
