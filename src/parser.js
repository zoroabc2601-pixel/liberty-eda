import { tokenize } from './lexer.js';
import { LibertySyntaxError } from './errors.js';

/**
 * Parse Liberty text into a raw AST that preserves every group and attribute,
 * including ones this library does not interpret semantically.
 *
 * Node shapes:
 *   { type: 'root',    children: [...], diagnostics: [...] }
 *   { type: 'group',   name, values: [...], children: [...], line, column }
 *   { type: 'simple',  name, value, line, column }            name : value ;
 *   { type: 'complex', name, values: [...], line, column }    name (v1, v2) ;
 *
 * Values are strings (quoted or identifiers) or numbers.
 *
 * By default the first syntax error throws LibertySyntaxError with
 * line/column. With { tolerant: true }, malformed statements are skipped
 * (recovery synchronizes to the next `;` or `}`) and problems are collected
 * in root.diagnostics instead of throwing.
 */
export function parseLiberty(text, options = {}) {
  const tolerant = options.tolerant === true;
  const diagnostics = [];
  const tokens = tokenize(text, { tolerant, diagnostics });
  let pos = 0;

  const peek = () => tokens[pos];
  const next = () => tokens[pos++];
  const isPunct = (tok, v) => tok.type === 'punct' && tok.value === v;
  const describe = (tok) => (tok.type === 'eof' ? 'end of input' : JSON.stringify(tok.value));
  const error = (message, tok = peek()) => new LibertySyntaxError(message, tok.line, tok.column);

  function expectPunct(v, context) {
    const tok = peek();
    if (!isPunct(tok, v)) throw error(`Expected '${v}' ${context} but found ${describe(tok)}`);
    return next();
  }

  function parseValue() {
    const tok = peek();
    if (tok.type === 'string' || tok.type === 'number' || tok.type === 'identifier') {
      next();
      return tok.value;
    }
    throw error(`Expected a value but found ${describe(tok)}`);
  }

  function parseValueList() {
    // Assumes '(' already consumed; consumes through ')'.
    const values = [];
    if (isPunct(peek(), ')')) { next(); return values; }
    for (;;) {
      values.push(parseValue());
      const tok = peek();
      if (isPunct(tok, ',')) {
        next();
        if (isPunct(peek(), ')')) { next(); return values; } // trailing comma
        continue;
      }
      if (isPunct(tok, ')')) { next(); return values; }
      throw error(`Expected ',' or ')' in value list but found ${describe(tok)}`);
    }
  }

  function parseStatement() {
    const nameTok = peek();
    if (nameTok.type !== 'identifier') {
      throw error(`Expected an attribute or group name but found ${describe(nameTok)}`);
    }
    next();
    const name = nameTok.value;
    const base = { name, line: nameTok.line, column: nameTok.column };
    const tok = peek();

    if (isPunct(tok, ':')) {
      next();
      const value = parseValue();
      if (isPunct(peek(), ';')) next();
      else if (!tolerant) throw error(`Expected ';' after simple attribute '${name}' but found ${describe(peek())}`);
      else diagnostics.push({ message: `Missing ';' after simple attribute '${name}'`, line: peek().line, column: peek().column });
      return { type: 'simple', ...base, value };
    }

    if (isPunct(tok, '(')) {
      next();
      const values = parseValueList();
      const after = peek();
      if (isPunct(after, '{')) {
        next();
        const children = parseStatements(true);
        expectPunct('}', `to close group '${name}'`);
        return { type: 'group', ...base, values, children };
      }
      if (isPunct(after, ';')) {
        next();
        return { type: 'complex', ...base, values };
      }
      if (!tolerant) throw error(`Expected '{' or ';' after '${name} (...)' but found ${describe(after)}`);
      diagnostics.push({ message: `Missing ';' after complex attribute '${name}'`, line: after.line, column: after.column });
      return { type: 'complex', ...base, values };
    }

    throw error(`Expected ':' or '(' after '${name}' but found ${describe(tok)}`);
  }

  function synchronize() {
    // Skip to just past the next ';', or stop before '}' / EOF so the
    // enclosing group can still close normally.
    while (peek().type !== 'eof' && !isPunct(peek(), '}')) {
      if (isPunct(peek(), ';')) { next(); return; }
      next();
    }
  }

  function parseStatements(inGroup) {
    const children = [];
    for (;;) {
      const tok = peek();
      if (tok.type === 'eof') {
        if (inGroup) throw error('Unexpected end of input inside group (missing \'}\')');
        return children;
      }
      if (isPunct(tok, '}')) {
        if (inGroup) return children;
        const err = error("Unexpected '}'");
        if (!tolerant) throw err;
        diagnostics.push({ message: err.message.replace(/ at line \d+, column \d+$/, ''), line: tok.line, column: tok.column });
        next();
        continue;
      }
      if (isPunct(tok, ';')) { next(); continue; } // stray empty statement
      try {
        children.push(parseStatement());
      } catch (err) {
        if (!tolerant || !(err instanceof LibertySyntaxError)) throw err;
        diagnostics.push({
          message: err.message.replace(/ at line \d+, column \d+$/, ''),
          line: err.line,
          column: err.column,
        });
        synchronize();
      }
    }
  }

  const children = parseStatements(false);
  return { type: 'root', children, diagnostics };
}

/** All direct child groups of `node` with the given name. */
export function childGroups(node, name) {
  return (node?.children ?? []).filter((c) => c.type === 'group' && c.name === name);
}

/** First direct child group of `node` with the given name, or null. */
export function firstGroup(node, name) {
  return childGroups(node, name)[0] ?? null;
}

/** Value of a direct simple attribute, or undefined if absent. */
export function simpleValue(node, name) {
  const found = (node?.children ?? []).find((c) => c.type === 'simple' && c.name === name);
  return found ? found.value : undefined;
}

/** Values of a direct complex attribute, or undefined if absent. */
export function complexValues(node, name) {
  const found = (node?.children ?? []).find((c) => c.type === 'complex' && c.name === name);
  return found ? found.values : undefined;
}
