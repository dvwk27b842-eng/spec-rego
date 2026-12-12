// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves"). Expected outcomes are
// OPA v1.23.0's, measured with the oracle; the differential harness ~/workspace/makefun/l021-diff.mjs
// checks 71 cases against it (63 match; the 8 that differ are other leaves' gaps — hoisting, L031
// reordering, L035 type-check, the negated-And safety check — not this leaf's).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, ...extra });
const runModule = (modules, query, extra = {}) => rego({ query, modules, ...extra });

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

function moduleError(modules, query, code, message, extra = {}) {
  assert.throws(() => runModule(modules, query, extra), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', code, message]);
    return true;
  });
}

function moduleParseError(modules, query, extra = {}) {
  assert.throws(() => runModule(modules, query, extra), (err) => {
    assert.deepEqual([err.name, err.code], ['RegoError', 'rego_parse_error']);
    return true;
  });
}

test('not true fails, not false holds', () => {
  assert.equal(run('not true'), '[]');
  assert.equal(run('not false'), '[{"expressions":[{"text":"not false","value":true}]}]');
  assert.equal(run('not 1 == 2'), '[{"expressions":[{"text":"not 1 == 2","value":true}]}]');
  assert.equal(run('not 1 == 1'), '[]');
  assert.equal(run('not 1 < 2'), '[]');
  assert.equal(run('not 2 < 1'), '[{"expressions":[{"text":"not 2 < 1","value":true}]}]');
  assert.equal(run('not "a" == "b"'), '[{"expressions":[{"text":"not \\"a\\" == \\"b\\"","value":true}]}]');
});

test('not with = and ==: the seed gap was Call and Scalar false', () => {
  assert.equal(run('not true = false'), '[{"expressions":[{"text":"not true = false","value":true}]}]');
  assert.equal(run('not true = true'), '[]');
  assert.equal(run('not false = false'), '[]');
  assert.equal(run('not false = true'), '[{"expressions":[{"text":"not false = true","value":true}]}]');
  assert.equal(run('not [1,2][0] == 1'), '[]');
});

test('not with a builtin error inside, non-strict and strict', () => {
  assert.equal(run('not 1/0'), '[{"expressions":[{"text":"not 1/0","value":true}]}]');
  assert.equal(run('not 1%0'), '[{"expressions":[{"text":"not 1%0","value":true}]}]');
  evalError('not 1/0', 'eval_builtin_error', 'div: divide by zero', { strict: true });
  evalError('not 1/0 == 1', 'eval_builtin_error', 'div: divide by zero', { strict: true });
  evalError('not count(1) == 2', 'rego_type_error', 'count: invalid argument(s)');
});

test('not with refs: undefined holds, defined and truthy fails, defined and false holds', () => {
  assert.equal(run('not input.a'), '[{"expressions":[{"text":"not input.a","value":true}]}]');
  assert.equal(run('not input.a', { input: '{"a": true}' }), '[]');
  assert.equal(run('not input.missing = 1'), '[{"expressions":[{"text":"not input.missing = 1","value":true}]}]');
  assert.equal(run('not data.a', { data: '{"a": 1}' }), '[]');
  assert.equal(run('not data.missing'), '[{"expressions":[{"text":"not data.missing","value":true}]}]');
  assert.equal(run('not data.a[0]', { data: '{"a": [10, 20]}' }), '[]');
  assert.equal(run('not data.a[0]', { data: '{"a": [false]}' }), '[{"expressions":[{"text":"not data.a[0]","value":true}]}]');
  assert.equal(run('not {1, 2}[1]'), '[]');
  assert.equal(run('not {1, 2}[3]'), '[{"expressions":[{"text":"not {1, 2}[3]","value":true}]}]');
});

test('not with a set, array or object term: the term itself is truthy', () => {
  assert.equal(run('not {1, 2}'), '[]');
  assert.equal(run('not {1}'), '[]');
  assert.equal(run('not {}'), '[]');
  assert.equal(run('not [1, 2]'), '[]');
  assert.equal(run('not {"k": 1}'), '[]');
  assert.equal(run('not {input.a}', { input: '{"a": true}' }), '[]');
});

test('not with a bound variable', () => {
  assert.equal(run('x := 1; not x == 1'), '[]');
  assert.equal(
    run('x := 1; not x == 2'),
    '[{"bindings":{"x":1},"expressions":[{"text":"x := 1","value":true},{"text":"not x == 2","value":true}]}]',
  );
  assert.equal(
    run('x := 1; not x = 2'),
    '[{"bindings":{"x":1},"expressions":[{"text":"x := 1","value":true},{"text":"not x = 2","value":true}]}]',
  );
});

test('not with with: the replacement applies inside the negation', () => {
  assert.equal(run('not input.a with input as {}'), '[{"expressions":[{"text":"not input.a with input as {}","value":true}]}]');
  assert.equal(run('not input.a with input as {"a": 1}'), '[]');
  assert.equal(
    run('not input.missing with input as {"a": 1}'),
    '[{"expressions":[{"text":"not input.missing with input as {\\"a\\": 1}","value":true}]}]',
  );
});

