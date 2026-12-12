// Rendering for L036-interpolation: a template's parts into its string, and the builtin behind it.
//
// A part renders as its text: a string as it is, every other value as textOf writes it (a number as its text,
// a collection in compare order). The Template node's evaluator renders this way. The builtin
// `internal.template_string` answers a direct call as OPA's own builtin does: a set part yields its elements —
// none rendering `<undefined>`, more than one conflicting — and an array or an object part is not one OPA renders
// (its own `eval_internal_error`, fatal in both modes).

import { CODES, regoError } from '../../core/errors.js';
import { operandOf } from '../../core/operands.js';
import { textOf } from '../../core/text.js';
import { isArray, isObject, isSet } from '../../core/value.js';

/** The text of one part value: a string as it is, every other value as textOf writes it. */
export function renderPart(v) {
  return typeof v === 'string' ? v : textOf(v);
}

/** The text of the values `values`: a string as it is, every other value as textOf writes it. */
export function renderParts(values) {
  let out = '';
  for (const v of values) out += renderPart(v);
  return out;
}

/** `internal.template_string`: `(array[any]) => string`. */
export function templateString([arr]) {
  operandOf('internal.template_string', 1, arr, 'array');
  let out = '';
  for (const v of arr) {
    if (isSet(v)) {
      const elems = v.values();
      if (elems.length === 0) out += '<undefined>';
      else if (elems.length > 1) {
        throw regoError(CODES.evalConflict, 'template-strings must not produce multiple outputs');
      } else out += textOf(elems[0]);
    } else if (isArray(v) || isObject(v)) {
      throw regoError(CODES.evalInternal, `illegal argument type: ${isArray(v) ? 'array' : 'object'}`);
    } else {
      out += typeof v === 'string' ? v : textOf(v);
    }
  }
  return out;
}
