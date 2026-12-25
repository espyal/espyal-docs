# Filesystem, artifact and cache resources

Which files programs write and read, scoped the way the runner scopes them. Only operations with a resolvable path are
tracked; contents are values (flows), not text. This is not a virtual filesystem.

## Paths

| Base | From |
| --- | --- |
| `workspace` | a static relative path, resolved against the step's `working-directory` and the command's static `cd` stack (for shell files: the start directory of each invocation chain); `$GITHUB_WORKSPACE/…` |
| `runner-temp` | `$RUNNER_TEMP/…` (unreassigned) |
| `home` | `$HOME/…`, unquoted `~/…` |
| `absolute` | `/…` (kept as text; never resolved against a real machine) |
| `unknown` | any other dynamic part, a computed `cd`, a function body (unknown directory), a path leaving its base; with `reason` |

## File state

| Rule | Basis |
| --- | --- |
| Steps of a job share the workspace and `RUNNER_TEMP`: file resources are scoped by `Job` | GitHub documentation |
| `RUNNER_TEMP` is emptied at the start and end of each job | GitHub documentation, runner implementation |
| Different jobs never share files (separate GitHub-hosted runner machines); self-hosted workspace reuse is not modelled | GitHub documentation; limitation |
| Matrix legs are separate job runs; one abstract `Job` scope for all legs, never connected to other jobs | GitHub documentation |
| A write gives a version right after the operation (`order` within the step); an unconditional `>` (also `cmd \| tee f`) replaces earlier versions; `>>` appends: the new version receives the earlier one (`FILE`, `interpolate`) and the written value; an opaque program's whole output is `content: unknown` (`known` means the written text's structure is static, not that its value is) | Espyal approximation |
| A write to an unknown path makes versions created before it `possible` for later reads (it may have been any file) | Espyal approximation |
| Operations after a reachable top-level `exit` are conditional; readers with `if: always()` / `failure()` / `cancelled()` are not affected by later steps' kills | GitHub documentation |
| A read (`< f`, `cat f`, `tee`'s input, `source f`) sees the reaching versions of the same step (by order) and of earlier steps | Espyal approximation |
| A read with no reaching write: an `initial` version (`assumption: "assumed-checkout"`, `snapshot` = the repository `File` when the path is in the repository, else absent; for `RUNNER_TEMP`, "emptied at the start of each job") | GitHub documentation |
| Writes in subshells, pipelines and child processes persist within the job (unlike variables) | filesystem semantics |
| A write or read with an unknown path: a symbolic resource per operation, connected to nothing else | Espyal approximation (no invented paths) |
| `source f` of a file the shell frontend does not follow: a `READS` of the reaching version only, no value flow | Espyal approximation |

Example:

```yaml
steps:
  - id: meta
    run: echo "$(git describe --tags)" > version.txt
  - working-directory: sub
    run: cat ../version.txt
```

```text
CmdSubst -> … -> FileWrite(> version.txt) -[FLOWS_TO via FILE]-> ResourceVersion(file workspace "version.txt", Job build)
  -[FLOWS_TO via FILE]-> FileRead(cat ../version.txt) -> stdout …
```

The same text `version.txt` in another job is another resource; a step with
`working-directory: sub` writing `out.txt` writes `sub/out.txt`, which a read of `out.txt` at the root never sees.

## Artifacts and caches

Steps that run a supported version of the artifact and cache actions also read and write files, artifacts and cache
entries: see [Artifacts and caches](artifacts-and-caches.md).

## Unsupported (effect on completeness)

`cp`, `mv`, `rm`, `mkdir`, `tar`, `unzip`, `git checkout` and other programs' file effects; files written by external
actions (other than artifact download) or by unparsed programs (Python, large JavaScript bundles); glob paths; symlinks; loops
(file operations are not iterated); self-hosted workspace reuse across jobs and runs; cross-workflow state. Reads of
files these may have produced are `initial` or reach only the modelled writes: the graph under-approximates such
state and says so through the `initial-file` end and the `assumption` prop.
