// The `template` term function for L036-interpolation: a template token's parts into a Template node.
//
// An `{expr}` is a Rego term, parsed by the real parser over the expression's own source text, so a part is any
// term — a call, a ref, a comprehension, a nested template — and a `with` after it reads as it does on a literal.
// The parser here is a small stand-in for the parser core's (same methods, over the expression's own tokens):
// the core's Parser class is not exported, and a body parse would read a newline as a separator, while a template
// expression may run over several lines.
//
// Two things a term parse does not give on its own. First, OPA refuses `=` and `:=` inside a template
// expression — they are literal forms, not terms — so a term followed by one fails here. Second, the stand-in
// parser numbers its own wildcards from `_$0`, which would collide with the outer parser's: every `_$<n>` the
// expression read is renamed to a fresh name of the outer parser, the same name to the same fresh one.

import { CODES, regoError } from '../../core/errors.js';
import { tokenKey } from '../../core/syntax.js';
import { tokenize } from '../../lexer/lexer.js';
import { parseBodyImpl, parseLiteralImpl } from '../../parser/body.js';
import { parseRefSuffixes, parseTermImpl } from '../../parser/expr.js';

// The parser core's Parser over one expression's tokens (src/parser/parser.js, same methods).
class ExprParser {
  constructor(source, tokens) {
    this.source = source;
    this.tokens = tokens;
    this.pos = 0;
    this.wildcardCount = 0;
    this.logic = new Set();
  }

  peek(n = 0) {
    const idx = this.pos + n;
    return idx < this.tokens.length ? this.tokens[idx] : this.tokens[this.tokens.length - 1];
  }

  next() {
    const tok = this.peek();
    if (this.pos < this.tokens.length - 1) this.pos += 1;
    return tok;
  }

  at(key) {
    return tokenKey(this.peek()) === key;
  }

  accept(key) {
    return this.at(key) ? this.next() : null;
  }

  expect(key) {
    if (this.at(key)) return this.next();
    this.fail(`expected ${JSON.stringify(key)}, got ${JSON.stringify(this.peek().text || this.peek().type)}`);
  }

  fail(message) {
    throw regoError(CODES.parse, message);
  }

  mark() {
    return { pos: this.pos, wildcardCount: this.wildcardCount };
  }

  reset(m) {
    this.pos = m.pos;
    this.wildcardCount = m.wildcardCount;
  }

  text(fromToken) {
    const prev = this.pos > 0 ? this.tokens[this.pos - 1] : null;
    if (prev === null || prev.end < fromToken.start) return '';
    return this.source.slice(fromToken.start, prev.end);
  }

  adjacent() {
    const prev = this.pos > 0 ? this.tokens[this.pos - 1] : null;
    return prev !== null && this.peek().start === prev.end;
  }

  freshWildcard() {
    const n = this.wildcardCount;
    this.wildcardCount += 1;
    return `_$${n}`;
  }

  parseTerm(minPower = 0) {
    return parseTermImpl(this, minPower);
  }

  parseLiteral() {
    return parseLiteralImpl(this);
  }

  parseBody(close) {
    return parseBodyImpl(this, close);
  }

  parseRef(head) {
    const start = this.pos > 0 ? this.tokens[this.pos - 1] : this.peek();
    return parseRefSuffixes(this, head, start, false);
  }
}

// The `with <ref> as <term>` modifiers after a term (src/parser/body.js, same shape).
function parseWithTarget(p) {
  const start = p.peek();
  if (start.type !== 'ident' && !(start.type === 'keyword' && p.peek(1).value === '.')) {
    p.fail('expected ref after "with"');
  }
  p.next();
  const base = { kind: 'Ref', text: start.text, head: { kind: 'Var', name: start.value, text: start.text }, path: [] };
  return parseRefSuffixes(p, base, start, false);
}

function parseWithModifiers(p) {
  const mods = [];
  while (p.accept('with')) {
    const target = parseWithTarget(p);
    p.expect('as');
    const value = parseTermImpl(p, 0);
    mods.push({ target, value });
  }
  return mods;
}

const WILDCARD = /^_\$\d+$/;

// Every wildcard the expression read, renamed to a fresh name of the outer parser `p`: the stand-in parser
// numbers from `_$0`, and the outer parser may already hold those names for its own wildcards.
function renameWildcards(term, mods, p) {
  const mapping = new Map();
  const fresh = (name) => {
    if (!mapping.has(name)) mapping.set(name, p.freshWildcard());
    return mapping.get(name);
  };
  const visit = (node) => {
    if (node === null || typeof node !== 'object') return;
    if (node.kind === 'Var' && WILDCARD.test(node.name)) node.name = fresh(node.name);
    for (const field of Object.keys(node)) {
      const value = node[field];
      if (Array.isArray(value)) {
        for (const item of value) visit(item);
      } else if (value !== null && typeof value === 'object') {
        visit(value);
      }
    }
  };
  visit(term);
  for (const mod of mods) {
    visit(mod.target);
    visit(mod.value);
  }
}

// The term of the expression source `src`, with its `with` modifiers: a term, then `with` modifiers, then the
// end of the source. Anything else — `=`, `:=`, a second term, `not`, `some` — is a parse error, as OPA refuses
// every literal form but `with` inside a template expression.
function parseExpression(src, p) {
  const { tokens } = tokenize(src);
  const inner = new ExprParser(src, tokens);
  const term = parseTermImpl(inner, 0);
  if (inner.at('=')) inner.fail("unexpected unification ('=') in template-string expression");
  if (inner.at(':=')) inner.fail("unexpected assignment (':=') in template-string expression");
  const mods = parseWithModifiers(inner);
  if (!inner.at('eof')) inner.fail('expected } to end template string expression');
  renameWildcards(term, mods, p);
  return { term, with: mods };
}

/** The Template node of the template token `token`: its parts, strings and terms, and whether it is the raw form. */
export function parseTemplate(p, token) {
  const parts = [];
  for (const part of token.value) {
    if (typeof part === 'string') {
      parts.push(part);
      continue;
    }
    const { term, with: mods } = parseExpression(part.expr, p);
    parts.push(mods.length > 0 ? { ...term, with: mods } : term);
  }
  return { kind: 'Template', text: token.text, parts, multiline: token.text[1] === '`' };
}
