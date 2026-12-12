// L036-interpolation: template strings `$"…{expr}…"` and `` $`…` `` (DESIGN.md "Leaves").
// Expected outcomes are OPA v1.23.0's, measured with ~/workspace/makefun/tools/opa (v1.23.0).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, opts = {}) => rego({ query, ...opts });
const bindings = (query, opts = {}) => JSON.parse(run(query, opts)).map((row) => JSON.stringify(row.bindings ?? {}));

function parseError(query, message) {
  assert.throws(() => rego({ query }), (err) => {
    assert.equal(err.name, 'RegoError');
    assert.equal(err.code, 'rego_parse_error');
    if (message !== undefined) assert.equal(err.message, message);
    return true;
  });
}

test('empty and plain templates', () => {
  assert.deepEqual(bindings('x = $""'), ['{"x":""}']);
  assert.deepEqual(bindings('x = $"foo bar"'), ['{"x":"foo bar"}']);
  assert.deepEqual(bindings('x = $"foo"'), ['{"x":"foo"}']);
  assert.deepEqual(bindings('x = $``'), ['{"x":""}']);
  assert.deepEqual(bindings('x = $`foo bar`'), ['{"x":"foo bar"}']);
  assert.deepEqual(bindings('x = $"}"'), ['{"x":"}"}']);
});

test('escapes in the quoted form', () => {
  assert.deepEqual(bindings('x = $"\\t\\n\\""'), ['{"x":"\\t\\n\\""}']);
  assert.deepEqual(bindings('x = $"\\\\"'), ['{"x":"\\\\"}']);
  assert.deepEqual(bindings('x = $"\\/"'), ['{"x":"/"}']);
  assert.deepEqual(bindings('x = $"\\u0041"'), ['{"x":"A"}']);
  assert.deepEqual(bindings('x = $"\\{42}"'), ['{"x":"{42}"}']);
  assert.deepEqual(bindings('x = $"a\\{b}c"'), ['{"x":"a{b}c"}']);
  parseError('x = $"\\}"', 'invalid escape \\}');
});

test('escapes in the raw form: only \\{ is an escape', () => {
  assert.deepEqual(bindings('x = $`a\\nb`'), ['{"x":"a\\\\nb"}']);
  assert.deepEqual(bindings('x = $`\\{42}`'), ['{"x":"{42}"}']);
  assert.deepEqual(bindings('x = $`\\\\{42}`'), ['{"x":"\\\\{42}"}']);
  assert.deepEqual(bindings('x = $`a\\tb`'), ['{"x":"a\\\\tb"}']);
});

test('values render as text, numbers keep their text', () => {
  assert.deepEqual(bindings('x = $"{42}, {13.37}, {true}, {false}, {"foo"}, {null}"'), ['{"x":"42, 13.37, true, false, foo, null"}']);
  assert.deepEqual(bindings('x = $"{1.0}, {1e0}, {1.00}, {0.5}, {-0}"'), ['{"x":"1.0, 1e0, 1.00, 0.5, -0"}']);
  assert.deepEqual(bindings('x = $"{[]}, {[42, "a"]}, {set()}, {{42}}, {{"a": "b"}}"'), ['{"x":"[], [42, \\"a\\"], set(), {42}, {\\"a\\": \\"b\\"}"}']);
  assert.deepEqual(bindings('x = $"{[1, 2]}, {{"a": 1}}, {{1, 2}}"'), ['{"x":"[1, 2], {\\"a\\": 1}, {1, 2}"}']);
  assert.deepEqual(bindings('x = $"{1 == 2}"'), ['{"x":"false"}']);
  assert.deepEqual(bindings('x = $`{42},\n{13.37},\n{true},\n{null}`'), ['{"x":"42,\\n13.37,\\ntrue,\\nnull"}']);
  // On the template path a multi-element set renders as text; the conflict error is the builtin's alone.
  assert.deepEqual(bindings('x = $"{{1, 2}}"'), ['{"x":"{1, 2}"}']);
});

