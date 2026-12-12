// The text of values, and the Template node evaluator, for L036-interpolation.
//
// A template renders its parts in order: a literal string as it is, a term's value as textOf writes it (a string
// as itself, a number as its text, a collection in compare order), and a part that yields nothing as the text
// `<undefined>` — the template still yields, as OPA renders an undefined part. A part that yields several values
// yields the template once per combination, left to right, on open iterators, so a template of any length costs
// no stack. A `with` after a part's term applies to that part's evaluation alone, under a derived context, as a
// literal's `with` does; the env comes back under the caller's context.

import { evaluate } from '../../core/eval.js';
import { CODES, RegoError } from '../../core/errors.js';
import { equal, isObject, isString, objectOf } from '../../core/value.js';
import { renderPart, renderParts } from './render.js';

const UNDEFINED = '<undefined>';

function isBuiltinEvalError(err) {
  return err instanceof RegoError && (err.code === CODES.evalType || err.code === CODES.evalBuiltin);
}

// The core's setAtPath, unexported: the document with `value` at `path`, new objects on the way.
function setAtPath(doc, path, value) {
  if (path.length === 0) return value;
  const [head, ...rest] = path;
  const pairs = isObject(doc) ? doc.entries().filter(([k]) => !equal(k, head)) : [];
  const child = isObject(doc) ? doc.get(head) : undefined;
  pairs.push([head, setAtPath(child, rest, value)]);
  return objectOf(pairs);
}

// The [value, env] pairs of `term` under `env` with `mods` applied to the evaluation alone: each modifier's
// value read, the target document replaced at its ground path, the term read under the derived context and the
// env handed back under the caller's.
function* evalWithTerm(term, mods, env) {
  function* apply(index, ctx, e) {
    if (index === mods.length) {
      for (const [v, e2] of evaluate(term, e.withContext(ctx))) yield [v, e2.withContext(env.ctx)];
      return;
    }
    const { target, value } = mods[index];
    for (const [v, e2] of evaluate(value, e)) {
      const path = target.path.map((s) => (s.kind === 'Scalar' ? s.value : undefined));
      if (path.includes(undefined)) continue;
      let next;
      if (target.head.name === 'input') next = ctx.derive({ input: setAtPath(ctx.input, path, v) });
      else if (target.head.name === 'data') next = ctx.derive({ data: setAtPath(ctx.data, path, v) });
      else continue;
      yield* apply(index + 1, next, e2);
    }
  }
  yield* apply(0, env.ctx, env);
}

// The [value, env] pairs of one part: a literal string yields itself once; a term yields its values, and when
// it yields none the part is the text `<undefined>`. A builtin error from the part is the evaluation core's
// business (DESIGN.md "Errors"): set aside, fatal only when strict — except the simple builtins, whose errors
// the core lets escape (the head's arithmetic still sits in that table until L038 lands), so this is where they
// are caught, recorded and, when not strict, left as an undefined part.
function* partValues(part, env) {
  if (typeof part === 'string') {
    yield [part, env];
    return;
  }
  const run = part.with?.length > 0 ? evalWithTerm(part, part.with, env) : evaluate(part, env);
  let any = false;
  try {
    for (const pair of run) {
      any = true;
      yield pair;
    }
  } catch (err) {
    if (isBuiltinEvalError(err)) {
      env.ctx.builtinErrors.push(err);
      if (env.ctx.strict) throw err;
    } else {
      throw err;
    }
  }
  if (!any) yield [UNDEFINED, env];
}

/** The [value, env] pairs of the Template `node` under `env`. */
export function* evalTemplate(node, env) {
  const parts = node.parts;
  if (parts.length === 0) {
    yield ['', env];
    return;
  }
  const values = [];
  const open = [partValues(parts[0], env)[Symbol.iterator]()];
  while (open.length > 0) {
    const at = open.length - 1;
    const { done, value } = open[at].next();
    if (done) {
      open.pop();
      continue;
    }
    values[at] = value[0];
    if (at === parts.length - 1) yield [renderParts(values), value[1]];
    else open.push(partValues(parts[at + 1], value[1])[Symbol.iterator]());
  }
}

