---
title: Trace a secret to a log
description: Reproduce a cross-file Espyal finding and verify a fix that keeps a credential out of the log.
---

This local demo uses a secret **name** and dummy workflow source. Create the files in a scratch directory outside any repository with real credentials. Espyal analyzes the files without executing them.

`.github/workflows/w.yml`

```yaml
on: push
jobs:
  j:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: ./.github/actions/a
        env:
          TOKEN: ${{ secrets.DEPLOY_TOKEN }}
```

`.github/actions/a/action.yml`

```yaml
name: a
runs:
  using: node20
  main: index.js
```

`.github/actions/a/index.js`

```js
console.log(JSON.stringify({ auth: `Bearer ${process.env.TOKEN}` }));
```

Run the following command from the parent directory used in [installation](../getting-started/installation.mdx). Replace the example path with the scratch directory.

```bash
node espyal/build/cli.js scan /path/to/scratch --queries ./espyal-queries --rules secrets/secret-in-log
```

With engine 0.2.0 and pack 0.4.0, the tagged query-pack example produces this finding:

```text
HIGH secrets/secret-in-log .github/actions/a/index.js:1:1 [high confidence, confirmed]
  A secret reaches the job log or the step summary here, transformed so that log masking cannot redact it
  at CallExpression, from Secret "DEPLOY_TOKEN" (8 hop(s), definite)
  in .github/workflows/w.yml / j / step at line 7 on push
```

The path starts at the named workflow secret, passes through the caller's environment into the local action, and reaches the JavaScript log call via a template literal and serialization. Each evidence hop describes a relationship the engine modeled.

## Verify the fix

Replace the log call with a status message that contains no credential and rerun the same command.

```js
console.log("Deployment prepared");
```

The selected rule should report zero findings for this change. If the action never uses the credential, also remove the workflow's `TOKEN` environment entry. See the [rule catalog entry](/security-rules/secrets/secret-in-log) for coverage and masking limitations.
