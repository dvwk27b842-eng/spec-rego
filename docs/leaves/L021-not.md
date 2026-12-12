# L021-not: Negation: `not expr`, undefined as true

Weight 2, wave 2. Parent L012-assign (landed). No dependency on any open pull request
(L022, L038, L036, L017, L028).

## What it does

`not <expr>` holds exactly when the inner expression yields nothing — is undefined, or is
false. That is OPA's `evalNot`: it evaluates the complemented expression in a child eval and
holds when the child is not defined. The seed's `evalNot` had a deliberate gap — it refused
`not <call>` and `not false` outright — so this leaf intercepts the `Not` literal kind and
implements the full negation, and registers the `not` literal syntax.

- `not <expr>` for any expression the parser core's fallback reads: a term, a call,
  `x = y` / `x := y`, `not (expr)` for a plain expression, a set or object term. The
  fallback does the parsing; this leaf's parse function only adds the explicit-body form
  and otherwise throws not-implemented so the fallback runs.
- `not { body }`, an explicit body, as a negated `And` literal (the core evaluates an `And`
  as its two sides in order, so the negated `And` holds exactly when the body yields
  nothing). OPA enables this form only under `import future.keywords` (bare, or `.not`) or
  `import rego.v2`; without that import `{...}` after `not` is a set or object term, as the
  fallback reads it. The bare `future.keywords` import is not recorded in the parser's
  `logic` set (only `.and` / `.or` and `rego.v2` are), so the parse function scans the
  module's tokens for the import — imports precede the rules, and `import` is a reserved
  keyword, so the sequence cannot occur inside a string or a rule body. A query has no
  imports, so `not {` in a query is always a set or object term. An empty body with the
  import is OPA's parse error, `found empty body`; without it, `not {}` is the empty set,
  which is truthy, so the negation fails.
- A builtin error inside the negation: non-strict it makes the inner undefined, so
  `not 1/0` holds; strict it is the query's error, so `not 1/0` is
  `eval_builtin_error: div: divide by zero`. The core's simple builtins (`div`, `rem`, …)
  throw a builtin error instead of recording it the way `evalBuiltinCall` does, so the
  intercept records it here in non-strict mode and rethrows in strict mode.
- `not` with `with`: the core dispatches `With` before `Not`, so the replacement applies
  inside the negation.
- The `Not` node is registered too (a body, OPA's shape: it holds when the body yields
  nothing), though no parser output constructs one yet — the explicit-body form is a
  negated `And`.

## What it does not do (other leaves')

- Body reordering for safety is L031-safety's: `not a = f(1); a = f(2)` stays
  `rego_unsafe_var_error: var a is unsafe` (OPA reorders and answers 2). Bodies run in
  source order until L031 lands.
- `and` / `or` and `not (...)` grouping are L037-logic-ops': `not (input.a or input.b)` is
  still a parse error, and the bare `future.keywords` import does not enable `and` / `or`
  in the seed (only `.and` / `.or` and `rego.v2` do), so the `and` / `or` parts of the
  public `not`-body example stay failing until L037 lands.
- The compiler's hoisting of dynamic terms out of a negated expression is not
  implemented (OPA's `rewriteDynamics` / `rewriteExprTerms`, a general compiler rewrite
  the design does not assign to this leaf): a builtin error or an undefined ref nested
  inside the negated expression fails the enclosing body in OPA, so `not 1/0 == 1`,
  `not {input.a}`, `not [input.a]` and `not {"k": input.a}` do not hold in OPA while this
  leaf holds them. In a query, OPA also hoists a ref out of an `==` operand
  (`not input.missing == 1` does not hold as a query); in a module it does not, because
  modules rewrite `==` to `=` first — the module form holds here, as in OPA.
- The seed's safety check does not walk a negated non-`Expr` literal, so an unbound
  variable inside `not { body }` is not reported unsafe (OPA: `var x is unsafe`); that
  check belongs to L031's safety stage.
- The seed has no type checker (L035-type-check), so `not [1,2][5]` holds here while OPA
  reports `rego_type_error: undefined ref: [1, 2][5]`.

## Verification

- `test/L021-not.js` — 14 tests, expectations measured from OPA v1.23.0.
- `~/workspace/makefun/l021-diff.mjs` — 71 self-written cases (query and module) against
  OPA v1.23.0, compared as canonical records: **63 match**. The 8 that differ are the
  gaps listed above (5 hoisting, 1 query `==` hoisting, 1 L031 reordering, 1 negated-And
  safety; the `[1,2][5]` type error is L035's).
- `node tools/run.mjs --cases examples`: 2172 cases, 650 results / 1522 errors (head:
  651 / 1521). 24 records changed against the head baseline: **17 newly match OPA**
  (L021-not.ex4, L023-in.ex16, L025-every.ex22, L029-with-docs.ex18,
  L037-logic-ops.ex138–144, L038-arith.ex10/ex34/ex35, L057-trim.ex14/ex3/ex6 — every one
  lists L021-not in its `needs`), **0 regressions**, and 7 that still miss because they
  call an unlanded builtin inside `not` (`round`, `to_number`, `format_int`, `max`,
  `concat`, `units.parse`, `units.parse_bytes` — they were already failing at head, now
  with the unlanded leaf's not-implemented error instead of an empty result).
- Public L021 examples: 12/14 match (ex4 newly passes; ex12 needs L031 reordering, ex13
  needs L037 for its `and` / `or` parts — its `not { input.a; input.b }` body part now
  parses and holds).
- House quality gate (`tools/gate/gate.mjs` runGate, against the pristine head): **ok**,
  0 ESLint errors, 0 warnings, 0 dependency-cruiser violations, 0% duplication (107 new
  lines). The local `scripts/gate-check.mjs` screen still flags one false positive: its
  side-effect-import regex matches the string literal `'import'` in the token scan
  (`t[i].value !== 'import'`); the script flags the seed's own `src/eval/eval.js` the
  same way, and the real gate does not.

## Files

- `src/lang/not.js` — the whole leaf: `defineSyntax('literal', 'not', …)`,
  `defineNode('Not', …)`, `intercept('literal', 'Not', …)`.
- `test/L021-not.js` — 14 tests, expectations measured from OPA v1.23.0.
- `docs/leaves/L021-not.md` — this file.
