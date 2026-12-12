# L028-object-compr: object comprehensions `{k: v | body}`

Weight 3, wave 2. Parents L014-collections and L012-assign (both landed). No dependency on any
open pull request (L022, L038, L036, L017).

## What it does

`{k: v | body}` builds the object of the body's rows: each row's key term and value term, evaluated
under the env the body yields. The body runs under the variables bound around the comprehension and
binds its own in each row; a row whose key or value term is undefined gives no pair, so a body that
holds no rows builds `{}`.

- Equal keys with equal values are one pair, the first key's spelling standing (`1.0` before `1`,
  as `objectOf` keeps it). Equal keys with different values are OPA's conflict error,
  `eval_conflict_error: object keys must be unique`, fatal strict or not.
- Any value may be a key: numbers, strings, booleans, null, arrays, objects and sets alike.
- A key or value term may itself be a call, a ref, or another comprehension; the body may hold
  `some` declarations, `some x in xs` over arrays and sets, function calls, and nested comprehensions.
- An empty body is a parse error, as OPA's is; a trailing `;` in the body is one too, as the parser
  core's is.

## Files

- `src/lang/object-compr.js` — the whole leaf: `defineSyntax('comprehension', 'object', …)` reads
  the body with the parser core's `parseBody('}')`, and `defineNode('ObjectCompr', …)` evaluates it.
  The parser core hands the first element to the comprehension table only when a `|` follows the
  value term, so `{k: v}` stays L014's object term and `[a | b, c]` keeps `|` as the operator.
- `test/L028-object-compr.js` — 12 tests, expectations measured from OPA v1.23.0.
- `docs/leaves/L028-object-compr.md` — this file.

## Verification

- New tests 12/12; all tests 39/39 (27 existing + 12 new).
- Public examples: 2172 cases, 19 records change, 0 regressions (651 results at head → 658).
  8 of the 9 L028 examples now match OPA exactly; the 9th (ex1) needs L024-some-in, still
  unlanded: its body is `some label, pair in cases`, a key-and-value iteration over an object,
  which the seed's core `evalSomeIn` skips (see below). The other 10 changed records are cases
  of other leaves that use an object comprehension in their modules; they now reach further and
  fail on their own unlanded leaf's stub instead of at the parse.
- Differential harness `~/workspace/makefun/l028-diff.mjs`: 50/52 cases match OPA v1.23.0 letter
  for letter (canonical record texts). The two that differ are the seed's own gaps, in other
  leaves' territory (see below).

## Known limits (not this leaf's)

- **`some k, v in <object>` (L024-some-in).** The seed's core `evalSomeIn` (`src/core/eval.js`)
  skips a key-and-value iteration over an object domain entirely, so a body like
  `some label, pair in cases` yields no rows. OPA binds the key and the value. That literal
  belongs to L024; this leaf does not touch it. Public example ex1 waits on L024.
- **`:=` shadowing inside a body (L012-assign).** The seed keeps a local by its source name, so
  `x := 1` in a comprehension body where `x` is bound outside matches the outer value instead of
  shadowing it, as it does in a rule body. OPA shadows. Same behaviour as the seed's rule bodies;
  fixing it belongs to L012.
- **`not` over a call or a false scalar (L021-not).** The seed's core `evalNot` yields nothing for
  `not false` and for `not <call>`, so `not false` in a body does not hold where OPA says it
  does. `not` is not an ancestor of this leaf; fixing it belongs to L021.
- **Unsafe variables (L031-safety).** With no safety stage landed, a key or value variable the
  body never binds makes its term undefined and the row skipped, where OPA reports
  `rego_unsafe_var_error`. Cases of this leaf never rely on that.
- **Zero-argument functions are complete rules in OPA.** `f() := 1` defines the value `data.t.f`,
  and `data.t.f()` is `rego_type_error: undefined function data.t.f`. The seed parses `f()` as a
  function; that is the parser's (L003) and functions' (L011) territory, not this leaf's.
