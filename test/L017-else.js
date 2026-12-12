// L017-else: `else` chains on complete rules and functions. Expectations measured
// from OPA v1.23.0 (see ~/workspace/makefun/l017-diff.mjs, 54/54 differential cases).
import assert from 'node:assert/strict';
import test from 'node:test';
import { rego } from '../src/index.js';

function run(modules, query, strict = false) {
  return JSON.parse(rego({ modules, query, strict }));
}

function runError(modules, query, strict = false) {
  try {
    rego({ modules, query, strict });
  } catch (err) {
    return err;
  }
  return null;
}

test('a rule whose body holds answers its own head; the else never runs', () => {
  assert.deepEqual(run(['package test\n\np := 1 if { true } else := 2\n'], 'data.test.p = x'), [
    { bindings: { x: 1 }, expressions: [{ text: 'data.test.p = x', value: true }] },
  ]);
});

test('a rule whose body fails answers its else', () => {
  assert.deepEqual(run(['package test\n\np := 1 if { false } else := 2\n'], 'data.test.p = x'), [
    { bindings: { x: 2 }, expressions: [{ text: 'data.test.p = x', value: true }] },
  ]);
});

test('a triple chain answers its third branch, and stops at the first that holds', () => {
  assert.deepEqual(run(['package test\n\np := 1 if { false } else := 2 if { false } else := 3\n'], 'data.test.p = x'), [
    { bindings: { x: 3 }, expressions: [{ text: 'data.test.p = x', value: true }] },
  ]);
  assert.deepEqual(run(['package test\n\np := 1 if { false } else := 2 if { true } else := 3\n'], 'data.test.p = x'), [
    { bindings: { x: 2 }, expressions: [{ text: 'data.test.p = x', value: true }] },
  ]);
});

test('an else branch takes its head variable from a body that binds it, each branch its own', () => {
  assert.deepEqual(run(['package test\n\np := x if { x := 5; false } else := x if { x := 6 }\n'], 'data.test.p = x'), [
    { bindings: { x: 6 }, expressions: [{ text: 'data.test.p = x', value: true }] },
  ]);
  // A head variable bound in neither body, or in only one of them, is unsafe, in OPA too.
  const mainOnly = runError(['package test\n\np := x if { x := 5; false } else := x\n'], 'data.test.p = x');
  assert.equal(mainOnly?.code, 'rego_unsafe_var_error');
  const elseOnly = runError(['package test\n\np := x if { false } else := x if { x := 6 }\n'], 'data.test.p = x');
  assert.equal(elseOnly?.code, 'rego_unsafe_var_error');
  assert.equal(elseOnly?.message, 'var x is unsafe');
});

test('a head that is undefined falls through to the else, and an undefined else head to the next branch', () => {
  assert.deepEqual(run(['package test\n\np := data.nope if { true } else := 2\n'], 'data.test.p = x'), [
    { bindings: { x: 2 }, expressions: [{ text: 'data.test.p = x', value: true }] },
  ]);
  assert.deepEqual(run(['package test\n\np := 1 if { false } else := data.nope if { true } else := 3\n'], 'data.test.p = x'), [
    { bindings: { x: 3 }, expressions: [{ text: 'data.test.p = x', value: true }] },
  ]);
});

test('a builtin error in the head or the body falls through to the else', () => {
  assert.deepEqual(run(['package test\n\np := 1 / 0 if { true } else := 2\n'], 'data.test.p = x'), [
    { bindings: { x: 2 }, expressions: [{ text: 'data.test.p = x', value: true }] },
  ]);
  assert.deepEqual(run(['package test\n\np := 1 if { 1 / 0 == 1 } else := 2\n'], 'data.test.p = x'), [
    { bindings: { x: 2 }, expressions: [{ text: 'data.test.p = x', value: true }] },
  ]);
});

test('a builtin error in an else branch falls through to the next branch', () => {
  assert.deepEqual(run(['package test\n\np := 1 if { false } else := 1 / 0 if { true } else := 3\n'], 'data.test.p = x'), [
    { bindings: { x: 3 }, expressions: [{ text: 'data.test.p = x', value: true }] },
  ]);
  assert.deepEqual(run(['package test\n\np := 1 if { false } else := 2 if { 1 / 0 == 1 } else := 3\n'], 'data.test.p = x'), [
    { bindings: { x: 3 }, expressions: [{ text: 'data.test.p = x', value: true }] },
  ]);
});

test('in strict mode a builtin error stops the query instead of falling through', () => {
  const head = runError(['package test\n\np := 1 / 0 if { true } else := 2\n'], 'data.test.p = x', true);
  assert.equal(head?.code, 'eval_builtin_error');
  const body = runError(['package test\n\np := 1 if { 1 / 0 == 1 } else := 2\n'], 'data.test.p = x', true);
  assert.equal(body?.code, 'eval_builtin_error');
  const branch = runError(['package test\n\np := 1 if { false } else := 1 / 0 if { true } else := 3\n'], 'data.test.p = x', true);
  assert.equal(branch?.code, 'eval_builtin_error');
});