test('undefined parts render as <undefined> and the template still yields', () => {
  assert.deepEqual(bindings('x = $"{input.x}, {data.y}"'), ['{"x":"<undefined>, <undefined>"}']);
  assert.deepEqual(bindings('x = $"foo {input.x} bar"'), ['{"x":"foo <undefined> bar"}']);
  assert.deepEqual(bindings('x = $`{input.x}`'), ['{"x":"<undefined>"}']);
  assert.deepEqual(bindings('x = $"{1/0}"'), ['{"x":"<undefined>"}']);
  assert.throws(() => rego({ query: 'x = $"{1/0}"', strict: true }), (err) => {
    assert.equal(err.code, 'eval_builtin_error');
    assert.equal(err.message, 'div: divide by zero');
    return true;
  });
});

test('variables, refs and nested templates', () => {
  assert.deepEqual(bindings('x = 42; y = $"foo {x} bar"'), ['{"x":42,"y":"foo 42 bar"}']);
  assert.deepEqual(bindings('data.test.p = x', { modules: ['package test\n\na := 42\n\np := $"{$"{a}"} end"\n'] }), ['{"x":"42 end"}']);
  assert.deepEqual(bindings('x = $"{$"{42}"} end"'), ['{"x":"42 end"}']);
  assert.deepEqual(bindings('x = $"{"}"}"'), ['{"x":"}"}']);
  assert.deepEqual(bindings('x = $"{input.a}"; y = input.a', { input: '{"a": "hi"}' }), ['{"x":"hi","y":"hi"}']);
  assert.deepEqual(bindings('data.test.p = x', { modules: ['package test\n\np := $"foo {input.a} bar"\n'] , input: '{"a": "baz"}' }), ['{"x":"foo baz bar"}']);
});

test('newlines and comments in the raw form, and inside expressions in the quoted form', () => {
  assert.deepEqual(bindings('x = $`foo\nbar`'), ['{"x":"foo\\nbar"}']);
  assert.deepEqual(bindings('x = $`{42\n+ 1}`'), ['{"x":"43"}']);
  assert.deepEqual(bindings('x = $`{42 # hi\n+ 1}`'), ['{"x":"43"}']);
  // A newline is allowed inside an `{...}` expression in either form; only literal text refuses one.
  assert.deepEqual(bindings('x = $"{\n1\n}"'), ['{"x":"1"}']);
  assert.deepEqual(bindings('x = $"{1\n+ 2}"'), ['{"x":"3"}']);
  assert.deepEqual(bindings('x = $"{1 # hi\n+ 2}"'), ['{"x":"3"}']);
  parseError('x = $"foo\nbar"');
  parseError('x = $"a{b"');
});

test('empty expressions and forbidden forms inside an expression', () => {
  parseError('x = $"{}"', 'empty template-string expression');
  parseError('x = $"{"');
  parseError('x = $"{y = 1}"', "unexpected unification ('=') in template-string expression");
  parseError('x = $"{y := 1}"', "unexpected assignment (':=') in template-string expression");
  parseError('x = $"{not true}"');
  parseError('x = $"{some y in [1]}"');
  parseError('x = $"{y; 2}"', 'expected } to end template string expression');
});

test('query forms: templates bind and compare', () => {
  assert.deepEqual(bindings('x = $""'), ['{"x":""}']);
  assert.deepEqual(bindings('x = $"foo"'), ['{"x":"foo"}']);
  assert.deepEqual(bindings('x = $"{42} {1.2} foo"'), ['{"x":"42 1.2 foo"}']);
  assert.deepEqual(bindings('x = $"{data.a} {data.b}"', { data: '{"a": 1, "b": 2}' }), ['{"x":"1 2"}']);
  assert.deepEqual(bindings('x = 42; y = $"foo {x}"'), ['{"x":42,"y":"foo 42"}']);
  assert.deepEqual(bindings('x = $"a"; y = $"b"; z = $"a{y}{x}"'), ['{"x":"a","y":"b","z":"aba"}']);
  assert.deepEqual(bindings('x = $"foo"; x = $"foo"'), ['{"x":"foo"}']);
  assert.deepEqual(bindings('x = $"foo"; x = $"bar"'), []);
});

