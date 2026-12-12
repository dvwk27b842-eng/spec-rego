// L022-some: `some x, y`: declared locals and their scope. Its row is in DESIGN.md "Leaves".
//
// What this leaf owns:
// - the parse of `some x, y` (syntax literal `some`), handing over to the `some in` entry
//   (L024-some-in) when `in` follows the variables: the handover call is
//   `someIn(p, start, vars)` — the parser, the `some` keyword token, and the variables
//   already read — and the `some in` leaf reads the domain from there;
// - the node evaluator of a `Some` node: a declaration has no value as a term;
// - the compile-time removal of `Some` literals, and the one error the `locals` stage
//   leaves behind (below).
//
// A `some` declaration is a compile-time statement, not an expression: OPA's compiler drops
// it once its variables are declared, so it never shows in a query's expressions and never
// reaches evaluation. The `locals` stage (L012-assign) has already declared the variables and
// reported their errors by the time the finisher below runs (afterStages), and a `Some`
// literal evaluates to its environment unchanged, so taking it out of every body changes
// nothing else. The stage's own checks still stand: a variable it names is a local of the
// body it stands in, reported unused when nothing uses it, and refused by `:=`
// (`var <x> declared above`).
//
// One gap the `locals` stage leaves: it never reports a `some _`, whose wildcard can never
// be used — each `_` is a fresh variable — while OPA reports `declared var _ unused`. The
// finisher raises that here, after the stages, where no other error of the program stands
// in its way. (The `locals` stage still reports a named unused variable first when one
// stands before it, as OPA does.)

import { afterStages } from '../core/compile.js';
import { CODES, compileErrors } from '../core/errors.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';

// The variable term the parser stands at: a bare identifier, as OPA's `some` takes only names.
function parseVarTerm(p) {
  const tok = p.peek();
  if (tok.type !== 'ident') p.fail('expected variable');
  p.next();
  return { kind: 'Var', name: tok.value, text: tok.text };
}

// The `some` literal starting at `start` (the `some` keyword, already consumed): `some x`,
// `some x, y`, or the handover to the `some in` entry when `in` follows. OPA takes no `with`
// modifier on a `some` declaration, so one there is a parse error.
function parseSome(p, start) {
  const vars = [parseVarTerm(p)];
  while (p.accept(',')) vars.push(parseVarTerm(p));
  if (p.at('in')) {
    const someIn = syntaxOf('literal', 'some in');
    return someIn(p, start, vars);
  }
  if (p.at('with')) p.fail('unexpected with keyword');
  return { kind: 'Some', text: p.text(start), vars, negated: false, with: [] };
}

defineSyntax('literal', 'some', parseSome);

// A `Some` node as a term has no value: a declaration is not something that evaluates. (The
// parser never puts one in term position; this is here so the node kind is complete.)
function* evaluateSome() {}

defineNode('Some', evaluateSome);

const isNode = (value) => value !== null && typeof value === 'object' && typeof value.kind === 'string';
const isRecord = (node, field) => field === 'target' && node.kind === 'Call';

// The `Some` literals under `value` (any node, array or record of them), in source order.
function someLiterals(value, out = []) {
  if (Array.isArray(value)) {
    for (const item of value) someLiterals(item, out);
    return out;
  }
  if (!isNode(value)) return out;
  if (value.kind === 'Some') out.push(value);
  for (const field of Object.keys(value)) {
    if (!isRecord(value, field)) someLiterals(value[field], out);
  }
  return out;
}

// `value` with every `Some` literal taken out of every body it stands in. A `Some` literal
// holds no term a body could read, so no other node holds one.
function stripSome(value) {
  if (Array.isArray(value)) {
    return value.filter((item) => !(isNode(item) && item.kind === 'Some')).map(stripSome);
  }
  if (!isNode(value)) return value;
  for (const field of Object.keys(value)) {
    if (!isRecord(value, field)) value[field] = stripSome(value[field]);
  }
  return value;
}

// Once every stage has passed: a `some _` is `declared var _ unused`, as OPA reports it, and
// every `Some` literal leaves the compiled program.
afterStages((program) => {
  const wildcards = someLiterals([program.modules, program.query])
    .flatMap((literal) => literal.vars)
    .filter((v) => v.name === '_');
  if (wildcards.length > 0) {
    throw compileErrors(wildcards.map(() => ({ code: CODES.compile, message: 'declared var _ unused' })));
  }
  program.query = stripSome(program.query);
  program.modules = stripSome(program.modules);
});
