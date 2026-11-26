import { readLocalConfig } from '../config.js';
import { createDatabase } from './sql.js';
import { checksum, migrations } from './migrations.js';
import { migrate } from './migrate.js';

async function main() {
  if (process.argv.slice(2).length === 0) {
    console.log('Plano V2 (sem conexão ou alteração de banco):');
    for (const migration of migrations) console.log(`${migration.id}: ${migration.statements.length} operações, SHA256 ${checksum(migration)}`);
    return;
  }
  if (process.argv.slice(2).join(' ') !== '--apply-local') throw new Error('Argumentos inválidos.');
  const config = readLocalConfig(process.env);
  const database = createDatabase(config.database);
  try {
    const connection = await database.acquire();
    try { await migrate(connection.sql, config.database.database); }
    finally { connection.release(); }
    console.log('Migrações locais V2 aplicadas. Nenhum dado legado foi importado.');
  } finally { await database.close(); }
}

main().catch(() => {
  console.error('Não foi possível concluir. Verifique configuração local, permissões e histórico de migrações. Nenhum rollback automático de DDL foi tentado.');
  process.exitCode = 1;
});
