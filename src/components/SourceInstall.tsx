import CodeBlock from "@theme/CodeBlock";

export default function SourceInstall() {
    return <>
        <CodeBlock language="bash">{`git clone --branch v0.2.0 https://github.com/espyal/espyal.git
git clone --branch v0.4.0 https://github.com/espyal/espyal-queries.git`}</CodeBlock>
        <p>From the directory containing both checkouts, install the engine's lockfile dependencies and build its CLI.</p>
        <CodeBlock language="bash">{`(cd espyal && npm ci)
node espyal/build/cli.js --version
node espyal/build/cli.js rules list --queries ./espyal-queries`}</CodeBlock>
    </>;
}
