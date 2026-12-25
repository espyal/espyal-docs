# Command execution boundaries

Every `run:` command is a `Script` node. Scripts whose effective shell is bash or POSIX sh are parsed, and the channels
below continue into the shell graph ([YAML-to-Bash binding](yaml-bash-binding.md), [shell data flow](shell-dataflow.md)).
For any other shell, and for scripts that cannot be parsed, the `Script` stays opaque (`opaque: true`) and values stop at
these channels.

## What is kept per command

| Property | Where |
| --- | --- |
| command source | `Script` node, `DERIVED_FROM` the `run:` scalar (location = the scalar; `Source` holds the text) |
| shell | `Script.props.shell`, from the step, else `defaults.run.shell` of the job, else of the workflow; `shellFrom`: `step` / `job` / `workflow` |
| working directory | `Script.props.workingDirectory`, same precedence; `workingDirectoryFrom` |
| opaqueness | `Script.props.opaque`: `true` when the script was not analysed |
| execution context | `Step -[EXECUTES]-> Script`; the step's job or action (`HAS_STEP`), workflow (`HAS_JOB`), and the invocation sites that reach it (traversal context) |
| environment declarations in scope | `EnvVar -[SCOPES]-> Step`, and the process environment below |
| embedded expressions | `Script -[HAS_EXPRESSION]-> Expression`, parsed and resolved |

An expression in `shell:` or `working-directory:` itself is parsed and resolved; its flow ends at the `Expression` (end
`field`).

## Three channels

| Channel | Representation | Example |
| --- | --- | --- |
| 1. value interpolated into the command text | `Expression -[FLOWS_TO interpolate, channel: command-text]-> Script` and `WRITES` | `run: echo "${{ inputs.version }}"` |
| 2. value supplied through the process environment | `EnvVar -[FLOWS_TO value, channel: environment]-> EnvironmentEntry(NAME)`, `Script -[DECLARES]-> EnvironmentEntry` | `env: {VERSION: ${{ inputs.version }}}` + `run: echo "$VERSION"` |
| 3. value the command may produce | `CallOutput {provider: command, opaque: true}` of the step, `Script -[WRITES {certainty: possible, channel: GITHUB_OUTPUT}]-> CallOutput`, `CallOutput -[FLOWS_TO]->` its `steps.<id>.outputs.x` references | `run: echo "v=1" >> "$GITHUB_OUTPUT"`, read as `steps.r.outputs.v` |

The two input channels have different execution semantics and are never merged: channel 1 changes the program text the
shell parses; channel 2 hands the shell a variable it may or may not read. In an opaque script both are ends of the flow.

Channel 3 of an opaque script is an origin: nothing flows into the output, and `WRITES` records only that this command
may write it. In a parsed script, `GITHUB_OUTPUT` records connect the written value to the output
([runner state](runner-lifecycle.md#step-outputs-github_output)).

## Not represented for an opaque script

- what the command does with its inputs, its arguments, redirects, files, network, exit status;
- writes to `GITHUB_ENV`, `GITHUB_PATH`, `GITHUB_STATE` and `GITHUB_STEP_SUMMARY`;
- which of the runner-provided variables (`GITHUB_*`, `RUNNER_*`, `CI`) it reads.
