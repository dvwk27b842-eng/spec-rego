// L036-interpolation: Template strings `$"…{expr}…"` and `` $`…` ``: values as text, escapes, undefined parts.
// Its row is in DESIGN.md "Leaves".
//
// A template is one token, made by the `$` lexeme: literal text and `{expr}` sources. The term function parses
// each expression with the real parser, so a part is any term — a call, a ref, a comprehension, a nested template
// — and a `with` after it. A part that yields nothing renders as `<undefined>`; the template yields once per
// combination of its parts' values. Strings render as themselves, every other value as textOf writes it.

import { intercept } from '../core/eval.js';
import { defineBuiltin, defineLexeme, defineNode, defineSyntax } from '../core/registry.js';
import { evalTemplate, matchTemplate } from './interpolation/eval.js';
import { parseTemplate } from './interpolation/parse.js';
import { templateString } from './interpolation/render.js';
import { scanTemplate } from './interpolation/scan.js';

defineLexeme('$', scanTemplate);
defineSyntax('term', 'template', parseTemplate);
defineNode('Template', evalTemplate);
defineBuiltin('internal.template_string', { fn: templateString });
// A template in a match position binds its unbound-variable parts from the string it must equal.
intercept('match', 'Template', matchTemplate);
