import { DatabaseSync } from 'node:sqlite';
export class LocalD1 {
  constructor(filename) { this.sqlite = new DatabaseSync(filename); }
  prepare(sql) {
    const sqlite = this.sqlite;
    function statement(parameters = []) {
      function execute() {
        const query = sqlite.prepare(sql);
        if (query.columns().length) return { results: query.all(...parameters), meta: { changes: 0 }, success: true };
        const result = query.run(...parameters);
        return { results: [], meta: { changes: Number(result.changes) }, success: true };
      }
      return {
        bind: (...values) => statement(values),
        first: async () => execute().results[0] || null,
        all: async () => execute(),
        run: async () => execute(),
        execute
      };
    }
    return statement();
  }
  async batch(statements) {
    this.sqlite.exec('BEGIN IMMEDIATE');
    try {
      const results = statements.map(statement => statement.execute());
      this.sqlite.exec('COMMIT');
      return results;
    } catch (error) { this.sqlite.exec('ROLLBACK'); throw error; }
  }
  close() { this.sqlite.close(); }
}