test('a template as a function argument binds its variables from the call value', () => {
  const mod = 'package test\n\np := f("foo bar")\n\nf($"{x} {input.y}") := 42 if { x = "foo" }\n';
  assert.deepEqual(bindings('data.test.p = x', { modules: [mod], input: '{"y": "bar"}' }), ['{"x":42}']);
  assert.deepEqual(bindings('data.test.p = x', { modules: [mod] }), []);
  const mod2 = 'package test\n\na2 := f("prefixfoo")\na4 := f("a-a")\na5 := f("a-b")\nf($"prefix{x}") := ["pre", x] if { x = "foo" }\nf($`{x}-{x}`) := ["dash", x] if { x = "a" }\n';
  assert.deepEqual(JSON.parse(rego({ modules: [mod2], query: 'data.test' }))[0].expressions[0].value,
    { a2: ['pre', 'foo'], a4: ['dash', 'a'] });
});

test('a template never binds a variable safety calls unsafe', () => {
  assert.throws(() => rego({ query: '"prefixfoo" = $"prefix{y}"' }), (err) => {
    assert.equal(err.code, 'rego_unsafe_var_error');
    return true;
  });
  assert.throws(() => rego({ modules: ['package test\n\nf(`${x}`) := x\n'], query: 'data.test' }), (err) => {
    assert.equal(err.code, 'rego_unsafe_var_error');
    return true;
  });
});

test('`some ... in` with a template on the left hand side', () => {
  const mod = 'package test\n\nusers := ["alice", "bob"]\n\np contains x if {\n  some u in users\n  x := $"hello {u}"\n}\n';
  assert.deepEqual(JSON.parse(rego({ modules: [mod], query: 'data.test.p' }))[0].expressions[0].value, ['hello alice', 'hello bob']);
});

test('internal.template_string called directly', () => {
  assert.deepEqual(bindings('x = internal.template_string(["a", 1])'), ['{"x":"a1"}']);
  assert.deepEqual(bindings('x = internal.template_string(["a", 1.0, true, null])'), ['{"x":"a1.0truenull"}']);
  assert.deepEqual(bindings('x = internal.template_string([])'), ['{"x":""}']);
  assert.deepEqual(bindings('x = internal.template_string([set()])'), ['{"x":"<undefined>"}']);
  assert.deepEqual(bindings('x = internal.template_string([{1}])'), ['{"x":"1"}']);
  assert.throws(() => rego({ query: 'x = internal.template_string([{1, 2}])' }), (err) => {
    assert.equal(err.code, 'eval_conflict_error');
    assert.equal(err.message, 'template-strings must not produce multiple outputs');
    return true;
  });
  assert.throws(() => rego({ query: 'x = internal.template_string([{1, 2}])', strict: true }), (err) => {
    assert.equal(err.code, 'eval_conflict_error');
    return true;
  });
  // An array or object element is OPA's eval_internal_error, fatal in both modes.
  assert.throws(() => rego({ query: 'x = internal.template_string([[1]])' }), (err) => {
    assert.equal(err.code, 'eval_internal_error');
    assert.equal(err.message, 'illegal argument type: array');
    return true;
  });
  assert.throws(() => rego({ query: 'x = internal.template_string([[1]])', strict: true }), (err) => {
    assert.equal(err.code, 'eval_internal_error');
    return true;
  });
  assert.throws(() => rego({ query: 'x = internal.template_string([{"a": 1}])' }), (err) => {
    assert.equal(err.code, 'eval_internal_error');
    assert.equal(err.message, 'illegal argument type: object');
    return true;
  });
  assert.throws(() => rego({ query: 'x = internal.template_string([{"a": 1}])', strict: true }), (err) => {
    assert.equal(err.code, 'eval_internal_error');
    return true;
  });
  // A non-array argument is a compile-time type error, as OPA reports it.
  assert.throws(() => rego({ query: 'x = internal.template_string("a")' }), (err) => {
    assert.equal(err.code, 'rego_type_error');
    assert.equal(err.message, 'internal.template_string: invalid argument(s)');
    return true;
  });
});
