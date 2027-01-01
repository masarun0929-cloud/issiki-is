/**
 * テスト用の D1 の代わり。Node 22 の node:sqlite でインメモリ DB を作り、
 * Cloudflare D1 の prepare / bind / first / all / run の形に合わせる。
 */
import { DatabaseSync } from 'node:sqlite';

function clean(params) {
  return params.map((v) => {
    if (v === undefined) return null;
    if (typeof v === 'boolean') return v ? 1 : 0;
    return v;
  });
}

export function createD1() {
  const db = new DatabaseSync(':memory:');

  const statement = (sql, params = []) => ({
    bind(...next) {
      return statement(sql, next);
    },
    async all() {
      return { success: true, results: db.prepare(sql).all(...clean(params)) };
    },
    async first(column) {
      const row = db.prepare(sql).get(...clean(params));
      if (!row) return null;
      return column ? row[column] : row;
    },
    async run() {
      const result = db.prepare(sql).run(...clean(params));
      return {
        success: true,
        meta: {
          last_row_id: Number(result.lastInsertRowid),
          changes: Number(result.changes),
        },
      };
    },
  });

  return {
    prepare(sql) {
      return statement(sql);
    },
    async batch(list) {
      const out = [];
      for (const stmt of list) out.push(await stmt.all());
      return out;
    },
    async exec(sql) {
      db.exec(sql);
    },
    close() {
      db.close();
    },
  };
}
