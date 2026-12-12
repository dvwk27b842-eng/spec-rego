// L028-object-compr: Object comprehensions `{k: v | body}` and their key conflict (DESIGN.md "Leaves").
// Expected outcomes are OPA v1.23.0's, measured with the oracle; the differential harness
// ~/workspace/makefun/l028-diff.mjs checks 50 of 52 cases against it (the two that differ are the
// seed's own gaps: L012's `:=` shadowing and L021's `not`).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const input = '{"a":[1,2],"s":"x","f":false}';
const run = (query, extra = {}) => rego({ query, input, ...extra });

function evalError(query, code, message, extra = {}) {
  assert.throws(() => run(query, extra), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', code, message]);
    return true;
  });
}

function parseError(query, extra = {}) {
  assert.throws(() => run(query, extra), (err) => {
    assert.deepEqual([err.name, err.code], ['RegoError', 'rego_parse_error']);
    return true;
  });
}

test('one pair, and a row that cannot hold both bindings gives no pair', () => {
  assert.equal(run('x := {k: v | k = "a"; v = 1}'), '[{"bindings":{"x":{"a":1}},"expressions":[{"text":"x := {k: v | k = \\"a\\"; v = 1}","value":true}]}]');
  assert.equal(run('x := {k: v | k = "a"; v = 1; k = "b"; v = 2}'), '[{"bindings":{"x":{}},"expressions":[{"text":"x := {k: v | k = \\"a\\"; v = 1; k = \\"b\\"; v = 2}","value":true}]}]');
});

test('equal keys with equal values are one pair', () => {
  assert.equal(run('x := {k: v | k = "a"; v = [1, 1][_]}'), '[{"bindings":{"x":{"a":1}},"expressions":[{"text":"x := {k: v | k = \\"a\\"; v = [1, 1][_]}","value":true}]}]');
});

test('equal keys with different values are the conflict error, strict or not', () => {
  evalError('x := {k: v | k = "a"; v = [1, 2][_]}', 'eval_conflict_error', 'object keys must be unique');
  evalError('x := {k: v | k = "a"; v = [1, 2][_]}', 'eval_conflict_error', 'object keys must be unique', { strict: true });
});

test('a row whose key or value term is undefined gives no pair', () => {
  assert.equal(run('x := {k: v | k = "a"; v = input.missing[_]}'), '[{"bindings":{"x":{}},"expressions":[{"text":"x := {k: v | k = \\"a\\"; v = input.missing[_]}","value":true}]}]');
  assert.equal(run('x := {k: v | k = input.missing[_]; v = 1}'), '[{"bindings":{"x":{}},"expressions":[{"text":"x := {k: v | k = input.missing[_]; v = 1}","value":true}]}]');
  assert.equal(run('x := {k: v | k = "a"; v = 1; 1 == 2}'), '[{"bindings":{"x":{}},"expressions":[{"text":"x := {k: v | k = \\"a\\"; v = 1; 1 == 2}","value":true}]}]');
});

test('of equal keys the first spelling stands', () => {
  assert.equal(run('x := {k: "x" | k = 1.0}'), '[{"bindings":{"x":{"1.0":"x"}},"expressions":[{"text":"x := {k: \\"x\\" | k = 1.0}","value":true}]}]');
  assert.equal(run('x := {k: "x" | k = [1.0, 1][_]}'), '[{"bindings":{"x":{"1.0":"x"}},"expressions":[{"text":"x := {k: \\"x\\" | k = [1.0, 1][_]}","value":true}]}]');
  assert.equal(run('x := {k: "x" | k = [1, 1.0][_]}'), '[{"bindings":{"x":{"1":"x"}},"expressions":[{"text":"x := {k: \\"x\\" | k = [1, 1.0][_]}","value":true}]}]');
});

test('any value may be a key', () => {
  assert.equal(run('x := {k: v | k = true; v = 1}'), '[{"bindings":{"x":{"true":1}},"expressions":[{"text":"x := {k: v | k = true; v = 1}","value":true}]}]');
  assert.equal(run('x := {k: v | k = null; v = 1}'), '[{"bindings":{"x":{"null":1}},"expressions":[{"text":"x := {k: v | k = null; v = 1}","value":true}]}]');
  assert.equal(run('x := {k: v | k = [1, 2]; v = "a"}'), '[{"bindings":{"x":{"[1,2]":"a"}},"expressions":[{"text":"x := {k: v | k = [1, 2]; v = \\"a\\"}","value":true}]}]');
  assert.equal(run('x := {k: v | k = {"s": 1}; v = "a"}'), '[{"bindings":{"x":{"{\\"s\\":1}":"a"}},"expressions":[{"text":"x := {k: v | k = {\\"s\\": 1}; v = \\"a\\"}","value":true}]}]');
  assert.equal(run('x := {k: v | k = {1, 2}; v = "a"}'), '[{"bindings":{"x":{"[1,2]":"a"}},"expressions":[{"text":"x := {k: v | k = {1, 2}; v = \\"a\\"}","value":true}]}]');
});

