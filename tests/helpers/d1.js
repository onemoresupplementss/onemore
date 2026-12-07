// A stand-in for Cloudflare D1 built on Node's own SQLite (node:sqlite, Node 22.13+), so the tests
// run the real migrations and the real SQL. It copies the D1 behaviours the code relies on:
// prepare().bind().first()/all()/run(), batch() as one transaction, booleans stored as 1/0,
// and an error for undefined values (D1 refuses them too).
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';

const MIGRATIONS = new URL('../../migrations/', import.meta.url);

function bindValue(v) {
  if (v === undefined) throw new TypeError('D1_TYPE_ERROR: Type undefined is not supported');
  if (typeof v === 'boolean') return v ? 1 : 0;
  return v;
}

const plain = (row) => (row ? { ...row } : null);

class Statement {
  constructor(db, sql, params = []) {
    this.db = db;
    this.sql = sql;
    this.params = params;
  }
  bind(...params) {
    return new Statement(this.db, this.sql, params.map(bindValue));
  }
  _stmt() {
    return this.db.sqlite.prepare(this.sql);
  }
  async first(column) {
    const row = plain(this._stmt().get(...this.params));
    if (column === undefined) return row;
    return row ? (row[column] ?? null) : null;
  }
  async all() {
    return this._all();
  }
  _all() {
    const stmt = this._stmt();
    if (stmt.columns().length) {
      const results = stmt.all(...this.params).map(plain);
      return { success: true, results, meta: { changes: 0 } };
    }
    const info = stmt.run(...this.params);
    return { success: true, results: [], meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) } };
  }
  async run() {
    return this._all();
  }
  async raw() {
    return this._stmt().all(...this.params).map((r) => Object.values(r));
  }
}

export function createTestDb({ migrate = true } = {}) {
  const sqlite = new DatabaseSync(':memory:');
  const db = {
    sqlite,
    prepare: (sql) => new Statement(db, sql),
    async batch(statements) {
      sqlite.exec('BEGIN');
      try {
        const out = statements.map((s) => s._all());
        sqlite.exec('COMMIT');
        return out;
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
    },
    async exec(sql) {
      sqlite.exec(sql);
      return { count: 1 };
    },
  };
  if (migrate) {
    for (const f of readdirSync(MIGRATIONS).filter((n) => n.endsWith('.sql')).sort()) {
      sqlite.exec(readFileSync(new URL(f, MIGRATIONS), 'utf8'));
    }
  }
  return db;
}
