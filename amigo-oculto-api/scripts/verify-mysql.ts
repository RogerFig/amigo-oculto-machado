// Opt-in integration test. Never reads .env, the stable app or a remote database.
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createConnection } from 'mysql2/promise';
import { createApp, sessionCookieName } from '../src/app.js';
import { createAccessRepository } from '../src/access/repository.js';
import { createDatabase } from '../src/db/sql.js';
import { assertCurrentSchema, migrate } from '../src/db/migrate.js';
import { migrations } from '../src/db/migrations.js';
import { bootstrapAdmin } from '../src/identity/bootstrap.js';
import { createIdentityRepository } from '../src/identity/repository.js';
import { createIdentityService } from '../src/identity/service.js';
import { csrfToken } from '../src/identity/security.js';

let phase = 'conexão local';

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Production is not allowed.');
  const schema = `amigo_oculto_v2_test_${randomBytes(8).toString('hex')}`;
  const credentials = {
    host: '127.0.0.1', port: 3306,
    user: process.env.V2_TEST_MYSQL_USER || 'root',
    password: process.env.V2_TEST_MYSQL_PASSWORD || '',
  };
  const root = await createConnection(credentials);
  let created = false;
  let database: ReturnType<typeof createDatabase> | undefined;
  let server: Server | undefined;
  try {
    await root.query('CREATE DATABASE ?? CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci', [schema]);
    created = true;
    database = createDatabase({ ...credentials, database: schema });
    const connection = await database.acquire();
    phase = 'migrações';
    try {
      await migrate(connection.sql, schema);
      await migrate(connection.sql, schema); // Must not reapply DDL.
    } finally { connection.release(); }
    const sql = database.sql;
    await assertCurrentSchema(sql);
    const [{ count }] = await sql.query<{ count: number }>('SELECT COUNT(*) AS count FROM schema_migrations');
    assert.equal(count, migrations.length);

    const adminPassword = 'uma frase de teste exclusiva e ficticia';
    phase = 'bootstrap';
    const admin = await bootstrapAdmin(database, { name: 'Admin fictício', email: 'admin@example.invalid', password: adminPassword });
    await assert.rejects(bootstrapAdmin(database, { name: 'Outro', email: 'outro@example.invalid', password: adminPassword }), /Já existe administrador/);
    const organizer = randomUUID(), family = randomUUID(), otherFamily = randomUUID();
    phase = 'fixtures';
    await sql.query('INSERT INTO users (id, display_name, email) VALUES (?, ?, ?)',
      [organizer, 'Organizadora fictícia', 'organizer@example.invalid']);
    await sql.query('INSERT INTO families (id, name) VALUES (?, ?), (?, ?)', [family, 'Família fictícia A', otherFamily, 'Família fictícia B']);
    await sql.query('INSERT INTO family_memberships (family_id, user_id, role) VALUES (?, ?, ?)', [family, organizer, 'organizer']);
    await sql.query('INSERT INTO events (id, family_id, name) VALUES (?, ?, ?), (?, ?, ?)',
      [randomUUID(), family, 'Evento fictício A', randomUUID(), otherFamily, 'Evento fictício B']);
    await assert.rejects(sql.query('INSERT INTO events (id, family_id, name) VALUES (?, ?, ?)', [randomUUID(), randomUUID(), 'Invalid family']));
    await assert.rejects(sql.query('INSERT INTO events (id, family_id, name, gift_min, gift_max) VALUES (?, ?, ?, ?, ?)', [randomUUID(), family, 'Invalid range', 100, 50]));
    await assert.rejects(sql.query('INSERT INTO family_memberships (family_id, user_id, role) VALUES (?, ?, ?)', [family, organizer, 'organizer']));

    // Seeded sessions exercise legacy foundation checks; real login is tested below.
    const organizerToken = randomBytes(32).toString('hex'), adminToken = randomBytes(32).toString('hex');
    const organizerHash = createHash('sha256').update(organizerToken).digest('hex');
    await sql.query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, DATE_ADD(UTC_TIMESTAMP(3), INTERVAL 1 HOUR)), (?, ?, DATE_ADD(UTC_TIMESTAMP(3), INTERVAL 1 HOUR))',
      [organizerHash, organizer, createHash('sha256').update(adminToken).digest('hex'), admin]);
    const identity = await createIdentityService(createIdentityRepository(database));
    phase = 'login HTTP';
    const origin = 'http://127.0.0.1:5173';
    server = createServer(createApp(createAccessRepository(sql), { identity, origin }));
    await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const request = (path: string, token: string) => fetch(`${base}/api/v2${path}`, { headers: { Cookie: `${sessionCookieName}=${token}` } });
    const post = (path: string, body: object, token?: string) => fetch(`${base}${path}`, {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json',
        ...(token ? { Cookie: `${sessionCookieName}=${token}`, 'X-CSRF-Token': csrfToken(token) } : {}) }, body: JSON.stringify(body),
    });

    const badLogin = await post('/auth/login', { email: 'admin@example.invalid', password: 'incorrect' });
    const unknownLogin = await post('/auth/login', { email: 'unknown@example.invalid', password: 'incorrect' });
    assert.equal(badLogin.status, 401); assert.equal(unknownLogin.status, 401);
    assert.deepEqual(await badLogin.json(), await unknownLogin.json());
    const login = await post('/auth/login', { email: 'admin@example.invalid', password: adminPassword });
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie')!;
    assert.match(cookie, /HttpOnly/); assert.match(cookie, /SameSite=Lax/);
    const realAdminToken = cookie.split(';')[0].split('=')[1];
    assert.equal((await login.json()).csrfToken, csrfToken(realAdminToken));

    const createdFamily = await post('/api/v2/admin/families', { name: 'Família criada pelo administrador' }, realAdminToken);
    phase = 'criação administrativa';
    assert.equal(createdFamily.status, 201);
    const createdId = (await createdFamily.json()).family.id;
    assert.equal((await request(`/families/${createdId}/events`, realAdminToken)).status, 404);
    assert.equal((await post('/api/v2/admin/families', { name: 'Não autorizado', platformAdmin: true }, organizerToken)).status, 403);
    const [{ auditCount }] = await sql.query<{ auditCount: number }>("SELECT COUNT(*) AS auditCount FROM audit_events WHERE action = 'family.created' AND target_id = ?", [createdId]);
    assert.equal(auditCount, 1);

    const invite = await post(`/api/v2/admin/families/${createdId}/organizer-invitations`, { email: 'new-organizer@example.invalid' }, realAdminToken);
    phase = 'convites';
    assert.equal(invite.status, 201);
    const inviteBody = (await invite.json()).invitation;
    assert.equal(inviteBody.delivery, 'manual-local-only');
    const concurrentAcceptance = await Promise.all([1, 2].map(() => post('/auth/accept-invitation', { token: inviteBody.token, displayName: 'Novo organizador fictício', password: adminPassword, platformAdmin: true })));
    assert.deepEqual(concurrentAcceptance.map(response => response.status).sort(), [201, 404]);
    const accept = concurrentAcceptance.find(response => response.status === 201)!;
    const invitedToken = accept.headers.get('set-cookie')!.split(';')[0].split('=')[1];
    assert.equal((await request(`/families/${createdId}/events`, invitedToken)).status, 200);
    const organized = await request('/my/families', invitedToken);
    assert.deepEqual((await organized.json()).families.map((item: { id: string }) => item.id), [createdId]);
    assert.deepEqual((await (await request('/my/families', realAdminToken)).json()).families, []);
    assert.equal((await post('/api/v2/admin/families', { name: 'Não permitido' }, invitedToken)).status, 403);
    assert.equal((await request('/admin/families', invitedToken)).status, 403);

    const existingInvite = await post(`/api/v2/admin/families/${createdId}/organizer-invitations`, { email: 'organizer@example.invalid' }, realAdminToken);
    const existingToken = (await existingInvite.json()).invitation.token;
    assert.equal((await post('/auth/accept-invitation', { token: existingToken, displayName: 'Tentativa de apropriação', password: adminPassword })).status, 409);
    assert.equal((await sql.query<{ count: number }>('SELECT COUNT(*) AS count FROM password_credentials WHERE user_id = ?', [organizer]))[0].count, 0);
    assert.equal((await post('/api/v2/invitations/accept', { token: existingToken }, realAdminToken)).status, 403);
    assert.equal((await post('/api/v2/invitations/accept', { token: existingToken }, organizerToken)).status, 204);
    assert.equal((await request(`/families/${createdId}/events`, organizerToken)).status, 200);

    const expiredInvite = await post(`/api/v2/admin/families/${createdId}/organizer-invitations`, { email: 'expired@example.invalid' }, realAdminToken);
    const expiredToken = (await expiredInvite.json()).invitation.token;
    await sql.query('UPDATE organizer_invitations SET expires_at = DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 1 SECOND) WHERE token_hash = ?', [createHash('sha256').update(expiredToken).digest('hex')]);
    assert.equal((await post('/auth/accept-invitation', { token: expiredToken, displayName: 'Expirado', password: adminPassword })).status, 404);
    const revokedInvite = await post(`/api/v2/admin/families/${createdId}/organizer-invitations`, { email: 'revoked@example.invalid' }, realAdminToken);
    const revokedToken = (await revokedInvite.json()).invitation.token;
    assert.equal((await post(`/api/v2/admin/families/${createdId}/organizer-invitations`, { email: 'revoked@example.invalid' }, realAdminToken)).status, 201);
    assert.equal((await post('/auth/accept-invitation', { token: revokedToken, displayName: 'Revogado', password: adminPassword })).status, 404);

    const [{ familyCount }] = await sql.query<{ familyCount: number }>('SELECT COUNT(*) AS familyCount FROM families');
    const auditFailureInvite = await post(`/api/v2/admin/families/${createdId}/organizer-invitations`, { email: 'audit-failure@example.invalid' }, realAdminToken);
    const auditFailureToken = (await auditFailureInvite.json()).invitation.token;
    phase = 'rollback de auditoria';
    await root.query("CREATE TRIGGER ??.injected_audit_failure BEFORE INSERT ON ??.audit_events FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'injected test failure'", [schema, schema]);
    assert.equal((await post('/api/v2/admin/families', { name: 'Rollback esperado' }, realAdminToken)).status, 500);
    assert.equal((await post('/auth/accept-invitation', { token: auditFailureToken, displayName: 'Rollback fictício', password: adminPassword })).status, 500);
    assert.equal((await sql.query<{ count: number }>('SELECT COUNT(*) AS count FROM users WHERE email = ?', ['audit-failure@example.invalid']))[0].count, 0);
    assert.equal((await sql.query<{ accepted_at: string | null }>('SELECT accepted_at FROM organizer_invitations WHERE token_hash = ?', [createHash('sha256').update(auditFailureToken).digest('hex')]))[0].accepted_at, null);
    await root.query('DROP TRIGGER ??.injected_audit_failure', [schema]);
    assert.equal((await post('/auth/accept-invitation', { token: auditFailureToken, displayName: 'Rollback fictício', password: adminPassword })).status, 201);
    assert.equal((await sql.query<{ count: number }>('SELECT COUNT(*) AS count FROM families'))[0].count, familyCount);
    assert.equal((await post('/api/v2/logout', {}, invitedToken)).status, 204);
    phase = 'isolamento e revogação';
    assert.equal((await request('/me', invitedToken)).status, 401);
    assert.equal((await request('/me', organizerToken)).status, 200);
    assert.equal((await request('/admin/families', organizerToken)).status, 403);
    const globalFamilies = await request('/admin/families', adminToken);
    assert.equal(globalFamilies.status, 200);
    const familiesBody = await globalFamilies.json();
    assert.equal(familiesBody.families.length, 3);
    assert.ok(familiesBody.families.every((item: object) => !('image_storage_key' in item)));
    assert.equal((await request(`/families/${family}/events`, adminToken)).status, 404);
    assert.equal((await request(`/families/${otherFamily}/events`, organizerToken)).status, 404);
    const ownEvents = await request(`/families/${family}/events`, organizerToken);
    assert.equal(ownEvents.status, 200);
    assert.deepEqual((await ownEvents.json()).events.map((item: { name: string }) => item.name), ['Evento fictício A']);

    await sql.query('INSERT INTO global_roles (user_id, role) VALUES (?, ?)', [organizer, 'platform_admin']);
    assert.equal((await request('/admin/families', organizerToken)).status, 200);
    assert.equal((await request(`/families/${family}/events`, organizerToken)).status, 200);
    assert.equal((await request(`/families/${otherFamily}/events`, organizerToken)).status, 404);
    await sql.query('DELETE FROM global_roles WHERE user_id = ?', [organizer]);
    assert.equal((await request('/admin/families', organizerToken)).status, 403);

    await sql.query("UPDATE family_memberships SET status = 'revoked' WHERE family_id = ? AND user_id = ?", [family, organizer]);
    assert.equal((await request(`/families/${family}/events`, organizerToken)).status, 404);
    await sql.query("UPDATE family_memberships SET status = 'active', role = 'member' WHERE family_id = ? AND user_id = ?", [family, organizer]);
    assert.equal((await request(`/families/${family}/events`, organizerToken)).status, 404);
    await sql.query("UPDATE family_memberships SET role = 'organizer' WHERE family_id = ? AND user_id = ?", [family, organizer]);
    await sql.query("UPDATE families SET status = 'suspended' WHERE id = ?", [family]);
    assert.equal((await request(`/families/${family}/events`, organizerToken)).status, 404);
    await sql.query("UPDATE users SET status = 'suspended' WHERE id = ?", [organizer]);
    assert.equal((await request('/me', organizerToken)).status, 401);
    await sql.query("UPDATE users SET status = 'active' WHERE id = ?", [organizer]);
    await sql.query('UPDATE sessions SET revoked_at = UTC_TIMESTAMP(3) WHERE token_hash = ?', [organizerHash]);
    assert.equal((await request('/me', organizerToken)).status, 401);
    await sql.query('UPDATE sessions SET revoked_at = NULL, expires_at = DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 1 HOUR) WHERE token_hash = ?', [organizerHash]);
    assert.equal((await request('/me', organizerToken)).status, 401);

    const first = await database.acquire(), second = await database.acquire();
    phase = 'lock de migração';
    const lockName = `amigo-v2-${createHash('sha256').update(schema).digest('hex').slice(0, 48)}`;
    try {
      await first.sql.query('SELECT GET_LOCK(?, 0)', [lockName]);
      await assert.rejects(migrate(second.sql, schema), /Outra migração/);
    } finally {
      await first.sql.query('SELECT RELEASE_LOCK(?)', [lockName]);
      first.release(); second.release();
    }

    const failedPlan = [...migrations, { id: '999_injected_failure', statements: ['CREATE TABLE intentionally_invalid ('] }];
    phase = 'falha DDL';
    const failureConnection = await database.acquire();
    try {
      await assert.rejects(migrate(failureConnection.sql, schema, failedPlan));
      const [failure] = await sql.query<{ state: string }>('SELECT state FROM schema_migrations WHERE id = ?', ['999_injected_failure']);
      assert.equal(failure.state, 'running');
      await assert.rejects(migrate(failureConnection.sql, schema, failedPlan), /incompatível ou incompleto/);
    } finally { failureConnection.release(); }

    console.log('MySQL isolado: migrações, constraints, bootstrap único, login, convites sem apropriação de conta, criação administrativa, rollback de auditoria, logout e isolamento HTTP aprovados.');
  } finally {
    if (server) await new Promise<void>(resolve => server!.close(() => resolve()));
    if (database) await database.close();
    if (created && /^amigo_oculto_v2_test_[a-f0-9]{16}$/.test(schema)) {
      await root.query('DROP DATABASE ??', [schema]);
      console.log('Somente o schema temporário criado por este teste foi removido.');
    }
    await root.end();
  }
}

main().catch(error => {
  const code = typeof error?.code === 'string' && /^[A-Z0-9_]+$/.test(error.code) ? error.code : error?.name;
  console.error(`Teste MySQL V2 falhou na etapa ${phase} (${code || 'erro'}). Nenhum acesso remoto foi realizado.`);
  process.exitCode = 1;
});
