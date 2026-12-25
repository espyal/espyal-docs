import type { ComponentProps } from "react";
import { useDoc } from "@docusaurus/plugin-content-docs/client";
import Original from "@theme-original/DocItem/Footer";
import CloudCard from "../../../components/CloudLink";

export default function DocFooter(props: ComponentProps<typeof Original>) {
    const { id } = useDoc().metadata;
    const semantic = ["architecture/overview", "architecture/data-flow", "semantics/github-actions"].includes(id);
    return <>
        {semantic && <CloudCard placement="semantics" title="See how semantic analysis appears in Cloud" label="Explore semantic analysis">
            Follow values through workflow files, actions, and scripts to see the evidence attached to a finding.
        </CloudCard>}
        {id.startsWith("evaluation/") && <CloudCard placement="evaluation" title="Evaluate Espyal on a repository you know">
            Use a managed scan to inspect findings on your own workflows. Use the methodology on this page to interpret the published evaluation.
        </CloudCard>}
        {id === "queries/authoring" && <CloudCard placement="query-dev" title="Manage rule policy in Cloud" label="See Cloud plan capabilities">
            Eligible plans support rule selection and organization policy packs for workflow constraints. Use the OSS engine to run arbitrary <code>.esq</code> packs.
        </CloudCard>}
        <Original {...props} />
    </>;
}
