# Embedded JavaScript: actions/github-script

The `script` input of a step that runs `actions/github-script` at a [supported version](../reference/external-actions.md)
is JavaScript. Espyal parses it in place, under its YAML scalar, and analyses it like every other module of the
repository: scopes, references, calls, data flow, the toolkit models and the runner operations. Nothing in the script is
executed. Rule ids such as `GS1` appear in the graph as `props.rule`; the applied `ActionModel` node lists each id with
its citation in `props.sources`.

## When a script is parsed

Only when `uses:` selects the github-script **v9.0.0** model: `@3a2844b7e9c422d3c10d287c895573f7108da1b3`,
`@v9.0.0`, or `@v9` (then everything below is `possible`). v6, v7 and v8 (different wrapper parameters),
short SHAs, branches and other refs stay opaque: the script stays a constant `Argument` bound to the external input
`script`. The `script` key matches case-insensitively and the last duplicate key wins (R3). A scalar
reached by several steps through a YAML alias is parsed once.

## Parsing (GS1)

The wrapper compiles the script with `new AsyncFunction(...parameterNames, source)`: the script is the **body of an
async function** in sloppy mode, with global scope and no closure over the action's module. Babel options: `sourceType:
"script"`, `allowReturnOutsideFunction`, `allowAwaitOutsideFunction`, `errorRecovery`, no plugins.

| Row | Representation |
| --- | --- |
| AST | every Babel node a row (`layer: ast`, `language: javascript`), `file` = the YAML file, offsets mapped to the YAML source |
| Program | `Argument script -[CONTAINS]-> Program`; the `Program` is also `SON {key: script}` of the YAML `Scalar` |
| Module | one per script scalar: `format: "github-script"`, `embedded: true`, `wrapper: "v9.0.0"`, `match`, `certainty`, provenance (`GS1`, `GS2`); `Step -[EXECUTES {key: script}]-> Module` |
| ids | `nodeId(type, "javascript", <scalar id>, <structural path>)`: one module per scalar, never per file |
| no File node | the script has no repository `File` |

**Source mapping.** As for inline shell, block, folded, plain, single- and double-quoted scalars (escapes, multi-line) map to exact YAML
offsets; where a location cannot be exact the row carries `precision: span` or `scalar`.

**Module identity.** Each script is its own module, even when one YAML file has several: two github-script steps in one
workflow never share variables, environment reads or outputs.

**Syntax errors.** A recovered error gives a `JS_SYNTAX` diagnostic at its YAML location and the module stays. A fatal
error leaves no module; the `Argument` gets `parseError` (the step runs code that would fail to compile, GS1, GS9).

## Expression sites (GS8, R10)

The runner substitutes `${{ }}` in `with:` values before the action starts (R1), so an expression's value becomes
**program text**. Each site is masked by a same-length placeholder that keeps the body parseable: identifier
characters (`_`), which parse as a name in code and as text in strings, templates, regular expressions and comments;
after a number's digits (`1${{ x }}`, `1.${{ x }}`) digits (`0`), because `_` would be a numeric separator there.

| Row | Meaning |
| --- | --- |
| `Interpolation` (semantic, `language: javascript`) | one per site; `placement` (`string`, `template`, `code`, `comment`, `regexp`, …), `index`, `placeholder` (the placeholder's own offsets), `denotes` ("source text …"), `expression` (the step's `Expression` id; a list for an aliased scalar), provenance; `DERIVED_FROM` the AST node it lands in |
| `Expression -[FLOWS_TO {kind: interpolate, via: INTERPOLATES, channel: source-text, call: enter, site: <step>}]-> Interpolation` | the step's expression value enters the script at that step |
| `Interpolation -[FLOWS_TO {kind: interpolate, via: SPLICES, channel: source-text}]-> carrier` | the text becomes part of the string, template, name, regular expression or number it lands in (when that value flows on); a comment's site reaches nothing |

A placeholder parsed as an identifier never resolves as an ordinary variable or global: its reference `REFERS_TO` its
`Interpolation` (`resolution: interpolation`), and a placeholder in a binding position (`let ${{ x }} = …`) declares an
interpolated, nameless `Variable` (no `Function`, `Parameter` or `Variable` is named by the placeholder).

Forward, a site is an end of its own (`source-text`: "spliced into the JavaScript source … before it is parsed") while
the trace also follows the text into the value it lands in ([flow boundaries](../semantics/flow-boundaries.md#action-summaries)).

**Isolation.** The `INTERPOLATES` edge enters the script with the step as call site, like its environment and its
records, so the call-string traversal keeps two steps that share one scalar (a YAML alias) apart, and a composite
action's `${{ inputs.x }}` site stays in its invocation.

## Wrapper parameters (GS2)

v9.0.0 calls the body with ten parameters, in this order. Each is a `Variable` of the script scope (`kind: param`,
`wrapper: true`, `idx`, `binding`, provenance), never a `Global` or an import; a parameter the script uses receives
its API through `FLOWS_TO {via: WRAPPER}` from an `ExternalReference`.

| Parameter | Bound to | Rules |
| --- | --- | --- |
| `require` | the wrapper's `require`: `./…` resolves against the workspace (the repository root, assumed checkout) → `IMPORTS` to the repository `Module`; builtins → builtin models; other bare names → `ExternalReference`; `require('@actions/github')` → `UnresolvedReference` (fails in v9) | GS3, GS15, GS11 |
| `__original_require__` | the bundle's own `require` (relative ids resolve inside the action); unmodelled | GS16 |
| `github`, `octokit` | the API client built from `github-token` (one object); `ExternalReference {of: wrapper, name: octokit}`; calls are `OpaqueCall`s whose results have no inflow; a **service** effect | GS2, GS4 |
| `getOctokit` | API client factory; unmodelled | GS2 |
| `context` | the `@actions/github` 9.1.0 `Context` (`payload` = the `github.event` context node; no `refName` / `refType`) | GS6, S2.2 |
| `core` | `@actions/core` 1.10.1 (modelled) | GS7, S2.1 |
| `exec` | `@actions/exec` 1.1.1 (modelled) | GS7, S2.3 |
| `glob`, `io` | `@actions/glob` 0.4.0, `@actions/io` 1.1.3; unmodelled | GS7 |

`module`, `exports`, `__dirname` and `__filename` are not in scope of a function body (GS13): references to them are
unresolved with that reason. A relative `import()` is unresolved (GS17 documents absolute paths only); a `${{ }}` site
in a specifier makes it dynamic (its text is known only at run time). Node globals (`process`, `console`, `Buffer`,
`fetch`) are the globals (the script runs in the action's own Node 24 process, GS12).

## Environment, inputs and records

As for a local JavaScript action ([JavaScript actions](../semantics/javascript-actions.md)), with the step as the
invocation site:

- `process.env` reads get the step's `env:` (`SCOPES`, `site` = the step) and the runner variables; `INPUT_<NAME>`
  entries come from the step's `with:` arguments (R3: upper-cased, spaces to `_`, hyphens kept).
- `core.setOutput`, `core.exportVariable`, `core.addPath`, `core.saveState` and `fs` writes become runner
  operations, with the step (or a composite action's call chain) as the invocation
  chain (R11, GS7). `steps.<id>.outputs.<name>` of a script's `setOutput` resolve to the program-written output.
- A step `env:` entry whose value is `${{ env.X }}` reads the env context, which includes earlier `GITHUB_ENV` records,
  before the step's own env applies.

## The result (GS5)

The wrapper encodes the script's return value and writes it with `core.setOutput('result', …)`:

| `result-encoding` | Encoding | No return reached |
| --- | --- | --- |
| `json` (default) | `JSON.stringify` | `''` |
| `string` | `String` | `'undefined'` |
| not static | either (both, `possible`) | either constant |

A synthetic `FileWrite GITHUB_OUTPUT` (`api: core.setOutput('result')`, `output: result`, `encoding`, `noReturn` when
the body can complete without a return) receives each **top-level** `return` (`FLOWS_TO {via: RESULT, kind:
transform}`; `possible` when there are several returns or the encoding is not static). Returns inside nested functions
are not the result. It is the step's last record. A `${{ }}` site in a directly returned
literal reaches `result`. Backward, a body that may complete without a return has a `constant` end naming the
constant.

## What stays unknown

- GitHub API requests (`github.rest.*`, `octokit.*`, `getOctokit`): `OpaqueCall`, a service effect; their results are
  `unknown-call` origins and the API client itself is an `unmodelled-api` end.
- `glob`, `io`, `__original_require__`, and any package the script `require`s (an `ExternalReference`): loading code
  Espyal does not analyse is an unknown local effect ([effects](../semantics/effects.md)).
- What the server does with the requests, and the event payload's shape beyond the context model.
