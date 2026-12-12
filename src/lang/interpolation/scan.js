// The `$` lexeme for L036-interpolation: one token for a whole template string `$"…{expr}…"` or `` $`…` ``.
//
// The token's value is the template's parts: literal strings, and `{expr}` sources as `{expr}` objects — the
// expressions are parsed into terms later, by the term function, because only the parser knows terms. A literal
// run is sliced from the source, so a CR LF inside a raw template survives whole; an escape decodes into the run.
//
// The two forms differ only in escapes and newlines. The quoted form reads escapes as a string does (`\" \\ \/
// \b \f \n \r \t \uXXXX`, plus `\{` for a literal brace) and refuses a raw newline in literal text; a newline
// inside an `{...}` expression is allowed, as a `#` comment is. The raw form reads no escapes except `\{` — a
// backslash before anything else is a literal backslash — and allows newlines anywhere. A bare `}` in literal text
// is literal; a `{` always opens an expression, which is scanned to its matching `}` with strings, raw strings,
// nested templates and `#` comments skipped as units.

import { CODES, regoError } from '../../core/errors.js';

const ESCAPES = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', '{': '{' };
const HEX4 = /^[0-9a-fA-F]{4}$/;

function fail(message) {
  throw regoError(CODES.parse, message);
}

// The decoded character of the escape after the backslash, `s` past the backslash.
function readEscape(s) {
  if (s.eof()) fail('unterminated template string');
  const ch = s.advance();
  if (ESCAPES[ch] !== undefined) return ESCAPES[ch];
  if (ch !== 'u') fail(`invalid escape \\${ch}`);
  const hex = s.source.slice(s.pos, s.pos + 4);
  if (!HEX4.test(hex)) fail('invalid \\u escape');
  for (let i = 0; i < 4; i++) s.advance();
  return String.fromCharCode(parseInt(hex, 16));
}

// Past the `"..."` string `s` is at, newlines and invalid escapes refused as the string scanner refuses them.
function skipString(s) {
  s.advance();
  for (;;) {
    if (s.eof()) fail('non-terminated string');
    const ch = s.peek();
    if (ch === '"') {
      s.advance();
      return;
    }
    if (ch === '\n') fail('invalid newline in string');
    if (ch === '\\') {
      s.advance();
      if (s.eof()) fail('non-terminated string');
      if (s.peek() === 'u') {
        s.advance();
        const hex = s.source.slice(s.pos, s.pos + 4);
        if (HEX4.test(hex)) {
          for (let i = 0; i < 4; i++) s.advance();
          continue;
        }
      }
      s.advance();
      continue;
    }
    s.advance();
  }
}

// Past the `` `...` `` raw string `s` is at; newlines are allowed inside one.
function skipRawString(s) {
  s.advance();
  for (;;) {
    if (s.eof()) fail('non-terminated raw string');
    if (s.peek() === '`') {
      s.advance();
      return;
    }
    s.advance();
  }
}

// The source text of the `{expr}` `s` is at, through its matching `}`: braces nest, and strings, raw strings,
// nested templates and `#` comments are skipped as units so their braces never count. A newline is allowed inside
// an expression in either form — OPA's quoted form refuses a newline only in literal text, not in an expression —
// and so is a `#` comment to end of line.
function scanExpression(s) {
  s.advance();
  const start = s.pos;
  let depth = 1;
  for (;;) {
    if (s.eof()) fail('non-terminated string');
    const ch = s.peek();
    if (ch === '"') {
      skipString(s);
      continue;
    }
    if (ch === '`') {
      skipRawString(s);
      continue;
    }
    if (ch === '$' && (s.peek(1) === '"' || s.peek(1) === '`')) {
      s.advance();
      readTemplate(s, s.peek() === '`');
      continue;
    }
    if (ch === '#') {
      while (!s.eof() && s.peek() !== '\n' && s.peek() !== '\r') s.advance();
      continue;
    }
    if (ch === '{') {
      depth += 1;
      s.advance();
      continue;
    }
    if (ch === '}') {
      s.advance();
      depth -= 1;
      if (depth === 0) {
        const src = s.source.slice(start, s.pos - 1);
        if (src.trim() === '') fail('empty template-string expression');
        return src;
      }
      continue;
    }
    s.advance();
  }
}

// The parts of the template whose opener `s` is at (`"` or backtick): `readTemplate` consumes the opener and
// the closer and returns the parts. A literal run is a string; an expression is `{expr}` with the raw source.
function readTemplate(s, raw) {
  const opener = raw ? '`' : '"';
  s.advance();
  const parts = [];
  let literal = '';
  let litStart = s.pos;
  const flush = () => {
    if (s.pos > litStart) literal += s.source.slice(litStart, s.pos);
    if (literal.length > 0) {
      parts.push(literal.toWellFormed());
      literal = '';
    }
    litStart = s.pos;
  };
  for (;;) {
    if (s.eof()) fail('unterminated template string');
    const ch = s.peek();
    if (ch === opener) {
      flush();
      s.advance();
      return parts;
    }
    if (ch === '\n' && !raw) fail('invalid newline in string');
    if (ch === '\r' && s.peek(1) === '\n' && !raw) fail('invalid newline in string');
    if (!raw && ch.charCodeAt(0) < 0x20 && ch !== '\r' && ch !== '\t') fail('invalid control character in string');
    if (ch === '\\') {
      flush();
      s.advance();
      if (raw) {
        if (s.peek() === '{') {
          s.advance();
          literal += '{';
        } else {
          literal += '\\';
        }
      } else {
        literal += readEscape(s);
      }
      litStart = s.pos;
      continue;
    }
    if (ch === '{') {
      flush();
      parts.push({ expr: scanExpression(s) });
      litStart = s.pos;
      continue;
    }
    s.advance();
  }
}

/** The `template` token of the `$"..."` or `` $`...` `` string `s` is at: the lexer's `$` entry. */
export function scanTemplate(s, nl) {
  const { pos: start, line, col } = s;
  s.advance();
  if (s.peek() !== '"' && s.peek() !== '`') fail('unexpected character $');
  const parts = readTemplate(s, s.peek() === '`');
  return { type: 'template', value: parts, text: s.source.slice(start, s.pos), start, end: s.pos, line, col, nl };
}
