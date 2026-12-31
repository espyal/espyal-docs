---
title: Package exports and types
description: Inventory of the package root and query module exports in Espyal 0.7.0.
---

These are the names declared by the Espyal 0.7.0 entry points. The emitted TypeScript declarations are the signature authority for host code. The grouping below separates developer-facing operations from low-level helpers that are coupled to analyzer implementation.

## Package root

| Area | Values | Types |
| --- | --- | --- |
| Graph schema and identity | `NODE`, `RELATIONS`, `SCHEMA_VERSION`, `nodeId` | `EdgeRow`, `Layer`, `NodeRow`, `Rel` |
| [Graph generation and access](graph.md) | `Graph`, `GraphDb`, `FlowGraph`, `buildGraph`, `discover`, `generate`, `repositoryFiles`, `exportGraph`, `inspect`, `stats`, `toDot` | `Source`, `Boundary`, `FlowPath`, `TraceOptions`, `TraceResult` |
| [Rules and results](../queries/execution-api.md) | `resolvePack`, `readManifest`, `loadQueryPack`, `selectRules`, `QueryPackError`, `validateRules`, `cypherProblem`, `cypherParams`, `checkCypher`, `openRepository`, `runRules`, `confidence`, `CONFIDENCE`, `formatText`, `toJson`, `toSarif` | `QueryPack`, `QueryTarget`, `RunOptions` |

The root also re-exports every symbol from `@espyal/espyal/query`.

### Low-level exports

The package exposes these symbols for analyzer construction. Use the graph and query operations above for integrations that read or analyze repositories. The mutation methods of `Graph`, parser-specific results returned alongside a generated graph, and internal node construction details are release-specific.

| Area | Values | Types |
| --- | --- | --- |
| Frontend and source helpers | `locator`, `ingestYaml`, `ingestShell`, `mask`, `placement`, `shellFile`, `SHELL_PARSER`, `YamlView` | |
| Workflow and shell passes | `githubActions`, `isActionPath`, `isWorkflowPath`, `dataflow`, `FILE_COMMANDS`, `FILTERS`, `INTERPRETERS`, `shellAnalysis` | `FlowKind`, `CommandInfo`, `CommandLimits`, `FreeRead`, `Reaching`, `ShellAnalysis`, `ShellRoot` |
| External action models | `MODELS`, `resolveAction` | `ActionModel`, `ActionResolution` |
| Command models | `COMMAND_MODELS`, `isCommandConfig` | `CommandModel`, `Effect` |
| Settings on GitHub | `fetchSettings`, `parseSettings`, `SETTINGS_VERSION` | `RepositorySettings`, `EnvironmentSettings`, `BranchProtection`, `Fact`, `GithubRequest` |

## Query module

| Area | Exports |
| --- | --- |
| Contract and vocabulary constants | `QUERY_API`, `GRAPH_SCHEMAS`, `SEVERITIES`, `CERTAINTIES`, `END_KINDS`, `ANNOTATION_PARAMS`, `CHAIN_STATES`, `INTERACTIONS` |
| Vocabulary types | `InputRole`, `Rel`, `Severity`, `Confidence`, `Certainty`, `Status`, `NodeType`, `EndKind`, `UncertaintyKind`, `ChainState`, `Interaction` |
| Rule declarations | `EsqSelector`, `EsqBarrier`, `EsqBounds`, `EsqRuleBase`, `EsqGraphRule`, `EsqFlowRule`, `EsqLink`, `EsqCapabilityRule`, `EsqConsequenceRule`, `EsqRule`, `EsqRuleMeta` |
| Evidence and results | `EsqLocation`, `EsqPathEdge`, `EsqPathNode`, `EsqEvidence`, `EsqContext`, `EsqModel`, `EsqAnnotation`, `EsqFinding`, `EsqCapability`, `EsqChainSink`, `EsqChainStep`, `EsqChain`, `EsqUnknown`, `EsqResult` |

See [query authoring](../queries/authoring.md) for fields, the [result schema](../queries/execution-api.md#result-schema) for their serialized form, and [compatibility](../queries/compatibility.md) for the version checks. Deep imports into `build/` are outside the declared package interface.
