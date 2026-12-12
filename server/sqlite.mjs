import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

// The local adapter deliberately mirrors the small D1 surface used by api.mjs.
// batch() executes synchronously inside one SQLite transaction, just like D1.
export function openSqliteDatabase(filename = ':memory:') {
  const connection = new DatabaseSync(filename);
  try {
    connection.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');

    // CREATE IF NOT EXISTS does not update an installed table's CHECK clause.
    // Serialize upgrades with writers and copy existing PDFs in one transaction.
    connection.exec('BEGIN IMMEDIATE');
    try {
      const installed=connection.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name='pmf_runs'").get();
      const companiesInstalled=connection.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name='companies'").get();
      if(companiesInstalled&&!connection.prepare('PRAGMA table_info(companies)').all().some(column=>column.name==='active'))connection.exec('ALTER TABLE companies ADD COLUMN active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1));');
      if(installed&&!connection.prepare('PRAGMA table_info(pmf_runs)').all().some(column=>column.name==='stage')){
        connection.exec('ALTER TABLE pmf_runs ADD COLUMN stage INTEGER NOT NULL DEFAULT 1 CHECK(stage BETWEEN 1 AND 4); DROP INDEX IF EXISTS pmf_active_business;');
      }
      const logsInstalled=connection.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name='ai_communication_logs'").get();
      if(logsInstalled&&connection.prepare('PRAGMA foreign_key_list(ai_communication_logs)').all().some(key=>key.table==='pmf_runs'))connection.exec(readFileSync(new URL('./migrate-pitch-logs.sql',import.meta.url),'utf8'));
      connection.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
      connection.exec(readFileSync(new URL('./migrate-initial-email.sql',import.meta.url),'utf8'));
      const {sql} = connection.prepare("SELECT sql FROM sqlite_schema WHERE type='table' AND name='plan_dossiers'").get();
      if (!sql.includes("'munito'")) connection.exec(readFileSync(new URL('./migrate-munito.sql', import.meta.url), 'utf8'));
      const dossierSql=connection.prepare("SELECT sql FROM sqlite_schema WHERE type='table' AND name='plan_dossiers'").get().sql;
      if(/page_count\s+BETWEEN\s+20\s+AND\s+30/i.test(dossierSql))connection.exec(readFileSync(new URL('./migrate-flexible-dossiers.sql',import.meta.url),'utf8'));
      connection.exec('COMMIT');
    } catch (error) {
      connection.exec('ROLLBACK');
      throw error;
    }
  } catch (error) {
    connection.close();
    throw error;
  }

  class Statement {
    constructor(sql, values = []) { this.sql = sql; this.values = values; }
    bind(...values) { return new Statement(this.sql, values); }
    execute(method = 'run') {
      const statement = connection.prepare(this.sql);
      if (method === 'all') return { results: statement.all(...this.values) };
      if (method === 'first') return statement.get(...this.values) ?? null;
      const result = statement.run(...this.values);
      return { success: true, meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) } };
    }
    async first(column) {
      const row = this.execute('first');
      return column ? row?.[column] ?? null : row;
    }
    async all() { return this.execute('all'); }
    async run() { return this.execute(); }
  }

  return {
    prepare(sql) { return new Statement(sql); },
    async batch(statements) {
      connection.exec('BEGIN IMMEDIATE');
      try {
        const results = statements.map(statement => statement.execute());
        connection.exec('COMMIT');
        return results;
      } catch (error) {
        connection.exec('ROLLBACK');
        throw error;
      }
    },
    async exec(sql) { connection.exec(sql); return { success: true }; },
    close() { connection.close(); }
  };
}

export const createSqliteDatabase = openSqliteDatabase;
