# Side effects and the effect model

The traversal sometimes has to decide whether a step may write a runner file through something Espyal does not see. It
uses an effect model that classifies each operation of the step. An operation counts as known only when a model covers
that form of it; everything else is `unknown`.

## The model

`EffectModel` fields:

| Field | Meaning |
| --- | --- |
| `operation` | what was classified: `bash builtin echo`, `javascript OpaqueCall octokit.rest.pulls.get` … |
| `form` | the invocation form the model applies to: "a parsed simple command naming the builtin, with no function or alias of the same name in effect" |
| `applies` | dialect or version: `bash 5.x`, `sh as dash 0.5 (Ubuntu runner images)`, `Node.js 24` |
| `reads`, `writes` | resource references: `{kind: file \| runner-file \| artifact \| cache \| stream, name, record?}`; `name: null` = computed (any of its kind) |
| `transforms` | known value transformations |
| `process` | process-local state: variables, options, working directory, file descriptors |
| `runner` | runner state |
| `unknown` | `{what, scope: local \| service}`: `local` = on this machine (it may write any runner file); `service` = a request to a remote service, made by code a summary describes |
| `assumptions`, `rules` | what must hold for the model, and its citations |

`mayWrite(effect, file)` holds when the operation has an unknown **local** effect, or declares a write to that runner
file, or to a file or runner file whose name is computed.

## Shell commands (`shellEffect`)

| Command | Classification |
| --- | --- |
| assignment without a command word | known: shell variables (BRM 3.4) |
| a builtin of the parsed dialect, not shadowed by a function | known, with its manual section: `echo`, `printf` (stdout), `cd`, `read`, `set`, `export`, `test`, … (bash: GNU Bash 5.2 manual; `sh`: dash 0.5.12, the `sh` of Ubuntu runner images). Its file effects are its parsed redirections only |
| `eval`, `trap`, `alias`, `exec` without a command, `enable`, `history`, `kill` | unknown local: they run text as code, redirect the shell itself, change name resolution, or act on other processes |
| a bash-only builtin under `sh` (`pushd`, `declare`, `builtin`), any name not in the dialect's table | unknown: a program found through PATH |
| an external program (`gh`, `git`, `grep`, `jq`, `sed`, …) | unknown local: "an external program found through PATH; no model of its effects", with the assumption "the program is whatever PATH resolves the name to on the runner" |
| a dynamic command (computed name) | unknown local |
| a function, sourced or run script, interpreter | known when Espyal analyses the code it runs (its own operations are then classified one by one); else unknown, with the reason (unresolved, unparsed, unsupported language, evaluates text or stdin) |

Shadowing (BRM 3.7.2): a function of the same name defined in the script is bound by the Bash frontend as a function
call, so its body is classified instead of the builtin. The model also records the
environment assumption: builtins are known only when no environment variable may define shell code. When the step's
`env:`, a reachable `GITHUB_ENV` record, or (for a composite action) a caller's env sets `BASH_ENV`, `BASH_FUNC_<name>%%`,
`ENV` (under `sh`) or a variable whose name is not static, every builtin of that step is unknown, because bash sources
`$BASH_ENV` at startup even with `--noprofile --norc` and imports exported functions.

## JavaScript operations (`jsEffect`)

| Operation | Classification |
| --- | --- |
| a modelled call (`fs`, `path`, `process`, `@actions/core`, …) | known: a value transformation, process state, or a runner operation that produces records |
| `FileWrite` / `FileRead` | known write / read of its file; `base: unknown` → a computed name |
| `OpaqueCall` (an unresolved function, an API without a model) | unknown **local** effect: an unknown function may do anything, including append to `GITHUB_OUTPUT` |
| `OpaqueCall` of the github-script API client (`github.rest.*`, GS4) | unknown **service** effect: a GitHub API request cannot write a runner file |
| `ChildProcess` | unknown local (its command is not parsed) |
| a module load: a builtin, or a modelled package, or a load that fails (GS11) | known (process state) |
| a module load of a package Espyal does not analyse, a module not found, a specifier computed at run time | unknown local: its top level runs on load (GS3) |

## `possible-writer` ends

A `CallOutput` whose value is written only as literal record text (`echo "x=1" >> $GITHUB_OUTPUT`, `core.setOutput('x',
'1')`) ends `constant` only when nothing else in its step may write the output unseen; otherwise it ends
`possible-writer` and the detail lists those writers. Every operation of the step counts, including what its shell files
and JavaScript modules run, a record whose name is not static, and a write to a computed path.

- External utilities (`grep`, `sed`, `jq`, …) are unknown effects.
- Every unknown JavaScript call is an unknown effect, including harmless ones such as `Math.random`.
- GitHub API requests are service effects and do not count as writers, so a github-script script that only reads the API
  and sets outputs keeps exact outputs.

## Applicability and limits

- No external utility, action or command is modelled by name. [Action summaries](../reference/external-actions.md) state
  their own effects.
- The `builtin` prefix exists in bash but not in dash, so under `sh` it is a PATH lookup.
- Operations are not ordered against the literal record: a writer after the record still counts. The environment check is per file and ignores step order.
