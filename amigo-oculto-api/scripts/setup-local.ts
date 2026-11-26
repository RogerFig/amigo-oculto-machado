// Explicit fresh local setup only. Never reads V1 configuration, overwrites an
// existing .env, alters an existing MySQL user, or targets a remote database.
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createConnection, type RowDataPacket } from 'mysql2/promise';

const database = 'amigo_oculto_v2_dev', user = 'amigo_oculto_v2_local', host = '127.0.0.1';
const envFile = fileURLToPath(new URL('../.env', import.meta.url));

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Produção não é permitida.');
  if (process.argv.slice(2).length === 0) {
    console.log('Plano local: banco V2 novo, usuário restrito ao próprio banco, .env privada e caixa de e-mail local. Sem conexão ou alterações. Use --apply para executar.');
    return;
  }
  if (process.argv.slice(2).join(' ') !== '--apply') throw new Error('Argumentos inválidos.');
  if (existsSync(envFile)) throw new Error('Já existe .env V2; configuração preservada.');
  const admin = await createConnection({ host, port: 3306, user: process.env.V2_LOCAL_SETUP_MYSQL_USER || 'root', password: process.env.V2_LOCAL_SETUP_MYSQL_PASSWORD || '' });
  let locked = false;
  try {
    const [lock] = await admin.query<RowDataPacket[]>("SELECT GET_LOCK('amigo_v2_fresh_local_setup', 0) AS acquired");
    if (lock[0]?.acquired !== 1) throw new Error('Outro setup está em andamento.');
    locked = true;
    const [schemas] = await admin.query<RowDataPacket[]>('SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?', [database]);
    const [users] = await admin.query<RowDataPacket[]>('SELECT User FROM mysql.user WHERE User = ?', [user]);
    if (schemas.length || users.length) throw new Error('Banco ou usuário V2 já existe; nenhuma redefinição automática permitida.');
    const [settings] = await admin.query<RowDataPacket[]>('SELECT @@GLOBAL.partial_revokes AS partial_revokes');
    // With partial_revokes disabled, MySQL treats underscores in database
    // grants as wildcards even inside backticks. Keep this grant exact.
    const grantDatabase = settings[0]?.partial_revokes ? database : database.replaceAll('_', '\\_');
    const password = randomBytes(32).toString('hex'), mailKey = randomBytes(32).toString('hex'), googleKey = randomBytes(32).toString('hex');
    const contents = [
      '# Local V2 only. Generated privately; never commit, share, or use in production.',
      'V2_PORT=3001', 'V2_APP_ORIGIN=http://127.0.0.1:5175',
      `V2_DATABASE_HOST=${host}`, 'V2_DATABASE_PORT=3306', `V2_DATABASE_NAME=${database}`, `V2_DATABASE_USER=${user}`, `V2_DATABASE_PASSWORD=${password}`,
      'V2_MAIL_MODE=local', `V2_MAIL_ENCRYPTION_KEY=${mailKey}`,
      'V2_GOOGLE_ENABLED=false', 'V2_GOOGLE_CLIENT_ID=', 'V2_GOOGLE_CLIENT_SECRET=', `V2_GOOGLE_CONTEXT_KEY=${googleKey}`, '',
    ].join('\n');
    // Publish the private credentials before DDL: failures preserve recoverable
    // state for inspection instead of dropping/resetting anything automatically.
    const file = await open(envFile, 'wx', 0o600);
    try { await file.writeFile(contents); await file.sync(); } finally { await file.close(); }
    await admin.query('CREATE DATABASE ?? CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci', [database]);
    await admin.query('CREATE USER ?@? IDENTIFIED BY ?', [user, host, password]);
    await admin.query('GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES ON ??.* TO ?@?', [grantDatabase, user, host]);
    const restricted = await createConnection({ host, port: 3306, user, password, database });
    try { await restricted.query('SELECT 1'); } finally { await restricted.end(); }
    console.log('Banco V2 local e usuário restrito criados; .env privada (0600) preparada. Nenhuma credencial foi impressa. Aplique migrações e crie o administrador no terminal interativo.');
  } finally {
    try { if (locked) await admin.query("SELECT RELEASE_LOCK('amigo_v2_fresh_local_setup')"); }
    finally { await admin.end(); }
  }
}

main().catch(() => {
  console.error('Setup local não concluído. Configurações/recursos existentes ou parciais foram preservados. Inspecione o estado antes de tentar novamente; nada foi sobrescrito ou removido.');
  process.exitCode = 1;
});
