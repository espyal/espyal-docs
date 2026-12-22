import Link from "@docusaurus/Link";
import CodeBlock from "@theme/CodeBlock";
import Layout from "@theme/Layout";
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

const sections = [
    { to: "/architecture/overview", title: "Architecture", body: "Pipeline, layers, the graph database and context-sensitive traversal." },
    { to: "/frontends/yaml", title: "Frontends", body: "How YAML, expressions, Bash and JavaScript are parsed and mapped back to source." },
    { to: "/semantics/github-actions", title: "Semantics", body: "Contexts, resolution, data flow, the runner, and the models for external actions." },
    { to: "/reference/graph-schema", title: "Reference", body: "Every node type and relationship, the CLI, and the sources each model cites." },
    { to: "/limitations", title: "Limitations", body: "What Espyal does not model yet, and where it approximates." },
    { to: "/reports/phase-7-implementation-report", title: "Reports", body: "Results and corpus measurements for each implementation phase." },
];

export default function Home() {
    return (
        <Layout description="Espyal builds a queryable graph of GitHub Actions workflows, the scripts they run and the actions they call.">
            <main>
                <section className={styles.hero}>
                    <div className={styles.intro}>
                        <h1 className={styles.title}>Follow a value through your workflows</h1>
                        <p className={styles.lede}>
                            Espyal turns GitHub Actions workflows, the shell and JavaScript they run, and the actions
                            they call into one graph you can query. Every flow edge records how the value moved.
                        </p>
                        <div className={styles.actions}>
                            <Link className="button button--primary button--lg" to="/intro">Read the docs</Link>
                            <Link className="button button--outline button--lg" to="/architecture/overview">
                                Architecture overview
                            </Link>
                        </div>
                    </div>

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

                <section className={styles.sections} aria-labelledby="sections-heading">
                    <h2 id="sections-heading" className={styles.sectionsHeading}>Find your way around</h2>
                    <ul className={styles.grid}>
                        {sections.map((s) => (
                            <li key={s.to}>
                                <Link to={s.to} className={styles.sectionLink}>{s.title}</Link>
                                <p>{s.body}</p>
                            </li>
                        ))}
                    </ul>
                </section>
            </main>
        </Layout>
    );
}
