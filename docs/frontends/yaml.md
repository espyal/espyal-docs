# YAML

Every YAML file becomes syntax-tree nodes and structural relationships.

## Parser

Files are parsed with [`yaml`](https://eemeli.org/yaml/) 2.9.1.

| Need | How `yaml` provides it |
| --- | --- |
| Documents, multi-document streams | `parseAllDocuments()` returns one `Document` per document; `doc.range`, `doc.directives.docStart` |
| Mappings, pairs, sequences, scalars | `YAMLMap`, `Pair`, `YAMLSeq`, `Scalar` objects with `items` in source order |
| Anchors, aliases | `node.anchor`; `Alias` nodes with `alias.resolve(doc)` |
| Tags | `node.tag` (fully qualified, e.g. `tag:yaml.org,2002:str`) |
| Scalar style and raw text | `Scalar.type` (`PLAIN`, `QUOTE_DOUBLE`, `BLOCK_LITERAL`, …) and `range`, from which the exact source slice is taken |
| Locations | `range = [start, valueEnd, nodeEnd]` in UTF-16 offsets on every node |
| Malformed YAML, duplicate keys | Errors and warnings with codes (`DUPLICATE_KEY`, `BAD_INDENT`, …) and positions on each document; parsing does not throw |

The default YAML 1.2 core schema is used, so `on` is the string `on` (YAML 1.1 loaders read it as `true`), and
`yes`/`no` are strings. Other parsers considered: `js-yaml` returns only JS values (no AST, no locations); the
`yaml` CST (`Parser`/`Lexer`) is lower level than needed, and `Composer`'s AST already carries the CST ranges.

## Mapping

| yaml object | Node type | Children (`SON`) |
| --- | --- | --- |
| `Document` | `Document` | `contents` → root node |
| `YAMLMap` | `YAMLMap` | `items[i]` → `Pair` |
| `YAMLSeq` | `YAMLSeq` | `items[i]` → item |
| `Pair` | `Pair` | `key` → key node, `value` → value node; plus `HAS_KEY`, `HAS_VALUE` |
| `Scalar` | `Scalar` | – |
| `Alias` | `Alias` | –; `REFERS_TO` → anchored node |

The walk is a pre-order traversal in source order, so an alias's anchor (which must precede it) has always been
visited. Anchors are kept as `props.anchor` on the anchored node; the anchored subtree appears once, at the anchor.

### Scalars

- `value`: the parsed value as a string (`1` → `"1"`, `true` → `"true"`, `null`/empty → null). Number formatting
  follows JavaScript (`3.10` → `"3.1"`), so use `props.raw` when the exact text matters.
- `props.raw`: the exact source slice (`text.slice(range[0], range[1])`), including quotes and block-scalar headers
  (`|`, `>-`) and indentation. `props.scalarType`, `props.valueType`, `props.tag`, `props.anchor`.
- An empty value (`key:`) is a null `Scalar` with a zero-width range at the position after the colon.

### Pairs

The parser gives pairs no range. A `Pair` node spans from its key's start (or its value's, if there is no key) to its
value's end. `Pair.name` is the key's text when the key is a scalar.

## Locations

`startOffset`/`endOffset` are the node's `range[0]`/`range[1]` (value end, so trailing comments are excluded). Line and
column come from the offsets: 1-based lines, 0-based columns, counted in UTF-16 units. Block collections' `endOffset` includes the final newline, as the parser reports it.

## Diagnostics

Every error and warning of every document becomes a `Diagnostic` node (`CONTAINS` from the file) with the parser's code,
message (first line), severity, document index and location. The AST that did parse is still ingested:

- **Duplicate keys** (`DUPLICATE_KEY`, error): both pairs are kept, in order.
- **Malformed YAML** (`BAD_INDENT`, `BLOCK_AS_IMPLICIT_KEY`, `MISSING_CHAR`, …): whatever the parser composed is kept.
- **Unresolved alias**: the parser reports nothing, so Espyal adds an `UNRESOLVED_ALIAS` error and points the alias at
  an `UnresolvedReference`.

A document with any error is marked as such for semantic passes, which skip it (see
[GitHub Actions](../semantics/github-actions.md#files-and-documents)).

## Files

Espyal walks the repository in sorted order, skips `.git` and `node_modules`, does not follow symlinks, and takes
every `*.yml` / `*.yaml` (case-insensitive). Paths are repository-relative with `/` separators. Files are read as UTF-8.
An empty or comment-only file has a `File` node and no `Document`.
