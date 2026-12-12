# L036-interpolation: Template strings `$"…{expr}…"` and `` $`…` ``

Weight 5, layer `lang`, wave 2. Parent L014-collections (landed). Owns
`src/lang/interpolation.js`, `src/lang/interpolation/**`,
`test/L036-interpolation.js`, this file.

## What it does

Implements template strings in both forms: the quoted form `$"…"` and the
raw form `` $`…` ``. The `$` lexeme makes one `template` token whose value
is the template's parts (literal strings and `{expr}` sources); the term
function parses each expression with the real parser, so a part is any
term — a call, a ref, a comprehension, a nested template — and a `with`
may follow it. The `Template` node evaluates its parts left to right, and
the builtin `internal.template_string` answers a direct call as OPA's own
builtin does.

## Semantics

Values render as text, measured against OPA v1.23.0:

- A string part renders as itself; every other value renders as `textOf`
  writes it (a number keeps its exact text — `1.0`, `1e0`, `1.00`, `-0` — a
  boolean `true`/`false`, `null` as `null`, collections in compare order:
  `[1, 2]`, `{"a": 1}`, `{1, 2}`, empty set `set()`, empty object `{}`).
- A part that yields nothing renders as the literal text `<undefined>`,
  and the template still yields a string. A part that yields several
  values yields the template once per combination, left to right, on open
  iterators, so a template of any length costs no stack.
- A builtin error inside a part is the evaluation core's business: set
  aside, fatal only when strict. `$"{1/0}"` renders `"<undefined>"` when
  not strict and throws `div: divide by zero` (`eval_builtin_error`) when
  strict. (The head's simple builtins let such errors escape the core, so
  the part evaluator catches them here and records them the way the core
  would; once L038 lands, `div`/`rem` leave that table and the core
  catches them itself. A plain `x = 1/0` still throws at the head today.)
- On the template path a multi-element set renders as text (`{1, 2}`),
  never a conflict. The conflict error belongs to the builtin alone (see
  below).

## The two forms

The quoted form `$"…"` decodes escapes like a normal string
(`\t \n \" \\ \/ \b \f \r \uXXXX`) and adds `\{` for a literal `{`.
`\}` is an illegal escape. A raw newline is illegal in literal text, but
a newline is allowed inside an `{...}` expression, as a `#` comment is;
a control character is illegal in literal text. A bare `}` in literal
text is literal.

The raw form `` $`…` `` decodes no escape except `\{`; a backslash
before anything else is literal (`$`a\\b`` is `a\\b`). Newlines are
allowed everywhere, including inside expressions, and `#` comments are
allowed inside expressions.

## Scanning and parsing

The lexeme scans one template: literal runs are sliced from the source
(CR LF kept as one newline for line counting), escapes decoded per form,
and `{` opens an expression. The expression is scanned to its matching
`}` with brace-depth counting, skipping `"..."` strings (escapes, newline
refused), `` `...` `` raw strings, nested templates (recursively), and
`#` comments to end of line. An empty or whitespace-only expression is a
parse error (`empty template-string expression`); an unterminated template
is a parse error (`non-terminated string`).

An expression is parsed by a small parser over its own tokens, mirroring
the parser core's methods, because the core `Parser` class is not
exported and a body parse would read a newline as a separator while a
template expression may span lines. After the term, `=` and `:=` are
rejected (`unexpected unification ('=')` / `unexpected assignment
(':=')`), `with` modifiers are parsed the way the body parser does, and
anything else before the end is a parse error. Wildcards are renamed to
fresh names from the outer parser, consistently within the expression.

A part with `with` modifiers is stored as the term with an extra `with`
field, the same shape a literal's `with` modifiers have, so the generic
walkers walk into it. At evaluation the part runs under a derived context
(each modifier's value read, its target document replaced at its ground
path), and the env comes back under the caller's context.

## Matching: a template as a function argument

