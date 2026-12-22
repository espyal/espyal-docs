import type { Config } from "@docusaurus/types";
import type * as Preset from "@docusaurus/preset-classic";

// Code sits on the kit's terminal surface in both themes, so there is one theme. Colors are tokens from custom.css.
const terminal = {
    plain: { color: "var(--terminal-ink)", backgroundColor: "var(--terminal-surface)" },
    styles: [
        { types: ["comment", "prolog"], style: { color: "var(--terminal-comment)" } },
        { types: ["keyword", "atrule", "property", "function", "builtin", "tag", "class-name"], style: { color: "var(--terminal-keyword)" } },
        { types: ["string", "char", "attr-value", "regex"], style: { color: "var(--terminal-string)" } },
        { types: ["punctuation", "operator"], style: { color: "var(--terminal-muted)" } },
    ],
};

const config: Config = {
    title: "Espyal",
    tagline: "Graph-based static analysis for CI/CD configuration",
    favicon: "img/favicon.png",

    url: "https://espyal.com",
    baseUrl: "/",
    // Emits overview.html rather than overview/index.html, which the Workers asset server serves at /overview.
    trailingSlash: false,

    onBrokenLinks: "throw",
    onBrokenAnchors: "throw",
    markdown: {
        // .md is plain CommonMark, so `{` and `<path>` in prose don't need escaping.
        format: "detect",
        hooks: { onBrokenMarkdownLinks: "throw" },
    },

    presets: [
        [
            "@docusaurus/preset-classic",
            {
                docs: { routeBasePath: "/", sidebarPath: "./sidebars.ts" },
                blog: false,
                theme: { customCss: "./src/css/custom.css" },
            } satisfies Preset.Options,
        ],
    ],

    themeConfig: {
        image: "img/social.png",
        navbar: {
            title: "Espyal",
            logo: { alt: "Espyal logo", src: "img/logo.png" },
            items: [
                { type: "docSidebar", sidebarId: "docs", position: "left", label: "Docs" },
                { to: "/reference/cli", label: "CLI", position: "left" },
                { to: "/roadmap", label: "Roadmap", position: "left" },
            ],
        },
        footer: {
            style: "dark",
            links: [
                {
                    title: "Start here",
                    items: [
                        { label: "Introduction", to: "/intro" },
                        { label: "Architecture overview", to: "/architecture/overview" },
                        { label: "Known limitations", to: "/limitations" },
                    ],
                },
                {
                    title: "Reference",
                    items: [
                        { label: "Graph schema", to: "/reference/graph-schema" },
                        { label: "Node types", to: "/reference/node-types" },
                        { label: "Relationships", to: "/reference/relationships" },
                    ],
                },
            ],
            copyright: `© ${new Date().getFullYear()} Shriyans Sudhi`,
        },
        colorMode: { defaultMode: "dark", respectPrefersColorScheme: true },
        prism: { theme: terminal, darkTheme: terminal, additionalLanguages: ["bash", "csharp", "cypher"] },
    } satisfies Preset.ThemeConfig,
};

export default config;
