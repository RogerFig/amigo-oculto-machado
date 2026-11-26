import { readLocalConfig } from '../src/config.js';
import { createDatabase } from '../src/db/sql.js';
import { assertCurrentSchema } from '../src/db/migrate.js';
import { createLocalMailbox } from '../src/mail/local-mailbox.js';
import { deliverLocalBatch } from '../src/mail/worker.js';

async function main() {
  const config = readLocalConfig(process.env);
  if (config.mail.mode !== 'local') throw new Error('Caixa local não habilitada.');
  const db = createDatabase(config.database);
  try {
    await assertCurrentSchema(db.sql);
    const mailbox = await createLocalMailbox(config.mail.directory);
    const result = await deliverLocalBatch(db, config.mail.key, mailbox);
    console.log(`Caixa local: ${result.deliveredLocal} preparadas, ${result.cancelled} canceladas, ${result.failed} tentativas com falha. Nenhum envio externo.`);
  } finally { await db.close(); }
}
main().catch(() => { console.error('Não foi possível processar a caixa local. Verifique configuração, permissões e migrações.'); process.exitCode = 1; });
