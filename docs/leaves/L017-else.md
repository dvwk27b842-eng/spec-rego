# L017-else: `else` chains on complete rules and functions

Weight 3, layer `lang`, wave 2. Parents L007-complete and L011-functions
(both landed). Owns `src/lang/else.js`, `src/lang/else/**`,
`test/L017-else.js`, this file. Also touches `src/core/definitions.js`
(values travel with the branch that gave them),
`src/core/rule-values.js` (one word: `lineOf` is exported), and
`src/lang/functions.js` (a call's output argument is the `accepts` that
decides whether a value counts).

## What it does

Implements `else` chains the way OPA does. A rule and its else branches are
tried in order; the first branch that is defined — its body holds and its
head gives a value — answers, and the chain stops there. A later branch
never runs once one answers, and there is no limit on the number of else
clauses. This holds for complete rules and for functions, whose definitions
must still agree on one value.

A branch is defined by more than its body holding. Measured against OPA
v1.23.0, a branch also counts when its head is undefined, or when its head
or body raises a builtin error: the chain moves on to the next branch.
Only a builtin error is set aside this way; any other error stops the
query at once. In strict mode a builtin error stops the query instead of
falling through. A value a function call's output argument refuses counts
as not given, so the chain is retried: `f(x) := 1 if { x == 1 } else := 2`
called as `f(1, 2)` answers `true`.

## How it is built

- `src/lang/else/chain.js` is the shared chain evaluator. `branchPairs`
  yields the `[value, branch]` pairs of one branch under an env: its head's
  values under each env of its body (`true` for a head without one), only
  those `accepts` takes. A builtin error in the body, or in one env's head,
  is set aside on the context (thrown at once when strict) and gives that
  env nothing. `chainPairs` walks the chain in order and stops at the first
  branch that gives an accepted value.
- `src/lang/else.js` registers the chain's `values` (bare values, the
  DESIGN contract) and `entries` (the `[value, branch]` pairs), then hands
  complete rules with a chain to the wrapper: `complete` loads before this
  file, so its entry is here to wrap. A rule set with no chain is the
  complete leaf's own answer, untouched.
- `src/lang/else/complete.js` is the complete-rule wrapper. It replicates
  the complete leaf's `computeOne` exactly — per-definition values, the
  first answering definition's first value as candidate, each definition's
  first differing value as a conflict, the default when nothing answers —
  but with `[value, branch]` pairs, so a conflict names the branch's own
  line. It routes the result through `ctx.cache.set` / `ctx.cache.get` so
  the default leaf's cache-set substitution still applies, and it keeps a
  per-context stack of rule sets it is computing so a cycle through a chain
  is OPA's recursion error, worded like the complete leaf's.
- `src/core/definitions.js` now yields `[value, branch]` pairs from
  `definitionValues`: the main head's values paired with the rule itself,
  the chain's via a `chainPairs` helper that prefers the else leaf's
  `entries`, then its `values` (paired with the rule), then the first branch
  alone (paired with that branch) when the leaf has not landed. It also
  guards the head: a builtin error in the head or body is set aside and
  the chain is tried next, which the head's `headValues` never did.
  `agreedValue` and `conflicting` unpack the pairs; a conflict's line
  comes from `lineOf`, so a function conflict names the else branch's line
  too. `headValues` itself still yields bare values, unchanged, for the
  default leaf.
- `src/lang/functions.js` threads the call's output argument through as
  `accepts`: a value the output term cannot take is not the call's answer,
  so the definition's chain is retried before the call is judged. Without
  an output argument every value is accepted, as before.

## Conflict lines

The house check compares the sha256 of each case's full record text, so a
conflict message must match OPA exactly, including the line numbers of the
branches that gave the values. The parser sets no `line` on else rules,
so a branch's line is resolved by searching the module source for the
branch's `text` — in chain order, from the top-level rule's own line, so a
branch whose text repeats an earlier one's still names its own line
(`src/lang/else/complete.js` `branchLine`; `src/core/rule-values.js`
`lineOf` does the first occurrence for function conflicts). Verified:
`ex1` now reads `true at module-0.rego:11` / `false at
module-0.rego:17` (head: 7/13), `ex3` reads `1` and `2` both at
`module-0.rego:11` (head: 9/9), matching OPA v1.23.0 exactly.

## Verification

- New tests `test/L017-else.js`: 16 tests, all pass; full suite 43/43
  (the head's 27 plus these 16).
- `node tools/run.mjs --cases examples`: 651 results, 1521 errors, 0
  internal errors — the same counts as head. 15 records change, all in
  `L017-else`, 0 regressions elsewhere: ex7, ex15, ex18, ex19, ex24, ex26,
  ex29, ex32 go from `[]` to their values; ex1, ex2, ex3, ex13, ex14,
  ex16, ex17 keep their conflicts with corrected line numbers.
- OPA differential harness `~/workspace/makefun/l017-diff.mjs`: **54 pass,
  0 fail** (query+module cases, canonical results or the first error's
  code and full message, OPA v1.23.0). It covers the public examples
  verbatim, chain order, undefined and builtin-error fallthrough in heads
  and bodies, strict mode, conflicts with exact lines (including duplicate
  else texts and set iteration in an else head), defaults beside else,
  recursion through a chain, and function chains with output-argument
  retries.
- Gate-check: clean for `src/lang/else.js`, `src/lang/else/chain.js`,
  `src/core/definitions.js`, `src/lang/functions.js`. The local script
  flags `src/lang/else/complete.js` for "banned global used: module", but
  that is its naive regex matching the `.module` property access in
  `top.module` — the head's own `src/core/rule-values.js` fails the same
  check for `rule.module`, and the house gate passed it. (It likewise
  flags every test file's `node:` imports, including the head's
  `test/L011-functions.js`; the import rule is for `src/`.)

## Known limits

- **Keyword ref-heads are out of scope (L003-parser).** Public examples
  ex20–ex23, ex25, ex27, ex28, ex30, ex31 still fail to parse, as at head:
  `default.foo`, `import.foo`, `every.foo`, `false.foo`, `not.foo`,
  `null.foo`, `some.foo`, `true.foo` as ref segments, and a leading `else`
  after rule `p` being consumed as `p`'s chain (ex21). Fixing any of these
  needs `src/parser/*`, which is neither this leaf's owned paths nor
  `src/core/**`. The `[]` keyword cases (ex18 `as`, ex19 `contains`, ex24
  `if`, ex26 `in`, ex29 `package`, ex32 `with`) parse fine and are fixed by
  this leaf.
- **`not` on a literal is a head gap.** `p := 1 if { not false }` gives
  `[]` at head and after this leaf; OPA gives 1. Not this leaf's paths.
- **Safety: a head variable must be bound in each branch's own body.**
  `p := x if { x := 5; false } else := x` and `p := x if { false } else :=
  x if { x := 6 }` are both `rego_unsafe_var_error` in OPA and here; only
  binding `x` in both bodies (`p := x if { x := 5; false } else := x if {
  x := 6 }`, answering 6) is accepted. This is the compiler's safety
  check, unchanged by this leaf.
- **`with` on template parts and in else bodies** is L029's work; `with`
  in an else body inherits whatever the head does today.