test('the body sees the variables bound around it', () => {
  assert.equal(run('y := 5; x := {k: v | k = "a"; v = y}'), '[{"bindings":{"x":{"a":5},"y":5},"expressions":[{"text":"y := 5","value":true},{"text":"x := {k: v | k = \\"a\\"; v = y}","value":true}]}]');
  assert.equal(run('x := {k: v | k = input.a[_]; v = 1}'), '[{"bindings":{"x":{"1":1,"2":1}},"expressions":[{"text":"x := {k: v | k = input.a[_]; v = 1}","value":true}]}]');
  assert.equal(run('x := {k: v | k = input.a[_]; v = k}'), '[{"bindings":{"x":{"1":1,"2":2}},"expressions":[{"text":"x := {k: v | k = input.a[_]; v = k}","value":true}]}]');
});

test('nested comprehensions, and one inside another term', () => {
  assert.equal(run('x := {a: b | z = {i: q | i = "v1"; q = "hello"}; a = z[b]}'), '[{"bindings":{"x":{"hello":"v1"}},"expressions":[{"text":"x := {a: b | z = {i: q | i = \\"v1\\"; q = \\"hello\\"}; a = z[b]}","value":true}]}]');
  assert.equal(run('x := [{k: v | k = "a"; v = 1}]'), '[{"bindings":{"x":[{"a":1}]},"expressions":[{"text":"x := [{k: v | k = \\"a\\"; v = 1}]","value":true}]}]');
  assert.equal(run('x := {"o": {k: v | k = "a"; v = 1}}'), '[{"bindings":{"x":{"o":{"a":1}}},"expressions":[{"text":"x := {\\"o\\": {k: v | k = \\"a\\"; v = 1}}","value":true}]}]');
  assert.equal(run('x := {{k: v | k = "a"; v = 1}}'), '[{"bindings":{"x":[{"a":1}]},"expressions":[{"text":"x := {{k: v | k = \\"a\\"; v = 1}}","value":true}]}]');
});

test('a comprehension compares and matches as the object it builds', () => {
  assert.equal(run('{k: v | k = "a"; v = 1} == {"a": 1}'), '[{"expressions":[{"text":"{k: v | k = \\"a\\"; v = 1} == {\\"a\\": 1}","value":true}]}]');
  assert.equal(run('{"a": 1} = {k: v | k = "a"; v = 1}'), '[{"expressions":[{"text":"{\\"a\\": 1} = {k: v | k = \\"a\\"; v = 1}","value":true}]}]');
});

test('some in the body iterates, and two comprehensions are independent', () => {
  assert.equal(run('x := {k: v | some i in [10, 20]; k = i; v = i}'), '[{"bindings":{"x":{"10":10,"20":20}},"expressions":[{"text":"x := {k: v | some i in [10, 20]; k = i; v = i}","value":true}]}]');
  assert.equal(run('x := {k: v | k = "a"; v = 1}; y := {k: v | k = "b"; v = 2}'), '[{"bindings":{"x":{"a":1},"y":{"b":2}},"expressions":[{"text":"x := {k: v | k = \\"a\\"; v = 1}","value":true},{"text":"y := {k: v | k = \\"b\\"; v = 2}","value":true}]}]');
});

test('a rule may hold a comprehension, and a function may return one', () => {
  assert.equal(
    run('data.t.p = x', { modules: ['package t\np := {k: v | k = "a"; v = 1}'] }),
    '[{"bindings":{"x":{"a":1}},"expressions":[{"text":"data.t.p = x","value":true}]}]',
  );
  assert.equal(
    run('data.t.f("a") = x', { modules: ['package t\nf(k) := {key: v | key = k; v = 1}'] }),
    '[{"bindings":{"x":{"a":1}},"expressions":[{"text":"data.t.f(\\"a\\") = x","value":true}]}]',
  );
});

test('an empty body, a trailing semicolon and a comma in the body are parse errors', () => {
  parseError('x := {k: v |}');
  parseError('x := {k: v | k = "a"; v = 1;}');
  parseError('x := {k: v | k = "a", v = 1}');
});
