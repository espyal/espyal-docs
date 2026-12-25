import type { ReactNode } from "react";
import { cloudHref, type CloudPlacement } from "../cloud";

export function CloudLink({ placement, children, className }: { placement: CloudPlacement; children: ReactNode; className?: string }) {
    return <a className={className} href={cloudHref(placement)} referrerPolicy="strict-origin-when-cross-origin">{children}</a>;
}

export default function CloudCard({ placement, title, children, label = "Try Espyal Cloud" }: {
    placement: CloudPlacement;
    title: string;
    children: ReactNode;
    label?: string;
}) {
    return <aside className="cloud-card" aria-label="Espyal Cloud">
        <p className="cloud-card__title">{title}</p>
        <div>{children}</div>
        <CloudLink placement={placement}>{label} →</CloudLink>
    </aside>;
}
