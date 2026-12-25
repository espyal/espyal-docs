# Expression interpolation and source mapping in shell scripts

GitHub evaluates every `${{ }}` in a `run:` script and splices the resulting text into the script **before** the shell
parses it. That is a different mechanism from shell variable expansion (`$VAR`), which happens while the shell runs,
inside the syntax the shell has already parsed. Espyal keeps the two apart: an interpolation is an `Interpolation`
node fed by the `Expression`; a variable read is a `ParamExp` bound by reaching definitions or the process
environment. An interpolation never becomes a variable read.

## Template representation

| Layer | What is kept |
| --- | --- |
| YAML `Scalar` | the original `run:` value, raw (`props.raw`) and decoded (`value`) |
| `Expression` | each `${{ }}` with its id, AST, location, references and resolution, unchanged |
| bash AST | parsed from the decoded value with each `${{ }}` replaced by a placeholder of the same length |
| `Interpolation` | one per expression: which bash node covers its placeholder, its quoting and syntactic context, the characters that would change shell syntax there |

## Masking

`scan()` (the scanner, GitHub's own rule: `}}` closes an expression only outside a single-quoted string; an
unclosed `${{` runs to the end of the value) finds the spans in the decoded value. Each span is replaced by a run of `_`
characters of exactly the same length (newlines inside the span included), starting with `.` when the preceding
character is `$` or an identifier character, so the placeholder can never extend or form a `$NAME`. Same length means
every offset of the parsed text is an offset of the decoded value.

The placeholder is a parsing device only. It is never a value and never evidence of the syntax the script has at run
time: the real text is unknown (the result of the expression), and the parse is the parse *of the template with a
harmless word in that position*.

## Interpolation nodes

`Interpolation` (`layer: semantic`, `language: bash`), id `nodeId("Interpolation", "bash", <covering AST id>,
<Expression id>)`, `DERIVED_FROM` the smallest bash AST node covering the placeholder (found by searching all nodes,
not by descent: sh-syntax ranges are not always nested), with that node's location. Props:

| Prop | Values |
| --- | --- |
| `expression` | the `Expression` id |
| `quoting` | `unquoted`, `double`, `single`, `ansi-c` (`$'…'`), `heredoc` (unquoted delimiter), `heredoc-quoted`, `comment` |
| `context` | `command-name`, `argument`, `assignment`, `redirect-target`, `heredoc-body`, `case-pattern`, `arithmetic`, `other` |
| `breakout` | what in the spliced text would change shell syntax in that quoting: unquoted → whitespace, newline, `; & \| < > ( ) $ `` " ' \ * ? [`; double → `" $ `` \`; single → `'`; ansi-c → `' \`; heredoc → `$ `` \` and a line equal to the delimiter; quoted heredoc → the delimiter line; comment → newline |
| `placeholder` | file `[start, end)` of the `${{ }}` text itself; `placeholderPrecision` when not exact |
| `precision` | the covering node's location precision |

Every interpolation is syntax-sensitive in some way: `breakout` says how, for the quoting it was found in. Espyal does
not claim to know the post-interpolation parse, and does not classify any context as safe.

Edges: `Expression -[FLOWS_TO {kind: interpolate, via: INTERPOLATES, channel: command-text}]-> Interpolation`, then
`Interpolation -[FLOWS_TO {kind: interpolate, via: SPLICES, channel: command-text}]-> covering AST node`, from where the
shell data flow continues (the covering word part is treated as a dynamic part of its word, so the word, the argument,
the assignment or the heredoc stdin carries it on). The `Expression -[FLOWS_TO]-> Script` edge stays. An
interpolation whose covering node carries no value onward (a comment, an assignment name, a `>&` target) remains a
`command-text` end.

## Source mapping

Parsed-text offsets are UTF-16 offsets of the decoded `run:` value. They are mapped to the YAML file with the same
greedy alignment (`align`/`mapSpan`) of the decoded value against the scalar's raw text:

| Precision | Meaning | Typical case |
| --- | --- | --- |
| `exact` | the source text equals the decoded text | block literal `run: \|` lines, plain and single-line quoted scalars |
| `span` | the bounds are exact; YAML indentation, folding or escapes inside differ | a node spanning lines of a block scalar (indentation), folded `>` scalars |
| `scalar` | no reliable mapping: the whole `run:` scalar's location is used | escapes that produce characters absent from the source (`"\x41"`) |

`props.precision` is recorded on every node whose mapping is not exact; nothing is invented. Shell files are mapped
by identity (`exact`). Non-ASCII text is handled by converting sh-syntax's UTF-8 byte offsets with `createSourceIndex`
built from the very string parsed.

## Cases where the post-interpolation syntax cannot be established

- Any `unquoted` interpolation: word splitting, globbing and metacharacters of the spliced value decide the final
  command structure.
- Interpolations inside `$(( ))`, `${VAR_${{ x }}}` or other positions where the placeholder changes the parse: when
  the template does not parse with the placeholder (e.g. `${VAR_${{ x }}}`), the script gets `SHELL_SYNTAX` and stays
  opaque; `$${{ x }}` parses as a literal `$` followed by a word (not `$$`).
- A heredoc body interpolation: a spliced line equal to the delimiter ends the heredoc early.
- A YAML scalar reached through an alias by two steps gets one bash root per step under the same `Scalar`.
