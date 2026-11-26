import { createHash } from 'node:crypto';
import type { Sql } from './sql.js';
import { checksum, migrations, type Migration } from './migrations.js';

type Applied = { id: string; checksum: string; state: 'running' | 'applied' };

export function checkHistory(history: Applied[], expected: readonly Migration[] = migrations): void {
  for (const row of history) {
    const migration = expected.find(item => item.id === row.id);
    if (!migration || checksum(migration) !== row.checksum || row.state !== 'applied') {
      throw new Error('Histórico de migrações incompatível ou incompleto. Revisão manual necessária.');
    }
  }
  if (history.some((row, index) => row.id !== expected[index]?.id)) {
    throw new Error('Histórico de migrações fora de ordem.');
  }
}

export async function assertCurrentSchema(sql: Sql): Promise<void> {
  const history = await sql.query<Applied>('SELECT id, checksum, state FROM schema_migrations ORDER BY id');
  checkHistory(history);
  if (history.length !== migrations.length) throw new Error('Aplique as migrações locais antes de iniciar a API V2.');
}

// MySQL DDL commits implicitly: use a durable running marker, not a fake rollback.
// A failed migration stays blocked until a human inspects the isolated database.
export async function migrate(sql: Sql, databaseName: string, plan: readonly Migration[] = migrations): Promise<void> {
  if (!/^amigo_oculto_v2_(dev|test_[a-z0-9_]+)$/.test(databaseName)) {
    throw new Error('Migração recusada: banco não pertence ao ambiente local V2.');
  }
  const [currentDatabase] = await sql.query<{ name: string }>('SELECT DATABASE() AS name');
  if (currentDatabase?.name !== databaseName) throw new Error('Migração recusada: conexão aponta para outra base.');
  const lockName = `amigo-v2-${createHash('sha256').update(databaseName).digest('hex').slice(0, 48)}`;
  const [lock] = await sql.query<{ acquired: number }>('SELECT GET_LOCK(?, 0) AS acquired', [lockName]);
  if (lock?.acquired !== 1) throw new Error('Outra migração está em andamento.');
  try {
    await sql.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      id VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
      checksum CHAR(64) NOT NULL,
      state ENUM('running', 'applied') NOT NULL,
      applied_at DATETIME(3) NULL
    ) ENGINE=InnoDB`);
    const history = await sql.query<Applied>('SELECT id, checksum, state FROM schema_migrations ORDER BY id');
    checkHistory(history, plan);
    for (const migration of plan.slice(history.length)) {
      await sql.query('INSERT INTO schema_migrations (id, checksum, state) VALUES (?, ?, ?)', [migration.id, checksum(migration), 'running']);
      for (const statement of migration.statements) await sql.query(statement);
      await sql.query('UPDATE schema_migrations SET state = ?, applied_at = UTC_TIMESTAMP(3) WHERE id = ?', ['applied', migration.id]);
    }
  } finally {
    await sql.query('SELECT RELEASE_LOCK(?)', [lockName]);
  }
}