// ---- matching a Template against a known string ----

// A template in a match position — a function argument, a pattern — is matched against the string it must equal.
// OPA's compiler rewrites such an argument so the template is evaluated with the body's bindings and compared; this
// core has no such rewrite, so the match itself does the equivalent: a part that is a bare variable unbound in the
// env is a hole, and it binds to the substring the parts around it leave for it, the body then checking the binding
// as OPA's does. A part with no unbound variable is ground: it is evaluated and its text must stand at the cursor.
// The safety stage already treats a template's variables as required, so a hole only ever opens where the variable
// is bound elsewhere and the body can check it — a template never binds a variable safety would call unsafe.

/** Whether `term` holds a variable unbound in `env` (data and input are roots, never env bindings). */
function hasUnboundVar(term, env) {
  if (!term || typeof term !== 'object') return false;
  if (term.kind === 'Var') {
    return term.name !== 'data' && term.name !== 'input' && !env.isBound(term.name);
  }
  for (const v of Object.values(term)) {
    if (Array.isArray(v)) {
      for (const x of v) if (hasUnboundVar(x, env)) return true;
    } else if (v && typeof v === 'object' && hasUnboundVar(v, env)) {
      return true;
    }
  }
  return false;
}

function allEnds(text, cursor) {
  const out = [];
  for (let e = cursor; e <= text.length; e++) out.push(e);
  return out;
}

// The end positions a hole at `parts[index]` may take in `text` from `cursor`: where the next part's text starts, so
// the rest can still match. A literal next part fixes them; a ground term part's rendered texts do; a next part with
// an unbound variable, or an empty next text, leaves every position open and the recursion below verifies. A hole
// that is the last part takes the rest of the string.
function holeEnds(parts, index, text, cursor, env) {
  const next = parts[index + 1];
  if (next === undefined) return [text.length];
  if (typeof next === 'string') {
    if (next === '') return allEnds(text, cursor);
    const ends = [];
    for (let e = cursor; e <= text.length; e++) if (text.startsWith(next, e)) ends.push(e);
    return ends;
  }
  if (hasUnboundVar(next, env)) return allEnds(text, cursor);
  const texts = new Set();
  for (const [v] of partValues(next, env)) texts.add(renderPart(v));
  const ends = new Set();
  for (const t of texts) {
    if (t === '') {
      for (let e = cursor; e <= text.length; e++) ends.add(e);
    } else {
      for (let e = cursor; e <= text.length; e++) if (text.startsWith(t, e)) ends.add(e);
    }
  }
  return [...ends].sort((a, b) => a - b);
}

/** The envs under which the Template node's `parts` equal `text` from `cursor` on. */
function* matchParts(parts, index, text, cursor, env) {
  if (index === parts.length) {
    if (cursor === text.length) yield env;
    return;
  }
  const part = parts[index];
  if (typeof part === 'string') {
    if (text.startsWith(part, cursor)) yield* matchParts(parts, index + 1, text, cursor + part.length, env);
    return;
  }
  if (part.kind === 'Var' && !env.isBound(part.name)) {
    for (const end of holeEnds(parts, index, text, cursor, env)) {
      yield* matchParts(parts, index + 1, text, end, env.bind(part.name, text.slice(cursor, end)));
    }
    return;
  }
  for (const [v, e] of partValues(part, env)) {
    const t = renderPart(v);
    if (text.startsWith(t, cursor)) yield* matchParts(parts, index + 1, text, cursor + t.length, e);
  }
}

/** The envs under which a Template term equals `value`: the match interceptor for the Template node kind. */
export function* matchTemplate(term, value, env, next) {
  if (!isString(value)) {
    yield* next();
    return;
  }
  const hasHole = term.parts.some(
    (p) => typeof p !== 'string' && p.kind === 'Var' && !env.isBound(p.name),
  );
  if (!hasHole) {
    yield* next();
    return;
  }
  yield* matchParts(term.parts, 0, value, 0, env);
}
