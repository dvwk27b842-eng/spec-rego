// L017-else: the values of an `else` chain (DESIGN.md "Rules and documents"). A rule
// and its else branches are tried in order; the first branch that is defined — its
// body holds and its head gives a value — answers, and the chain stops there. A branch
// whose body or head raises a builtin error is not defined in non-strict mode (the
// error is set aside, as the evaluation core does for a builtin call); in strict mode
// the error stops the query. Any other error stops the query at once, strict or not.
// A branch's values come with the branch that gave them, so a conflict names the
// branch's own line.

import { Env } from '../../core/env.js';
import { CODES, RegoError } from '../../core/errors.js';
import { evalBody, evaluate } from '../../core/eval.js';

/** Whether `err` is a builtin error the evaluation core sets aside. */
function isBuiltinError(err) {
  return err instanceof RegoError && (err.code === CODES.evalType || err.code === CODES.evalBuiltin);
}

// A builtin error on `ctx` is set aside, or thrown at once when the query is strict.
function setAside(ctx, err) {
  ctx.builtinErrors.push(err);
  if (ctx.strict) throw err;
}

/** The values `accepts` takes: every value when it is not given. */
const acceptAll = () => true;

/**
 * The [value, branch] pairs of the one branch `branch` under `env`: its head's values
 * under each env of its body (`true` for a head without one), only those `accepts`
 * takes. A builtin error in the body, or in one env's head, gives that env nothing.
 */
export function* branchPairs(branch, env, accepts = acceptAll) {
  const ctx = env.ctx;
  try {
    for (const e of evalBody(branch.body, env)) {
      if (branch.value === null) {
        if (accepts(true)) yield [true, branch];
        continue;
      }
      try {
        for (const [value] of evaluate(branch.value, e)) {
          if (accepts(value)) yield [value, branch];
        }
      } catch (err) {
        if (!isBuiltinError(err)) throw err;
        setAside(ctx, err);
      }
    }
  } catch (err) {
    if (!isBuiltinError(err)) throw err;
    setAside(ctx, err);
  }
}

/**
 * The [value, branch] pairs of `rule`'s else chain under `env`: the first branch
 * that gives an accepted value, in chain order, each value with its branch.
 */
export function* chainPairs(rule, env, accepts = acceptAll) {
  let branch = rule.else;
  while (branch !== null) {
    let gave = false;
    for (const pair of branchPairs(branch, env, accepts)) {
      gave = true;
      yield pair;
    }
    if (gave) return;
    branch = branch.else;
  }
}
