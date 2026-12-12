// L026-array-compr: Array comprehensions `[t | body]`. Its row is in DESIGN.md "Leaves".
//
// The body runs under the variables bound around the comprehension and binds its own in each row it yields; a row
// whose term is undefined gives no element. Elements keep the body's row order, duplicates included, so a body
// that holds no rows builds `[]`. An empty body is a parse error, as OPA's is, and a trailing `;` in the body is
// one too, as the parser core's is.

import { evalBody, evaluate } from '../core/eval.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { arrayOf } from '../core/value.js';

/** The array comprehension whose term is `first` and whose `|` is read: `[t | body]`. */
function parseArrayCompr(p, first, open) {
  if (p.at(']')) p.fail('unexpected ] token');
  const body = p.parseBody(']');
  return { kind: 'ArrayCompr', text: p.text(open), term: first, body };
}

// The array of the body's rows: each row's term value, in row order, duplicates kept. The body runs whole
// before the one value is yielded, as the array is built from every row.
function* evalArrayCompr(node, env) {
  const items = [];
  for (const e of evalBody(node.body, env)) {
    for (const [v] of evaluate(node.term, e)) {
      items.push(v);
    }
  }
  yield [arrayOf(items), env];
}

defineSyntax('comprehension', 'array', parseArrayCompr);
defineNode('ArrayCompr', evalArrayCompr);
