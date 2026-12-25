import placements from "./cloud-placements.json";

export type CloudPlacement = keyof typeof placements;

export function cloudHref(placement: CloudPlacement) {
    const [path] = placements[placement];
    return `https://app.espyal.com${path}?utm_source=documentation&utm_medium=link&utm_campaign=oss-${placement}`;
}
