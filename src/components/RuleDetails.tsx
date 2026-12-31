import Link from "@docusaurus/Link";
import CloudCard from "./CloudLink";
import { RuleSource } from "./ReleaseLinks";

type Metadata = {
    id: string;
    kind: "graph" | "flow" | "capability" | "consequence";
    severity: string;
    description: string;
    invariant: string;
    remediation: string;
    references: string[];
    context?: string;
    requires?: { nodeTypes?: string[]; relationships?: string[] };
    limitations?: string[];
    cwe?: string[];
    ruleset?: string[];
};

export default function RuleDetails({ rule }: { rule: Metadata }) {
    return <>
        <dl className="rule-summary">
            <div><dt>Rule ID</dt><dd><code>{rule.id}</code></dd></div>
            <div><dt>Severity</dt><dd>{rule.severity}</dd></div>
            <div><dt>Rule sets</dt><dd>{rule.ruleset?.join(", ") || "Individual selection"}</dd></div>
            {Boolean(rule.cwe?.length) && <div><dt>CWE</dt><dd>{rule.cwe?.join(", ")}</dd></div>}
        </dl>
        <p>{rule.description}</p>
        <h2 id="detection">Detection</h2>
        <p>{rule.invariant}</p>
        {rule.context && <p>{rule.context}</p>}
        {Boolean(rule.requires?.nodeTypes?.length) && <p>Graph nodes used by the rule include {rule.requires?.nodeTypes?.join(", ")}.</p>}
        {Boolean(rule.requires?.relationships?.length) && <p>Graph relationships include {rule.requires?.relationships?.join(", ")}.</p>}
        <p>{rule.kind === "flow"
            ? "In a flow finding, read from the reported source to the sink and check any changes in call context, channel, and certainty."
            : rule.kind === "capability" || rule.kind === "consequence"
            ? "This rule reports no findings. It follows findings to what they lead to: read each step of the chain, its state and its reason."
            : "In a graph finding, read the primary location and related locations against the rule's stated invariant."}{" "}
            <Link to={rule.kind === "capability" || rule.kind === "consequence" ? "/guides/attack-chains" : "/guides/results"}>How to read evidence</Link>.
        </p>
        <h2 id="remediation">Remediation</h2>
        <p>{rule.remediation}</p>
        {rule.id === "secrets/secret-in-log" && <p><Link to="/guides/secret-log-example">Walk through a finding and its fixed control.</Link></p>}
        {Boolean(rule.limitations?.length) && <>
            <h2 id="limitations">Known limitations</h2>
            <ul>{rule.limitations?.map((item) => <li key={item}>{item}</li>)}</ul>
        </>}
        <h2 id="references">References</h2>
        <ul>{rule.references.map((reference) => <li key={reference}>{/^https:\/\//.test(reference)
            ? <a href={reference}>{reference}</a>
            : reference}</li>)}</ul>
        <RuleSource id={rule.id} />
        <CloudCard placement="rule-detail" title="Review findings in Espyal Cloud">
            Choose a repository and see managed scan results in the findings dashboard.
        </CloudCard>
    </>;
}
