export class LibertySyntaxError extends Error {
  constructor(message, line, column) {
    super(`${message} at line ${line}, column ${column}`);
    this.name = 'LibertySyntaxError';
    this.line = line;
    this.column = column;
  }
}
