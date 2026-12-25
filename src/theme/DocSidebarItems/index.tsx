import type { ComponentProps } from "react";
import Original from "@theme-original/DocSidebarItems";
import CloudCard from "../../components/CloudLink";

export default function DocSidebarItems(props: ComponentProps<typeof Original>) {
    return <>
        <Original {...props} />
        {props.level === 1 && <li className="menu__list-item"><CloudCard placement="sidebar" title="Prefer managed scanning?">
            <p>Connect GitHub for managed scans, pull request checks, and a findings dashboard.</p>
        </CloudCard></li>}
    </>;
}