test('a conflict names each value with the line of the branch that gave it', () => {
  const err = runError(['package generated\n\np if {\n\tdata.generated.q\n}\n\nq if {\n\tfalse\n}\n\nelse := true\n\nq if {\n\tfalse\n}\n\nelse := false\n'], 'data.generated.p = x');
  assert.equal(err?.code, 'eval_conflict_error');
  assert.equal(
    err?.message,
    'rule data.generated.q produced conflicting values:\n  true at module-0.rego:11\n  false at module-0.rego:17',
  );
});

test('an else branch giving several values conflicts on that branch\'s line', () => {
  const err = runError(['package test\n\np if {\n\tq\n}\n\nxs := {1, 2}\n\nq := false if {\n\tfalse\n} else := xs[_]\n'], 'data.test.p = x');
  assert.equal(err?.code, 'eval_conflict_error');
  assert.equal(
    err?.message,
    'rule data.test.q produced conflicting values:\n  1 at module-0.rego:11\n  2 at module-0.rego:11',
  );
});

test('two definitions that agree through an else answer one value; that disagree conflict', () => {
  assert.deepEqual(run(['package test\n\np := 1 if { false } else := 2\n\np := 2 if { true }\n'], 'data.test.p = x'), [
    { bindings: { x: 2 }, expressions: [{ text: 'data.test.p = x', value: true }] },
  ]);
  const err = runError(['package test\n\np := 1 if { false } else := 2\n\np := 3\n'], 'data.test.p = x');
  assert.equal(err?.code, 'eval_conflict_error');
  assert.equal(
    err?.message,
    'rule data.test.p produced conflicting values:\n  2 at module-0.rego:3\n  3 at module-0.rego:5',
  );
});

test('a default answers when the chain gives nothing, and never when it gives something', () => {
  assert.deepEqual(run(['package test\n\ndefault p := 9\n\np := 1 if { false } else := 2\n'], 'data.test.p = x'), [
    { bindings: { x: 2 }, expressions: [{ text: 'data.test.p = x', value: true }] },
  ]);
  assert.deepEqual(run(['package test\n\ndefault p := 9\n\np := 1 if { false } else := 2 if { false }\n'], 'data.test.p = x'), [
    { bindings: { x: 9 }, expressions: [{ text: 'data.test.p = x', value: true }] },
  ]);
});

test('a function tries its chain in order and stops at the first branch that holds', () => {
  assert.deepEqual(run(['package test\n\nf(x) := 1 if { x == 1 } else := 2 if { x == 2 } else := 3\n\np := f(2)\n'], 'data.test.p = x'), [
    { bindings: { x: 2 }, expressions: [{ text: 'data.test.p = x', value: true }] },
  ]);
  assert.deepEqual(run(['package test\n\nf(x) := 1 if { x == 1 } else := 2 if { x == 2 } else := 3\n\np := f(9)\n'], 'data.test.p = x'), [
    { bindings: { x: 3 }, expressions: [{ text: 'data.test.p = x', value: true }] },
  ]);
});

test('a value the output argument refuses retries the chain', () => {
  assert.deepEqual(run(['package test\n\nf(x) := 1 if { x == 1 } else := 2\n'], 'data.test.f(1, 2)'), [
    { expressions: [{ text: 'data.test.f(1, 2)', value: true }] },
  ]);
  assert.deepEqual(run(['package test\n\nf(x) := 1 if { x == 1 } else := 2\n'], 'data.test.f(1, 1)'), [
    { expressions: [{ text: 'data.test.f(1, 1)', value: true }] },
  ]);
  assert.deepEqual(run(['package test\n\nf(x) := 1 if { x == 1 } else := 2\n'], 'data.test.f(2, 1)'), []);
});

test('a builtin error in a function head or body falls through to its else', () => {
  assert.deepEqual(run(['package test\n\nf(x) := 1 / 0 if { true } else := 2\n\np := f(1)\n'], 'data.test.p = x'), [
    { bindings: { x: 2 }, expressions: [{ text: 'data.test.p = x', value: true }] },
  ]);
  assert.deepEqual(run(['package test\n\nf(x) := 1 if { 1 / 0 == 1 } else := 2\n\np := f(1)\n'], 'data.test.p = x'), [
    { bindings: { x: 2 }, expressions: [{ text: 'data.test.p = x', value: true }] },
  ]);
});

test('a function conflict names each value with the line of the branch that gave it', () => {
  const err = runError(['package test\n\nf(x) := 1 if { false } else := 2\n\nf(x) := 3\n\np := f(1)\n'], 'data.test.p = x');
  assert.equal(err?.code, 'eval_conflict_error');
  assert.equal(
    err?.message,
    'function data.test.f produced conflicting values for the same inputs:\n  2 at module-0.rego:3\n  3 at module-0.rego:5',
  );
});