A template in a match position — a function argument, a pattern — is
matched against the string it must equal. OPA's compiler rewrites such
an argument so the template is evaluated with the body's bindings and
compared; this core has no such rewrite, so the match itself does the
equivalent, registered as a `match` interceptor for the `Template` node
kind (the core's interception mechanism, no core file touched): a part
that is a bare variable unbound in the env is a hole, and it binds to the
substring the parts around it leave for it — the literal or ground part
after it fixes the end positions, an unbound variable after it leaves
every split open — and the body then checks the binding, as OPA's does.
A part with no unbound variable is ground: it is evaluated and its text
must stand at the cursor. A template with no hole at all is left to the
default match (evaluate and compare).

The safety stage already treats a template's variables as required, so a
hole only ever opens where the variable is bound elsewhere and the body
can check it — a template never binds a variable safety would call
unsafe. `"prefixfoo" = $"prefix{y}"` and `f(`${x}`) := x` are both
`rego_unsafe_var_error`, as in OPA.

## The builtin

`internal.template_string([array])` takes one array argument. Per element
it renders a string as-is and anything else as `textOf`, except a set
element, which iterates its elements: no elements render
`<undefined>`, one element renders its text, more than one is
`eval_conflict_error` (`template-strings must not produce multiple
outputs`, fatal in both modes). An array or object element is OPA's
`eval_internal_error` (`illegal argument type: array|object`, fatal in
both modes — the house has the code, and the builtin path lets it escape
the way it lets a conflict error escape). A
non-array argument is the house's compile-time `rego_type_error`
(`internal.template_string: invalid argument(s)`), as in OPA. The arity
mismatch is the same `rego_type_error` in OPA; this leaf does not add it,
the house's catalogue check reports it.

## Errors

| case | code | message |
|---|---|---|
| empty expression `{}` | `rego_parse_error` | `empty template-string expression` |
| unterminated template | `rego_parse_error` | `non-terminated string` |
| `\}` in the quoted form | `rego_parse_error` | `invalid escape \}` |
| newline in the quoted form | `rego_parse_error` | (the lexer's newline message) |
| `=` / `:=` inside an expression | `rego_parse_error` | `unexpected unification ('=')` / `unexpected assignment (':=')` |
| `not` / `some` inside an expression | `rego_parse_error` | (the parser's `unexpected token` message) |
| `;` inside an expression | `rego_parse_error` | `expected } to end template string expression` |
| `div` by zero inside a part, strict | `eval_builtin_error` | `div: divide by zero` |
| multi-element set to the builtin | `eval_conflict_error` | `template-strings must not produce multiple outputs` |
| array/object to the builtin | `eval_internal_error` | `illegal argument type: array\|object` |
| non-array to the builtin | `rego_type_error` | `internal.template_string: invalid argument(s)` |

Only the code is compared by the conformance runner, not the message.

## Known limits

- **A `with` on a template part does not survive the modules stage.**
  The part's `with` field is dropped when the part term is resolved
  (`resolveTerm` returns a fresh term without it), so `$"foo {a with
  input as {"a": 42}}"` renders `foo <undefined>` instead of `foo 42`
  (ex21/ex45). Fixing that is L029-with-docs' work (its stage owns the
  resolution of `with` modifiers), not this leaf's: this leaf owns no
  file under `src/compiler/`.
- **Only the first `with` on a literal applies at the head.**
  The core's `evalWith` applies `literal.with.slice(0, 1)`, so a literal
  with two `with` modifiers (`$"..."{a} {b}" with input.a as 42 with
  input.b as "bar"`) renders only the first replacement (ex22/ex46), and
  a later `with input as ...` does not override an earlier one
  (ex23/ex47, where OPA drops the `a` field). Also L029's.
- **A part that is a non-bare expression with an unbound variable does
  not match in a function argument.** `$"{x + 1}"` as an argument, with
  `x` bound only in the body, renders `<undefined>` at match time and
  never matches, where OPA's compiler rewrite evaluates it with the
  body's `x`. Bare-variable holes (`$"{x}"`, `$"{x}-{x}"`) do match.
  The general case needs the compiler rewrite, which is not this leaf's.
- **Comprehensions inside a template expression parse as the head
  parses them.** `[x | some x in a]` inside `$"..."` gives the same
  `rego_parse_error` (`unexpected token "some"`) as the same comprehension
  outside a template, because L024/L026/L027/L028 are not landed; the
  `|` is read as the head's infix operator and the fallback collection
  parse fails on `some`. Once those leaves land, the expression parser
  parses them the same way the body parser does.
- **Self-referential unification is not flagged unsafe at the head.**
  `x = $"{\nx\n}"` renders `x = "<undefined>"` here, where OPA reports
  `rego_unsafe_var_error` (`var x is unsafe`). The gap is the safety
  stage's, not this leaf's: the head gives the same non-error answer for
  `x = [x]`, `x = {"a": x}` and `x = count(x)` (empty result there),
  where OPA reports the same unsafe error. A template only makes the gap
  visible as a row, because an undefined part renders as text instead of
  leaving the query undefined. Fixing the safety check belongs to the
  modules/safety stage.
- **Surrogate pairs follow the house's string behaviour.** A template
  part's text goes through the house's `toWellFormed` string handling,
  as every other string does; no template-specific handling was added.

## Verification

- `node --test test/L036-interpolation.js`: 13/13.
- `node tools/run.mjs --cases examples`: 2172 cases, 692 results / 1480
  errors (head baseline 651 / 1521), 0 internal errors, 57 records
  changed, 0 regressions. The 3 non-L036 changes are improvements:
  L038-arith ex42/ex43 now return their results (`sum: 43` and
  `<sum>\n  43\n</sum>` — they were waiting on L036), and
  L047-array-concat-slice ex12 moves from `not implemented:
  L036-interpolation` to `not implemented: L047-array-concat-slice`.
- Of the 54 public L036 examples, 33 match their `expect` blocks: the
  27 that need only landed leaves plus L036, and 4 more that pass through
  head fallbacks (ex4, ex20, ex25, ex44 — `every`/`in` and virtual docs).
  Every example that needs only landed leaves passes. The other 21 fail
  identically before and after this leaf for reasons outside it: they
  need L024-some-in or L026/L027/L028 comprehensions (ex7–ex9, ex16–ex19,
  ex31–ex33, ex40–ex43, ex54) or L029-with-docs (ex21–ex23, ex45–ex47).
- Differential test against OPA v1.23.0 (`opa eval`, raw JSON text,
  strict and non-strict, only landed leaves plus L036 constructs;
  harness `~/workspace/makefun/l036-diff.mjs`, kept out of the repo):
  **75/75 cases match** — results (bindings plus expression values,
  keys sorted) or the first error's code, in both modes. The cases cover
  both forms, escapes, rendering, undefined parts, `div` by zero, nested
  templates, parse errors, unsafe variables, direct builtin calls, and
  module/function/`some`-`in`/`every` forms.