test('not not, not (1 = 1) and not (a or b) are parse errors', () => {
  parseError('not not true');
  parseError('not (1 = 1)');
  parseError('not (input.a or input.b)');
  assert.equal(run('not (1 == 1)'), '[]');
  assert.equal(run('not (false)'), '[{"expressions":[{"text":"not (false)","value":true}]}]');
});

test('not an unbound variable is unsafe', () => {
  evalError('not x', 'rego_unsafe_var_error', 'var x is unsafe');
  evalError('not x = 1', 'rego_unsafe_var_error', 'var x is unsafe');
});

test('not { body } under import future.keywords', () => {
  const body = ['package negation\n\nimport future.keywords\n\np if {\n  not {\n    input.a\n    input.b\n  }\n}\n'];
  assert.equal(
    runModule(body, 'data.negation = x', { input: '{"a": true}' }),
    '[{"bindings":{"x":{"p":true}},"expressions":[{"text":"data.negation = x","value":true}]}]',
  );
  assert.equal(
    runModule(body, 'data.negation = x'),
    '[{"bindings":{"x":{"p":true}},"expressions":[{"text":"data.negation = x","value":true}]}]',
  );
  const fkNot = ['package negation\n\nimport future.keywords.not\n\np if not {\n  false\n}\n'];
  assert.equal(
    runModule(fkNot, 'data.negation.p = x'),
    '[{"bindings":{"x":true},"expressions":[{"text":"data.negation.p = x","value":true}]}]',
  );
  const nested = ['package negation\n\nimport future.keywords.not\n\na if {\n  not {\n    not {\n      true\n    }\n  }\n}\n\nb if {\n  not {\n    not {\n      false\n    }\n  }\n}\n'];
  assert.equal(
    runModule(nested, 'data.negation = x'),
    '[{"bindings":{"x":{"a":true}},"expressions":[{"text":"data.negation = x","value":true}]}]',
  );
  const unify = ['package negation\n\nimport future.keywords.not\n\np if {\n  not {\n    l = ["a", "b", "c"]\n    x = l[_]\n    x == "b"\n  }\n}\n\nq if {\n  not {\n    l = ["a", "b", "c"]\n    x = l[_]\n    x == "d"\n  }\n}\n'];
  assert.equal(
    runModule(unify, 'data.negation = x'),
    '[{"bindings":{"x":{"q":true}},"expressions":[{"text":"data.negation = x","value":true}]}]',
  );
});

test('not { } without the import is a set term, not a body', () => {
  assert.equal(
    runModule(['package test\n\np if { not {} }\n'], 'data.test = x'),
    '[{"bindings":{"x":{}},"expressions":[{"text":"data.test = x","value":true}]}]',
  );
  moduleParseError(['package test\n\np if { not { input.a; input.b } }\n'], 'data.test = x', { input: '{"a": true}' });
  moduleParseError(['package test\n\nimport future.keywords\n\np if { not {1, 2} }\n'], 'data.test = x');
  moduleParseError(['package test\n\nimport future.keywords\n\np if { not {} }\n'], 'data.test = x');
});

test('not a rule that is false, a function call, a partial-set member', () => {
  const ex14 = ['package generated\n\np if {\n  not data.generated.q\n}\n\nq if {\n  false\n}\n\nq := false\n'];
  assert.equal(
    runModule(ex14, 'data.generated.p = x'),
    '[{"bindings":{"x":true},"expressions":[{"text":"data.generated.p = x","value":true}]}]',
  );
  const calls = ['package t\n\nf(x) := x\n\np if { not f(1) == 2 }\n\nq if { not f(1) == 1 }\n'];
  assert.equal(
    runModule(calls, 'data.t = x'),
    '[{"bindings":{"x":{"p":true}},"expressions":[{"text":"data.t = x","value":true}]}]',
  );
  const member = (v) => ['package generated\n\np if {\n  not data.generated.q.' + v + '\n}\n\nq contains x if {\n  data.b[x] = v\n}\n'];
  assert.equal(
    runModule(member('v0'), 'data.generated.p = x', { data: '{"b": {"v1": 1}}' }),
    '[{"bindings":{"x":true},"expressions":[{"text":"data.generated.p = x","value":true}]}]',
  );
  assert.equal(runModule(member('v1'), 'data.generated.p = x', { data: '{"b": {"v1": 1}}' }), '[]');
});

test('not 1/0 in a rule, non-strict and strict', () => {
  const mod = ['package test\n\np if { not 1/0 }\n'];
  assert.equal(
    runModule(mod, 'data.test.p = x'),
    '[{"bindings":{"x":true},"expressions":[{"text":"data.test.p = x","value":true}]}]',
  );
  moduleError(mod, 'data.test.p = x', 'eval_builtin_error', 'div: divide by zero', { strict: true });
});

test('ex12 stays unsafe until L031 reorders bodies', () => {
  // OPA reorders `a = f(2)` before `not a = f(1)` and answers x = 2; the seed runs bodies in
  // source order until L031-safety lands, so this is the seed's answer, not OPA's.
  moduleError(
    ['package negation\n\nimport future.keywords.not\n\np := a if {\n  not a = f(1)\n  a = f(2)\n}\n\nf(x) := x\n'],
    'data.negation.p = x',
    'rego_unsafe_var_error',
    'var a is unsafe',
  );
});
