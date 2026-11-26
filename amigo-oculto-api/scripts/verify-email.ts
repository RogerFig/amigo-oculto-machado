// Opt-in local MySQL/filesystem test; no .env, remote server or external email.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createConnection } from 'mysql2/promise';
import { mkdtemp, readFile, readdir, unlink, rmdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabase } from '../src/db/sql.js';
import { migrate } from '../src/db/migrate.js';
import { bootstrapAdmin } from '../src/identity/bootstrap.js';
import { createAccessRepository } from '../src/access/repository.js';
import { createEmailAccessService } from '../src/identity/email-access.js';
import { createApp } from '../src/app.js';
import { digest, newSession, verifyPassword } from '../src/identity/security.js';
import { createIdentityRepository } from '../src/identity/repository.js';
import { createLocalMailbox } from '../src/mail/local-mailbox.js';
import { decryptMail } from '../src/mail/crypto.js';
import { deliverLocalBatch } from '../src/mail/worker.js';

let phase = 'setup';
async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Local test only.');
  const schema = `amigo_oculto_v2_test_email_${randomBytes(8).toString('hex')}`;
  const credentials = { host: '127.0.0.1', port: 3306, user: process.env.V2_TEST_MYSQL_USER || 'root', password: process.env.V2_TEST_MYSQL_PASSWORD || '' };
  const root = await createConnection(credentials);
  let created = false, db: ReturnType<typeof createDatabase> | undefined, directory: string | undefined, server: Server | undefined;
  try {
    await root.query('CREATE DATABASE ?? CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci', [schema]); created = true;
    db = createDatabase({ ...credentials, database: schema });
    const connection = await db.acquire();
    try { await migrate(connection.sql, schema); } finally { connection.release(); }
    directory = await mkdtemp(join(fileURLToPath(new URL('../', import.meta.url)), '.email-test-mail-'));
    const key = randomBytes(32).toString('hex'), mailbox = await createLocalMailbox(directory);
    const password = 'uma frase de teste antiga e ficticia', replacement = 'uma frase de teste nova e ficticia';
    const user = await bootstrapAdmin(db, { name: 'Pessoa fictícia', email: 'mail-owner@example.invalid', password });
    const other = randomUUID(), otherSession = randomBytes(32).toString('hex');
    await db.sql.query('INSERT INTO users (id, display_name, email) VALUES (?, ?, ?)', [other, 'Outra pessoa fictícia', 'other@example.invalid']);
    await db.sql.query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, DATE_ADD(UTC_TIMESTAMP(3), INTERVAL 1 HOUR))', [digest(otherSession), other]);
    const email = createEmailAccessService(db, { key, origin: 'http://127.0.0.1:5175' });
    const access = createAccessRepository(db.sql);
    server = createServer(createApp(access, { email, origin: 'http://127.0.0.1:5175' }));
    await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const request = (address: string) => fetch(`${base}/auth/email-link`, { method: 'POST', headers: { Origin: 'http://127.0.0.1:5175', 'Content-Type': 'application/json' }, body: JSON.stringify({ email: address }) });
    const tokenFrom = (text: string, fragment: string) => {
      const found = text.match(new RegExp(`http://127\\.0\\.0\\.1:5175/#${fragment}=[a-f0-9]{64}`));
      assert.ok(found, 'Expected a fixture-only link.');
      return new URLSearchParams(new URL(found[0]).hash.slice(1)).get(fragment)!;
    };
    const latest = async (purpose: string) => {
      const [row] = await db!.sql.query<{ id: string; encrypted_payload: string; token_hash: string }>(`SELECT m.id, m.encrypted_payload, t.token_hash FROM mail_outbox m
        JOIN email_access_tokens t ON t.id = m.credential_id WHERE t.user_id = ? AND t.purpose = ? ORDER BY t.created_at DESC LIMIT 1`, [user, purpose]);
      assert.ok(row);
      return { ...row, message: JSON.parse(decryptMail(key, row.id, row.encrypted_payload)) as { text: string; to: string } };
    };
    const ageRequests = () => db!.sql.query('UPDATE email_access_tokens SET created_at = DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 2 MINUTE) WHERE user_id = ?', [user]);

    phase = 'non-enumeration and cooldown';
    const unknown = await request('unknown@example.invalid'), known = await request('mail-owner@example.invalid');
    assert.equal(known.status, 202); assert.equal(unknown.status, 202);
    assert.deepEqual(await known.json(), await unknown.json());
    await request('mail-owner@example.invalid');
    assert.equal((await db.sql.query<{ count: number }>('SELECT COUNT(*) AS count FROM email_access_tokens'))[0].count, 1);
    await ageRequests();
    await root.query("CREATE TRIGGER ??.email_request_failure BEFORE INSERT ON ??.audit_events FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'fixture failure'", [schema, schema]);
    await assert.rejects(email.request('mail-owner@example.invalid', 'login'));
    assert.equal((await db.sql.query<{ count: number }>('SELECT COUNT(*) AS count FROM email_access_tokens'))[0].count, 1);
    assert.equal((await db.sql.query<{ count: number }>('SELECT COUNT(*) AS count FROM mail_outbox'))[0].count, 1);
    await root.query('DROP TRIGGER ??.email_request_failure', [schema]);
    const first = await latest('login'), token = tokenFrom(first.message.text, 'acesso');
    assert.equal(first.token_hash, digest(token)); assert.ok(!first.encrypted_payload.includes(token));
    assert.ok(!first.encrypted_payload.includes('mail-owner@example.invalid'));
    assert.equal((await deliverLocalBatch(db, key, mailbox)).deliveredLocal, 1);
    assert.equal(JSON.parse(await readFile(join(directory, `${first.id}.json`), 'utf8')).to, 'mail-owner@example.invalid');
    // Simulate a write that survived an ambiguous commit; local retry must not duplicate.
    await db.sql.query("UPDATE mail_outbox SET status = 'pending' WHERE id = ?", [first.id]);
    assert.equal((await deliverLocalBatch(db, key, mailbox)).deliveredLocal, 1);
    assert.equal((await readdir(directory)).length, 1);
    phase = 'single-use concurrency';
    const simultaneous = await Promise.allSettled([email.login(token, null), email.login(token, null)]);
    assert.equal(simultaneous.filter(result => result.status === 'fulfilled').length, 1);
    const session = (simultaneous.find(result => result.status === 'fulfilled') as PromiseFulfilledResult<Awaited<ReturnType<typeof email.login>>>).value;
    assert.ok(await access.resolveSession(digest(session.token)));

    phase = 'supersession, expiry and wrong purpose';
    await ageRequests(); await email.request('mail-owner@example.invalid', 'login');
    const superseded = tokenFrom((await latest('login')).message.text, 'acesso');
    await ageRequests(); await email.request('mail-owner@example.invalid', 'login');
    await assert.rejects(email.login(superseded, null));
    const expired = await latest('login');
    await db.sql.query('UPDATE email_access_tokens SET expires_at = DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 1 SECOND) WHERE token_hash = ?', [expired.token_hash]);
    await assert.rejects(email.login(tokenFrom(expired.message.text, 'acesso'), null));
    assert.equal((await deliverLocalBatch(db, key, mailbox)).cancelled, 1);
    await email.request('mail-owner@example.invalid', 'reset_password');
    const recovery = tokenFrom((await latest('reset_password')).message.text, 'redefinir');
    await assert.rejects(email.login(recovery, null));
    await assert.rejects(email.reset(recovery, 'short'));
    await ageRequests(); await email.request('mail-owner@example.invalid', 'login');
    const unconsumedLogin = tokenFrom((await latest('login')).message.text, 'acesso');
    await assert.rejects(email.reset(unconsumedLogin, replacement));

    phase = 'atomic password reset';
    const [{ password_hash: oldHash }] = await db.sql.query<{ password_hash: string }>('SELECT password_hash FROM password_credentials WHERE user_id = ?', [user]);
    await root.query("CREATE TRIGGER ??.email_audit_failure BEFORE INSERT ON ??.audit_events FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'fixture failure'", [schema, schema]);
    await assert.rejects(email.reset(recovery, replacement));
    assert.equal((await db.sql.query<{ password_hash: string }>('SELECT password_hash FROM password_credentials WHERE user_id = ?', [user]))[0].password_hash, oldHash);
    assert.ok(await access.resolveSession(digest(session.token)));
    await root.query('DROP TRIGGER ??.email_audit_failure', [schema]);
    await email.reset(recovery, replacement);
    assert.equal(await access.resolveSession(digest(session.token)), null);
    assert.ok(await access.resolveSession(digest(otherSession)));
    const [{ password_hash: newHash }] = await db.sql.query<{ password_hash: string }>('SELECT password_hash FROM password_credentials WHERE user_id = ?', [user]);
    assert.ok(await verifyPassword(newHash, replacement)); assert.equal(await verifyPassword(newHash, password), false);
    await assert.rejects(createIdentityRepository(db).startSession(user, newSession(), null, oldHash));
    await assert.rejects(email.reset(recovery, replacement)); await assert.rejects(email.login(unconsumedLogin, null));

    phase = 'bounded failure and suspension';
    await ageRequests(); await email.request('mail-owner@example.invalid', 'login');
    const failing = await latest('login');
    for (let attempt = 0; attempt < 3; attempt++) {
      await db.sql.query('UPDATE mail_outbox SET available_at = UTC_TIMESTAMP(3) WHERE id = ?', [failing.id]);
      assert.equal((await deliverLocalBatch(db, key, { write: async () => { throw new Error('sensitive fixture must not be logged'); } })).failed, 1);
    }
    const [failed] = await db.sql.query<{ status: string; attempts: number; last_error_code: string }>('SELECT status, attempts, last_error_code FROM mail_outbox WHERE id = ?', [failing.id]);
    assert.equal(failed.status, 'failed'); assert.equal(failed.attempts, 3); assert.equal(failed.last_error_code, 'local_delivery_failed');
    await ageRequests(); await email.request('mail-owner@example.invalid', 'login');
    const suspendedToken = tokenFrom((await latest('login')).message.text, 'acesso');
    await db.sql.query("UPDATE users SET status = 'suspended' WHERE id = ?", [user]);
    await assert.rejects(email.login(suspendedToken, null));
    assert.equal((await deliverLocalBatch(db, key, mailbox)).cancelled, 1);
    const before = (await db.sql.query<{ count: number }>('SELECT COUNT(*) AS count FROM email_access_tokens'))[0].count;
    const suspended = await request('mail-owner@example.invalid'), absent = await request('nobody@example.invalid');
    assert.deepEqual(await suspended.json(), await absent.json());
    assert.equal((await db.sql.query<{ count: number }>('SELECT COUNT(*) AS count FROM email_access_tokens'))[0].count, before);
    assert.equal((await db.sql.query<{ count: number }>("SELECT COUNT(*) AS count FROM audit_events WHERE action = 'email_access.requested' AND actor_user_id IS NOT NULL"))[0].count, 0);
    console.log('E-mail local/MySQL: resposta genérica, fila criptografada, cooldown, uso único concorrente, expiração, recuperação atômica, revogação de sessões e retentativas aprovados. Nenhum envio externo.');
  } finally {
    if (server) await new Promise<void>(resolve => server!.close(() => resolve()));
    if (db) await db.close();
    try {
      if (directory) {
        for (const file of await readdir(directory)) {
          if (/^[a-f0-9-]{36}\.json$/.test(file)) await unlink(join(directory, file));
        }
        await rmdir(directory);
      }
    } finally {
      try { if (created) await root.query('DROP DATABASE ??', [schema]); }
      finally { await root.end(); }
    }
  }
}
main().catch(() => { console.error(`Ensaio de e-mail local falhou na etapa ${phase}. Nenhum acesso remoto ou envio externo.`); process.exitCode = 1; });
