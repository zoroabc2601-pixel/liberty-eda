import { LibertySyntaxError } from './errors.js';

const PUNCT = new Set(['(', ')', '{', '}', ':', ';', ',']);
const IDENT_START = /[A-Za-z_]/;
const IDENT_PART = /[A-Za-z0-9_.$]/;
const DIGIT = /[0-9]/;

/**
 * Tokenize Liberty text.
 * Token: { type: 'identifier'|'string'|'number'|'punct'|'eof', value, line, column }
 * Numbers are returned as JS numbers, except a number immediately followed by
 * unit letters (e.g. unquoted `1ns`) which is returned as a string value so
 * no information is silently dropped.
 */
export function tokenize(text, options = {}) {
  if (typeof text !== 'string') throw new TypeError('Liberty input must be a string');
  const tolerant = options.tolerant === true;
  const diagnostics = options.diagnostics ?? [];
  const tokens = [];
  let i = 0;
  let line = 1;
  let column = 1;

  const fail = (message, l = line, c = column) => {
    const err = new LibertySyntaxError(message, l, c);
    if (!tolerant) throw err;
    diagnostics.push({ message, line: l, column: c });
    return err;
  };
  const advance = (n = 1) => {
    for (let k = 0; k < n && i < text.length; k++) {
      if (text[i] === '\n') { line++; column = 1; } else column++;
      i++;
    }
  };

  while (i < text.length) {
    const ch = text[i];

    // Whitespace and line continuations (backslash-newline).
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\f' || ch === '\v') {
      advance(); continue;
    }
    if (ch === '\\' && (text[i + 1] === '\n' || (text[i + 1] === '\r' && text[i + 2] === '\n'))) {
      advance(text[i + 1] === '\r' ? 3 : 2); continue;
    }

    // Comments: /* ... */ and // ...
    if (ch === '/' && text[i + 1] === '*') {
      const startLine = line, startCol = column;
      advance(2);
      let closed = false;
      while (i < text.length) {
        if (text[i] === '*' && text[i + 1] === '/') { advance(2); closed = true; break; }
        advance();
      }
      if (!closed) fail('Unterminated block comment', startLine, startCol);
      continue;
    }
    if (ch === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') advance();
      continue;
    }

    const startLine = line, startCol = column;

    if (PUNCT.has(ch)) {
      tokens.push({ type: 'punct', value: ch, line: startLine, column: startCol });
      advance(); continue;
    }

    if (ch === '"') {
      advance(); // opening quote
      let value = '';
      let closed = false;
      while (i < text.length) {
        const c = text[i];
        if (c === '"') { advance(); closed = true; break; }
        if (c === '\n') break;
        if (c === '\\') {
          const next = text[i + 1];
          if (next === '\n') { advance(2); continue; } // continuation inside string
          if (next === '\r' && text[i + 2] === '\n') { advance(3); continue; }
          const escapes = { n: '\n', t: '\t', r: '\r', '"': '"', '\\': '\\', '0': '\0' };
          value += Object.prototype.hasOwnProperty.call(escapes, next) ? escapes[next] : (next ?? '');
          advance(next === undefined ? 1 : 2);
          continue;
        }
        value += c; advance();
      }
      if (!closed) fail('Unterminated string', startLine, startCol);
      tokens.push({ type: 'string', value, line: startLine, column: startCol });
      continue;
    }

    // Number: [+-]? (digits [.digits] | .digits) ([eE][+-]?digits)?
    const isNumberStart = DIGIT.test(ch)
      || (ch === '.' && DIGIT.test(text[i + 1] ?? ''))
      || ((ch === '-' || ch === '+') && (DIGIT.test(text[i + 1] ?? '') || (text[i + 1] === '.' && DIGIT.test(text[i + 2] ?? ''))));
    if (isNumberStart) {
      let raw = '';
      if (ch === '-' || ch === '+') { raw += ch; advance(); }
      while (i < text.length && DIGIT.test(text[i])) { raw += text[i]; advance(); }
      if (text[i] === '.') {
        raw += '.'; advance();
        while (i < text.length && DIGIT.test(text[i])) { raw += text[i]; advance(); }
      }
      if (text[i] === 'e' || text[i] === 'E') {
        // Only consume exponent if it is well-formed; `1e` alone stays `1` + identifier.
        let j = i + 1;
        if (text[j] === '-' || text[j] === '+') j++;
        if (DIGIT.test(text[j] ?? '')) {
          raw += text[i]; advance();
          if (text[i] === '-' || text[i] === '+') { raw += text[i]; advance(); }
          while (i < text.length && DIGIT.test(text[i])) { raw += text[i]; advance(); }
        }
      }
      // Unquoted unit glued to a number, e.g. 1ns / 10pf: keep as one string value.
      if (i < text.length && IDENT_START.test(text[i])) {
        let unit = '';
        while (i < text.length && IDENT_PART.test(text[i])) { unit += text[i]; advance(); }
        tokens.push({ type: 'string', value: raw + unit, line: startLine, column: startCol });
      } else {
        tokens.push({ type: 'number', value: Number(raw), line: startLine, column: startCol });
      }
      continue;
    }

    if (IDENT_START.test(ch)) {
      let value = '';
      while (i < text.length && IDENT_PART.test(text[i])) { value += text[i]; advance(); }
      tokens.push({ type: 'identifier', value, line: startLine, column: startCol });
      continue;
    }

    fail(`Unexpected character ${JSON.stringify(ch)}`, startLine, startCol);
    advance(); // tolerant mode: skip and keep going
  }

  tokens.push({ type: 'eof', value: null, line, column });
  return tokens;
}
