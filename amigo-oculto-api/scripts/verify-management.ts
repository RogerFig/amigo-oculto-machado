// Opt-in integration: disposable local schema and fictitious accounts only.
// Never loads .env or touches the persistent V2/V1 databases.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createConnection } from 'mysql2/promise';
import { createApp, sessionCookieName } from '../src/app.js';
import { createAccessRepository } from '../src/access/repository.js';
import { createDatabase } from '../src/db/sql.js';
import { migrate } from '../src/db/migrate.js';
import { bootstrapAdmin } from '../src/identity/bootstrap.js';
import { createIdentityRepository } from '../src/identity/repository.js';
import { createIdentityService } from '../src/identity/service.js';
import { createManagementService } from '../src/management/service.js';
import { csrfToken } from '../src/identity/security.js';

let phase = 'setup';
async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Local tests only.');
  const schema = `amigo_oculto_v2_test_management_${randomBytes(8).toString('hex')}`;
  const credentials = { host: '127.0.0.1', port: 3306, user: process.env.V2_TEST_MYSQL_USER || 'root', password: process.env.V2_TEST_MYSQL_PASSWORD || '' };
  const root = await createConnection(credentials);
  let created = false, db: ReturnType<typeof createDatabase> | undefined, server: Server | undefined;
  try {
    await root.query('CREATE DATABASE ?? CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci', [schema]); created = true;
    db = createDatabase({ ...credentials, database: schema });
    const connection = await db.acquire();
    try { await migrate(connection.sql, schema); await migrate(connection.sql, schema); } finally { connection.release(); }
    const sql = db.sql, password = 'uma frase ficticia para testar gestao';
    const admin = await bootstrapAdmin(db, { name: 'Admin fictício', email: 'admin@example.invalid', password });
    const identity = await createIdentityService(createIdentityRepository(db));
    const family = await identity.createFamily(admin, { name: 'Família de gestão fictícia' });
    const otherFamily = await identity.createFamily(admin, { name: 'Família reservada fictícia' });
    const invite = await identity.inviteOrganizer(admin, family.id, { email: 'organizer@example.invalid' });
    const session = await identity.acceptNew({ token: invite.token, displayName: 'Organizador fictício', password });
    const adminSession = await identity.login({ email: 'admin@example.invalid', password }, null);
    const organizer = (await createAccessRepository(sql).resolveSession(session.hash))!;
    const origin = 'http://127.0.0.1:5175';
    const management = createManagementService(db);
    server = createServer(createApp(createAccessRepository(sql), { identity, management, origin, authAttemptLimit: 100 }));
    await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const path = `/api/v2/families/${family.id}`;
    const get = (suffix: string, token = session.token) => fetch(base + suffix, { headers: { Cookie: `${sessionCookieName}=${token}` } });
    const post = (suffix: string, body: object, token = session.token, headers: Record<string, string> = {}) => fetch(base + suffix, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', Cookie: `${sessionCookieName}=${token}`, 'X-CSRF-Token': csrfToken(token), ...headers }, body: JSON.stringify(body) });
    const settings = { name: 'Natal fictício', timezone: 'America/Sao_Paulo', exchangeAt: '2090-12-24T20:00', confirmationDeadline: '2090-12-20T23:00', currency: 'BRL', giftMin: '50', giftMax: '100', instructions: 'Somente dados fictícios.' };
    const person = { name: 'Pessoa fictícia', email: 'shared@example.invalid', kind: 'person', participating: true, confirmation: 'pending', ownAccess: true, guardianIds: [] as string[], keepInFamily: false };
    const detail = async (id: string) => { const response = await get(`${path}/events/${id}`); assert.equal(response.status, 200); return response.json(); };
    async function newEvent(name: string) { const response = await post(`${path}/events`, { ...settings, name }); assert.equal(response.status, 201); return (await response.json()).event.id as string; }
    const editSettings = async (id: string, overrides: object = {}) => {
      const { event } = await detail(id);
      const { id: _id, rosterEditable: _editable, ...values } = event;
      return post(`${path}/events/${id}`, { ...values, ...overrides });
    };
    async function add(id: string, overrides: object) {
      const { event } = await detail(id);
      const response = await post(`${path}/events/${id}/people`, { ...person, ...overrides, version: event.version });
      assert.equal(response.status, 201); return (await response.json()).person.id as string;
    }
    async function editPerson(id: string, personId: string, overrides: object = {}) {
      const snapshot = await detail(id), item = snapshot.people.find((row: { id: string }) => row.id === personId);
      const { id: _id, familyPersonId: _saved, ...values } = item;
      return post(`${path}/events/${id}/people/${personId}`, { ...values, ...overrides, version: snapshot.event.version });
    }
    phase = 'HTTP authorization and validation';
    assert.equal((await post(`${path}/events`, settings, adminSession.token)).status, 404);
    assert.equal((await post(`/api/v2/families/${otherFamily.id}/events`, settings)).status, 404);
    assert.equal((await post(`${path}/events`, settings, session.token, { Origin: 'https://evil.invalid' })).status, 403);
    assert.equal((await post(`${path}/events`, settings, session.token, { 'X-CSRF-Token': '' })).status, 403);
    assert.equal((await post(`${path}/events`, { ...settings, state: 'released' })).status, 400);
    assert.equal((await get(`${path}/events/${randomUUID()}`, randomBytes(32).toString('hex'))).status, 401);
    const eventA = await newEvent('Evento A fictício'), eventB = await newEvent('Evento B fictício');
    const aPath = `${path}/events/${eventA}`;
    assert.equal((await detail(eventA)).event.exchangeAt, settings.exchangeAt);
    assert.equal((await get(`/api/v2/families/${otherFamily.id}/events/${eventA}`)).status, 404);
    assert.equal((await get(aPath, adminSession.token)).status, 404);

    phase = 'assisted people and family snapshots';
    const guardianA = await add(eventA, { name: 'Responsável fora do sorteio', participating: false, keepInFamily: true });
    const guardianB = await add(eventA, { name: 'Outro responsável' });
    const directory = (await (await get(`${path}/people`)).json()).people;
    assert.equal(directory.length, 1);
    assert.equal((await detail(eventB)).people.length, 0); // Saved is not automatically enrolled.
    const guardianOtherEvent = await add(eventB, { name: directory[0].name, familyPersonId: directory[0].id });
    assert.equal((await post(`${path}/events/${eventB}/people`, { ...person, familyPersonId: directory[0].id, version: (await detail(eventB)).event.version })).status, 409);
    assert.equal((await editPerson(eventA, guardianA, { name: 'Nome alterado apenas no A' })).status, 204);
    assert.equal((await detail(eventB)).people[0].name, directory[0].name);
    assert.equal((await (await get(`${path}/people`)).json()).people[0].name, directory[0].name);
    const dependent = await add(eventA, { name: 'Dependente fictício', kind: 'dependent', guardianIds: [guardianA, guardianB], ownAccess: true, confirmation: 'confirmed' });
    const dependent2 = await add(eventA, { name: 'Outro dependente fictício', kind: 'dependent', guardianIds: [guardianA], ownAccess: false, email: '' });
    const roster = (await detail(eventA)).people;
    assert.equal((await detail(eventA)).restrictions.length, 0); // Guardians never create implicit exclusions.
    assert.equal(roster.length, 4); assert.equal(roster.filter((item: { email: string }) => item.email === person.email).length, 3);
    const [confirmation] = await sql.query<{ confirmed_by: string }>('SELECT confirmed_by FROM event_people WHERE id = ?', [dependent]);
    assert.equal(confirmation.confirmed_by, organizer.id);
    assert.equal((await sql.query<{ count: number }>('SELECT COUNT(*) AS count FROM users'))[0].count, 2);
    assert.equal((await post(`${aPath}/people`, { ...person, version: (await detail(eventA)).event.version, familyPersonId: randomUUID() })).status, 404);

    phase = 'cross-event relations and individual guardians';
    assert.equal((await editPerson(eventA, dependent, { guardianIds: [guardianOtherEvent] })).status, 409);
    assert.equal((await editPerson(eventA, dependent, { guardianIds: [dependent2] })).status, 409);
    assert.equal((await editPerson(eventA, dependent, { guardianIds: [dependent] })).status, 409);
    await assert.rejects(sql.query('INSERT INTO event_guardians (family_id, event_id, dependent_id, guardian_id, granted_by, granted_at) VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP(3))', [family.id, eventA, dependent, guardianOtherEvent, organizer.id]));
    await assert.rejects(sql.query('INSERT INTO event_people (id, family_id, event_id, name, kind, participating, own_access, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(3))', [randomUUID(), otherFamily.id, eventA, 'Inválido', 'person', true, true]));
    assert.equal((await post(`${aPath}/people/${guardianA}/remove`, { version: (await detail(eventA)).event.version })).status, 409);
    assert.equal((await editPerson(eventA, dependent, { guardianIds: [guardianB] })).status, 204);
    const afterRevoke = await detail(eventA);
    assert.deepEqual(afterRevoke.people.find((item: { id: string }) => item.id === dependent).guardianIds, [guardianB]);
    assert.equal(afterRevoke.people.find((item: { id: string }) => item.id === dependent).ownAccess, true);
    assert.deepEqual(afterRevoke.people.find((item: { id: string }) => item.id === dependent2).guardianIds, [guardianA]);

    phase = 'concurrency and atomic audit rollback';
    const current = await detail(eventA);
    const simultaneous = await Promise.all([1, 2].map(index => post(`${aPath}/people`, { ...person, name: `Concorrente ${index}`, version: current.event.version })));
    assert.deepEqual(simultaneous.map(response => response.status).sort(), [201, 409]);
    const beforeFailure = await detail(eventA), beforeDirectory = (await (await get(`${path}/people`)).json()).people.length;
    await root.query("CREATE TRIGGER ??.management_audit_failure BEFORE INSERT ON ??.audit_events FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'injected fixture failure'", [schema, schema]);
    assert.equal((await post(`${aPath}/people`, { ...person, keepInFamily: true, version: beforeFailure.event.version })).status, 500);
    assert.equal((await detail(eventA)).event.version, beforeFailure.event.version);
    assert.equal((await detail(eventA)).people.length, beforeFailure.people.length);
    assert.equal((await (await get(`${path}/people`)).json()).people.length, beforeDirectory);
    assert.equal((await editPerson(eventA, dependent, { guardianIds: [guardianA] })).status, 500);
    assert.deepEqual((await detail(eventA)).people.find((item: { id: string }) => item.id === dependent).guardianIds, [guardianB]);
    assert.equal((await editSettings(eventA, { name: 'Não deve ser salvo' })).status, 500);
    assert.equal((await detail(eventA)).event.name, beforeFailure.event.name);
    await root.query('DROP TRIGGER ??.management_audit_failure', [schema]);

    phase = 'deadlines and event lifecycle';
    assert.equal((await editSettings(eventA, { state: 'registration_open' })).status, 204);
    assert.equal((await editSettings(eventA, { state: 'draft' })).status, 409);
    assert.equal((await editSettings(eventA, { state: 'registration_closed' })).status, 204);
    assert.equal((await detail(eventA)).event.rosterEditable, false);
    assert.equal((await post(`${aPath}/people`, { ...person, version: (await detail(eventA)).event.version })).status, 409);
    assert.equal((await editSettings(eventA, { confirmationDeadline: '2020-01-01T12:00' })).status, 204);
    assert.equal((await editSettings(eventA, { state: 'registration_open' })).status, 409);
    assert.equal((await editSettings(eventA, { state: 'registration_open', confirmationDeadline: settings.confirmationDeadline })).status, 204);
    assert.equal((await detail(eventA)).event.rosterEditable, true);
    await sql.query('UPDATE events SET confirmation_deadline = DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 1 SECOND) WHERE id = ?', [eventA]);
    assert.equal((await editPerson(eventA, dependent, { confirmation: 'declined' })).status, 409);
    assert.equal((await editSettings(eventA, { confirmationDeadline: settings.confirmationDeadline })).status, 204);
    assert.equal((await post(`${aPath}/people/${dependent2}/remove`, { version: (await detail(eventA)).event.version })).status, 204);
    assert.equal((await post(`${aPath}/people/${guardianA}/remove`, { version: (await detail(eventA)).event.version })).status, 204);
    assert.equal((await (await get(`${path}/people`)).json()).people.length, 1);
    await sql.query("UPDATE events SET state = 'drawn' WHERE id = ?", [eventA]);
    assert.equal((await editSettings(eventA, { name: 'Bloqueado', state: 'registration_open' })).status, 409);
    assert.equal((await editPerson(eventA, dependent)).status, 409);
    assert.equal((await post(`${aPath}/people/${dependent}/remove`, { version: (await detail(eventA)).event.version })).status, 409);

    phase = 'revocation and suspension';
    await sql.query("UPDATE family_memberships SET status = 'revoked' WHERE family_id = ? AND user_id = ?", [family.id, organizer.id]);
    assert.equal((await get(aPath)).status, 404); assert.equal((await get(`${path}/people`)).status, 404);
    assert.equal((await post(`${path}/events`, settings)).status, 404);
    await sql.query("UPDATE family_memberships SET status = 'active', role = 'member' WHERE family_id = ? AND user_id = ?", [family.id, organizer.id]);
    await assert.rejects(management.createEvent(organizer.id, family.id, settings)); // Domain also enforces role.
    await sql.query("UPDATE family_memberships SET role = 'organizer' WHERE family_id = ? AND user_id = ?", [family.id, organizer.id]);
    await sql.query("UPDATE families SET status = 'suspended' WHERE id = ?", [family.id]);
    await assert.rejects(management.detail(organizer.id, family.id, eventA));
    await sql.query('UPDATE sessions SET revoked_at = UTC_TIMESTAMP(3) WHERE token_hash = ?', [session.hash]);
    assert.equal((await get(aPath)).status, 401);
    console.log('Gestão/MySQL: migração, isolamento HTTP/FKs, Origin/CSRF, cadastro sem conta, contatos compartilhados, snapshots, responsáveis individuais, auditoria atômica, concorrência, prazos e bloqueio pós-sorteio aprovados.');
  } finally {
    if (server) await new Promise<void>(resolve => server!.close(() => resolve()));
    if (db) await db.close();
    try { if (created) await root.query('DROP DATABASE ??', [schema]); } finally { await root.end(); }
  }
}
main().catch(error => { console.error(`Ensaio de gestão falhou na etapa ${phase} (${error instanceof assert.AssertionError ? error.message : 'erro técnico'}). Apenas fixtures locais foram usadas.`); process.exitCode = 1; });
