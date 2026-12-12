# L022-some — `some x, y`: declared locals and their scope

Weight 2, layer `lang`, parent L012-assign. Main file `src/lang/some.js`;
tests `test/L022-some.js`. All expected outcomes are OPA v1.23.0's, checked with
`~/workspace/makefun/tools/opa` (`opa eval --format json`).

## What `some` is

A `some` declaration is a compile-time statement, not an expression. It declares
one or more variables as locals of the body it stands in:

- `some x` — one variable; `some x, y` — several, comma-separated.
- `some x in xs` is not this leaf: the parser hands over to the `some in` entry
  (L024-some-in) when `in` follows the variables. The handover call is
  `someIn(p, start, vars)` — the parser, the `some` keyword token, and the
  variables already read — and that leaf reads the domain from there. Until
  L024 lands, the handover throws its not-implemented error and the parser's
  fallback reads the form, as before.
- OPA takes no `with` modifier on a `some` declaration
  (`some x with input as 1` is `rego_parse_error`, "unexpected with keyword");
  this leaf's parser refuses it.

## What the leaf does

1. **Parse** (`defineSyntax('literal', 'some', parseSome)`): reads the variable
   names, hands over on `in`, refuses `with`. Before this leaf the stub threw
   not-implemented and the parser's fallback read the form; the leaf's parser
   reads it the same way, so no accepted program changes shape.
2. **Node** (`defineNode('Some', ...)`): a `Some` node as a term has no value —
   a declaration is not something that evaluates. The parser never puts one in
   term position; the registration is here so the node kind is complete.
3. **Compile-time removal** (`afterStages`): once every stage has passed, every
   `Some` literal leaves the compiled program — the query and every rule body,
   including nested bodies. OPA's compiler drops a `some` declaration once its
   variables are declared, so it never shows in a query's expressions and never
   reaches evaluation. The `locals` stage (L012) has already declared the
   variables and reported their errors by then, and a `Some` literal evaluates
   to its environment unchanged, so removing it changes nothing else.
   `SomeIn` nodes are not removed: `some x in xs` is an expression OPA shows.
4. **`some _`** (`afterStages`, before the removal): OPA reports
   `declared var _ unused` for a `some` wildcard, which can never be used —
   each `_` is a fresh variable — while the `locals` stage never reports it.
   The finisher raises it when no other error of the program stands in its
   way. A named unused variable is still reported first by the `locals` stage
   when one stands before it, as OPA does.

Everything else about `some` already lived in the parent leaf and still does:
the `locals` stage declares the variables (a local of its body, renamed apart
from every other name), reports `declared var <x> unused`, and refuses `:=`
on one (`var <x> declared above`); the safety check reports an unbound one
(`var <x> is unsafe`).

## What this leaf does not do

- **Reordering** (`foo == input.foos[foo]` with `foo` unbound on the left).
  That is L031-safety, which is not among this leaf's ancestors: a leaf whose
  programs need reordering has L031 among its ancestors, and L022 does not.
  Public example `L022-some.ex2` (`p := foo if { some foo; foo ==
  input.foos[foo] }`, input `{"foos":[2,1,0]}`, expected `[{"x":1}]`) still
  returns `[]` on this head and will pass once L031 lands. The same pattern
  with the reference first (`input.foos[foo] == foo`) or with unify
  (`foo = input.foos[foo]`) already works.
- **The query-only `var _ is unsafe` error.** In a query, OPA reports an extra
  `var _ is unsafe` alongside an unsafe variable inside a call or a bare
  variable expression (`some x; x`, `foo == 1`, `foo < 1`). The seed reports
  only the named variable. This does not need chasing: OPA's own order of the
  two errors is non-deterministic — the same `foo == 1` query reports
  `[foo, _]` on one run and `[_, foo]` on the next (Go map iteration) — so no
  stable hidden case can depend on which comes first. That `_` comes from
  OPA's query capture rewrite, not from `some`, and belongs to the safety
  check (L004-modules), not to this leaf.
- **`some _, x` and `some _, _`.** OPA reports `declared var _ unused` first
  for the former and twice for the latter; the seed reports `declared var x
  unused` and `var _ declared above` instead. Both come from the parent
  leaves' checks (`src/compiler/modules/calls.js`, `src/lang/assign/scopes.js`),
  which run before this leaf's finisher and are outside its owned paths.

## Verification

- `node --test test/L022-some.js`: 9 tests pass.
- `node tools/run.mjs --cases examples`: L022-some.ex1 and ex3 pass; ex2 fails
  as before (L031, above). No other example changes against the head baseline
  (2172 cases).
- `node scripts/gate-check.mjs` (from the Rego skill): `src/lang/some.js` passes
  clean. `test/L022-some.js` flags only its `node:assert/strict` and `node:test`
  imports — the same flag the landed `test/L011-functions.js` and
  `test/L012-assign.js` get, because the gate's relative-import rule is a `src/`
  rule and test files use Node's built-in test runner by convention.
