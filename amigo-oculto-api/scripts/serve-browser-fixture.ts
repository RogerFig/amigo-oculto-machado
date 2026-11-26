// Disposable, loopback-only fixture server. Never load .env or seed persistent data.
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { createConnection, type Connection } from 'mysql2/promise';
import { createApp } from '../src/app.js';
import { createAccessRepository } from '../src/access/repository.js';
import { createDatabase } from '../src/db/sql.js';
import { migrate } from '../src/db/migrate.js';
import { bootstrapAdmin } from '../src/identity/bootstrap.js';
import { createIdentityRepository } from '../src/identity/repository.js';
import { createIdentityService } from '../src/identity/service.js';
import { createEmailAccessService } from '../src/identity/email-access.js';
import { createLocalMailbox } from '../src/mail/local-mailbox.js';
import { deliverLocalBatch } from '../src/mail/worker.js';
import { mkdir, unlink, rmdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGoogleService } from '../src/identity/google.js';
import { createGoogleFixtureProvider } from './google-fixture-provider.js';
import { createManagementService } from '../src/management/service.js';
import { createResultsService } from '../src/results/service.js';

const schema = `amigo_oculto_v2_test_browser_${randomBytes(8).toString('hex')}`;
let root: Connection | undefined, db: ReturnType<typeof createDatabase> | undefined, server: Server | undefined;
let created = false, cleanupPromise: Promise<void> | undefined;
const mailDirectory = fileURLToPath(new URL('../.browser-test-mail/', import.meta.url));
const writtenMessages = new Set<string>();
let mailCreated = false, timer: ReturnType<typeof setInterval> | undefined, delivery: Promise<unknown> | null = null;
function cleanup() {
  return cleanupPromise ||= (async () => {
    try {
      if (server) await new Promise<void>(resolve => { server!.close(() => resolve()); server!.closeIdleConnections(); });
      if (timer) clearInterval(timer);
      if (delivery) await delivery;
      if (mailCreated) {
        for (const id of writtenMessages) await unlink(join(mailDirectory, `${id}.json`));
        await rmdir(mailDirectory);
      }
      if (db) await db.close();
      if (created && /^amigo_oculto_v2_test_browser_[a-f0-9]{16}$/.test(schema)) {
        await root!.query('DROP DATABASE ??', [schema]);
        console.log('Fixture de navegador: schema temporário próprio removido.');
      }
    } finally { if (root) await root.end(); }
  })();
}

async function main() {
  if (process.env.NODE_ENV === 'production' || process.argv.slice(2).join(' ') !== '--browser-tests') throw new Error('Explicit local test flag required.');
  const credentials = { host: '127.0.0.1', port: 3306, user: process.env.V2_TEST_MYSQL_USER || 'root', password: process.env.V2_TEST_MYSQL_PASSWORD || '' };
  root = await createConnection(credentials);
  await root.query('CREATE DATABASE ?? CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci', [schema]); created = true;
  db = createDatabase({ ...credentials, database: schema });
  const connection = await db.acquire();
  try { await migrate(connection.sql, schema); } finally { connection.release(); }
  const admin = await bootstrapAdmin(db, { name: 'Admin de teste de navegador', email: 'browser-admin@example.invalid', password: 'uma frase ficticia para teste de navegador' });
  await db.sql.query('INSERT INTO families (id, name) VALUES (?, ?)', [randomUUID(), 'Família reservada de teste']);
  const identity = await createIdentityService(createIdentityRepository(db));
  for (const variant of ['desktop', 'mobile']) {
    const { id } = await identity.createFamily(admin, { name: `Família de e-mail ${variant}` });
    const invite = await identity.inviteOrganizer(admin, id, { email: `browser-mail-${variant}@example.invalid` });
    await identity.acceptNew({ token: invite.token, displayName: `Pessoa do e-mail ${variant}`, password: 'uma frase ficticia para teste de navegador' });
    const googleFamily = await identity.createFamily(admin, { name: `Família Google existente ${variant}` });
    const googleInvite = await identity.inviteOrganizer(admin, googleFamily.id, { email: `browser-google-${variant}@example.invalid` });
    await identity.acceptNew({ token: googleInvite.token, displayName: `Pessoa Google ${variant}`, password: 'uma frase ficticia para teste de navegador' });
    const managementFamily = await identity.createFamily(admin, { name: `Família gestão ${variant}` });
    const managementInvite = await identity.inviteOrganizer(admin, managementFamily.id, { email: `browser-management-${variant}@example.invalid` });
    await identity.acceptNew({ token: managementInvite.token, displayName: `Organizador gestão ${variant}`, password: 'uma frase ficticia para teste de navegador' });
  }
  await mkdir(mailDirectory, { mode: 0o700 }); mailCreated = true;
  const localMailbox = await createLocalMailbox(mailDirectory), key = randomBytes(32).toString('hex');
  const mailbox = { async write(id: string, message: Parameters<typeof localMailbox.write>[1]) { await localMailbox.write(id, message); writtenMessages.add(id); } };
  const email = createEmailAccessService(db, { key, origin: 'http://127.0.0.1:5176' });
  const googleFixture = createGoogleFixtureProvider('http://127.0.0.1:5176');
  const google = createGoogleService(db, googleFixture.provider, randomBytes(32).toString('hex'));
  // Higher ceiling is fixture-only; the real server and unit tests retain 10/15min.
  const app = createApp(createAccessRepository(db.sql), { identity, email, google, management: createManagementService(db), results: createResultsService(db), origin: 'http://127.0.0.1:5176', authAttemptLimit: 100 });
  server = createServer((req, res) => {
    if (new URL(req.url || '/', 'http://127.0.0.1:5176').pathname.startsWith('/auth/google/test-provider')) void googleFixture.handle(req, res);
    else app(req, res);
  });
  await new Promise<void>((resolve, reject) => { server!.once('error', reject); server!.listen(3003, '127.0.0.1', resolve); });
  timer = setInterval(() => {
    if (delivery) return;
    delivery = deliverLocalBatch(db!, key, mailbox).catch(() => { console.error('Falha genérica na caixa local de teste.'); }).finally(() => { delivery = null; });
  }, 100);
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { void cleanup().then(() => process.exit(0), () => process.exit(1)); });
  console.log('API de teste local pronta em 127.0.0.1:3003. Apenas dados fictícios, schema descartável.');
}
main().catch(async () => { console.error('Não foi possível iniciar a fixture local de navegador.'); try { await cleanup(); } finally { process.exitCode = 1; } });
