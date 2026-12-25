---
title: Integrate JSON and SARIF results
description: Feed Espyal results to a CI report consumer or your own application.
---

Run the scanner against the checkout you want to report on. Preserve repository-relative paths and associate the result with the scanned commit in your reporting system.

```bash
node espyal/build/cli.js scan /path/to/checkout --queries ./espyal-queries --rules default --format sarif -o findings.sarif
```

Send `findings.sarif` to your SARIF 2.1.0 consumer using its upload mechanism and required credentials. Verify the consumer can resolve the reported locations against the scanned commit. Keep credentials in the reporting environment.

For a custom consumer, use `--format json` or the [Node.js query execution API](../queries/execution-api.md). Check `errors` before using the report as a complete run. Use each finding's primary location, related locations, evidence, and optional suppression. Review `unknowns` for incomplete analysis. Use [the result schema](../queries/execution-api.md#result-schema) to interpret those fields.

The [self-managed CI guide](ci.mdx) shows how to apply a severity policy independently of the scanner exit status. [Compare with managed reporting in Espyal Cloud](../oss-vs-cloud.mdx) for GitHub checks, annotations, and finding history.
