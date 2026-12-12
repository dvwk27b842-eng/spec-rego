// L017-else: complete rules with `else` chains (DESIGN.md "Rules and documents"). The
// complete leaf's stopgap follows one else branch alone; this wrapper takes over a rule
// set whose rules carry a chain, and answers it the way OPA does: each definition gives
// the values of its first defined branch, the definitions must agree on one value, and
// a conflict names the value and the branch that gave it, by its own line. A rule set
// with no chain is the complete leaf's own answer, untouched.

import { Env } from '../../core/env.js';
import { CODES, regoError } from '../../core/errors.js';
import { refPathText, textOfCapped } from '../../core/text.js';
import { equal } from '../../core/value.js';
import { branchPairs, chainPairs } from './chain.js';

const acceptAll = () => true;

/** The [value, branch] pairs of the definition `rule` under `ctx`: its own head's, or its chain's when it gives none. */
function* definitionPairs(rule, ctx) {
  const env = Env.of(ctx);
  let gave = false;
  for (const pair of branchPairs(rule, env, acceptAll)) {
    gave = true;
    yield pair;
  }
  if (gave) return;
  yield* chainPairs(rule, env, acceptAll);
}

/**
 * The line of the branch `branch` of the rule `top` in `program`: the branch's text,
 * searched in chain order from the rule's own line, so a branch whose text repeats an
 * earlier one's still names its own line.
 */
function branchLine(top, branch, program) {
  const own = top.line ?? 0;
  if (branch === top) return own;
  const source = program?.modules?.[top.module]?.text;
  if (typeof source !== 'string') return own;
  let offset = 0;
  for (let n = 1; n < (top.line ?? 1); n += 1) {
    const nl = source.indexOf('\n', offset);
    if (nl < 0) break;
    offset = nl + 1;
  }
  let cur = top;
  while (cur !== null) {
    const at = source.indexOf(cur.text, offset);
    if (at < 0) return own;
    const line = source.slice(0, at).split('\n').length;
    if (cur === branch) return line;
    offset = at + cur.text.length;
    cur = cur.else;
  }
  return own;
}

/** A conflict naming the value and branch of each differing definition of `rs`. */
function conflictError(rs, ctx, first, differing) {
  const at = ({ value, branch, top }) => `  ${textOfCapped(value, 80)} at module-${branch.module}.rego:${branchLine(top, branch, ctx.program)}`;
  const lines = [first, ...differing].map(at).join('\n');
  return regoError(CODES.evalConflict, `rule ${refPathText(rs.path)} produced conflicting values:\n${lines}`);
}

/** The value of `rs` (in `ctx`) when it is defined, or its default when it is not. */
function computeOne(rs, ctx) {
  const per = rs.rules.map((rule) => ({
    rule,
    pairs: [...definitionPairs(rule, ctx)].map(([value, branch]) => ({ value, branch, top: rule })),
  }));
  const answering = per.find((entry) => entry.pairs.length > 0);
  if (answering === undefined) return fallback(rs, ctx);
  const first = answering.pairs[0];
  const differing = per.flatMap(({ pairs }) => {
    const found = pairs.find(({ value }) => !equal(value, first.value));
    return found === undefined ? [] : [found];
  });
  if (differing.length > 0) throw conflictError(rs, ctx, first, differing);
  return first.value;
}

/** The default of `rs` in `ctx` when it has a usable one, else `undefined`. */
function fallback(rs, ctx) {
  const dflt = rs.default;
  const usable = dflt !== null && rs.rules.length > 0 && dflt.value !== null && dflt.assign;
  return usable ? definitionPairs(dflt, ctx).next().value?.[0] : undefined;
}

/** Whether any rule of `rs` carries an else chain. */
function hasElse(rs) {
  return rs.rules.some((rule) => rule.else !== null);
}

// Rule sets this wrapper is computing, per context: a cycle through them is OPA's recursion error.
const computing = new WeakMap();

/** `baseValue` with `else` chains: a rule set with a chain is answered here, one without is the base answer. */
export function wrapComplete(baseValue) {
  return function completeValue(rs, ctx) {
    if (!hasElse(rs)) return baseValue(rs, ctx);
    let stack = computing.get(ctx);
    if (stack === undefined) {
      stack = [];
      computing.set(ctx, stack);
    }
    if (stack.includes(rs)) {
      const at = stack.indexOf(rs);
      const cycle = [...stack.slice(at), rs].map((s) => refPathText(s.path)).join(' -> ');
      throw regoError(CODES.recursion, `rule ${refPathText(rs.path)} is recursive: ${cycle}`);
    }
    stack.push(rs);
    try {
      const value = computeOne(rs, ctx);
      ctx.cache.set(rs, value);
      return ctx.cache.get(rs);
    } finally {
      stack.pop();
    }
  };
}
