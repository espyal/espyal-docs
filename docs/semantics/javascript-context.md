# Invocation context sensitivity in JavaScript

How one stored copy of a JavaScript module serves every function call, process and workflow invocation that runs it,
and how the traversal keeps them apart. Definitions are bound, not copied
([Invocations](invocations.md#why-bindings-not-copies)), and the traversal matches call strings
([Context-sensitive traversal](../architecture/traversal.md)).

## Five kinds of context

| Context | Representation | Site on the crossing edges |
| --- | --- | --- |
| **source definition** (a module, its functions, scopes, variables, AST) | one copy, shared by everything that runs it | – (definition-level edges have no site: an `Export` → import, a declared `Input` → `INPUT_X` entry) |
| **function invocation** | the call AST node (`CallExpression`, `NewExpression`, …) | `site` = the call's id on argument (`call: enter`), return (`call: exit`), callback and yield edges; closure and model edges crossing function bodies carry the call sites of the functions in between |
| **Node.js process execution** | the module's process nodes (`ProcessArgument`, `EnvironmentEntry`, `StandardStream`), shared by every run of the entry | `site` = the `ShellCommand` running `node f.js` / the shebang file, or the `Step` calling the JavaScript action, on argv, environment and stream edges and on runner-state edges |
| **GitHub Actions invocation** | `Step` (action), `Job` (reusable workflow) sites | outer frames: a composite action step, a reusable workflow job |
| **nested cross-language chain** | composed call strings | e.g. `[Step(wrap), Step(inner)]` (a JavaScript action inside a composite action), `[ShellCommand(./scripts/run.sh), ShellCommand(node scripts/nested.js), CallExpression(helper(x))]` |

## How sites compose

A path's call string is the list of sites entered so far, outermost first. Entering pushes, a matching exit pops
(over the whole string, not just the last site), and an exit at another site is not taken. An edge that crosses
several invocations at once carries `sites` (outermost first, ending with `site`) and pushes or pops the whole chain: a file written by a JavaScript action that runs inside a composite action is job state, so the write
leaves both invocations (`call: exit, site: inner, sites: [wrap, inner]`); a closure flow from a definition two functions up enters both
functions (`sites: [outer call, inner call]`).

```text
 Input(v) of wrap ──enter [Step(wrap)]──▶ … Argument(v)@inner ──enter [Step(wrap), Step(inner)]──▶ Input(v) of writer
   ──INPUT──▶ EnvironmentEntry(INPUT_V) ─ENV─▶ getInput("v") ─▶ v ─▶ `${v}:…`
   ──RECORD exit [Step(wrap), Step(inner)] → [Step(wrap)]──▶ CallOutput(w)@inner ─▶ Output(w) of wrap
   ──exit [Step(wrap)] → []──▶ CallOutput(w)@wrap ─▶ steps.wrap.outputs.w
```

(the call/exit pairs are `enter wrap`,
`enter inner`, `exit inner`, `exit wrap`.)

Within JavaScript, one function called from two places returns each argument only to its own call (`id(a)` and
`id(b)`), and one module run by two commands or two steps returns
each invocation's values only to it.

## Module variables (hubs)

A module-level variable exists once per process, not once per function invocation. Its definitions in any function
flow into its `Variable` node and the `Variable` into reads in other functions, on edges marked `hub: true`
([data flow](javascript-dataflow.md#closures-and-module-variables)). When the traversal arrives at a `Variable`
through such an edge, it **drops the JavaScript frames** (call sites that are JavaScript AST nodes) from the top of
the call string and keeps the frames of the process's own invocation (a `ShellCommand`, a `Step`). So:

- `set(v)` storing into `cur` and a sibling `get()` returning it connect, also through intermediate calls
  (`init(x) → set(x)`, `run() → get()`);
- a script run by a workflow step keeps the step's frame across the hub: the value still returns only to that step's
  invocation.

A second rule covers paths that start inside a function or arrive there through a hub: a JavaScript return (`call:
exit` whose sites are all JavaScript call nodes) with no JavaScript frame on top of the call string returns to an
unknown caller (`unknownCaller`, as with an empty string) instead of being refused.

A third rule covers leaving the process: an edge that exits (forward) or enters (backward) at a step or command site
— a GITHUB_OUTPUT record written in a function, stdout returning to the shell command — first drops the JavaScript
frames above that site, since the process ends there. The step or command frame itself must still match, so one
invocation's record never returns to another.

## Recursion and bounds

| Bound | Behaviour |
| --- | --- |
| recursion (`f` calling itself, mutual recursion, a module re-running itself through a shell) | the graph is finite (one copy per definition); the traversal refuses to enter a site already on the call string and reports it (`end.kind: bound`, `incomplete`) |
| `--max-call-depth` (default 8) | deeper nesting is refused and reported |
| `SITE_LIMIT` = 16 | a closure or model flow that crosses several nested functions gets one edge per combination of their call sites; above 16 combinations it is emitted **unsited** (valid in every context: imprecise, never lost). A single level always gets one edge per call site |
| a function with no known call site on the way | unsited (any caller) |
| `--max-depth` (default 100 hops) | longer paths are cut and reported |

## Guarantees and over-approximations

Guaranteed: a reported path never returns a value into a function call, process run or workflow
invocation other than the one it entered from, at any nesting depth across YAML, Bash and JavaScript. Two calls of
one function, two `node` runs of one module and two steps calling one action never exchange values.

Over-approximated, always marked `possible`:

- **Factory closures.** A closure returned by a factory shares one environment across the factory's calls:
  `const fa = mk(a); const fb = mk(b); fb()` reaches `a` as well (`possible`, with the factory's enter frame left
  pending), because the creating call site of a closure is not recorded. Reads of a function's variable from a closure
  are never `definite`; a module `const` read in a function stays `definite`.
- **Module variables** connect every writing function to every reading function, regardless of call order.
- **Unsited flows** (beyond `SITE_LIMIT`, or through functions without a known call) are valid in any context.
- **Definition-level bindings**: an action's declared `Input` → `INPUT_X` has no site; the precision comes from the
  `Argument` → `Input` enter edge, so a path starting at the `Input` itself (no caller in context) is reported for an
  unknown caller.
- **Start directories**: a shell file run from several directories makes its `node` bindings `possible`
  (`ambiguousStart`), the directory not being part of the call string.
