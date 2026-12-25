# Espyal project and documentation website

The documentation lives in `docs/`. The project homepage is `src/pages/index.tsx`.

```sh
npm ci
npm start
npm run build
npm run serve
```

The build checks internal links and anchors and writes the local search index to `build/search-index.json`. Search uses the production build. It runs in the browser without a search service.

## Regenerate the security rule catalog

From the engine checkout, export metadata using the versions named in the installation guide:

```sh
node build/cli.js rules list --queries ../espyal-queries --json > /tmp/espyal-rules.json
```

From this repository, run:

```sh
node scripts/generate-rules.mjs /tmp/espyal-rules.json
npm run build
```

When upgrading the pinned versions, update the catalog generator, installation instructions and source links together.

## Check the query examples

The query pages quote files from `examples/query-pack`. Check that they match and that the pack's tests pass, with a built engine checkout:

```sh
node scripts/check-examples.mjs ../espyal
```

## Enable public source links

`ESPYAL_OSS_PUBLIC=1 npm run build` includes the public GitHub CTAs and source installation commands. Enable the flag after both tagged checkouts, licenses, and the query pack changelog are publicly readable. The matching Espyal Cloud web build uses `VITE_ESPYAL_OSS_PUBLIC=1`.

## Cloud links

The placement definitions live in `src/cloud-placements.json`. `node scripts/generate-cloud-campaigns.mjs` prints the matching registry for the Espyal Cloud server. Update both together.

## Moved pages

Add a line to `static/_redirects` when you move or remove a page.
