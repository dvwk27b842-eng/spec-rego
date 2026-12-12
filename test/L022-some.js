// L022-some: `some x, y`: declared locals and their scope (DESIGN.md "Leaves", "Where OPA v1.23.0 decides").
// Expected outcomes are OPA v1.23.0's. The public example L022-some.ex2
// (`foo == input.foos[foo]`, a variable used before it is bound) needs the reordering of
// L031-safety, which is not among this leaf's ancestors, so it is not tested here.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const input = '{"foos":[2,1,0],"a":[1,2]}';
const run = (query, extra = {}) => rego({ query, input, ...extra });

function throwsError(query, code, message, modules = []) {
  assert.throws(() => rego({ query, modules, input }), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', code, message]);
    return true;
  });
}

test('a some declaration is not an expression of the query', () => {
  assert.equal(run('some foo; foo = 1'), '[{"bindings":{"foo":1},"expressions":[{"text":"foo = 1","value":true}]}]');
  assert.equal(
    run('some x, y; x = 1; y = 2'),
    '[{"bindings":{"x":1,"y":2},"expressions":[{"text":"x = 1","value":true},{"text":"y = 2","value":true}]}]',
  );
  assert.equal(
    run('some x; x = 1; x = 1'),
    '[{"bindings":{"x":1},"expressions":[{"text":"x = 1","value":true},{"text":"x = 1","value":true}]}]',
  );
  assert.equal(
    run('some foo; foo = input.foos[foo]'),
    '[{"bindings":{"foo":1},"expressions":[{"text":"foo = input.foos[foo]","value":true}]}]',
  );
  assert.equal(run('some foo; foo = input.foos[foo]', { input: '{"foos":["foo"]}' }), '[]');
});

test('a declared local is bound and shown by its source name', () => {
  assert.equal(
    run('data.test.p', { modules: ['package test\np := x if { some x; x = 1 }\n'] }),
    '[{"expressions":[{"text":"data.test.p","value":1}]}]',
  );
  assert.equal(
    run('data.test.p', { modules: ['package test\np contains x if { some x; x = input.a[_] }\n'] }),
    '[{"expressions":[{"text":"data.test.p","value":[1,2]}]}]',
  );
});

test('the same name in two rule bodies is two locals', () => {
  assert.equal(
    run('data.test', { modules: ['package test\np if { some x; x = 1 }\nq if { some x; x = 2 }\n'] }),
    '[{"expressions":[{"text":"data.test","value":{"p":true,"q":true}}]}]',
  );
});

test('a some variable cannot be assigned with :=', () => {
  throwsError('some x; x := 1', 'rego_compile_error', 'var x declared above');
});

test('a some variable nothing uses is refused', () => {
  throwsError('some x', 'rego_compile_error', 'declared var x unused');
  throwsError('some x, _', 'rego_compile_error', 'declared var x unused');
});

test('a some wildcard is refused: it can never be used', () => {
  throwsError('some _', 'rego_compile_error', 'declared var _ unused');
  throwsError('some _; _ = 1', 'rego_compile_error', 'declared var _ unused');
});

test('with on a some declaration is a parse error', () => {
  throwsError('some x with input as 1; x = 1', 'rego_parse_error', 'unexpected with keyword');
});

test('a some variable left unbound in a head is unsafe', () => {
  throwsError('data.test.p', 'rego_unsafe_var_error', 'var x is unsafe', ['package test\np := x if { some x }\n']);
});

test('some x in xs hands over to the some-in leaf', () => {
  assert.equal(
    run('some x in [1,2]'),
    '[{"bindings":{"x":1},"expressions":[{"text":"some x in [1,2]","value":true}]},{"bindings":{"x":2},"expressions":[{"text":"some x in [1,2]","value":true}]}]',
  );
});
