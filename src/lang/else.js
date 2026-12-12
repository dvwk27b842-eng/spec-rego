// L017-else: `else` chains on complete rules and functions (DESIGN.md "Rules and
// documents"). The chain is tried in order until a branch is defined; a later branch
// never runs once one answers. This file registers the chain's values (and, with the
// branch each value came from, its entries), and hands complete rules with a chain to
// the wrapper in else/complete.js — the complete leaf's own evaluator follows one
// else branch alone, and this leaf owns the rest of the chain.

import { defineRule, ruleOf } from '../core/registry.js';
import { chainPairs } from './else/chain.js';
import { wrapComplete } from './else/complete.js';

/** The values of `rule`'s else chain under `env` (a function's argument values `args`, else null). */
export function* elseValues(rule, env, args, accepts) {
  for (const [value] of chainPairs(rule, env, accepts)) yield value;
}

/** The [value, branch] pairs of `rule`'s else chain, each value with the branch that gave it. */
export function* elseEntries(rule, env, args, accepts) {
  yield* chainPairs(rule, env, accepts);
}

defineRule('else', { values: elseValues, entries: elseEntries });

// A complete rule set with an else chain is answered by the wrapper, which follows the
// whole chain; one without is the complete leaf's own answer. `complete` loads before
// this file (src/modules.js), so its entry is here to wrap.
const complete = ruleOf('complete');
if (complete !== null && typeof complete === 'object' && typeof complete.value === 'function') {
  complete.value = wrapComplete(complete.value);
}
