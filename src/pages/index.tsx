import Link from "@docusaurus/Link";
import CodeBlock from "@theme/CodeBlock";
import Layout from "@theme/Layout";
import Head from "@docusaurus/Head";
import { CloudLink } from "../components/CloudLink";
import { GithubLink } from "../components/ReleaseLinks";
import styles from "./index.module.css";

const workflow = `on:
  workflow_call:
    inputs:
      version: { type: string }
jobs:
  release:
    runs-on: ubuntu-latest
    env:
      RELEASE: \${{ format('v{0}', inputs.version) }}
    steps:
      - run: git tag "$RELEASE"`;

// Edges as documented in semantics/expression-transfer and semantics/environment-flow.
const trace: [node: string, edge?: string][] = [
    ["Input(version)", "value via REFERS_TO"],
    ["IndexAccess(inputs.version)", "transform via SON, format arg 1"],
    ["FunctionCall(format)", "value via CONTAINS"],
    ["Expression", "value via HAS_EXPRESSION"],
    ["EnvVar(RELEASE)", "value via SCOPES, channel: environment"],
    ["EnvironmentEntry(RELEASE)", "via INHERITS"],
    ["$RELEASE in git tag"],
];

const description = "Espyal is an open-source static analysis engine that follows data and execution across GitHub Actions. Scan locally or use managed scanning in Espyal Cloud.";

