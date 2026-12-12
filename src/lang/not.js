// L021-not: Negation: `not expr`, undefined as true. Its row is in DESIGN.md "Leaves". The seed's stub: everything it
// registers throws this leaf's not-implemented RegoError; the leaf's pull request replaces it whole.
//
// `not <expr>` holds exactly when the inner expression yields nothing (is undefined, or is false): OPA's
// `evalNot` evaluates the complemented expression in a child evaluation and holds when it is not defined. The seed's
// `evalNot` had a deliberate gap — it refused `not <call>` and `not false` outright — so this leaf intercepts
// the 'Not' literal kind and implements the full negation. The syntax is `not <expr>` exactly as the parser
// core's fallback reads it, plus the explicit-body form `not { body }` (a negated `And` literal) that OPA
// enables under `import future.keywords` (bare, or `.not`) or `import rego.v2`. Without that import, `{...}`
// after `not` is a set or object term, as the fallback reads it.
//
// Out of scope, left to their leaves: body reordering for safety (L031-safety — `not a = f(1); a = f(2)` stays
// `var a is unsafe`), `and` / `or` and `not (...)` grouping (L037-logic-ops), and the compiler's hoisting of
// dynamic terms out of a negated expression (OPA's rewriteDynamics / rewriteExprTerms: a builtin error or an
// undefined ref nested inside the negated expression fails the enclosing body, so `not 1/0 == 1` and
// `not {input.a}` do not hold in OPA while this leaf holds them — see docs/leaves/L021-not.md). One more
// seed gap this leaf works around, not fixes: the core's simple builtins (`div`, `rem`, ...) throw a builtin
// error instead of recording it the way `evalBuiltinCall` does, so a builtin error in the negated expression
// would escape as the query's error in non-strict mode; the intercept below records it and holds, as OPA does.

import { CODES, notImplemented, RegoError } from '../core/errors.js';
import { evalBody, evalLiteral, intercept } from '../core/eval.js';
import { defineNode, defineSyntax } from '../core/registry.js';

const LEAF = 'L021-not';

function tokVal(t, i) {
  return i < t.length ? t[i].value : undefined;
}

/**
 * Whether this file enables the explicit-body form `not { ... }`: OPA enables it under `import
 * future.keywords` (bare, or `.not`) or `import rego.v2`. Without it, `{...}` after `not` is a set or
 * object term. The bare `future.keywords` import is not recorded in the parser's `logic` set (only
 * `.and` / `.or` and `rego.v2` are), so this scans the source's tokens for the import: imports precede
 * the rules, and `import` is a reserved keyword, so the sequence cannot occur inside a string or a rule
 * body. A query has no imports, so `not {` in a query is always a set or object term.
 */
function notBodyEnabled(p) {
  const t = p.tokens;
  for (let i = 0; i + 3 < t.length && i < p.pos; i += 1) {
    if (t[i].type !== 'keyword' || t[i].value !== 'import') continue;
    if (tokVal(t, i + 1) === 'rego' && tokVal(t, i + 2) === '.' && tokVal(t, i + 3) === 'v2') return true;
    if (tokVal(t, i + 1) === 'future' && tokVal(t, i + 2) === '.' && tokVal(t, i + 3) === 'keywords') {
      if (tokVal(t, i + 4) !== '.') return true;
      if (tokVal(t, i + 5) === 'not') return true;
    }
  }
  return false;
}

/**
 * Parses `not ...` (the `not` token was consumed by the parser core). An explicit body `not { ... }`
 * is parsed only when the program enables it, as an `And` literal, negated: the core evaluates an
 * `And` as its two sides in order, so the negated `And` holds exactly when the body yields nothing.
 * Every other form — a term, a call, `x = y`, `not (expr)`, a set or object term — is the fallback
 * literal parser's, so this throws not-implemented and the core re-parses it as `not <expr-literal>`.
 */
function parseNot(p, start) {
  if (p.at('{') && notBodyEnabled(p)) {
    p.next();
    const body = p.parseBody('}');
    if (body.length === 0) p.fail('found empty body');
    return {
      kind: 'And',
      text: p.text(start),
      left: body.slice(0, 1),
      right: body.slice(1),
      negated: true,
      with: [],
    };
  }
  throw notImplemented(LEAF);
}

/** Whether `err` is a builtin error of the kind OPA records and swallows in non-strict mode. */
function isBuiltinEvalError(err) {
  return err instanceof RegoError && (err.code === CODES.evalBuiltin || err.code === CODES.evalType);
}

/**
 * The full negation: hold (yield the env) exactly when the inner, un-negated literal yields nothing.
 * A builtin error inside the inner is the inner's own business — non-strict it makes the inner
 * undefined (so `not 1/0` holds), strict it is the query's error (so `not 1/0` is eval_builtin_error) —
 * exactly as the core's builtin handling does for any expression.
 */
function* evalNotLeaf(literal, env, _next) {
  const inner = { ...literal, negated: false };
  const it = evalLiteral(inner, env)[Symbol.iterator]();
  let any;
  try {
    any = !it.next().done;
  } catch (err) {
    if (isBuiltinEvalError(err)) {
      if (env.ctx.strict) throw err;
      env.ctx.builtinErrors.push(err);
      any = false;
    } else {
      throw err;
    }
  }
  if (any) {
    it.return?.();
    return;
  }
  yield env;
}

/** A `Not` node (a body, OPA's shape) holds exactly when its body yields nothing. No parser output
 * constructs one yet — the explicit-body form is a negated `And` — but the leaf's row owns the node. */
function* evalNotNode(node, env) {
  const it = evalBody(node.body ?? [], env)[Symbol.iterator]();
  const any = !it.next().done;
  it.return?.();
  if (!any) yield env;
}

defineSyntax('literal', 'not', parseNot);
defineNode('Not', evalNotNode);
intercept('literal', 'Not', evalNotLeaf);
