import { createPool } from 'mysql2/promise';
import type { LocalConfig } from '../config.js';

export type SqlValue = string | number | boolean | Date | Buffer | null;

export interface Sql {
  query<T extends object>(statement: string, values?: SqlValue[]): Promise<T[]>;
}

export function createDatabase(config: LocalConfig['database']) {
  const pool = createPool({ ...config, connectionLimit: 5, multipleStatements: false,
    timezone: 'Z', charset: 'utf8mb4', dateStrings: true });

  const sql: Sql = {
    async query<T extends object>(statement: string, values: SqlValue[] = []) {
      const [rows] = await pool.execute(statement, values);
      return (Array.isArray(rows) ? rows : []) as T[];
    },
  };

  return {
    sql,
    close: () => pool.end(),
    async transaction<T>(work: (sql: Sql) => Promise<T>): Promise<T> {
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        const result = await work({
          async query<R extends object>(statement: string, values: SqlValue[] = []) {
            const [rows] = await connection.execute(statement, values);
            return (Array.isArray(rows) ? rows : []) as R[];
          },
        });
        await connection.commit();
        return result;
      } catch (error) { await connection.rollback(); throw error; }
      finally { connection.release(); }
    },
    async acquire() {
      const connection = await pool.getConnection();
      const lockedSql: Sql = {
        async query<T extends object>(statement: string, values: SqlValue[] = []) {
          const [rows] = await connection.execute(statement, values);
          return (Array.isArray(rows) ? rows : []) as T[];
        },
      };
      return { sql: lockedSql, release: () => connection.release(),
        beginTransaction: () => connection.beginTransaction(),
        commit: () => connection.commit(), rollback: () => connection.rollback() };
    },
  };
}
