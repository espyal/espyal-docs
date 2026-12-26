import Link from "@docusaurus/Link";

const engineRepo = "https://github.com/espyal/espyal";
const packRepo = "https://github.com/espyal/espyal-queries";

export function GithubLink({ className }: { className?: string }) {
    return <Link className={className} to={engineRepo}>View on GitHub</Link>;
}

export function RuleSource({ id }: { id: string }) {
    return <p><a href={`${packRepo}/blob/main/rules/${id}.esq`}>View query source for {id}</a></p>;
}

export default function ReleaseLinks() {
    return <ul>
        <li><a href="https://www.npmjs.com/package/@espyal/espyal">@espyal/espyal on npm</a> · <a href={engineRepo}>Engine on GitHub</a> · <a href={`${engineRepo}/tree/v0.3.0`}>v0.3.0 source</a> · <a href={`${engineRepo}/blob/v0.3.0/LICENSE`}>MIT license</a></li>
        <li><a href={packRepo}>Query pack on GitHub</a> · <a href={`${packRepo}/tree/main`}>main branch</a> · <a href={`${packRepo}/blob/main/LICENSE`}>MIT license</a> · <a href={`${packRepo}/blob/main/CHANGELOG.md`}>Changelog</a></li>
    </ul>;
}