export default function Home() {
    return (
        <Layout title="Static analysis for GitHub Actions security" description={description}>
            <Head>
                <script type="application/ld+json">{JSON.stringify({
                    "@context": "https://schema.org",
                    "@type": "SoftwareApplication",
                    name: "Espyal",
                    url: "https://espyal.com/",
                    description,
                    applicationCategory: "DeveloperApplication",
                })}</script>
            </Head>
            <main>
                <section className={styles.hero}>
                    <div className={styles.intro}>
                        <p className={styles.scope}>Open-source static analysis for GitHub Actions</p>
                        <h1 className={styles.title}>Security analysis that follows your CI/CD workflows</h1>
                        <p className={styles.lede}>
                            Espyal finds risks that span files and steps. Its graph follows data and execution through
                            workflows, reusable workflows, actions, Bash, and JavaScript, connecting a finding to the
                            source and operation that make it possible.
                        </p>
                        <div className={styles.actions}>
                            <Link className="button button--primary" to="/getting-started/installation">Get started with OSS</Link>
                            <CloudLink className="button button--outline button--primary" placement="home-hero">Try Espyal Cloud</CloudLink>
                            <GithubLink className="button button--secondary" />
                        </div>
                    </div>
                    <figure className={styles.finding}>
                        <div className={styles.findingHead}>
                            <span>High severity</span><code>secrets/secret-in-log</code>
                        </div>
                        <ol className={styles.trace} aria-label="Selected nodes along the reported evidence path">
                            <li><code className={styles.node}>Secret DEPLOY_TOKEN</code><span className={styles.edge}>.github/workflows/w.yml · workflow expression</span></li>
                            <li><code className={styles.node}>EnvironmentEntry TOKEN</code><span className={styles.edge}>Local JavaScript action · environment binding</span></li>
                            <li><code className={styles.node}>CallExpression</code><span className={styles.edge}>.github/actions/a/index.js:1:1 · log call</span></li>
                        </ol>
                        <figcaption className={styles.findingCaption}>An Espyal 0.2.0 finding with eight evidence hops. <Link to="/guides/secret-log-example">Reproduce the example and fix it</Link>.</figcaption>
                    </figure>
                </section>

                <section className={styles.sections}>
                    <h2>Trace a value from YAML to Bash</h2>
                    <p className={styles.sectionLead}>The graph also describes ordinary, safe data flow. In this reusable workflow a declared input becomes a shell environment value through a GitHub Actions expression.</p>
                    <figure className={styles.example}>
                        <CodeBlock language="yaml">{workflow}</CodeBlock>
                        <ol className={styles.trace} aria-label="Data flow from the input to the shell command">
                            {trace.map(([node, edge]) => (
                                <li key={node}>
                                    <code className={styles.node}>{node}</code>
                                    {edge && <span className={styles.edge}>FLOWS_TO {edge}</span>}
                                </li>
                            ))}
                        </ol>
                        <p className={styles.legend}>
                            <span>Modeled input</span>
                            <span>Modeled output</span>
                        </p>
                        <figcaption className={styles.caption}>
                            The <code>FLOWS_TO</code> path Espyal records for <code>inputs.version</code>, from the
                            declared input to the shell variable that reads it.{" "}
                            <Link to="/semantics/expression-transfer#example">How each edge is derived</Link>
                        </figcaption>
                    </figure>
                </section>

                <section className={styles.sections}>
                    <h2>Scan workflows, inspect evidence, and write rules</h2>
                    <ul className={styles.grid}>
                        <li><Link className={styles.sectionLink} to="/security-rules">Find security risks</Link><p>Review rules for script injection, untrusted checkout, credentials in logs, and permission scope.</p></li>
                        <li><Link className={styles.sectionLink} to="/guides/graph">Inspect the graph</Link><p>Trace values across calls and runner resources. Export the graph as JSON or Graphviz DOT.</p></li>
                        <li><Link className={styles.sectionLink} to="/queries/authoring">Extend the query pack</Link><p>The engine builds the graph. The separately versioned pack applies security rules to it.</p></li>
                    </ul>
                </section>

                <section className={styles.sections}>
                    <div className={styles.split}>
                        <div>
                            <h2>Run your first scan</h2>
                            <p>Build the engine from its pinned source and keep the query pack beside it. From the parent directory, scan a separate checkout with the default rule set.</p>
                            <Link to="/getting-started/installation">Installation and requirements →</Link>
                        </div>
                        <CodeBlock language="bash">{`node espyal/build/cli.js scan /path/to/repository \\
  --queries ./espyal-queries --rules default`}</CodeBlock>
                    </div>
                </section>

                <section className={styles.sections}>
                    <div className={styles.split}>
                        <div>
                            <h2>What Espyal models</h2>
                            <p>GitHub Actions expressions, reusable workflows and local actions, runner files and outputs, Bash, and JavaScript. External actions are modeled at supported versions where summaries exist, and opaque elsewhere.</p>
                            <p>Other CI platforms, unmodeled languages, and settings outside the checkout can leave gaps. <Link to="/limitations">Read known limitations</Link>.</p>
                        </div>
                        <div>
                            <h2>Independent evaluation</h2>
                            <p>Read the frozen detection evaluation, including its methodology, scanner comparisons, and independent blinded results. The measurements belong to the cited versions and corpora.</p>
                            <Link to="/evaluation/summary">Read the evaluation and reproduction procedure →</Link>
                        </div>
                    </div>
                </section>

                <section className={styles.sections}>
                    <div className={styles.split}>
                        <div>
                            <h2>Let Espyal Cloud run the scans</h2>
                            <p>Enroll GitHub repositories, get pull request checks, and investigate results in a findings dashboard. Espyal provides the analysis. Cloud runs it and manages the integrations and history.</p>
                            <div className={styles.actions}>
                                <CloudLink className="button button--primary" placement="home-cloud">Try Espyal Cloud</CloudLink>
                                <Link className="button button--outline button--primary" to="/oss-vs-cloud">Compare OSS and Cloud</Link>
                            </div>
                        </div>
                        <figure className={styles.screenshot}>
                            <img className={styles.darkShot} src="/img/findings-dark.webp" alt="Espyal Cloud findings list with severity and repository filters" width="1280" height="800" loading="lazy" decoding="async" />
                            <img className={styles.lightShot} src="/img/findings-light.webp" alt="Espyal Cloud findings list with severity and repository filters" width="1280" height="800" loading="lazy" decoding="async" />
                            <figcaption>Cloud findings for a demonstration repository.</figcaption>
                        </figure>
                    </div>
                </section>

                <section className={styles.sections}>
                    <h2>Build with Espyal</h2>
                    <p>Explore the <Link to="/project">engine architecture</Link>, add a security rule, or contribute a reproducible case.</p>
                    <Link to="/contributing">Contribute to the project →</Link>
                </section>
            </main>
        </Layout>
    );
}
