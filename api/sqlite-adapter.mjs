import { DatabaseSync } from 'node:sqlite';
import { readFile, readdir } from 'node:fs/promises';
export async function applyLocalMigrations(db) {
  db.sqlite.exec('CREATE TABLE IF NOT EXISTS _local_migrations (name TEXT PRIMARY KEY)');
  const directory = new URL('./drizzle/', import.meta.url);
  const files = (await readdir(directory)).filter(file => file.endsWith('.sql')).sort();
  for (const name of files) {
    if (db.sqlite.prepare('SELECT name FROM _local_migrations WHERE name = ?').get(name)) continue;
    if (name === '0000_finance.sql' && db.sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'entries'").get()) {
      db.sqlite.prepare('INSERT INTO _local_migrations (name) VALUES (?)').run(name);
      continue;
    }
    const sql = await readFile(new URL(name, directory), 'utf8');
    db.sqlite.exec('BEGIN IMMEDIATE');
    try {
      db.sqlite.exec(sql);
      db.sqlite.prepare('INSERT INTO _local_migrations (name) VALUES (?)').run(name);
      db.sqlite.exec('COMMIT');
    } catch (error) { db.sqlite.exec('ROLLBACK'); throw error; }
  }
}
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
