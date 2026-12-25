import useDocusaurusContext from "@docusaurus/useDocusaurusContext";
import Link from "@docusaurus/Link";

export const engineRepo = "https://github.com/espyal/espyal";
const packRepo = "https://github.com/espyal/espyal-queries";

export function usePublicSource() {
    return useDocusaurusContext().siteConfig.customFields?.ossPublic === true;
}

export function GithubLink({ className }: { className?: string }) {
    const published = usePublicSource();
    return <Link className={className} to={published ? engineRepo : "/contributing"}>
        {published ? "View on GitHub" : "Project & release"}
    </Link>;
}

export function RuleSource({ id }: { id: string }) {
    const published = usePublicSource();
    return published ? <p><a href={`${packRepo}/blob/v0.4.0/rules/${id}.esq`}>View query source for {id}</a></p> : null;
}

export default function ReleaseLinks() {
    const published = usePublicSource();
    if (!published) return <p>Public repository and release links appear here once the source release is available.</p>;
    return <ul>
        <li><a href={engineRepo}>Engine on GitHub</a> · <a href={`${engineRepo}/tree/v0.2.0`}>v0.2.0 source</a> · <a href={`${engineRepo}/blob/v0.2.0/LICENSE`}>MIT license</a></li>
        <li><a href={packRepo}>Query pack on GitHub</a> · <a href={`${packRepo}/tree/v0.4.0`}>v0.4.0 source</a> · <a href={`${packRepo}/blob/v0.4.0/LICENSE`}>MIT license</a> · <a href={`${packRepo}/blob/v0.4.0/CHANGELOG.md`}>Changelog</a></li>
    </ul>;
}
