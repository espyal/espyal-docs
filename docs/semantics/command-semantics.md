# Command semantics and configured commands

`npm run build`, `make deploy` and `pre-commit run` do what a file of the repository says. Espyal has a model of such
tools: it finds the configuration file, resolves the command to the scripts, targets or hooks that file defines, and
analyses their code with the shell engine, in the same graph. The code can call other tools, which resolve in the same
way: `npm run release` → `make publish` → `./publish.sh`. Nothing is executed, installed or downloaded.

Command models say what a tool does. They hold no security logic: rules read the graph.

## In the graph

```text
ShellCommand(npm)  -[REFERS_TO]->     CommandModel(npm)
                   -[CONFIGURED_BY]-> File(package.json)
                   -[RESOLVES_TO]->   BuildTarget(build) -[EXECUTES]-> ShellProcess -[CONTAINS]-> ShellCommand …
```

- A **`BuildTarget`** (a script, target, task, recipe, environment or image build) or **`Hook`** has the location of its
  definition. Commands inside it have their own exact location in the configuration file.
- **`RESOLVES_TO`** has the `order` in which the tool runs its targets, the directory `dir` it starts them in, and a
  `resolution`:

| `resolution` | Meaning |
| --- | --- |
| `definite` | The command line and the configuration select this target |
| `conditional` | It runs only in a case the files do not decide, such as an image that does not exist yet. `reason` names it |
| `possible` | One of several candidates, for example when the name comes from `${{ matrix.check }}`. `reason` says why |

- What cannot be resolved is a `RESOLVES_TO` an **`UnresolvedReference`** with a `reason`: a missing file or target, an
  unknown working directory, configuration written as a program. A command never loses this silently.
- `ShellCommand.effects` lists what the tool does besides printing: `runs-configuration`, `installs`, `publishes`,
  `network`, `writes-repository`, `writes-release`.
- `cyclic` marks an edge that closes a cycle. The analysis does not follow it a second time.

## Values

A target is bound to the command like a script file: exported variables reach its environment, its output returns to the
command, `GITHUB_ENV` and other runner files are written in order. Arguments reach a target where the tool passes them,
for example after `--` for npm.

Some tools write variables into the command **text** before a shell parses it: `$(TITLE)` in a make recipe, `{{name}}` in
a justfile. This is an `Interpolation` with a `command-text` flow, as for `${{ }}` in a `run:` script, and quotes in the
workflow do not protect against it. `$$TITLE` in a recipe is an ordinary, safe variable.

Commands of an image build are marked `isolated`. They get no environment except declared build arguments, and the
runner's files are not theirs.

## Tools that are resolved

| Family | Resolved | Not resolved |
| --- | --- | --- |
| npm, pnpm, yarn, bun | `run` and shorthands, pre and post scripts, install scripts, `--prefix`, `-C`, `--cwd`, workspaces, `--ignore-scripts` | Yarn plugins |
| turbo, nx, lerna | package scripts of a task, `dependsOn`, `nx:run-commands`, `nx:run-script` | targets that Nx plugins infer; which packages a filter selects (`possible`) |
| deno, composer | `tasks` and their dependencies; `scripts` and install events | PHP callbacks |
| make | default goal, prerequisites, variables, `-C`, `-f`, static `include`, `$(MAKE)` | pattern rules, functions such as `$(shell …)`, computed names |
| just, task, mise | dependencies, parameters and variables, directories, static imports | recipes in other languages, remote tasks, template functions |
| tox, hatch, poe, pdm, pipenv | commands and scripts, `changedir`, sequences, positional arguments | Python callables, plugins |
| pre-commit, prek, lefthook, lint-staged | hooks by id and stage, `--config`, `install-hooks` | code of hooks in other repositories: an `ExternalReference` with its `rev` |
| docker build, buildx, bake, compose, buildah | `RUN` instructions, `--build-arg`, `-f`, the Dockerfile a compose or JSON bake file names | HCL bake files, remote contexts, `docker run` |
| goreleaser, semantic-release, release-it, wrangler, devcontainer | hooks, `exec` commands, the custom build, lifecycle commands | configuration written in JavaScript, template values |

## Programs that run another command

`npx`, `pnpm exec`, `yarn exec`, `bunx`, `uv run`, `uvx`, `poetry run`, `pdm run`, `pipenv run`, `hatch run`,
`bundle exec`, `mise exec`, `cross-env`, `timeout`, `nice`, `xvfb-run`, `stdbuf` and `setsid` are replaced by the command
they run: `npx eslint .` is an `eslint` command with `wrappers: ["npx"]`. `xargs` stays the command, because it reads the
input. A program that has to be downloaded stays external.

## Tools whose configuration is a program

These run code of the repository that Espyal does not read. The command is linked to the file and gets
`runs-configuration`, and its target is unresolved and `possible`:

- **Builds:** Gradle, Maven, Ant, sbt, CMake, .NET, Bazel, Cargo, `go generate` / `test` / `run`, Mage, Earthly, Rake,
  Bundler, and Python projects that are installed or built.
- **Linters and tests:** ESLint, Prettier, Stylelint, webpack, Vite, Rollup, Jest, Vitest, Mocha, Playwright, pytest,
  Pylint, Flake8, mypy, Nox, Invoke, RuboCop, RSpec, PHPStan, PHPUnit, golangci-lint, TFLint, Checkov, Danger.
- **Other:** Terraform, MkDocs, Sphinx, Helm plugins, Ansible, Renovate.

A linter in this list matters after a pull request was checked out: its configuration comes from the pull request too.

## Files between commands

`curl -o`, `wget -O`, `cp` and `mv` (one file to one name), and the file operands of `head`, `tail`, `sort`, `cut`,
`base64`, `grep`, `sed`, `awk` and `jq` are file reads and writes, so a value can be followed through a file into a later
step. Only static names count.

## Limits

`--max-command-depth` (default 16) limits how deep configured commands may call each other, `--max-command-targets`
(default 2000) how many are analysed in one repository. A limit that was reached is a `COMMAND_ANALYSIS_LIMIT` diagnostic
at the command, and the target is unresolved with the reason `limit reached`.

Other limits: git hooks that Husky or pre-commit install do not run at `git commit` in the graph. A target that a shell
file reaches needs a known working directory. `make -n`, `--version` and similar command lines run nothing.

## Add a tool

A model is one entry of `COMMAND_MODELS` in the engine (`src/tools/`): command names, a link to the official
documentation, and a function from the command line and the repository's files to targets and effects.

1. Read the tool's documentation. Do not model behaviour it does not state.
2. If the configuration names shell commands, return a target for each, with the text taken from the file so that
   locations stay exact. If the configuration is a program, add a row to `src/tools/opaque.ts`.
3. If it is a new file name, add it to `isCommandConfig`.
4. Add cases to `test/fixtures/commands/cases.ts`: files, a command, and what it must reach.
