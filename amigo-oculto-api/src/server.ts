import { createApp } from './app.js';
import { createAccessRepository } from './access/repository.js';
import { readLocalConfig } from './config.js';
import { assertCurrentSchema } from './db/migrate.js';
import { createDatabase } from './db/sql.js';
import { createIdentityRepository } from './identity/repository.js';
import { createIdentityService } from './identity/service.js';
import { createEmailAccessService } from './identity/email-access.js';
import { createLocalMailbox } from './mail/local-mailbox.js';
import { createGoogleProvider } from './identity/google-provider.js';
import { createGoogleService } from './identity/google.js';
import { createManagementService } from './management/service.js';
import { createResultsService } from './results/service.js';

async function main() {
  const config = readLocalConfig(process.env);
  const database = createDatabase(config.database);
  try {
    await assertCurrentSchema(database.sql);
    const identity = await createIdentityService(createIdentityRepository(database));
    if (config.mail.mode === 'local') await createLocalMailbox(config.mail.directory);
    const email = config.mail.mode === 'local' ? createEmailAccessService(database, { key: config.mail.key, origin: config.origin }) : undefined;
    const google = config.google.enabled ? createGoogleService(database, createGoogleProvider(config.google), config.google.key) : undefined;
    const app = createApp(createAccessRepository(database.sql), { identity, email, google, management: createManagementService(database), results: createResultsService(database), origin: config.origin });
    const server = app.listen(config.port, '127.0.0.1');
    server.once('listening', () => console.log(`API V2 local em http://127.0.0.1:${config.port}`));
    server.once('error', async () => { await database.close(); process.exitCode = 1; });
    for (const signal of ['SIGINT', 'SIGTERM'] as const) {
      process.once(signal, () => { server.close(() => { void database.close(); }); });
    }
  } catch (error) { await database.close(); throw error; }
}

main().catch(() => {
  console.error('API V2 não iniciada. Verifique configuração local e migrações; dados estáveis não foram alterados.');
  process.exitCode = 1;
});
