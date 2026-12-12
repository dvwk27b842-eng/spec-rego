// L028-object-compr: Object comprehensions `{k: v | body}` and their key conflict. Its row is in DESIGN.md "Leaves".
//
// The body runs under the variables bound around the comprehension and binds its own in each row it yields; a row
// whose key or value term is undefined gives no pair. Equal keys with equal values are one pair, the first key's
// spelling standing; equal keys with different values are OPA's conflict error, `object keys must be unique`. An
// empty body is a parse error, as OPA's is, and a trailing `;` in the body is one too, as the parser core's is.

import { CODES, regoError } from '../core/errors.js';
import { evalBody, evaluate } from '../core/eval.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { equal, keyOf, objectOf } from '../core/value.js';

/** The object comprehension whose key and value terms are `first` and whose `|` is read: `{k: v | body}`. */
function parseObjectCompr(p, first, open) {
  const [key, value] = first;
  if (p.at('}')) p.fail('unexpected } token');
  const body = p.parseBody('}');
  return { kind: 'ObjectCompr', text: p.text(open), key, value, body };
}

// The object of the body's rows: each row's key and value, equal keys once, a conflict when one key takes two
// values. The body runs whole before the one value is yielded, as the object is built from every row.
function* evalObjectCompr(node, env) {
  const seen = new Map();
  for (const e of evalBody(node.body, env)) {
    for (const [k, e1] of evaluate(node.key, e)) {
      for (const [v] of evaluate(node.value, e1)) {
        const id = keyOf(k);
        const prev = seen.get(id);
        if (prev === undefined) {
          seen.set(id, [k, v]);
        } else if (!equal(prev[1], v)) {
          throw regoError(CODES.evalConflict, 'object keys must be unique');
        }
      }
    }
  }
  yield [objectOf([...seen.values()]), env];
}

defineSyntax('comprehension', 'object', parseObjectCompr);
defineNode('ObjectCompr', evalObjectCompr);
