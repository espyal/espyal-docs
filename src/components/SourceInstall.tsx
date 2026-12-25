import CodeBlock from "@theme/CodeBlock";
import { usePublicSource } from "./ReleaseLinks";

export default function SourceInstall() {
    const published = usePublicSource();
    return <>
        {published ? <CodeBlock language="bash">{`git clone --branch v0.2.0 https://github.com/espyal/espyal.git
git clone --branch v0.4.0 https://github.com/espyal/espyal-queries.git`}</CodeBlock> :
            <p>For the preview, obtain the engine <code>v0.2.0</code> and query pack <code>v0.4.0</code> source checkouts through your existing repository access. Put them next to each other as <code>espyal</code> and <code>espyal-queries</code>.</p>}
        <p>From the directory containing both checkouts, install the engine's lockfile dependencies and build its CLI.</p>
        <CodeBlock language="bash">{`(cd espyal && npm ci)
node espyal/build/cli.js --version
node espyal/build/cli.js rules list --queries ./espyal-queries`}</CodeBlock>
    </>;
}
