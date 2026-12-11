import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const auditSql = readFileSync(new URL('./findings.sql', import.meta.url), 'utf8');
const sample = fileURLToPath(new URL('../../examples/ledger/Food_Trading.sqlite3', import.meta.url));

// Read all the rows used by a response within one consistent database snapshot.
export async function openLedger(env = process.env) {
  const driver = env.LEAKGUARD_DB || 'sqlite';
  if (driver === 'sqlite') {
    const { DatabaseSync } = await import('node:sqlite');
    const file = env.LEAKGUARD_SQLITE || sample;
    return {
      driver,
      async read(task) {
        const db = new DatabaseSync(file, { readOnly: true });
        try {
          db.exec('BEGIN');
          return await task((sql, args = []) => {
            const stmt = db.prepare(sql);
            stmt.setReadBigInts(true);
            return numbers(stmt.all(...args));
          });
        } finally {
          db.close();
        }
      },
      close() {},
    };
  }
  if (driver !== 'mysql') throw new Error('LEAKGUARD_DB must be sqlite or mysql.');
  const { createPool } = await import('mysql2/promise');
  const pool = createPool({
    host: env.MYSQL_HOST || '127.0.0.1', port: Number(env.MYSQL_PORT || 3306),
    database: env.MYSQL_DATABASE || 'leakguard_food_trading',
    user: env.MYSQL_USER, password: env.MYSQL_PASSWORD,
    dateStrings: true, supportBigNumbers: true, bigNumberStrings: true, connectionLimit: 4,
  });
  return {
    driver,
    async read(task) {
      const conn = await pool.getConnection();
      try {
        await conn.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        await conn.query('START TRANSACTION READ ONLY');
        const result = await task(async (sql, args = []) => numbers((await conn.execute(sql, args))[0]));
        await conn.commit();
        return result;
      } catch (error) {
        await conn.rollback();
        throw error;
      } finally {
        conn.release();
      }
    },
    close: () => pool.end(),
  };
}

function numbers(rows) {
  return rows.map(row => {
    for (const [key, value] of Object.entries(row)) {
      if (value !== null && (typeof value === 'bigint' || key.endsWith('_paise') || key.startsWith('packs_'))) {
        const number = Number(value);
        if (!Number.isSafeInteger(number)) throw new RangeError('Ledger amount exceeds supported integer precision.');
        row[key] = number;
      }
    }
    return row;
  });
}
