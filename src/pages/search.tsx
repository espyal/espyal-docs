import { useState, type FormEvent } from "react";
import useBaseUrl from "@docusaurus/useBaseUrl";
import Link from "@docusaurus/Link";
import Layout from "@theme/Layout";

type Page = { path: string; title: string; description: string; text: string };
let index: Promise<Page[]> | undefined;

export default function Search() {
    const indexUrl = useBaseUrl("/search-index.json");
    const [query, setQuery] = useState("");
    const [results, setResults] = useState<Page[]>([]);
    const [status, setStatus] = useState("");
    const [busy, setBusy] = useState(false);

    async function search(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
        if (!words.length) {
            setResults([]);
            setStatus("Enter a search term.");
            return;
        }
        setBusy(true);
        setStatus("Searching…");
        try {
            index ??= fetch(indexUrl).then(async (response) => {
                if (!response.ok) throw new Error("Missing search index");
                return await response.json() as Page[];
            }).catch((error) => { index = undefined; throw error; });
            const matching = (await index).flatMap((page) => {
                const heading = `${page.title} ${page.path}`.toLowerCase();
                const summary = page.description.toLowerCase();
                const body = page.text.toLowerCase();
                const rank = words.map((word) => heading.includes(word) ? 5 : summary.includes(word) ? 3 : body.includes(word) ? 1 : 0);
                return rank.includes(0) ? [] : [{ page, score: rank.reduce((total, item) => total + item, 0) }];
            }).sort((a, b) => b.score - a.score || a.page.title.localeCompare(b.page.title));
            setResults(matching.slice(0, 30).map(({ page }) => page));
            setStatus(matching.length > 30 ? `Showing 30 of ${matching.length} results.` : `${matching.length} ${matching.length === 1 ? "result" : "results"}.`);
        } catch {
            setResults([]);
            setStatus("Search is temporarily unavailable.");
        } finally {
            setBusy(false);
        }
    }

    return <Layout title="Search documentation" description="Search Espyal documentation and security rules." noIndex>
        <main className="container margin-vert--lg">
            <h1>Search documentation</h1>
            <form className="docs-search" role="search" onSubmit={search}>
                <label htmlFor="docs-query">Search terms</label>
                <div>
                    <input type="search" id="docs-query" value={query} onChange={(event) => setQuery(event.target.value)} />
                    <button className="button button--primary" disabled={busy}>Search</button>
                </div>
            </form>
            <p role="status">{status}</p>
            <ol>
                {results.map(({ path, title, description }) => <li key={path} className="margin-bottom--md">
                    <Link to={path}>{title}</Link>
                    <p>{description}</p>
                </li>)}
            </ol>
        </main>
    </Layout>;
}
